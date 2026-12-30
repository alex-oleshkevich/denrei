#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

use crate::common::Scratch;
use crate::connect::{
    HELLO_ANSWER, HOST_AGENT, HOST_AGENT_MODE, Home, HostSocket, LIMIT, NAME, NEXT_PROMPT_ID, POLL, PROMPT_ID,
    SESSION_ID, accept, answer_me, answer_of, assert_processes_stopped, first_text, host, request, stop_runner,
};

use std::net::TcpListener;
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::path::{Path, PathBuf};

use denrei_runner::git::{config_parameters, repository_name};
use futures_util::SinkExt;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UnixStream};
use tokio::process::{Child, Command};
use tokio::time::{sleep, timeout};
use tokio_tungstenite::tungstenite::Message;

const REPOSITORY: &str = "https://github.com/acme/api";
const NO_COMMIT: &str = "0000000000000000000000000000000000000000";
const EMPTY_PACK: &[u8] =
    b"PACK\0\0\0\x02\0\0\0\0\x02\x9d\x08\x82\x3b\xd8\xa8\xea\xb5\x10\xad\x6a\xc7\x5c\x82\x3c\xfd\x3e\xd3\x1e";
const PLAIN_SESSION: &str = "0192f0a0-1111-7000-8000-000000000002";
const CLONED_SESSION: &str = "0192f0a0-1111-7000-8000-000000000003";

// A runner with one live session on "acme/api" and "acme/apis". A git daemon stands in for GitHub.
struct Fixture {
    scratch: Scratch,
    socket: HostSocket,
    runner: Child,
    checkouts: Value,
    _daemon: Child,
    _home: Home,
}

