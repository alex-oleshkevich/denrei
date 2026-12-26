use std::collections::BTreeSet;
use std::ffi::OsStr;
use std::fs::{File, Permissions, TryLockError};
use std::io::{self, ErrorKind, Read, Write};
use std::net::Shutdown;
use std::os::fd::AsFd;
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::UnixStream as BlockingStream;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use denrei_protocol::{MAX_REPOSITORIES, PromptRepository, is_branch_name};
use rustix::process::{Pid, Signal, kill_process_group};
use tokio::fs;
use tokio::io::{AsyncReadExt, AsyncWriteExt, copy, sink};
use tokio::net::{UnixListener, UnixStream};
use tokio::process::{Child, Command};
use tokio::sync::{Mutex, Semaphore, watch};
use tokio::task::JoinSet;
use tokio::time::{sleep, timeout};
use tracing::{Instrument, info_span, warn};

use crate::acp::capped;
use crate::sandbox::{Backend, create_private_dir};

pub const DOCKER_RUN_DIR: &str = "/run/denrei";

const MAX_CONNECTIONS: usize = 8;
const MAX_REQUEST_BYTES: usize = 4096;
const LENGTH_DIGITS: usize = 4;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
const GIT_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const LOCK_POLL: Duration = Duration::from_millis(200);
const EXECUTABLE_MODE: u32 = 0o700;
const CONNECT_BUFFER_BYTES: usize = 64 * 1024;
const NAME_CHARACTERS: &str = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-";
// The owner's global core.hooksPath would skip our hook, so each copy names its own.
const COPY_CONFIG: [&str; 5] = [
    "core.hooksPath=hooks",
    "receive.maxInputSize=2g",
    "receive.fsckObjects=true",
    "gc.auto=0",
    "receive.autogc=false",
];

// Debian images always have Perl, but no nc or socat. Git hangs if a child keeps its pipes open.
const DOCKER_CONNECT: &str = r#"#!/usr/bin/perl
use Socket;
socket(my $socket, PF_UNIX, SOCK_STREAM, 0) or die "denrei: $!\n";
connect($socket, sockaddr_un($0 =~ s/connect$/sock/r)) or die "denrei: cannot reach the runner: $!\n";
sub pump {
    my ($from, $to) = @_;
    while (sysread($from, my $buffer, 65536)) {
        my $sent = 0;
        while ($sent < length $buffer) {
            $sent += syswrite($to, $buffer, length($buffer) - $sent, $sent) // return;
        }
    }
}
my $child = fork() // die "denrei: $!\n";
if (!$child) {
    pump(\*STDIN, $socket);
    shutdown($socket, 1);
    exit;
}
pump($socket, \*STDOUT);
kill 'TERM', $child;
waitpid $child, 0;
"#;

// Git checks ref names only after this hook, and it takes a push that changes nothing as a success. So the hook
// refuses odd names, and a commit becomes the session's own only when the push changed the branch upstream.
// `denrei-branches` keeps "<commit> <ref>" for each push. A fetch moves the copy's branches, so only this file tells
// the session's own commits from a person's.
const PRE_RECEIVE: &str = r#"#!/bin/sh
export LC_ALL=C
zero=0000000000000000000000000000000000000000
own=denrei-branches
updates=$(cat)
refuse() {
  echo "denrei: $1" >&2
  exit 1
}
find_pushed() {
  pushed=
  while read -r commit name; do
    [ "$name" = "$1" ] && pushed=$commit
  done < "$own"
}
printf '%s\n' "$updates" | grep -Evq '^[0-9a-f]{40} [0-9a-f]{40} refs/heads/[^[:space:]:]+$' &&
  refuse "only branches can be pushed"
[ "$(printf '%s\n' "$updates" | wc -l)" -eq 1 ] || refuse "push one branch at a time"
printf '%s\n' "$updates" | while read -r old new ref; do
  [ "$new" = $zero ] && refuse "branches cannot be deleted"
  { [ "$ref" = refs/heads/main ] || [ "$ref" = "$(git symbolic-ref HEAD)" ]; } &&
    refuse "${ref#refs/heads/} cannot be pushed. Push a new branch."
  find_pushed "$ref"
  if [ -z "$pushed" ] && grep -Fxqs -- "$DENREI_REPOSITORY ${ref#refs/heads/}" "$DENREI_BRANCHES"; then
    [ "$old" = $zero ] && refuse "$ref is not in this copy. Fetch it, then push."
    git merge-base --is-ancestor "$old" "$new" ||
      refuse "$ref allows only new commits. Fetch and pull it, then push without rewriting it."
    continue
  fi
  [ "$old" = $zero ] && continue
  [ -n "$pushed" ] || refuse "$ref was not created by this session. Push a new branch."
  [ "$old" = "$pushed" ] || git merge-base --is-ancestor "$old" "$new" ||
    refuse "$ref has commits from someone else. Pull them, then push without rewriting them."
