#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

mod common;

use std::collections::HashSet;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::Duration;

use common::{DOCKER_OK, Scratch, fake_docker, git_repo};
use denrei_runner::sandbox::{
    Sandbox, SandboxSpec, container_name, home_volume, prepare_clone, remove, run_args, slug, start, stop, sweep,
};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::time::{sleep, timeout};

const SESSION: &str = "0b1e2c3d-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const IMAGE: &str = "denrei-agent-claude:0.117.1";
const BINARY_LIMIT: Duration = Duration::from_secs(30);
const REPLY_LIMIT: Duration = Duration::from_secs(30);
const REMOVE_LIMIT: Duration = Duration::from_secs(15);
const REMOVE_POLL: Duration = Duration::from_millis(200);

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

fn runner(scratch: &Scratch, path: &str, workspace: &Path, image: &str) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_denrei-runner"));
    command
        .args(["run", "--url", "http://127.0.0.1:1", "--name", "nobody", "--workspace"])
        .arg(workspace)
        .args(["--image", image])
        .env("PATH", path)
        .env("HOME", &scratch.root)
        .env("XDG_CONFIG_HOME", scratch.root.join("config"))
        .env("XDG_DATA_HOME", scratch.root.join("data"))
        .kill_on_drop(true);

    command
}

async fn finish(mut command: Command) -> (Option<i32>, String) {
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
    let repo = scratch.root.join("repo");
    git_repo(&repo, 1).await;
    let data_dir = scratch.root.join("data");
    std::fs::create_dir_all(&data_dir).unwrap();
    prepare_clone(&repo, &data_dir, SESSION).await.unwrap();

    let owner = std::fs::metadata(&data_dir).unwrap();
    let spec = SandboxSpec {
        runner: runner.to_owned(),
        session_id: SESSION.to_owned(),
        data_dir,
        uid: owner.uid(),
        gid: owner.gid(),
        cpus: "1".to_owned(),
        memory: "1g".to_owned(),
        image: IMAGE.to_owned(),
        agent_name: "Builder".to_owned(),
        agent_email: "builder@agents.denrei.dev".to_owned(),
        env: Vec::new(),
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

fn object_inodes(dir: &Path) -> HashSet<u64> {
    let mut inodes = HashSet::new();

    for entry in std::fs::read_dir(dir).unwrap() {
        let entry = entry.unwrap();
        let metadata = entry.metadata().unwrap();
        if metadata.is_dir() {
            inodes.extend(object_inodes(&entry.path()));
        } else {
            inodes.insert(metadata.ino());
        }
    }

    inodes
}

async fn head(dir: &Path) -> String {
    let output = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(["rev-parse", "HEAD"])
        .output()
        .await
        .unwrap();

    String::from_utf8_lossy(&output.stdout).trim().to_owned()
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
// AND the only mounts are the session clone and the session's home volume
// AND the env variable follows `-e` as a bare name
#[test]
fn run_args_build_the_hardened_command() {
    let spec = SandboxSpec {
        runner: slug("Alex Laptop"),
        session_id: SESSION.to_owned(),
        data_dir: PathBuf::from("/data/denrei-runner/alex-laptop"),
        uid: 1000,
        gid: 1000,
        cpus: "2".to_owned(),
        memory: "4g".to_owned(),
        image: IMAGE.to_owned(),
        agent_name: "Builder".to_owned(),
        agent_email: "builder@agents.denrei.dev".to_owned(),
        env: vec!["CLAUDE_CODE_OAUTH_TOKEN".to_owned()],
    };

    let clone_mount = format!("/data/denrei-runner/alex-laptop/sessions/{SESSION}:/work");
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
        &clone_mount,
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
    ];
    assert_eq!(run_args(&spec), expected);
}

// GIVEN an agent named "Build Bot"
// WHEN we build the docker arguments
// THEN its git identity is one `-e` argument each, with the space kept inside the value
#[test]
fn an_agent_name_with_a_space_stays_one_argument() {
    let spec = SandboxSpec {
        runner: slug("laptop"),
        session_id: SESSION.to_owned(),
        data_dir: PathBuf::from("/data/denrei-runner/laptop"),
        uid: 1000,
        gid: 1000,
        cpus: "2".to_owned(),
        memory: "4g".to_owned(),
        image: IMAGE.to_owned(),
        agent_name: "Build Bot".to_owned(),
        agent_email: "build-bot@agents.denrei.dev".to_owned(),
        env: Vec::new(),
    };

    let arguments = run_args(&spec);

    for variable in ["GIT_AUTHOR_NAME=Build Bot", "GIT_COMMITTER_NAME=Build Bot"] {
        let position = arguments.iter().position(|argument| argument == variable).unwrap();
        assert_eq!(arguments[position - 1], "-e");
    }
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
    let mut command = runner(&scratch, &path, &scratch.root, IMAGE);
    command.args(["--env", "CLAUDE_CODE_OAUTH_TOKEN=abc"]);

    let (code, stderr) = finish(command).await;

    assert_eq!(code, Some(2));
    assert!(stderr.contains("--env takes a variable name; the value comes from the runner's environment"));
    assert!(!stderr.contains("abc"));
}

// GIVEN `--env OPENAI_API_KEY` and no such variable in the runner's environment
// WHEN the runner starts
// THEN it exits 2
// AND stderr says "OPENAI_API_KEY is not set"
#[tokio::test]
async fn an_unset_env_name_is_refused() {
    let scratch = Scratch::new("env-unset");
    let path = fake_docker(&scratch, DOCKER_OK);
    let mut command = runner(&scratch, &path, &scratch.root, IMAGE);
    command.args(["--env", "OPENAI_API_KEY"]).env_remove("OPENAI_API_KEY");

    let (code, stderr) = finish(command).await;

    assert_eq!(code, Some(2));
    assert!(stderr.contains("OPENAI_API_KEY is not set"));
}

// GIVEN `--env 1A` and `--env A-B` in turn, each set in the runner's environment
// WHEN the runner starts
// THEN it exits 2 each time
// AND stderr says the option takes a variable name
#[tokio::test]
async fn an_env_name_that_is_not_a_variable_is_refused() {
    let scratch = Scratch::new("env-names");
    let path = fake_docker(&scratch, DOCKER_OK);

    for name in ["1A", "A-B"] {
        let mut command = runner(&scratch, &path, &scratch.root, IMAGE);
        command.args(["--env", name]).env(name, "value");

        let (code, stderr) = finish(command).await;

        assert_eq!(code, Some(2), "{name}");
        assert!(
            stderr.contains("--env takes a variable name; the value comes from the runner's environment"),
            "{name}: {stderr}"
        );
    }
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
        let mut command = runner(&scratch, &path, &scratch.root, IMAGE);
        command.args(["--env", name]).env(name, "value");

        let (code, stderr) = finish(command).await;

        assert_eq!(code, Some(2), "{name}");
        assert!(
            stderr.contains(&format!("{name} is set by the sandbox; pass another name with --env")),
            "{name}: {stderr}"
        );
    }
}

// GIVEN `--workspace` pointing at an empty directory
// WHEN the runner starts
// THEN it exits 2
// AND stderr says the workspace must be a git repository, with its path
#[tokio::test]
async fn a_workspace_that_is_not_a_repository_is_refused() {
    let scratch = Scratch::new("not-a-repo");
    let path = fake_docker(&scratch, DOCKER_OK);
    let workspace = scratch.root.join("not-a-repo");
    std::fs::create_dir_all(&workspace).unwrap();

    let (code, stderr) = finish(runner(&scratch, &path, &workspace, IMAGE)).await;

    assert_eq!(code, Some(2));
    assert!(stderr.contains(&format!(
        "--workspace must be a git repository: {}",
        workspace.display()
    )));
}

// GIVEN a docker whose `info` prints two error lines and fails
// WHEN the runner starts
// THEN it exits 2
// AND stderr says "Docker is not running:" with the first line only
#[tokio::test]
async fn a_stopped_docker_is_refused() {
    let scratch = Scratch::new("stopped-docker");
    let path = fake_docker(&scratch, STOPPED_DOCKER);
    let workspace = scratch.root.join("repo");
    git_repo(&workspace, 1).await;

    let (code, stderr) = finish(runner(&scratch, &path, &workspace, IMAGE)).await;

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
    let workspace = scratch.root.join("repo");
    git_repo(&workspace, 1).await;

    let (code, stderr) = finish(runner(&scratch, &path, &workspace, "denrei-agent-claude:0.0.0-none")).await;

    assert_eq!(code, Some(2));
    assert!(stderr.contains(
        "cannot use image denrei-agent-claude:0.0.0-none: Error response from daemon: \
         pull access denied for denrei-agent-claude"
    ));
    assert!(!stderr.contains("second line"));
}

// GIVEN a repo with two commits and an uncommitted notes.txt
// WHEN we prepare a clone for a session
// THEN the clone's HEAD equals the repo's HEAD
// AND the clone has no notes.txt
// AND no file under the clone's .git/objects shares an inode with the repo's
// AND a second call returns the same path and keeps a file written into the clone
#[tokio::test]
async fn a_clone_starts_at_head_with_no_shared_objects() {
    let scratch = Scratch::new("clone");
    let repo = scratch.root.join("repo");
    git_repo(&repo, 2).await;
    std::fs::write(repo.join("notes.txt"), "draft\n").unwrap();
    let data_dir = scratch.root.join("data");

    let clone = prepare_clone(&repo, &data_dir, SESSION).await.unwrap();
    std::fs::write(clone.join("kept.txt"), "work\n").unwrap();
    let again = prepare_clone(&repo, &data_dir, SESSION).await.unwrap();

    let clone_objects = object_inodes(&clone.join(".git").join("objects"));
    let repo_objects = object_inodes(&repo.join(".git").join("objects"));
    assert_eq!(head(&clone).await, head(&repo).await);
    assert!(!clone.join("notes.txt").exists());
    assert!(!clone_objects.is_empty());
    assert!(clone_objects.is_disjoint(&repo_objects));
    assert_eq!(again, clone);
    assert!(again.join("kept.txt").exists());
}

// GIVEN session ids that are not UUIDs: "../escape", "a:b" and an empty one
// WHEN we prepare a clone for each
// THEN each is refused as invalid input
// AND nothing is written under the data dir
#[tokio::test]
async fn a_session_id_that_is_not_a_uuid_is_refused() {
    let scratch = Scratch::new("bad-session");
    let repo = scratch.root.join("repo");
    git_repo(&repo, 1).await;
    let data_dir = scratch.root.join("data");

    for session_id in ["../escape", "a:b", ""] {
        let error = prepare_clone(&repo, &data_dir, session_id).await.unwrap_err();
        assert_eq!(error.kind(), std::io::ErrorKind::InvalidInput);
    }
    assert!(!data_dir.exists());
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

// GIVEN the agent image and a clone of a repo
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
    assert_eq!(inspected[0]["Mounts"].as_array().unwrap().len(), 2);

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
