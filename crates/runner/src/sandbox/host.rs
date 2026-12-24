use std::ffi::OsString;
use std::io;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, absolute};
use std::process::Stdio;
use std::time::Duration;

use rustix::io::retry_on_intr;
use rustix::process::{Pid, Signal, WaitId, WaitIdOptions, kill_process_group, waitid};
use tokio::process::{Child, Command};
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::watch;
use tokio::time::{sleep, timeout};

use super::{STOP_SECONDS, SandboxSpec};
use crate::git;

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
        if let Some(run_dir) = &spec.git_run_dir {
            command.env("GIT_CONFIG_PARAMETERS", git::config_parameters(run_dir));
        }
        command
    }

    pub fn shutdown(&self) {
        self.shutdown.send_replace(true);
    }

    pub(super) async fn shutting_down(&self) {
        let _ = self.shutdown.subscribe().wait_for(|stopping| *stopping).await;
    }

    pub(super) async fn wait_for_exit(child: &Child) -> io::Result<()> {
        let pid = leader_pid(child)?;
        // Subscribe first so an exit between the probe and recv cannot be missed.
        let mut exits = signal(SignalKind::child())?;
        // NOWAIT keeps the group ID reserved until finish sends its final signal.
        let options = WaitIdOptions::EXITED | WaitIdOptions::NOHANG | WaitIdOptions::NOWAIT;
        while retry_on_intr(|| waitid(WaitId::Pid(pid), options))?.is_none() {
            if exits.recv().await.is_none() {
                return Err(io::Error::other("child signal stream closed"));
            }
        }
        Ok(())
    }

    pub(super) async fn finish(&self, child: &mut Child, abandoned: bool) -> io::Result<()> {
        let group_id = leader_pid(child)?;
        if !abandoned {
            let graceful = async {
                if kill_process_group(group_id, Signal::TERM).is_ok() {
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
        if let Err(error) = kill_process_group(group_id, Signal::KILL)
            && group_is_running(group_id).await.unwrap_or(true)
        {
            let _ = child.kill().await;
            return Err(error.into());
        }
        child.wait().await.map(drop)
    }
}

fn leader_pid(child: &Child) -> io::Result<Pid> {
    child
        .id()
        .filter(|id| *id > 1)
        .and_then(|id| i32::try_from(id).ok())
        .and_then(Pid::from_raw)
        .ok_or_else(|| io::Error::other("missing agent process group"))
}

async fn group_is_running(group_id: Pid) -> io::Result<bool> {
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
        fields.next().and_then(|id| id.parse().ok()) == Some(group_id.as_raw_pid())
            && fields.next().is_some_and(|state| !state.starts_with('Z'))
    }))
}
