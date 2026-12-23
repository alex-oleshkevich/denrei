#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

use crate::common;

use std::ffi::OsString;
use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use common::{DOCKER_OK, Scratch, fake_docker};
use denrei_runner::sandbox::{
    Backend, Docker, Host, Sandbox, SandboxSpec, container_name, home_volume, prepare_session, remove, run_args, slug,
    start, stop, sweep,
};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::time::{sleep, timeout};

#[tokio::test]
async fn host_cleanup_is_scoped_to_one_group() {
    let scratch = Scratch::new("host-process-groups");
    let backend = Arc::new(Backend::Host(
        Host::new(
            [
                "/bin/sh",
                "-c",
                r#"if [ "${PWD##*/}" = "$1" ]; then /bin/sleep 600 >/dev/null & printf '%s\n' "$!"; else exec /bin/sleep 600; fi"#,
                "agent",
                SESSION,
            ]
            .into_iter()
            .map(Into::into)
            .collect(),
        )
        .unwrap(),
    ));
    let spec = |session_id: &str, work_dir, uid, gid| SandboxSpec {
        backend: Arc::clone(&backend),
        runner: "laptop".to_owned(),
        session_id: session_id.to_owned(),
        work_dir,
        uid,
        gid,
        agent_name: "Builder".to_owned(),
        agent_email: "builder@agents.denrei.dev".to_owned(),
    };
    let (work_dir, owner) = prepare_session(&scratch.root, SESSION).await.unwrap();
    let first = spec(SESSION, work_dir, owner.uid(), owner.gid());
    let (work_dir, owner) = prepare_session(&scratch.root, OTHER_SESSION).await.unwrap();
    let other = spec(OTHER_SESSION, work_dir, owner.uid(), owner.gid());
    let mut first_agent = start(&first).unwrap();
    let mut other_agent = start(&other).unwrap();
    let mut lines = BufReader::new(&mut first_agent.stdout).lines();
    let descendant = timeout(REPLY_LIMIT, lines.next_line()).await.unwrap().unwrap().unwrap();
    let leader_pid = first_agent.child.id().unwrap().to_string();
    timeout(REPLY_LIMIT, async {
        while !process_state(&leader_pid).await.starts_with('Z') {
            sleep(REMOVE_POLL).await;
        }
    })
    .await
    .unwrap();

    timeout(REMOVE_LIMIT, first.finish(&mut first_agent.child, true))
        .await
        .unwrap()
        .unwrap();
    let other_was_running = other_agent.child.try_wait().unwrap().is_none();
    timeout(REMOVE_LIMIT, other.finish(&mut other_agent.child, false))
        .await
        .unwrap()
        .unwrap();

    let state = process_state(&descendant).await;
    assert!(state.is_empty() || state.starts_with('Z'), "{state}");
    assert!(other_was_running);
}

async fn process_state(pid: &str) -> String {
    let status = Command::new("ps")
        .args(["-p", pid, "-o", "state="])
        .output()
        .await
        .unwrap();
    assert!(status.stderr.is_empty());
    String::from_utf8_lossy(&status.stdout).trim().to_owned()
}

const SESSION: &str = "0b1e2c3d-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const OTHER_SESSION: &str = "1b1e2c3d-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const IMAGE: &str = "denrei-agent-claude:0.117.1";
const BINARY_LIMIT: Duration = Duration::from_secs(30);
const REPLY_LIMIT: Duration = Duration::from_secs(30);
const REMOVE_LIMIT: Duration = Duration::from_secs(15);
const REMOVE_POLL: Duration = Duration::from_millis(200);
const PERMISSION_BITS: u32 = 0o777;
const GROUP_WRITABLE_MODE: u32 = 0o775;
const READ_ONLY_DIR_MODE: u32 = 0o500;
const NO_SEARCH_DIR_MODE: u32 = 0o600;

const STOPPED_DOCKER: &str = r#"#!/bin/sh
if [ "$1" = info ]; then
  echo "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?" >&2
  echo "second line" >&2
  exit 1
fi
"#;

const NO_SUCH_IMAGE_DOCKER: &str = r#"#!/bin/sh
if [ "$1" = pull ]; then
  echo "Error response from daemon: pull access denied for denrei-agent-claude" >&2
  echo "second line" >&2
fi
case "$1" in
  image|pull) exit 1 ;;
esac
"#;