done || exit 1
printf '%s\n' "$updates" | while read -r old new ref; do
  lease=$old
  [ "$old" = $zero ] && lease=
  result=$(git push --porcelain --no-follow-tags --force-with-lease="$ref:$lease" -- "$DENREI_UPSTREAM" "$new:$ref" 2>&1 </dev/null)
  status=$?
  printf '%s\n' "$result" | sed 's#//[^/]*@#//#g' >&2
  printf '%s\n' "$result" | grep -q '(stale info)' &&
    refuse "$ref has moved upstream. Fetch and pull it, then push."
  [ $status = 0 ] || exit 1
  printf '%s\n' "$result" | grep -q "^[*+ ]$(printf '\t')$new:" ||
    refuse "$ref already has this commit upstream. Fetch, then push a new branch."
  # A branch pushed only by the turn's permission must not become the session's own.
  find_pushed "$ref"
  if [ "$old" = $zero ] || [ -n "$pushed" ]; then
    printf '%s\n' "$new $ref" >> "$own"
  fi
done
"#;

// The branches the running turn may push besides the session's own, "<repository> <branch>" a line. The hook reads the
// file when it runs, so a push opened during the turn cannot use it later. The agent's container does not mount it.
#[derive(Clone, Default)]
pub struct TurnBranches(PathBuf);

pub struct TurnPermit<'a>(&'a Path);

impl TurnBranches {
    #[must_use = "the permission ends when this is dropped"]
    pub async fn permit(&self, repositories: &[PromptRepository]) -> TurnPermit<'_> {
        let mut lines = String::new();
        for repository in repositories {
            let Some(name) = repository_name(&repository.url) else {
                continue;
            };
            for branch in repository.branches.iter().filter(|branch| is_branch_name(branch)) {
                lines.push_str(&format!("{name} {branch}\n"));
            }
        }
        if let Err(error) = replace_file(&self.0, &lines).await {
            warn!(%error, "cannot allow the turn's branches");
        }

        TurnPermit(&self.0)
    }
}

impl Drop for TurnPermit<'_> {
    fn drop(&mut self) {
        // Blocking: a drop cannot await, and it also runs when the turn's future is cancelled.
        if let Err(error) = std::fs::remove_file(self.0)
            && error.kind() != ErrorKind::NotFound
        {
            warn!(%error, "cannot end the permission of the turn's branches");
        }
    }
}

pub struct Service {
    pub run_dir: PathBuf,
    pub branches: TurnBranches,
    // Dropping the set stops the accept loop and its connections.
    _tasks: JoinSet<()>,
}

struct Session {
    run_dir: PathBuf,
    agent_run_dir: PathBuf,
    copies: PathBuf,
    caches: PathBuf,
    repositories: watch::Receiver<Vec<String>>,
    busy: Mutex<()>,
    branches: TurnBranches,
}

struct Group(Option<Pid>);

impl Group {
    fn of(child: &Child) -> Self {
        Self(child.id().and_then(|id| Pid::from_raw(id.cast_signed())))
    }
}

impl Drop for Group {
    fn drop(&mut self) {
        if let Some(group_id) = self.0 {
            let _ = kill_process_group(group_id, Signal::KILL);
        }
    }
}

struct Request {
    name: String,
    is_push: bool,
    is_version_2: bool,
}

pub fn repository_name(url: &str) -> Option<String> {
    let name = url.strip_prefix("https://")?;
    let name = name.strip_suffix('/').unwrap_or(name);
    let name = name.strip_suffix(".git").unwrap_or(name);
    let (host, path) = name.split_once('/')?;

    let is_host = !host.is_empty()
        && !host.starts_with(['-', '.'])
        && host
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || b".-".contains(&byte));
    let is_path = path.contains('/')
        && path.split('/').all(|segment| {
            !matches!(segment, "" | "." | "..")
                && !segment.starts_with('-')
                && segment
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
        });

    (is_host && is_path).then(|| name.to_owned())
}

