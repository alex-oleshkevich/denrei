#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

use crate::common;

use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use common::Scratch;
use denrei_runner::agent::{AgentSpec, Host, start};
use denrei_runner::workspace::prepare_session;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::time::{sleep, timeout};

#[tokio::test]
async fn host_cleanup_is_scoped_to_one_group() {
    let scratch = Scratch::new("host-process-groups");
    let host = Arc::new(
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
    );
    let spec = |session_id: &str, work_dir| AgentSpec {
        host: Arc::clone(&host),
        session_id: session_id.to_owned(),
        work_dir,
        agent_name: "Builder".to_owned(),
        agent_email: "builder@agents.denrei.dev".to_owned(),
        git_run_dir: None,
    };
    let first = spec(SESSION, prepare_session(&scratch.root, SESSION).await.unwrap());
    let other = spec(
        OTHER_SESSION,
        prepare_session(&scratch.root, OTHER_SESSION).await.unwrap(),
    );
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

    timeout(REMOVE_LIMIT, host.finish(&mut first_agent.child, true))
        .await
        .unwrap()
        .unwrap();
    let other_was_running = other_agent.child.try_wait().unwrap().is_none();
    timeout(REMOVE_LIMIT, host.finish(&mut other_agent.child, false))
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
const BINARY_LIMIT: Duration = Duration::from_secs(30);
const REPLY_LIMIT: Duration = Duration::from_secs(30);
const REMOVE_LIMIT: Duration = Duration::from_secs(15);
const REMOVE_POLL: Duration = Duration::from_millis(200);
const PERMISSION_BITS: u32 = 0o777;
const GROUP_WRITABLE_MODE: u32 = 0o775;
const READ_ONLY_DIR_MODE: u32 = 0o500;
const NO_SEARCH_DIR_MODE: u32 = 0o600;

async fn run(scratch: &Scratch, workspace: &Path) -> (Option<i32>, String) {
    let mut command = Command::new(env!("CARGO_BIN_EXE_denrei-runner"));
    command
        .args(["run", "--url", "http://127.0.0.1:1", "--name", "nobody", "--workspace"])
        .arg(workspace)
        .args(["--", "/bin/false"])
        .env("HOME", &scratch.root)
        .env("XDG_CONFIG_HOME", scratch.root.join("config"))
        .kill_on_drop(true);
    let output = timeout(BINARY_LIMIT, command.output()).await.unwrap().unwrap();

    (
        output.status.code(),
        String::from_utf8_lossy(&output.stderr).into_owned(),
    )
}

#[tokio::test]
async fn session_directories_are_persistent_and_distinct() {
    let scratch = Scratch::new("shared-workspace");
    let workspace = &scratch.root;

    let first = prepare_session(workspace, SESSION).await.unwrap();
    assert_eq!(first, workspace.join("sessions").join(SESSION));
    assert_eq!(std::fs::read_dir(&first).unwrap().count(), 0);
    std::fs::write(first.join("kept.txt"), "work\n").unwrap();

    let other = prepare_session(workspace, OTHER_SESSION).await.unwrap();
    assert_eq!(other, workspace.join("sessions").join(OTHER_SESSION));
    assert_eq!(std::fs::read_dir(other).unwrap().count(), 0);
    let reused = prepare_session(workspace, SESSION).await.unwrap();
    assert_eq!(reused, first);
    assert_eq!(std::fs::read_to_string(reused.join("kept.txt")).unwrap(), "work\n");
}

#[tokio::test]
async fn a_git_checkout_is_refused_as_the_workspace() {
    let scratch = Scratch::new("git-workspace");
    let workspace = scratch.root.join("checkout");
    let output = Command::new("git").arg("init").arg(&workspace).output().await.unwrap();
    assert!(output.status.success());

    for candidate in [
        &workspace,
        &workspace.join("missing/nested"),
        &scratch.root.join("new/.git/in"),
    ] {
        let (code, stderr) = run(&scratch, candidate).await;

        assert_eq!(code, Some(2));
        assert!(
            stderr.contains("--workspace") && stderr.contains("Git checkout"),
            "{stderr}"
        );
    }

    assert!(!workspace.join("missing").exists());
    assert!(!scratch.root.join("new").exists());
    assert!(!workspace.join("sessions").exists());
}

#[tokio::test]
async fn unsafe_workspace_or_sessions_permissions_are_refused() {
    let scratch = Scratch::new("workspace-permissions");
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

        let (code, stderr) = run(&scratch, &scratch.root).await;
        let actual_mode = std::fs::metadata(directory).unwrap().permissions().mode();
        std::fs::set_permissions(directory, original).unwrap();

        assert_eq!(code, Some(2));
        assert!(
            stderr.contains("chmod 700") && stderr.contains(canonical_directory.to_str().unwrap()),
            "{stderr}"
        );
        assert_eq!(actual_mode & PERMISSION_BITS, mode);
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
