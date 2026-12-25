mod host;

use std::ffi::OsString;
use std::fs::Metadata;
use std::future::{Future, pending};
use std::io;
use std::os::unix::fs::MetadataExt;
use std::os::unix::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use tokio::fs::{self, DirBuilder};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command};
use tokio::time::{sleep, timeout};
use tracing::{info, warn};

pub use host::Host;

use crate::git;
use crate::options::{DockerRuntime, RunOptions, SandboxMode};

const PIDS_LIMIT: u32 = 1024;
const STOP_SECONDS: u32 = 10;
const REMOVE_WAIT: Duration = Duration::from_secs(10);
const REMOVE_POLL: Duration = Duration::from_millis(100);
const MAX_STDERR_BYTES: u64 = 64 * 1024;
const DATA_DIR_MODE: u32 = 0o700;
const OTHER_ACCESS: u32 = 0o077;
const OTHER_WRITE: u32 = 0o022;
const SANDBOX_ENV_NAMES: [&str; 7] = [
    "HOME",
    "PATH",
    "GIT_AUTHOR_NAME",
    "GIT_AUTHOR_EMAIL",
    "GIT_COMMITTER_NAME",
    "GIT_COMMITTER_EMAIL",
    "GIT_CONFIG_PARAMETERS",
];

const UUID_LENGTH: usize = 36;
const UUID_HYPHENS: [usize; 4] = [8, 13, 18, 23];

pub enum Backend {
    Docker(Docker),
    Host(Host),
}

pub struct Docker {
    pub image: String,
    pub args: Vec<OsString>,
    pub env: Vec<String>,
    pub cpus: String,
    pub memory: String,
    pub runtime: Option<DockerRuntime>,
    pub device: Option<String>,
}

impl Backend {
    pub fn from_options(options: &RunOptions) -> Result<Self, String> {
        match options.sandbox {
            SandboxMode::Docker => Ok(Self::Docker(Docker {
                image: options.docker_image()?.to_owned(),
                args: options.agent_command[1..].to_vec(),
                env: options.env.clone(),
                cpus: options.cpus.clone(),
                memory: options.memory.clone(),
                runtime: options.runtime,
                device: options.device.clone(),
            })),
            SandboxMode::Host => {
                options.check_sandbox()?;
                Host::new(options.agent_command.clone())
                    .map(Self::Host)
                    .map_err(|error| error.to_string())
            }
        }
    }

    pub async fn until_shutdown<T>(&self, work: impl Future<Output = T>) -> Option<T> {
        match self {
            Self::Host(host) => tokio::select! {
                biased;
                () = host.shutting_down() => None,
                output = work => Some(output),
            },
            Self::Docker(_) => Some(work.await),
        }
    }

    pub async fn wait_for_exit(&self, child: &Child) {
        if let Self::Host(_) = self {
            match Host::wait_for_exit(child).await {
                Ok(()) => return,
                Err(error) => warn!(%error, "cannot monitor agent exit, waiting for ACP to close"),
            }
        }
        pending().await
    }
}

pub struct SandboxSpec {
    pub backend: Arc<Backend>,
    pub runner: String,
    pub session_id: String,
    pub work_dir: PathBuf,
    pub uid: u32,
    pub gid: u32,
    pub agent_name: String,
    pub agent_email: String,
    pub git_run_dir: Option<PathBuf>,
}

impl SandboxSpec {
    pub fn cwd(&self) -> &Path {
        match self.backend.as_ref() {
            Backend::Docker(_) => Path::new("/work"),
            Backend::Host(_) => &self.work_dir,
        }
    }

    fn git_identity(&self) -> [(&'static str, &str); 4] {
        [
            ("GIT_AUTHOR_NAME", &self.agent_name),
            ("GIT_AUTHOR_EMAIL", &self.agent_email),
            ("GIT_COMMITTER_NAME", &self.agent_name),
            ("GIT_COMMITTER_EMAIL", &self.agent_email),
        ]
    }

    pub async fn finish(&self, child: &mut Child, abandoned: bool) -> io::Result<()> {
        if let Backend::Host(host) = self.backend.as_ref() {
            return host.finish(child, abandoned).await;
        }

        let name = container_name(&self.runner, &self.session_id);
        if abandoned {
            let _ = child.kill().await;
            return remove(&name).await;
        }

        let _ = stop(&name).await;
        let _ = child.kill().await;
        Ok(())
    }
}

pub struct Sandbox {
    pub child: Child,
    pub stdin: ChildStdin,
    pub stdout: ChildStdout,
}

pub fn slug(runner_name: &str) -> String {
    runner_name
        .to_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '_' | '.' | '-') {
                c
            } else {
                '-'
            }
        })
        .collect()
}

