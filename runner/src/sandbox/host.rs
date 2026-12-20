use std::ffi::OsString;
use std::io;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, absolute};
use std::process::Stdio;
use std::time::Duration;

use tokio::process::{Child, Command};
use tokio::sync::watch;
use tokio::time::{sleep, timeout};

use super::{STOP_SECONDS, SandboxSpec};

const GROUP_POLL: Duration = Duration::from_millis(100);

pub struct Host {
    executable: OsString,
    arguments: Vec<OsString>,
    shutdown: watch::Sender<bool>,
}

impl Host {
    pub fn new(command: Vec<OsString>) -> io::Result<Self> {
        let mut arguments = command.into_iter();
        let mut executable = arguments
            .next()
            .filter(|executable| !executable.is_empty())
            .ok_or_else(|| io::Error::other("the agent command is empty"))?;
        if executable.as_bytes().contains(&b'/') && Path::new(&executable).is_relative() {
            executable = absolute(&executable)?.into_os_string();
        }

        Ok(Self {
            executable,
            arguments: arguments.collect(),
            shutdown: watch::Sender::new(false),
        })
    }

    pub(super) fn command(&self, spec: &SandboxSpec) -> Command {
        let mut command = Command::new(&self.executable);
        command
            .args(&self.arguments)
            .current_dir(spec.cwd())
            .envs(spec.git_identity())
            .process_group(0);
        command
    }

    pub fn shutdown(&self) {
        self.shutdown.send_replace(true);
    }

    pub(super) async fn shutting_down(&self) {
        let _ = self.shutdown.subscribe().wait_for(|stopping| *stopping).await;
    }

    pub(super) async fn finish(&self, child: &mut Child, abandoned: bool) -> io::Result<()> {
        // Keep the leader unreaped until after the final signal so its group ID cannot be reused.
        let group_id = child
            .id()
            .filter(|id| *id > 1)
            .ok_or_else(|| io::Error::other("missing agent process group"))?;
        if !abandoned {
            let graceful = async {
                if signal_group(group_id, "TERM").await.is_ok() {
                    while group_is_running(group_id).await.unwrap_or(true) {
                        sleep(GROUP_POLL).await;
                    }
                }
            };
            tokio::select! {
                biased;
                () = self.shutting_down() => {}
                _ = timeout(Duration::from_secs(u64::from(STOP_SECONDS)), graceful) => {}
            }
        }

        // A process can fork while ps is reading the group, so signal once more before reaping.
        if let Err(error) = signal_group(group_id, "KILL").await
            && group_is_running(group_id).await.unwrap_or(true)
        {
            let _ = child.kill().await;
            return Err(error);
        }
        child.wait().await.map(drop)
    }
}

async fn signal_group(group_id: u32, signal: &str) -> io::Result<()> {
    let status = Command::new("/bin/kill")
        .args(["-s", signal, "--", &format!("-{group_id}")])
        .env_clear()
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .status()
        .await?;
    if status.success() {
        return Ok(());
    }
    Err(io::Error::other(format!(
        "cannot signal the agent process group: {status}"
    )))
}

async fn group_is_running(group_id: u32) -> io::Result<bool> {
    let output = Command::new("/bin/ps")
        .args(["-A", "-o", "pgid=", "-o", "stat="])
        .env_clear()
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .output()
        .await?;
    if !output.status.success() {
        return Err(io::Error::other("cannot inspect agent process groups"));
    }

    Ok(String::from_utf8_lossy(&output.stdout).lines().any(|line| {
        let mut fields = line.split_whitespace();
        fields.next().and_then(|id| id.parse().ok()) == Some(group_id)
            && fields.next().is_some_and(|state| !state.starts_with('Z'))
    }))
}