impl Fixture {
    async fn start(label: &str, stale: &[&str], released: &[&str]) -> Self {
        let scratch = Scratch::new(label);
        let root = &scratch.root;
        let upstreams = root.join("upstream");
        let upstream = upstreams.join("acme/api.git");
        let seed = root.join("seed");
        run(
            root,
            &["init", "--quiet", "--bare", "--initial-branch=main", path(&upstream)],
        )
        .await;
        run(root, &["clone", "--quiet", path(&upstream), path(&seed)]).await;
        commit(&seed, "first").await;
        run(&seed, &["push", "--quiet", "origin", "HEAD:main", "HEAD:theirs"]).await;

        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let exec_path = run(root, &["--exec-path"]).await;
        let daemon = Command::new(Path::new(&exec_path).join("git-daemon"))
            .args([
                "--listen=127.0.0.1",
                "--reuseaddr",
                "--export-all",
                "--enable=receive-pack",
            ])
            .arg(format!("--port={port}"))
            .arg(format!("--base-path={}", upstreams.display()))
            .arg(&upstreams)
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        until(async || TcpStream::connect(("127.0.0.1", port)).await.is_ok()).await;

        let owner_config = root.join("owner.gitconfig");
        // The owner's own hooks path must not replace the hook that guards the branches.
        let rewrite = format!(
            "[core]\n\thooksPath = /dev/null\n[url \"git://127.0.0.1:{port}/\"]\n\tinsteadOf = https://github.com/\n"
        );
        std::fs::write(&owner_config, rewrite).unwrap();
        let agent = root.join("agent");
        // A turn lasts while its folder has a "hold" file.
        let held = HOST_AGENT.replacen(
            "quota='",
            "while [ -e hold ]; do /bin/sleep 0.05; done\n            quota='",
            1,
        );
        std::fs::write(&agent, held).unwrap();
        std::fs::set_permissions(&agent, std::fs::Permissions::from_mode(HOST_AGENT_MODE)).unwrap();
        let workspace = root.join("ws");
        for folder in stale {
            std::fs::DirBuilder::new()
                .mode(HOST_AGENT_MODE)
                .recursive(true)
                .create(workspace.join(folder))
                .unwrap();
        }

        let (listener, options, home) = host().await;
        let runner = Command::new(env!("CARGO_BIN_EXE_denrei-runner"))
            .args(["run", "--url", options.url.as_str(), "--name", NAME, "--workspace"])
            .arg(&workspace)
            .arg("--")
            .arg(&agent)
            .env("XDG_CONFIG_HOME", &home.root)
            .env("HOME", root)
            .env("GIT_CONFIG_GLOBAL", &owner_config)
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("DENREI_TEST_SENTINEL", "inherited")
            .kill_on_drop(true)
            .spawn()
            .unwrap();

        let (mut socket, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
        let hello: Value = serde_json::from_str(&first_text(&mut socket).await).unwrap();
        let mut answer: Value = serde_json::from_str(HELLO_ANSWER).unwrap();
        answer["result"]["released"] = json!(released);
        socket.send(Message::text(answer.to_string())).await.unwrap();
        let prompt = json!({
            "session_id": SESSION_ID, "prompt_id": PROMPT_ID, "text": "hi", "files": [],
            "repositories": [{ "url": REPOSITORY }, { "url": format!("{REPOSITORY}s") }],
        });
        socket
            .send(Message::text(request(10, "session/prompt", &prompt)))
            .await
            .unwrap();
        timeout(LIMIT, answer_me(&listener, "Builder")).await.unwrap();
        let config = workspace.join("git").join(SESSION_ID).join("run/config");
        until(async || config.exists()).await;

        Self {
            checkouts: hello["params"]["checkouts"].clone(),
            scratch,
            socket,
            runner,
            _daemon: daemon,
            _home: home,
        }
    }

    fn workspace(&self) -> PathBuf {
        self.scratch.root.join("ws")
    }

    // Git as the agent runs it: its only tie to the runner is GIT_CONFIG_PARAMETERS.
    async fn try_agent(&self, directory: &str, arguments: &[&str]) -> (bool, String) {
        let run_dir = self.workspace().join("git").join(SESSION_ID).join("run");
        let output = timeout(
            LIMIT,
            git(&self.scratch.root.join(directory), arguments)
                .env("GIT_CONFIG_PARAMETERS", config_parameters(&run_dir))
                .output(),
        )
        .await
        .unwrap()
        .unwrap();

        (
            output.status.success(),
            String::from_utf8_lossy(&output.stderr).into_owned(),
        )
    }

    async fn agent(&self, directory: &str, arguments: &[&str]) {
        let (is_success, stderr) = self.try_agent(directory, arguments).await;
        assert!(is_success, "git {arguments:?}: {stderr}");
    }

    async fn clone_with_a_pushed_branch(&self) -> PathBuf {
        self.agent("", &["clone", "--quiet", REPOSITORY, "work"]).await;
        let work = self.scratch.root.join("work");
        run(&work, &["switch", "--quiet", "-c", "good"]).await;
        commit(&work, "agent").await;
        self.agent("work", &["push", "--quiet", "origin", "good"]).await;

        work
    }

    // A push without git, so that ref names and commit ids are whatever an attacker sends.
    async fn raw_push(&self, old: &str, new: &str, reference: &str) -> String {
        finish_push(self.open_push().await, old, new, reference).await
    }

    // Git's side of a push up to the refs that receive-pack lists.
    async fn open_push(&self) -> UnixStream {
        let socket = self.workspace().join("git").join(SESSION_ID).join("run/sock");
        let mut stream = UnixStream::connect(socket).await.unwrap();
        let request = packet("git-receive-pack /acme/api\0host=github.com\0");
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut refs = Vec::new();
        while !refs.ends_with(b"0000") {
            assert_ne!(timeout(LIMIT, stream.read_buf(&mut refs)).await.unwrap().unwrap(), 0);
        }

        stream
    }

    async fn until_state(&mut self, state: &str) {
        while timeout(LIMIT, answer_of(&mut self.socket)).await.unwrap()["params"]["state"] != state {}
    }

    async fn upstream(&self, arguments: &[&str]) -> String {
        run(&self.scratch.root.join("upstream/acme/api.git"), arguments).await
    }
}

async fn finish_push(mut stream: UnixStream, old: &str, new: &str, reference: &str) -> String {
    let update = packet(&format!("{old} {new} {reference}\0report-status"));
    stream.write_all(format!("{update}0000").as_bytes()).await.unwrap();
    stream.write_all(EMPTY_PACK).await.unwrap();
    stream.shutdown().await.unwrap();

    let mut answer = Vec::new();
    timeout(LIMIT, stream.read_to_end(&mut answer)).await.unwrap().unwrap();
    String::from_utf8_lossy(&answer).into_owned()
}

fn packet(line: &str) -> String {
    format!("{:04x}{line}", line.len() + 4)
}

fn path(path: &Path) -> &str {
    path.to_str().unwrap()
}

fn git(directory: &Path, arguments: &[&str]) -> Command {
    let mut command = Command::new("git");
    command
        .current_dir(directory)
        .args(arguments)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_AUTHOR_NAME", "Test")
        .env("GIT_AUTHOR_EMAIL", "test@example.com")
        .env("GIT_COMMITTER_NAME", "Test")
        .env("GIT_COMMITTER_EMAIL", "test@example.com")
        .kill_on_drop(true);

    command
}

async fn run(directory: &Path, arguments: &[&str]) -> String {
    let output = timeout(LIMIT, git(directory, arguments).output())
        .await
        .unwrap()
        .unwrap();
    assert!(
        output.status.success(),
        "git {arguments:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );

    String::from_utf8_lossy(&output.stdout).trim().to_owned()
}

async fn commit(directory: &Path, message: &str) {
    run(directory, &["commit", "--quiet", "--allow-empty", "-m", message]).await;
}

async fn until(mut is_done: impl AsyncFnMut() -> bool) {
    timeout(LIMIT, async {
        while !is_done().await {
            sleep(POLL).await;
        }
    })
    .await
    .unwrap();
}

// The agent works with plain git and the runner forwards its pushes.
// GIVEN a session whose project has https://github.com/acme/api
// WHEN the agent clones it, pushes a new branch, amends and force-pushes
// THEN upstream has the amended commit on that branch
#[tokio::test]
async fn a_new_branch_is_pushed_and_force_pushed_upstream() {
    let fixture = Fixture::start("git-push", &[], &[]).await;
    let work = fixture.clone_with_a_pushed_branch().await;

    run(
        &work,
        &["commit", "--quiet", "--amend", "--allow-empty", "-m", "amended"],
    )
    .await;
    fixture
        .agent("work", &["push", "--quiet", "--force", "origin", "good"])
        .await;

    assert_eq!(
        fixture.upstream(&["rev-parse", "good"]).await,
        run(&work, &["rev-parse", "HEAD"]).await
    );
    stop_runner_of(fixture).await;
}

// A session changes only the branches it created.
// GIVEN upstream branches "main" and "theirs", and the session's own branch "good"
// AND an owner git config with its own core.hooksPath
// WHEN the agent pushes to main, to theirs, a tag, a delete, or multiple branches
// THEN every push fails
// AND upstream is unchanged
#[tokio::test]
async fn pushes_outside_the_own_branches_are_refused() {
    let fixture = Fixture::start("git-refused", &[], &[]).await;
    let work = fixture.clone_with_a_pushed_branch().await;
    let before = fixture.upstream(&["for-each-ref"]).await;
    commit(&work, "more").await;
    run(&work, &["branch", "--force", "main", "HEAD"]).await;
    run(&work, &["tag", "v1"]).await;

    for refs in [
        &["main"][..],
        &["HEAD:theirs"],
        &["v1"],
        &[":theirs"],
        &[":good"],
        &["good", "main"],
        &["--atomic", "good", "HEAD:other"],
    ] {
        let arguments = [&["push", "origin"], refs].concat();
        let (is_success, stderr) = fixture.try_agent("work", &arguments).await;

        assert!(!is_success && stderr.contains("denrei: "), "{refs:?}: {stderr}");
    }
    assert_eq!(fixture.upstream(&["for-each-ref"]).await, before);
    stop_runner_of(fixture).await;
}

// A crafted push cannot take over a branch either.
// GIVEN upstream branch "main" and the session's own commit
// WHEN a client pushes main or theirs unchanged to claim it and then pushes the commit to main
// AND hides a push to main behind a newline or a colon in a ref name
// THEN upstream is unchanged
#[tokio::test]
async fn crafted_pushes_do_not_reach_main() {
    let fixture = Fixture::start("git-crafted", &[], &[]).await;
    let work = fixture.clone_with_a_pushed_branch().await;
    let before = fixture.upstream(&["for-each-ref"]).await;
    let main = run(&work, &["rev-parse", "origin/main"]).await;
    let own = run(&work, &["rev-parse", "good"]).await;

    for (old, new, reference) in [
        (NO_COMMIT, main.as_str(), "refs/heads/main".to_owned()),
        (NO_COMMIT, &main, "refs/heads/theirs".to_owned()),
        (&main, &own, "refs/heads/main".to_owned()),
        (
            NO_COMMIT,
            &own,
            format!("refs/heads/x\n{NO_COMMIT} +{own} refs/heads/main"),
        ),
        (NO_COMMIT, &own, "refs/heads/x:refs/heads/main".to_owned()),
    ] {
        let answer = fixture.raw_push(old, new, &reference).await;

        assert!(answer.contains("pre-receive hook declined"), "{reference}: {answer}");
        assert_eq!(fixture.upstream(&["for-each-ref"]).await, before, "{reference}");
    }
    stop_runner_of(fixture).await;
}

// A person's commit on the agent's branch is not overwritten.
// GIVEN a person pushed a commit to the agent's branch "good"
// WHEN the agent force-pushes, before and after it fetches only main, and after it crafts pushes from the person's
// commit, one of them without a change
// THEN all pushes fail
// AND after pull --rebase a push keeps both commits
#[tokio::test]
async fn a_force_push_over_an_unseen_commit_is_refused() {
    let fixture = Fixture::start("git-lease", &[], &[]).await;
    let work = fixture.clone_with_a_pushed_branch().await;
    let seed = fixture.scratch.root.join("seed");
    run(&seed, &["fetch", "--quiet", "origin"]).await;
    run(&seed, &["switch", "--quiet", "good"]).await;
    commit(&seed, "person").await;
    run(&seed, &["push", "--quiet", "origin", "good"]).await;
    commit(&work, "next").await;

    let force = ["push", "--force", "origin", "good"];
    let (is_forced, _) = fixture.try_agent("work", &force).await;
    fixture.agent("work", &["fetch", "--quiet", "origin", "main"]).await;
    let (is_forced_after_a_fetch, _) = fixture.try_agent("work", &force).await;
    let person = run(&seed, &["rev-parse", "good"]).await;
    let agent = run(&work, &["rev-parse", "good~1"]).await;
    fixture.raw_push(&person, &agent, "refs/heads/good").await;
    fixture.raw_push(&person, &person, "refs/heads/good").await;
    let (is_forced_after_a_claim, _) = fixture.try_agent("work", &force).await;
    fixture
        .agent("work", &["pull", "--quiet", "--rebase", "origin", "good"])
        .await;
    fixture.agent("work", &["push", "--quiet", "origin", "good"]).await;

    assert!(!is_forced && !is_forced_after_a_fetch && !is_forced_after_a_claim);
    assert_eq!(
        fixture.upstream(&["log", "--format=%s", "good"]).await,
        "next\nperson\nagent\nfirst"
    );
    stop_runner_of(fixture).await;
}

// GIVEN a session whose project has only acme/api and acme/apis
// WHEN the agent asks the runner for github.com/acme/other
// THEN git fails and names that repository
// AND git sends acme/apis to the runner and leaves the URL of acme/api-docs alone
// AND still sends acme/api to the runner, which refuses it, after the next prompt lists only acme/new
#[tokio::test]
async fn a_repository_outside_the_project_is_refused_by_name() {
    let mut fixture = Fixture::start("git-outside", &[], &[]).await;

    let (is_success, stderr) = fixture
        .try_agent("", &["clone", "git://github.com/acme/other", "other"])
        .await;

    assert!(!is_success);
    assert!(
        stderr.contains("denrei: github.com/acme/other is not a repository of this project"),
        "{stderr}"
    );
    run(
        &fixture.scratch.root.join("seed"),
        &["remote", "add", "github", REPOSITORY],
    )
    .await;
    let run_dir = fixture.workspace().join("git").join(SESSION_ID).join("run");
    for (url, target) in [
        ("https://github.com/acme/api-docs", "https://github.com/acme/api-docs"),
        ("https://github.com/acme/apis", "git://github.com/acme/apis"),
    ] {
        let output = git(&fixture.scratch.root, &["ls-remote", "--get-url", url])
            .env("GIT_CONFIG_PARAMETERS", config_parameters(&run_dir))
            .output()
            .await
            .unwrap();
        assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), target);
    }