pub fn container_name(runner: &str, session_id: &str) -> String {
    format!("denrei-{runner}-{session_id}")
}

pub fn home_volume(runner: &str, session_id: &str) -> String {
    format!("{}-home", container_name(runner, session_id))
}

pub fn run_args(spec: &SandboxSpec, docker: &Docker) -> Vec<OsString> {
    let flags = [
        ("--name", container_name(&spec.runner, &spec.session_id)),
        ("--label", format!("denrei.runner={}", spec.runner)),
        ("--label", format!("denrei.session={}", spec.session_id)),
        ("--cpus", docker.cpus.clone()),
        ("--memory", docker.memory.clone()),
        ("--pids-limit", PIDS_LIMIT.to_string()),
        ("-v", format!("{}:/work", spec.work_dir.display())),
        (
            "-v",
            format!("{}:/home/agent", home_volume(&spec.runner, &spec.session_id)),
        ),
        ("-e", "HOME=/home/agent".to_owned()),
        ("-w", spec.cwd().display().to_string()),
    ];
    let isolation = match docker.runtime {
        // Sysbox runs root in the container as an unprivileged user of the host
        Some(DockerRuntime::SysboxRunc) => vec![("--runtime", "sysbox-runc".to_owned())],
        None => vec![
            ("--user", format!("{}:{}", spec.uid, spec.gid)),
            ("--cap-drop", "ALL".to_owned()),
            ("--security-opt", "no-new-privileges".to_owned()),
        ],
    };
    let device = docker.device.iter().map(|path| ("--device", path.clone()));
    let environment = spec
        .git_identity()
        .into_iter()
        .map(|(key, value)| format!("{key}={value}"))
        .chain(docker.env.iter().cloned());
    let git = spec.git_run_dir.iter().flat_map(|run_dir| {
        let mounted = git::DOCKER_RUN_DIR;
        [
            ("-v", format!("{}:{mounted}:ro", run_dir.display())),
            (
                "-e",
                format!("GIT_CONFIG_PARAMETERS={}", git::config_parameters(Path::new(mounted))),
            ),
        ]
    });

    ["run", "-i", "--init", "--rm"]
        .into_iter()
        .map(String::from)
        .chain(
            flags
                .into_iter()
                .chain(git)
                .chain(isolation)
                .chain(device)
                .flat_map(|(flag, value)| [flag.to_owned(), value]),
        )
        .chain(environment.flat_map(|value| ["-e".to_owned(), value]))
        .chain([docker.image.clone()])
        .map(OsString::from)
        .chain(docker.args.iter().cloned())
        .collect()
}

pub fn start(spec: &SandboxSpec) -> io::Result<Sandbox> {
    check_session_id(&spec.session_id)?;
    check_mount_path(&spec.work_dir)?;
    let mut command = match spec.backend.as_ref() {
        Backend::Docker(docker) => {
            let mut command = Command::new("docker");
            command.args(run_args(spec, docker));
            command
        }
        Backend::Host(host) => host.command(spec),
    };
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()?;

    let (Some(stdin), Some(stdout), Some(stderr)) = (child.stdin.take(), child.stdout.take(), child.stderr.take())
    else {
        return Err(io::Error::other("the agent process did not open its pipes"));
    };
    tokio::spawn(log_stderr(spec.session_id.clone(), stderr));

    Ok(Sandbox { child, stdin, stdout })
}

pub async fn stop(name: &str) -> io::Result<()> {
    docker(&["stop", "-t", &STOP_SECONDS.to_string(), name])
        .await
        .map(drop)
        .map_err(io::Error::other)
}

pub async fn remove(name: &str) -> io::Result<()> {
    let filter = format!("name=^{name}$");

    timeout(REMOVE_WAIT, async {
        loop {
            // `--rm` can win the race, so `rm -f` fails while the container is still going away
            let _ = docker(&["rm", "-f", name]).await;
            if docker(&["ps", "-aq", "--filter", &filter])
                .await
                .map_err(io::Error::other)?
                .trim()
                .is_empty()
            {
                return Ok(());
            }
            sleep(REMOVE_POLL).await;
        }
    })
    .await
    .map_err(|_| io::Error::other("the container was not removed in time"))?
}