pub fn repository_names(repositories: &[PromptRepository]) -> Vec<String> {
    repositories
        .iter()
        .filter_map(|repository| {
            let name = repository_name(&repository.url);
            if name.is_none() {
                // The URL may carry a credential, so it is not logged.
                warn!("skipped a repository URL that is not a plain https URL");
            }
            name
        })
        .take(MAX_REPOSITORIES)
        .collect()
}

pub fn config_parameters(run_dir: &Path) -> String {
    single_quoted(&format!("include.path={}", run_dir.join("config").display()))
}

pub fn socket_path(workspace: &Path, session_id: &str) -> PathBuf {
    workspace.join("git").join(session_id).join("run/sock")
}

pub async fn serve(
    workspace: &Path,
    session_id: &str,
    backend: &Backend,
    runner: &Path,
    mut repositories: watch::Receiver<Vec<String>>,
) -> io::Result<Service> {
    let folder = workspace.join("git").join(session_id);
    let run_dir = folder.join("run");
    create_private_dir(&run_dir, true).await?;

    let socket = socket_path(workspace, session_id);
    let (agent_run_dir, connect) = match backend {
        Backend::Docker(_) => (PathBuf::from(DOCKER_RUN_DIR), DOCKER_CONNECT.to_owned()),
        Backend::Host(_) => {
            let script = format!(
                "#!/bin/sh\nexec {} git-connect {}\n",
                single_quoted(&runner.display().to_string()),
                single_quoted(&socket.display().to_string()),
            );
            (run_dir.clone(), script)
        }
    };
    write_executable(&run_dir.join("connect"), &connect).await?;

    // A killed runner leaves both behind.
    let branches = TurnBranches(folder.join("allowed-branches"));
    for leftover in [&socket, &branches.0] {
        match fs::remove_file(leftover).await {
            Err(error) if error.kind() != ErrorKind::NotFound => return Err(error),
            _ => {}
        }
    }
    let listener = UnixListener::bind(&socket)?;

    let names = repositories.borrow_and_update().clone();
    let session = Arc::new(Session {
        run_dir: run_dir.clone(),
        agent_run_dir,
        copies: folder.join("copies"),
        caches: workspace.join("repositories"),
        repositories,
        busy: Mutex::new(()),
        branches: branches.clone(),
    });
    session.write_config(&names).await?;

    let mut tasks = JoinSet::new();
    tasks.spawn(accept(session, listener).instrument(info_span!("git", session_id)));

    Ok(Service {
        run_dir,
        branches,
        _tasks: tasks,
    })
}

async fn accept(session: Arc<Session>, listener: UnixListener) {
    let permits = Arc::new(Semaphore::new(MAX_CONNECTIONS));
    let mut connections = JoinSet::new();
    let mut repositories = session.repositories.clone();

    loop {
        tokio::select! {
            (accepted, permit) = async {
                let permit = Arc::clone(&permits).acquire_owned().await;
                (listener.accept().await, permit)
            } => {
                let stream = match accepted {
                    Ok((stream, _)) => stream,
                    Err(error) => {
                        warn!(%error, "cannot accept git connections");
                        return;
                    }
                };
                let session = Arc::clone(&session);
                connections.spawn(
                    async move {
                        let _permit = permit;
                        if let Err(error) = session.answer(stream).await {
                            warn!(%error, "a git connection failed");
                        }
                    }
                    .in_current_span(),
                );
            }
            Ok(()) = repositories.changed() => {
                let names = repositories.borrow_and_update().clone();
                if let Err(error) = session.write_config(&names).await {
                    warn!(%error, "cannot write the git config");
                }
            }
            Some(_) = connections.join_next() => {}
        }
    }
}