    let prompt = json!({
        "session_id": SESSION_ID, "prompt_id": NEXT_PROMPT_ID, "text": "hi", "files": [],
        "repositories": [{ "url": "https://github.com/acme/new" }],
    });
    fixture
        .socket
        .send(Message::text(request(11, "session/prompt", &prompt)))
        .await
        .unwrap();
    until(async || {
        std::fs::read_to_string(run_dir.join("config"))
            .unwrap()
            .contains("acme/new")
    })
    .await;

    let push_url = git(
        &fixture.scratch.root.join("seed"),
        &["remote", "get-url", "--push", "github"],
    )
    .env("GIT_CONFIG_PARAMETERS", config_parameters(&run_dir))
    .output()
    .await
    .unwrap();
    assert_eq!(
        String::from_utf8_lossy(&push_url.stdout).trim(),
        "git://github.com/acme/api"
    );
    let (_, stderr) = fixture.try_agent("", &["ls-remote", "git://github.com/acme/api"]).await;
    assert!(
        stderr.contains("denrei: github.com/acme/api is not a repository of this project"),
        "{stderr}"
    );
    stop_runner_of(fixture).await;
}

// A woken agent can add commits to a pull request's branch, only while that turn runs.
// GIVEN upstream branches "theirs" and "other" that the session did not create
// WHEN a prompt allows "theirs" and the agent pushes a commit, a force push and a commit to "other"
// THEN only the first push reaches upstream
// AND a push to "theirs" opened during the turn and sent after it is refused
#[tokio::test]
async fn an_allowed_branch_takes_new_commits_during_its_turn_only() {
    let mut fixture = Fixture::start("git-allowed", &[], &[]).await;
    fixture.until_state("idle").await;
    let seed = fixture.scratch.root.join("seed");
    run(&seed, &["push", "--quiet", "origin", "HEAD:other"]).await;
    let hold = fixture.workspace().join("sessions").join(SESSION_ID).join("hold");
    std::fs::write(&hold, "").unwrap();
    let prompt = json!({
        "session_id": SESSION_ID, "prompt_id": NEXT_PROMPT_ID, "text": "hi", "files": [],
        "repositories": [{ "url": REPOSITORY, "branches": ["theirs"] }],
    });
    fixture
        .socket
        .send(Message::text(request(11, "session/prompt", &prompt)))
        .await
        .unwrap();
    fixture.until_state("running").await;
    fixture.agent("", &["clone", "--quiet", REPOSITORY, "work"]).await;
    let work = fixture.scratch.root.join("work");
    run(&work, &["switch", "--quiet", "theirs"]).await;
    commit(&work, "fix").await;

    fixture.agent("work", &["push", "--quiet", "origin", "theirs"]).await;
    run(
        &work,
        &["commit", "--quiet", "--amend", "--allow-empty", "-m", "forced"],
    )
    .await;
    let (is_forced, forced) = fixture
        .try_agent("work", &["push", "--force", "origin", "theirs"])
        .await;
    let (is_elsewhere, elsewhere) = fixture.try_agent("work", &["push", "origin", "HEAD:other"]).await;
    run(&work, &["reset", "--quiet", "--hard", "origin/theirs"]).await;
    commit(&work, "late").await;
    fixture
        .agent("work", &["push", "--quiet", "origin", "HEAD:staging"])
        .await;
    let allowed_tip = run(&work, &["rev-parse", "origin/theirs"]).await;
    let late_commit = run(&work, &["rev-parse", "HEAD"]).await;
    let before = fixture.upstream(&["for-each-ref"]).await;
    let opened = fixture.open_push().await;
    std::fs::remove_file(&hold).unwrap();
    fixture.until_state("idle").await;
    let late = finish_push(opened, &allowed_tip, &late_commit, "refs/heads/theirs").await;

    assert!(!is_forced && forced.contains("denrei: "), "{forced}");
    assert!(!is_elsewhere && elsewhere.contains("denrei: "), "{elsewhere}");
    assert!(late.contains("pre-receive hook declined"), "{late}");
    assert_eq!(fixture.upstream(&["for-each-ref"]).await, before);
    assert_eq!(fixture.upstream(&["log", "--format=%s", "theirs"]).await, "fix\nfirst");
    stop_runner_of(fixture).await;
}

