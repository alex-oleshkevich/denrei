use std::env;
use std::ffi::OsString;
use std::future::{Future, pending};
use std::io;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf, absolute};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use rustix::io::retry_on_intr;
use rustix::process::{Pid, Signal, WaitId, WaitIdOptions, kill_process_group, waitid};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command};
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::watch;
use tokio::time::{sleep, timeout};
use tracing::{info, warn};

use crate::git;
use crate::mcp::{SecretValues, Secrets};
use crate::workspace::{check_session_id, check_workspace_path};

const STOP_SECONDS: u32 = 10;
const MAX_STDERR_BYTES: u64 = 64 * 1024;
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

    pub async fn until_shutdown<T>(&self, work: impl Future<Output = T>) -> Option<T> {
        tokio::select! {
            biased;
            () = self.shutting_down() => None,
            output = work => Some(output),
        }
    }

    fn command(&self, spec: &AgentSpec) -> Command {
        let mut command = Command::new(&self.executable);
        command
            .args(&self.arguments)
            .current_dir(&spec.work_dir)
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

    async fn shutting_down(&self) {
        let _ = self.shutdown.subscribe().wait_for(|stopping| *stopping).await;
    }

    pub async fn wait_for_exit(child: &Child) {
        if let Err(error) = Self::observe_exit(child).await {
            warn!(%error, "cannot monitor agent exit, waiting for ACP to close");
            pending::<()>().await;
        }
    }

    async fn observe_exit(child: &Child) -> io::Result<()> {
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

    pub async fn finish(&self, child: &mut Child, abandoned: bool) -> io::Result<()> {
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

pub struct AgentSpec {
    pub host: Arc<Host>,
    pub session_id: String,
    pub work_dir: PathBuf,
    pub agent_name: String,
    pub agent_email: String,
    pub git_run_dir: Option<PathBuf>,
}

impl AgentSpec {
    fn git_identity(&self) -> [(&'static str, &str); 4] {
        [
            ("GIT_AUTHOR_NAME", &self.agent_name),
            ("GIT_AUTHOR_EMAIL", &self.agent_email),
            ("GIT_COMMITTER_NAME", &self.agent_name),
            ("GIT_COMMITTER_EMAIL", &self.agent_email),
        ]
    }
}

pub struct AgentProcess {
    pub child: Child,
    pub stdin: ChildStdin,
    pub stdout: ChildStdout,
}

pub fn start(spec: &AgentSpec) -> io::Result<AgentProcess> {
    start_session(spec, None)
}

pub(crate) fn start_session(spec: &AgentSpec, secrets: Option<&Secrets>) -> io::Result<AgentProcess> {
    check_session_id(&spec.session_id)?;
    check_workspace_path(&spec.work_dir)?;
    let mut command = spec.host.command(spec);
    if let Some(url) = secrets.and_then(Secrets::proxy_url) {
        let bundle = spec
            .git_run_dir
            .as_ref()
            .ok_or_else(|| io::Error::other("missing run directory"))?
            .join("proxy-ca.pem");
        command.env("HTTPS_PROXY", url).env("https_proxy", url);
        for (key, fallback) in [("NO_PROXY", "no_proxy"), ("no_proxy", "NO_PROXY")] {
            let mut bypass = env::var_os(key).or_else(|| env::var_os(fallback)).unwrap_or_default();
            if !bypass.is_empty() {
                bypass.push(",");
            }
            bypass.push("localhost,127.0.0.1,::1");
            command.env(key, bypass);
        }
        for key in [
            "SSL_CERT_FILE",
            "CURL_CA_BUNDLE",
            "REQUESTS_CA_BUNDLE",
            "NODE_EXTRA_CA_CERTS",
            "GIT_SSL_CAINFO",
        ] {
            command.env(key, &bundle);
        }
    }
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
    let values = secrets.map(|secrets| Arc::clone(&secrets.values));
    tokio::spawn(log_stderr(spec.session_id.clone(), stderr, values));

    Ok(AgentProcess { child, stdin, stdout })
}

async fn log_stderr(session_id: String, stderr: ChildStderr, values: Option<Arc<SecretValues>>) {
    let mut logged = BufReader::new(stderr.take(MAX_STDERR_BYTES));
    let mut line = Vec::new();

    loop {
        line.clear();
        match logged.read_until(b'\n', &mut line).await {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let mut text = String::from_utf8_lossy(&line).into_owned();
                if let Some(values) = &values {
                    values.mask(&mut text);
                }
                info!(%session_id, line = ?text.trim_end(), "agent stderr");
            }
        }
    }

    let _ = tokio::io::copy(&mut logged.into_inner().into_inner(), &mut tokio::io::sink()).await;
}