impl Session {
    async fn write_config(&self, names: &[String]) -> io::Result<()> {
        let names = &self.remember(names).await?;
        let connect = self.agent_run_dir.join("connect").display().to_string();
        let mut config = format!(
            "[core]\n\tgitProxy = \"{}\"\n",
            connect.replace('\\', r"\\").replace('"', "\\\"")
        );
        for name in names {
            let Some((host, path)) = name.split_once('/') else {
                continue;
            };
            let git_url = format!("git://{name}");
            let web_url = format!("https://{name}");
            let ssh_url = format!("git@{host}:{path}");
            for url in [&web_url, &ssh_url, &format!("ssh://git@{name}")] {
                config.push_str(&rewrite(url, &git_url));
            }

            // Git rewrites every URL that starts with a rule's URL. The longest rule wins, so these keep "api-docs" on
            // GitHub when only "api" belongs to the project. Git's cost grows with the square of the rules, so the rare
            // ssh:// form has none. A name that belongs to the project keeps its own rule, or its pushes would skip ours.
            for url in [&web_url, &ssh_url] {
                config.push_str(&rewrite(&format!("{url}.git"), &format!("{git_url}.git")));
                for next in NAME_CHARACTERS.chars().map(String::from).chain([".gith".to_owned()]) {
                    if !names.contains(&format!("{name}{next}")) {
                        let longer = format!("{url}{next}");
                        config.push_str(&rewrite(&longer, &longer));
                    }
                }
            }
        }

        replace_file(&self.run_dir.join("config"), &config).await
    }

    // A clone keeps its old URL when the project loses the repository or its name changes. Without a rule, git would push
    // from it to GitHub with the owner's login.
    async fn remember(&self, names: &[String]) -> io::Result<Vec<String>> {
        let path = self.copies.with_file_name("names");
        let known = match fs::read_to_string(&path).await {
            Err(error) if error.kind() == ErrorKind::NotFound => String::new(),
            known => known?,
        };
        let names: BTreeSet<String> = known.lines().map(str::to_owned).chain(names.iter().cloned()).collect();
        let names: Vec<String> = names.into_iter().collect();
        replace_file(&path, &names.join("\n")).await?;

        Ok(names)
    }

    async fn answer(&self, mut stream: UnixStream) -> io::Result<()> {
        let request = timeout(REQUEST_TIMEOUT, read_request(&mut stream)).await??;
        let name = &request.name;
        if !self.repositories.borrow().contains(name) {
            return refuse(
                &mut stream,
                &format!("denrei: {name} is not a repository of this project"),
            )
            .await;
        }
        // A push keeps the lock to its end: a fetch would move its branch, and a crafted push can make git use much
        // memory outside the container's limit.
        let busy = self.busy.lock().await;

        let url = format!("https://{name}");
        match self.prepare(name, &url, request.is_push).await {
            Ok(copy) => {
                let _pushing = request.is_push.then_some(busy);
                timeout(GIT_TIMEOUT, transfer(stream, &copy, &url, &self.branches, &request)).await?
            }
            Err(error) => {
                let error = capped(error.lines().next().unwrap_or("git failed"));
                warn!(repository = %name, ?error, "cannot get the repository");
                refuse(&mut stream, &format!("denrei: cannot get {name}: {error}")).await
            }
        }
    }

    // A push must not fetch first: that would move the branch under the agent and break the lease.
    async fn prepare(&self, name: &str, url: &str, is_push: bool) -> Result<PathBuf, String> {
        let copy = self.copies.join(format!("{name}.git"));

        if !fs::try_exists(&copy).await.map_err(text)? {
            self.create_copy(name, url, &copy).await?;
        } else if !is_push {
            fetch(&copy, url).await?;
        }
        // A copy can outlive the runner that wrote its hook.
        if is_push {
            write_executable(&copy.join("hooks/pre-receive"), PRE_RECEIVE)
                .await
                .map_err(text)?;
        }

        Ok(copy)
    }

    async fn create_copy(&self, name: &str, url: &str, copy: &Path) -> Result<(), String> {
        let cache = self.caches.join(format!("{name}.git"));
        if let Some(parent) = cache.parent() {
            create_private_dir(parent, true).await.map_err(text)?;
        }

        // Several runner processes can share one cache.
        let _lock = lock_file(cache.with_extension("git.lock")).await.map_err(text)?;
        refresh_cache(&cache, url).await?;

        if let Some(parent) = copy.parent() {
            create_private_dir(parent, true).await.map_err(text)?;
        }
        let partial = clone_bare(cache.as_os_str(), copy, &COPY_CONFIG).await?;
        let hooks = partial.join("hooks");
        create_private_dir(&hooks, false).await.map_err(text)?;
        fs::write(partial.join("denrei-branches"), "").await.map_err(text)?;
        fs::rename(partial, copy).await.map_err(text)
    }
}