// The repository URL comes from the server and becomes a folder and a git argument.
// GIVEN repository URLs
// WHEN the runner reads them
// THEN only a plain https URL with a safe host and path is taken
#[test]
fn only_plain_https_repository_urls_are_accepted() {
    for url in [
        "file:///etc/x",
        "ext::sh -c x",
        "https://u:t@github.com/a/b",
        "http://github.com/a/b",
        "https://github.com/a/../b",
        "https://github.com/-a/b",
        "https://github.com/a",
    ] {
        assert_eq!(repository_name(url), None, "{url}");
    }
    assert_eq!(
        repository_name("https://github.com/acme/api.git").as_deref(),
        Some("github.com/acme/api")
    );
}

// A released session leaves no checkout behind.
// GIVEN an old session with a clone, an old session that never cloned, and a live session with a clone
// WHEN the host releases both old ones in the hello answer and the live one by session/release
// THEN the hello listed both old sessions
// AND the folders of both sessions with a clone are gone, after the live session's processes ended
// AND the session that never cloned keeps its own folder and loses its git folder
// AND the repository cache stays
#[tokio::test]
async fn a_released_session_loses_its_checkouts_and_nothing_else() {
    let cloned = format!("sessions/{CLONED_SESSION}");
    let checkout = format!("{cloned}/work/.git/refs/remotes");
    let copies = format!("git/{CLONED_SESSION}/copies");
    let plain = format!("sessions/{PLAIN_SESSION}");
    let plain_git = format!("git/{PLAIN_SESSION}");
    let listed = format!("{plain_git}/copies");
    let mut fixture = Fixture::start(
        "git-release",
        &[&checkout, &copies, &plain, &listed],
        &[CLONED_SESSION, PLAIN_SESSION],
    )
    .await;
    let work = format!("ws/sessions/{SESSION_ID}/work");
    fixture.agent("", &["clone", "--quiet", REPOSITORY, &work]).await;
    loop {
        let frame = timeout(LIMIT, answer_of(&mut fixture.socket)).await.unwrap();
        if frame["params"]["state"] == "idle" {
            break;
        }
    }
    let workspace = fixture.workspace();
    let session = workspace.join("sessions").join(SESSION_ID);
    let session_git = workspace.join("git").join(SESSION_ID);
    let pids = std::fs::read_to_string(session.join("agent.pids")).unwrap();

    let release = json!({ "jsonrpc": "2.0", "method": "session/release", "params": { "session_id": SESSION_ID } });
    fixture.socket.send(Message::text(release.to_string())).await.unwrap();
    until(async || !session_git.exists()).await;

    assert_processes_stopped(&pids).await;
    let mut checkouts: Vec<&str> = fixture
        .checkouts
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .collect();
    checkouts.sort_unstable();
    assert_eq!(checkouts, [PLAIN_SESSION, CLONED_SESSION]);
    assert!(!session.exists());
    assert!(!workspace.join(cloned).exists());
    assert!(workspace.join(plain).is_dir());
    assert!(!workspace.join(plain_git).exists());
    assert!(workspace.join("repositories/github.com/acme/api.git/HEAD").is_file());
    stop_runner_of(fixture).await;
}

async fn stop_runner_of(mut fixture: Fixture) {
    stop_runner(&mut fixture.socket, fixture.runner).await;
}