pub async fn sweep(runner: &str) -> Result<(), String> {
    let label = format!("label=denrei.runner={runner}");
    let left = docker(&["ps", "-aq", "--filter", &label])
        .await
        .map_err(|error| format!("cannot remove old containers: {error}"))?;

    let mut arguments = vec!["rm", "-f"];
    arguments.extend(left.split_whitespace());
    if arguments.len() == 2 {
        return Ok(());
    }

    docker(&arguments).await.map(drop).or_else(|error| {
        // `--rm` removes exited containers concurrently, so `rm -f` can lose that race
        if error.contains("is already in progress") {
            return Ok(());
        }
        Err(format!("cannot remove old containers: {error}"))
    })
}

pub async fn prepare_session(workspace: &Path, session_id: &str) -> io::Result<(PathBuf, Metadata)> {
    check_session_id(session_id)?;
    check_mount_path(workspace)?;
    let owner = check_managed_dir(workspace, OTHER_WRITE, None).await?;
    let sessions = workspace.join("sessions");
    prepare_sessions(&sessions, owner.uid()).await?;

    let work_dir = sessions.join(session_id);
    create_private_dir(&work_dir, false).await?;
    let owner = check_managed_dir(&work_dir, OTHER_WRITE, Some(owner.uid())).await?;

    Ok((work_dir, owner))
}

pub async fn prepare_host(options: &mut RunOptions, runner_name: &str) -> Result<(), String> {
    if options.sandbox == SandboxMode::Docker {
        check_env(&options.env)?;
    }

    options.workspace = prepare_workspace(&options.workspace)
        .await
        .map_err(|error| format!("cannot prepare --workspace {}: {error}", options.workspace.display()))?;

    if options.sandbox == SandboxMode::Docker {
        let image = options.docker_image()?;
        let runtimes = docker(&["info", "--format", "{{json .Runtimes}}"])
            .await
            .map_err(|error| format!("Docker is not running: {error}"))?;
        if options.runtime.is_some() && !runtimes.contains("sysbox-runc") {
            return Err("Docker has no runtime sysbox-runc; install Sysbox on this host".into());
        }
        if let Some(device) = &options.device
            && !path_exists(Path::new(device)).await.unwrap_or(false)
        {
            return Err(format!("--device {device} does not exist on this host"));
        }
        ensure_image(image).await?;
        sweep(&slug(runner_name)).await?;
    }

    Ok(())
}

pub fn check_session_id(session_id: &str) -> io::Result<()> {
    let is_uuid = session_id.len() == UUID_LENGTH
        && session_id.bytes().enumerate().all(|(index, byte)| {
            if UUID_HYPHENS.contains(&index) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        });
    if is_uuid {
        return Ok(());
    }

    Err(io::Error::new(io::ErrorKind::InvalidInput, "session id is not a UUID"))
}

fn check_env(names: &[String]) -> Result<(), String> {
    for name in names {
        if !is_variable_name(name) {
            return Err("--env takes a variable name; the value comes from the runner's environment".into());
        }
        if SANDBOX_ENV_NAMES.contains(&name.as_str()) {
            return Err(format!("{name} is set by the sandbox; pass another name with --env"));
        }
        if std::env::var_os(name).is_none() {
            return Err(format!("{name} is not set"));
        }
    }

    Ok(())
}

fn is_variable_name(name: &str) -> bool {
    let mut bytes = name.bytes();

    bytes
        .next()
        .is_some_and(|first| first.is_ascii_alphabetic() || first == b'_')
        && bytes.all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
}