async fn read_request(stream: &mut UnixStream) -> io::Result<Request> {
    let invalid = || io::Error::new(ErrorKind::InvalidData, "not a git request");

    let mut digits = [0; LENGTH_DIGITS];
    stream.read_exact(&mut digits).await?;
    let length = std::str::from_utf8(&digits)
        .ok()
        .and_then(|digits| usize::from_str_radix(digits, 16).ok())
        .filter(|length| (LENGTH_DIGITS..=MAX_REQUEST_BYTES).contains(length))
        .ok_or_else(invalid)?;
    let mut line = vec![0; length - LENGTH_DIGITS];
    stream.read_exact(&mut line).await?;

    parse_request(&line).ok_or_else(invalid)
}

fn parse_request(line: &[u8]) -> Option<Request> {
    let mut fields = std::str::from_utf8(line).ok()?.split('\0');
    let (service, path) = fields.next()?.split_once(' ')?;
    let is_push = match service {
        "git-upload-pack" => false,
        "git-receive-pack" => true,
        _ => return None,
    };
    let host = fields.next()?.strip_prefix("host=")?;
    let path = path.trim_matches('/');
    let path = path.strip_suffix(".git").unwrap_or(path);

    Some(Request {
        name: format!("{host}/{path}"),
        is_push,
        is_version_2: fields.any(|field| field == "version=2"),
    })
}

async fn refuse(stream: &mut UnixStream, message: &str) -> io::Result<()> {
    let line = format!("ERR {message}\n");
    let packet = format!("{:04x}{line}", line.len() + LENGTH_DIGITS);

    stream.write_all(packet.as_bytes()).await
}

async fn transfer(
    stream: UnixStream,
    repository: &Path,
    url: &str,
    branches: &TurnBranches,
    request: &Request,
) -> io::Result<()> {
    let mut command = git();
    if request.is_push {
        command
            .arg("receive-pack")
            .env("DENREI_UPSTREAM", url)
            .env("DENREI_BRANCHES", &branches.0)
            .env("DENREI_REPOSITORY", &request.name);
    } else {
        command.args(["upload-pack", "--strict"]);
    }
    if request.is_version_2 {
        command.env("GIT_PROTOCOL", "version=2");
    }
    let mut child = command
        .arg("--")
        .arg(repository)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()?;
    let mut group = Group::of(&child);
    let (Some(mut stdin), Some(mut stdout)) = (child.stdin.take(), child.stdout.take()) else {
        return Err(io::Error::other("git did not open its pipes"));
    };
    let (mut read, mut write) = stream.into_split();

    let feed = async move {
        let _ = copy(&mut read, &mut stdin).await;
        drop(stdin);
        std::future::pending::<()>().await;
    };
    let sent = tokio::select! {
        sent = copy(&mut stdout, &mut write) => sent,
        () = feed => Ok(0),
    };
    if request.is_push && sent.is_err() {
        // The agent left, but GitHub may already have the branch, so the hook must finish and record it.
        copy(&mut stdout, &mut sink()).await?;
    } else {
        sent?;
        write.shutdown().await?;
    }
    child.wait().await?;
    group.0 = None;

    Ok(())
}

// It runs with the owner's environment, so the owner's git login applies.
fn git() -> Command {
    let mut command = Command::new("git");
    command
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .kill_on_drop(true);
    command
}

async fn run_git(command: &mut Command) -> Result<String, String> {
    let child = command
        .process_group(0)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("cannot run git: {error}"))?;
    let mut group = Group::of(&child);
    let output = timeout(GIT_TIMEOUT, child.wait_with_output())
        .await
        .map_err(|_| "git took too long".to_owned())?
        .map_err(|error| format!("cannot run git: {error}"))?;
    group.0 = None;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
    }

    let stderr = String::from_utf8_lossy(&output.stderr);
    Err(without_login(&stderr))
}

fn without_login(line: &str) -> String {
    let mut parts = line.split("//");
    let first = parts.next().unwrap_or_default().to_owned();

    parts.fold(first, |text, part| {
        let host_end = part.find('/').unwrap_or(part.len());
        let start = part[..host_end].rfind('@').map_or(0, |at| at + 1);
        text + "//" + &part[start..]
    })
}

async fn fetch(repository: &Path, url: &str) -> Result<(), String> {
    run_git(
        git()
            .arg("--git-dir")
            .arg(repository)
            .args(["fetch", "--quiet", "--prune", "--", url])
            .args(["+refs/heads/*:refs/heads/*", "+refs/tags/*:refs/tags/*"]),
    )
    .await?;

    Ok(())
}