fn runner(scratch: &Scratch, path: &str, workspace: &Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_denrei-runner"));
    command
        .args(["run", "--url", "http://127.0.0.1:1", "--name", "nobody", "--workspace"])
        .arg(workspace)
        .args(["--sandbox", "docker"])
        .env("PATH", path)
        .env("HOME", &scratch.root)
        .env("XDG_CONFIG_HOME", scratch.root.join("config"))
        .kill_on_drop(true);

    command
}

async fn finish(mut command: Command, image: &str) -> (Option<i32>, String) {
    command.args(["--", image]);
    let output = timeout(BINARY_LIMIT, command.output()).await.unwrap().unwrap();

    (
        output.status.code(),
        String::from_utf8_lossy(&output.stderr).into_owned(),
    )
}

async fn docker_output(arguments: &[&str]) -> String {
    let output = Command::new("docker").args(arguments).output().await.unwrap();
    assert!(
        output.status.success(),
        "docker {arguments:?} failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );

    String::from_utf8_lossy(&output.stdout).trim().to_owned()
}

async fn start_sandbox(scratch: &Scratch, runner: &str) -> (SandboxSpec, Sandbox) {
    let (work_dir, owner) = prepare_session(&scratch.root, SESSION).await.unwrap();
    let spec = SandboxSpec {
        backend: Arc::new(Backend::Docker(Docker {
            cpus: "1".to_owned(),
            memory: "1g".to_owned(),
            image: IMAGE.to_owned(),
            args: Vec::new(),
            env: Vec::new(),
        })),
        runner: runner.to_owned(),
        session_id: SESSION.to_owned(),
        work_dir,
        uid: owner.uid(),
        gid: owner.gid(),
        agent_name: "Builder".to_owned(),
        agent_email: "builder@agents.denrei.dev".to_owned(),
    };
    let sandbox = start(&spec).unwrap();

    (spec, sandbox)
}

async fn initialize(sandbox: &mut Sandbox) -> Value {
    let request = json!({
        "jsonrpc": "2.0",
        "id": 0,
        "method": "initialize",
        "params": { "protocolVersion": 1, "clientCapabilities": {} },
    });
    sandbox
        .stdin
        .write_all(format!("{request}\n").as_bytes())
        .await
        .unwrap();

    let mut lines = BufReader::new(&mut sandbox.stdout).lines();
    timeout(REPLY_LIMIT, async {
        loop {
            let line = lines.next_line().await.unwrap().unwrap();
            let message: Value = serde_json::from_str(&line).unwrap();
            if message["id"] == 0 {
                return message;
            }
        }
    })
    .await
    .unwrap()
}

async fn wait_until_gone(name: &str) {
    let filter = format!("name={name}");
    timeout(REMOVE_LIMIT, async {
        while !docker_output(&["ps", "-aq", "--filter", &filter]).await.is_empty() {
            sleep(REMOVE_POLL).await;
        }
    })
    .await
    .unwrap();
}

async fn remove_home_volume(spec: &SandboxSpec) {
    docker_output(&["volume", "rm", "-f", &home_volume(&spec.runner, &spec.session_id)]).await;
}

// GIVEN runner "Alex Laptop", a session, uid:gid 1000:1000, 2 cpus, 4g, agent "Builder" and env name CLAUDE_CODE_OAUTH_TOKEN
// WHEN we build the docker arguments
// THEN they are exactly the hardened command: init, no tty, dropped capabilities, no-new-privileges, pids limit
// AND the only mounts are the session work directory and the session's home volume
// AND the env variable follows `-e` as a bare name
#[test]
fn run_args_build_the_hardened_command() {
    let spec = SandboxSpec {
        backend: Arc::new(Backend::Docker(Docker {
            cpus: "2".to_owned(),
            memory: "4g".to_owned(),
            image: IMAGE.to_owned(),
            args: vec![
                OsString::from("--privileged"),
                OsString::from("with space"),
                OsString::from("$HOME"),
            ],
            env: vec!["CLAUDE_CODE_OAUTH_TOKEN".to_owned()],
        })),
        runner: slug("Alex Laptop"),
        session_id: SESSION.to_owned(),
        work_dir: PathBuf::from(format!("/workspace/sessions/{SESSION}")),
        uid: 1000,
        gid: 1000,
        agent_name: "Builder".to_owned(),
        agent_email: "builder@agents.denrei.dev".to_owned(),
    };

    let work_mount = format!("/workspace/sessions/{SESSION}:/work");
    let expected = [
        "run",
        "-i",
        "--init",
        "--rm",
        "--name",
        &format!("denrei-alex-laptop-{SESSION}"),
        "--label",
        "denrei.runner=alex-laptop",
        "--label",
        &format!("denrei.session={SESSION}"),
        "--user",
        "1000:1000",
        "--cpus",
        "2",
        "--memory",
        "4g",
        "--pids-limit",
        "1024",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "-v",
        &work_mount,
        "-v",
        &format!("denrei-alex-laptop-{SESSION}-home:/home/agent"),
        "-e",
        "HOME=/home/agent",
        "-w",
        "/work",
        "-e",
        "GIT_AUTHOR_NAME=Builder",
        "-e",
        "GIT_AUTHOR_EMAIL=builder@agents.denrei.dev",
        "-e",
        "GIT_COMMITTER_NAME=Builder",
        "-e",
        "GIT_COMMITTER_EMAIL=builder@agents.denrei.dev",
        "-e",
        "CLAUDE_CODE_OAUTH_TOKEN",
        IMAGE,
        "--privileged",
        "with space",
        "$HOME",
    ];
    let Backend::Docker(docker) = spec.backend.as_ref() else {
        unreachable!("Docker fixture")
    };
    assert_eq!(run_args(&spec, docker), expected);
}

// GIVEN `--env CLAUDE_CODE_OAUTH_TOKEN=abc`
// WHEN the runner starts
// THEN it exits 2
// AND stderr says the option takes a variable name
// AND stderr does not contain "abc"
#[tokio::test]
async fn an_env_value_is_refused_without_echoing_it() {
    let scratch = Scratch::new("env-value");
    let path = fake_docker(&scratch, DOCKER_OK);
    let mut command = runner(&scratch, &path, &scratch.root);
    command.args(["--env", "CLAUDE_CODE_OAUTH_TOKEN=abc"]);

    let (code, stderr) = finish(command, IMAGE).await;

    assert_eq!(code, Some(2));
    assert!(stderr.contains("--env takes a variable name; the value comes from the runner's environment"));
    assert!(!stderr.contains("abc"));
}

// GIVEN `--env HOME`, `--env PATH` and `--env GIT_AUTHOR_NAME` in turn, each set in the runner's environment
// WHEN the runner starts
// THEN it exits 2 each time
// AND stderr says the sandbox sets that name
#[tokio::test]
async fn an_env_name_the_sandbox_sets_is_refused() {
    let scratch = Scratch::new("env-reserved");
    let path = fake_docker(&scratch, DOCKER_OK);

    for name in ["HOME", "PATH", "GIT_AUTHOR_NAME"] {
        let mut command = runner(&scratch, &path, &scratch.root);
        command.args(["--env", name]).env(name, "value");

        let (code, stderr) = finish(command, IMAGE).await;

        assert_eq!(code, Some(2), "{name}");
        assert!(
            stderr.contains(&format!("{name} is set by the sandbox; pass another name with --env")),
            "{name}: {stderr}"
        );
    }
}

// GIVEN a docker whose `info` prints two error lines and fails
// WHEN the runner starts
// THEN it exits 2
// AND stderr says "Docker is not running:" with the first line only
#[tokio::test]
async fn a_stopped_docker_is_refused() {
    let scratch = Scratch::new("stopped-docker");
    let path = fake_docker(&scratch, STOPPED_DOCKER);
    let workspace = scratch.root.join("workspace");

    let (code, stderr) = finish(runner(&scratch, &path, &workspace), IMAGE).await;

    assert_eq!(code, Some(2));
    assert!(stderr.contains(
        "Docker is not running: Cannot connect to the Docker daemon at unix:///var/run/docker.sock. \
         Is the docker daemon running?"
    ));
    assert!(!stderr.contains("second line"));
}

// GIVEN a docker where `image inspect` and `pull` fail
// WHEN the runner starts with image denrei-agent-claude:0.0.0-none
// THEN it exits 2
// AND stderr says "cannot use image" with the image and the first line of the pull error
#[tokio::test]
async fn an_image_that_exists_nowhere_is_refused() {
    let scratch = Scratch::new("no-image");
    let path = fake_docker(&scratch, NO_SUCH_IMAGE_DOCKER);
    let workspace = scratch.root.join("workspace");

    let (code, stderr) = finish(runner(&scratch, &path, &workspace), "denrei-agent-claude:0.0.0-none").await;

    assert_eq!(code, Some(2));
    assert!(stderr.contains(
        "cannot use image denrei-agent-claude:0.0.0-none: Error response from daemon: \
         pull access denied for denrei-agent-claude"
    ));
    assert!(!stderr.contains("second line"));
}

#[tokio::test]
async fn session_directories_are_persistent_and_isolated() {
    let scratch = Scratch::new("shared-workspace");
    let workspace = &scratch.root;

    let (first, _) = prepare_session(workspace, SESSION).await.unwrap();
    assert_eq!(first, workspace.join("sessions").join(SESSION));
    assert_eq!(std::fs::read_dir(&first).unwrap().count(), 0);
    std::fs::write(first.join("kept.txt"), "work\n").unwrap();

    let (other, _) = prepare_session(workspace, OTHER_SESSION).await.unwrap();
    assert_eq!(other, workspace.join("sessions").join(OTHER_SESSION));
    assert_eq!(std::fs::read_dir(other).unwrap().count(), 0);
    let (reused, _) = prepare_session(workspace, SESSION).await.unwrap();
    assert_eq!(reused, first);
    assert_eq!(std::fs::read_to_string(reused.join("kept.txt")).unwrap(), "work\n");
}

#[tokio::test]
async fn a_git_checkout_is_refused_as_the_workspace() {
    let scratch = Scratch::new("git-workspace");
    let workspace = scratch.root.join("checkout");
    let output = Command::new("git").arg("init").arg(&workspace).output().await.unwrap();
    assert!(output.status.success());

    let path = fake_docker(&scratch, DOCKER_OK);
    for candidate in [
        &workspace,
        &workspace.join("missing/nested"),
        &scratch.root.join("new/.git/in"),
    ] {
        let (code, stderr) = finish(runner(&scratch, &path, candidate), IMAGE).await;

        assert_eq!(code, Some(2));
        assert!(
            stderr.contains("--workspace") && stderr.contains("Git checkout"),
            "{stderr}"
        );
    }

    assert!(!workspace.join("missing").exists());
    assert!(!scratch.root.join("new").exists());
    assert!(!workspace.join("sessions").exists());
    assert!(!scratch.root.join("bin/docker.log").exists());
}

#[tokio::test]
async fn unsafe_workspace_or_sessions_permissions_are_refused_before_docker() {
    let scratch = Scratch::new("workspace-permissions");
    let path = fake_docker(&scratch, DOCKER_OK);
    let sessions = scratch.root.join("sessions");
    std::fs::create_dir(&sessions).unwrap();

    for (directory, mode) in [
        (&scratch.root, GROUP_WRITABLE_MODE),
        (&scratch.root, NO_SEARCH_DIR_MODE),
        (&sessions, READ_ONLY_DIR_MODE),
        (&sessions, NO_SEARCH_DIR_MODE),
    ] {
        let canonical_directory = directory.canonicalize().unwrap();
        let original = std::fs::metadata(directory).unwrap().permissions();
        std::fs::set_permissions(directory, std::fs::Permissions::from_mode(mode)).unwrap();

        let (code, stderr) = finish(runner(&scratch, &path, &scratch.root), IMAGE).await;
        let actual_mode = std::fs::metadata(directory).unwrap().permissions().mode();
        std::fs::set_permissions(directory, original).unwrap();

        assert_eq!(code, Some(2));
        assert!(
            stderr.contains("chmod 700") && stderr.contains(canonical_directory.to_str().unwrap()),
            "{stderr}"
        );
        assert_eq!(actual_mode & PERMISSION_BITS, mode);
        assert!(!scratch.root.join("bin/docker.log").exists());
    }
}

#[tokio::test]
async fn symlinks_are_refused_in_managed_session_paths() {
    let scratch = Scratch::new("symlink-workspace");
    let workspace = &scratch.root;
    let sessions = workspace.join("sessions");
    let outside = scratch.root.join("outside");
    std::fs::create_dir(&outside).unwrap();

    symlink(&outside, &sessions).unwrap();
    let error = prepare_session(workspace, SESSION).await.unwrap_err();
    assert!(error.to_string().contains("without a symlink"), "{error}");
    std::fs::remove_file(&sessions).unwrap();
    prepare_session(workspace, OTHER_SESSION).await.unwrap();
    symlink(&outside, sessions.join(SESSION)).unwrap();
    let error = prepare_session(workspace, SESSION).await.unwrap_err();
    assert!(error.to_string().contains("without a symlink"), "{error}");
    assert_eq!(std::fs::read_dir(outside).unwrap().count(), 0);
}

#[tokio::test]
async fn a_session_id_that_is_not_a_uuid_is_refused() {
    let scratch = Scratch::new("bad-session");

    for session_id in ["../escape", "a:b", ""] {
        let error = prepare_session(&scratch.root, session_id).await.unwrap_err();
        assert_eq!(error.kind(), std::io::ErrorKind::InvalidInput);
    }
    assert!(!scratch.root.join("sessions").exists());
}

// GIVEN a running container labelled denrei.runner=sweep-test
// WHEN we sweep "sweep-test"
// THEN no container with that label is left
#[tokio::test]
#[ignore = "needs Docker and the denrei-agent-claude image"]
async fn sweep_removes_a_left_container() {
    docker_output(&[
        "run",
        "-d",
        "--label",
        "denrei.runner=sweep-test",
        "--entrypoint",
        "sleep",
        IMAGE,
        "600",
    ])
    .await;

    sweep("sweep-test").await.unwrap();

    let left = docker_output(&["ps", "-aq", "--filter", "label=denrei.runner=sweep-test"]).await;
    assert_eq!(left, "");
}

// GIVEN the agent image and a session work directory
// WHEN we start the sandbox and send an initialize request
// THEN the reply says protocol version 1
// AND docker shows all capabilities dropped, no-new-privileges, a pids limit of 1024 and two mounts
#[tokio::test]
#[ignore = "needs Docker and the denrei-agent-claude image"]
async fn a_container_answers_initialize_with_the_hardened_settings() {
    let scratch = Scratch::new("container");
    let (spec, mut sandbox) = start_sandbox(&scratch, "sandbox-init-test").await;
    let name = container_name(&spec.runner, &spec.session_id);

    let reply = initialize(&mut sandbox).await;

    let inspected: Value = serde_json::from_str(&docker_output(&["inspect", &name]).await).unwrap();
    let host_config = &inspected[0]["HostConfig"];
    assert_eq!(reply["result"]["protocolVersion"], 1);
    assert_eq!(host_config["CapDrop"], json!(["ALL"]));
    assert_eq!(host_config["SecurityOpt"], json!(["no-new-privileges"]));
    assert_eq!(host_config["PidsLimit"], 1024);
    let mounts = inspected[0]["Mounts"].as_array().unwrap();
    assert_eq!(mounts.len(), 2);
    let work_mount = mounts.iter().find(|mount| mount["Destination"] == "/work").unwrap();
    assert_eq!(
        work_mount["Source"],
        spec.work_dir.canonicalize().unwrap().to_str().unwrap()
    );

    stop(&name).await.unwrap();
    wait_until_gone(&name).await;
    remove_home_volume(&spec).await;
}

// GIVEN a running sandbox
// WHEN we stop it by its container name
// THEN no container with that name is left within 15 seconds
#[tokio::test]
#[ignore = "needs Docker and the denrei-agent-claude image"]
async fn stop_removes_the_container() {
    let scratch = Scratch::new("stop");
    let (spec, mut sandbox) = start_sandbox(&scratch, "sandbox-stop-test").await;
    let name = container_name(&spec.runner, &spec.session_id);
    initialize(&mut sandbox).await;

    stop(&name).await.unwrap();

    wait_until_gone(&name).await;
    remove_home_volume(&spec).await;
}

// GIVEN a running sandbox
// WHEN we remove it by its container name
// THEN no container with that name is left within 15 seconds
// AND removing it a second time still succeeds
#[tokio::test]
#[ignore = "needs Docker and the denrei-agent-claude image"]
async fn remove_kills_the_container_and_tolerates_one_that_is_gone() {
    let scratch = Scratch::new("remove");
    let (spec, mut sandbox) = start_sandbox(&scratch, "sandbox-remove-test").await;
    let name = container_name(&spec.runner, &spec.session_id);
    initialize(&mut sandbox).await;

    remove(&name).await.unwrap();

    wait_until_gone(&name).await;
    remove(&name).await.unwrap();
    remove_home_volume(&spec).await;
}