async fn prepare_workspace(workspace: &Path) -> io::Result<PathBuf> {
    if workspace.to_str().is_none_or(|path| path.contains(':')) {
        return Err(io::Error::other("workspace paths must be UTF-8 paths without ':'"));
    }

    let mut existing = workspace;
    while !existing.as_os_str().is_empty() && !path_exists(existing).await? {
        if existing.ends_with("..") {
            return Err(io::Error::other(
                "use a --workspace path without '..' after a missing directory",
            ));
        }
        if existing.ends_with(".git") {
            return Err(io::Error::other(
                "this path would create a Git checkout marker. Use a separate directory for --workspace",
            ));
        }
        existing = existing.parent().unwrap_or(Path::new(""));
    }

    if existing != workspace {
        if existing.as_os_str().is_empty() {
            existing = Path::new(".");
        }
        let parent = fs::canonicalize(existing).await?;
        check_mount_path(&parent)?;
        check_outside_checkout(&parent).await?;
        create_private_dir(workspace, true).await?;
    }

    let workspace = fs::canonicalize(workspace).await?;
    check_mount_path(&workspace)?;
    SocketAddr::from_pathname(git::socket_path(&workspace, &"0".repeat(UUID_LENGTH))).map_err(|_| {
        io::Error::other("this path is too long. Use a shorter one for --workspace, such as ~/denrei-work")
    })?;
    if let Err(error) = check_outside_checkout(&workspace).await {
        if error.kind() == io::ErrorKind::PermissionDenied {
            check_managed_dir(&workspace, OTHER_WRITE, None).await?;
        }
        return Err(error);
    }
    let owner = check_managed_dir(&workspace, OTHER_WRITE, None).await?;
    prepare_sessions(&workspace.join("sessions"), owner.uid()).await?;

    Ok(workspace)
}

async fn check_outside_checkout(path: &Path) -> io::Result<()> {
    for ancestor in path.ancestors() {
        if path_exists(&ancestor.join(".git")).await? {
            return Err(io::Error::other(
                "this path is inside a Git checkout. Use a separate directory for --workspace, such as ~/denrei-work",
            ));
        }
    }
    Ok(())
}

fn check_mount_path(path: &Path) -> io::Result<()> {
    if !path.is_absolute() || path.to_str().is_none_or(|path| path.contains(':')) {
        return Err(io::Error::other(
            "workspace and session paths must be absolute UTF-8 paths without ':'",
        ));
    }
    Ok(())
}

pub(crate) async fn create_private_dir(path: &Path, recursive: bool) -> io::Result<()> {
    match DirBuilder::new()
        .mode(DATA_DIR_MODE)
        .recursive(recursive)
        .create(path)
        .await
    {
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => Ok(()),
        result => result,
    }
}

async fn prepare_sessions(sessions: &Path, uid: u32) -> io::Result<()> {
    create_private_dir(sessions, false).await?;
    check_managed_dir(sessions, OTHER_ACCESS, Some(uid)).await.map(drop)
}

async fn check_managed_dir(path: &Path, forbidden_mode: u32, uid: Option<u32>) -> io::Result<Metadata> {
    let metadata = fs::symlink_metadata(path).await?;
    if !metadata.is_dir() {
        return Err(io::Error::other(format!(
            "{} must be a directory without a symlink",
            path.display()
        )));
    }
    if uid.is_none() && metadata.uid() == 0 {
        return Err(io::Error::other("the workspace must be owned by a normal user"));
    }
    if uid.is_some_and(|uid| metadata.uid() != uid) {
        return Err(io::Error::other(format!(
            "{} must have the same owner as --workspace",
            path.display()
        )));
    }
    if metadata.mode() & (DATA_DIR_MODE | forbidden_mode) != DATA_DIR_MODE {
        return Err(io::Error::other(format!(
            "{} has unsafe or insufficient permissions. If you own this directory, run chmod 700 on it, or choose another --workspace",
            path.display()
        )));
    }
    Ok(metadata)
}

async fn path_exists(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path).await {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

async fn ensure_image(image: &str) -> Result<(), String> {
    if docker(&["image", "inspect", image]).await.is_ok() {
        return Ok(());
    }

    info!(image, "pulling the agent image");
    docker(&["pull", image])
        .await
        .map(drop)
        .map_err(|error| format!("cannot use image {image}: {error}"))
}

async fn docker(arguments: &[&str]) -> Result<String, String> {
    let output = Command::new("docker")
        .args(arguments)
        .output()
        .await
        .map_err(|error| format!("cannot run docker: {error}"))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(first_line(&output.stderr))
    }
}

fn first_line(stderr: &[u8]) -> String {
    String::from_utf8_lossy(stderr)
        .lines()
        .next()
        .unwrap_or("no error output")
        .trim()
        .to_owned()
}

async fn log_stderr(session_id: String, stderr: ChildStderr) {
    let mut logged = BufReader::new(stderr.take(MAX_STDERR_BYTES));
    let mut line = Vec::new();

    loop {
        line.clear();
        match logged.read_until(b'\n', &mut line).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let text = String::from_utf8_lossy(&line);
                info!(%session_id, line = ?text.trim_end(), "agent stderr");
            }
        }
    }

    let _ = tokio::io::copy(&mut logged.into_inner().into_inner(), &mut tokio::io::sink()).await;
}