async fn refresh_cache(cache: &Path, url: &str) -> Result<(), String> {
    if fs::try_exists(cache).await.map_err(text)? {
        match fetch_cache(cache, url).await {
            // A killed git leaves its lock files, and every later fetch would fail on them.
            Err(error) if error.contains(".lock':") => {
                warn!(cache = %cache.display(), "a lock file was left behind, so the repository is cloned again");
                fs::rename(cache, partial_path(cache)).await.map_err(text)?;
            }
            fetched => return fetched,
        }
    }

    let partial = clone_bare(url.as_ref(), cache, &[]).await?;
    fs::rename(partial, cache).await.map_err(text)
}

// A fetch never changes HEAD, and new sessions check out the branch that HEAD names.
async fn fetch_cache(cache: &Path, url: &str) -> Result<(), String> {
    fetch(cache, url).await?;

    let head = run_git(git().args(["ls-remote", "--symref", "--", url, "HEAD"])).await?;
    let branch = head
        .lines()
        .find_map(|line| line.strip_prefix("ref: ")?.strip_suffix("\tHEAD"));
    if let Some(branch) = branch.filter(|branch| branch.starts_with("refs/heads/")) {
        run_git(git().arg("--git-dir").arg(cache).args(["symbolic-ref", "HEAD", branch])).await?;
    }

    Ok(())
}

async fn clone_bare(source: &OsStr, target: &Path, config: &[&str]) -> Result<PathBuf, String> {
    let partial = partial_path(target);
    match fs::remove_dir_all(&partial).await {
        Err(error) if error.kind() != ErrorKind::NotFound => return Err(text(error)),
        _ => {}
    }

    let mut command = git();
    command.args(["clone", "--quiet", "--bare"]);
    for setting in config {
        command.args(["-c", setting]);
    }
    run_git(command.arg("--").arg(source).arg(&partial)).await?;

    Ok(partial)
}

async fn lock_file(path: PathBuf) -> io::Result<File> {
    let file = File::options().create(true).append(true).open(path)?;
    loop {
        match file.try_lock() {
            Ok(()) => return Ok(file),
            Err(TryLockError::WouldBlock) => sleep(LOCK_POLL).await,
            Err(TryLockError::Error(error)) => return Err(error),
        }
    }
}

fn partial_path(path: &Path) -> PathBuf {
    path.with_extension("partial")
}

async fn replace_file(path: &Path, content: &str) -> io::Result<()> {
    let partial = partial_path(path);
    fs::write(&partial, content).await?;
    fs::rename(partial, path).await
}

async fn write_executable(path: &Path, content: &str) -> io::Result<()> {
    fs::write(path, content).await?;
    fs::set_permissions(path, Permissions::from_mode(EXECUTABLE_MODE)).await
}

// An owner's own pushInsteadOf would win over insteadOf and send pushes past the runner.
fn rewrite(from: &str, to: &str) -> String {
    format!("[url \"{to}\"]\n\tinsteadOf = \"{from}\"\n\tpushInsteadOf = \"{from}\"\n")
}

fn single_quoted(value: &str) -> String {
    format!("'{}'", value.replace('\'', r"'\''"))
}

fn text(error: io::Error) -> String {
    error.to_string()
}

// Blocking on purpose: this is a process of its own, and a tokio stdin read would delay its exit.
pub fn connect(socket: &Path) -> io::Result<()> {
    let stream = BlockingStream::connect(socket)?;
    let sender = stream.try_clone()?;
    std::thread::spawn(move || {
        let _ = pump(io::stdin(), &sender);
        let _ = sender.shutdown(Shutdown::Write);
    });
    // `Stdout` waits for a newline before it writes, and the git protocol does not send one.
    let stdout = File::from(io::stdout().as_fd().try_clone_to_owned()?);

    pump(stream, stdout)
}

// Not `io::copy`: it splices the socket into the pipe, and Linux then blocks the pipe's reader.
fn pump(mut from: impl Read, mut to: impl Write) -> io::Result<()> {
    let mut buffer = [0; CONNECT_BUFFER_BYTES];
    loop {
        match from.read(&mut buffer)? {
            0 => return Ok(()),
            length => to.write_all(&buffer[..length])?,
        }
    }
}
