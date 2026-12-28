use std::collections::BTreeMap;
use std::env;
use std::ffi::OsString;
use std::os::unix::ffi::OsStrExt;
use std::path::PathBuf;

use clap::{Parser, Subcommand, ValueEnum};
use denrei_protocol::{MAX_RUNNING, is_runner_name};
use tokio::process::Command as Process;
use url::{Host, Url};

#[derive(Debug, Parser)]
#[command(name = "denrei-runner", version, about = "Run a Denrei agent on this machine")]
pub struct Cli {
    #[command(subcommand)]
    pub command: Command,
}

#[derive(Debug, Subcommand)]
pub enum Command {
    /// Sign this machine in as an agent
    Login(LoginOptions),
    /// Connect the agent's runner to Denrei
    Run(RunOptions),
    /// Carry one git connection to the runner; git starts this, not a person
    #[command(hide = true)]
    GitConnect { socket: PathBuf },
}

#[derive(Debug, Parser)]
pub struct LoginOptions {
    /// Denrei address (http is accepted only for a loopback host)
    #[arg(long, default_value = "https://denrei.dev", value_parser = parse_url)]
    pub url: Url,

    /// Sign in with a code typed in any browser instead of opening one here
    #[arg(long)]
    pub device: bool,

    /// Runner name, 1 to 64 letters, digits, _ . -; defaults to the host name
    #[arg(long, value_parser = parse_name)]
    pub name: Option<String>,
}

#[derive(Debug, Clone, Parser)]
pub struct RunOptions {
    /// Denrei address (http is accepted only for a loopback host)
    #[arg(long, default_value = "https://denrei.dev", value_parser = parse_url)]
    pub url: Url,

    /// Runner name the sign-in was made for; defaults to the host name
    #[arg(long, value_parser = parse_name)]
    pub name: Option<String>,

    /// Label as key=value; up to 13 distinct custom keys
    #[arg(long = "label", value_parser = parse_label)]
    pub labels: Vec<(String, String)>,

    /// Working directory for private sessions under DIR/sessions/<uuid>; created if missing
    #[arg(long, value_name = "DIR", default_value = ".")]
    pub workspace: PathBuf,

    /// Docker isolates the agent; host gives it the runner owner's permissions and environment
    #[arg(long, value_enum, default_value = "host")]
    pub sandbox: SandboxMode,

    /// Docker only: variable passed by name, never with its value; repeat for more
    #[arg(long = "env", value_name = "NAME")]
    pub env: Vec<String>,

    /// Sessions that may run a turn at once, 1 to 16
    #[arg(long, default_value_t = 2, value_parser = clap::value_parser!(u8).range(1..=i64::from(MAX_RUNNING)))]
    pub max_running: u8,

    /// Docker only: CPUs each session container may use
    #[arg(long, default_value = "2")]
    pub cpus: String,

    /// Docker only: memory each session container may use
    #[arg(long, default_value = "4g")]
    pub memory: String,

    /// Docker only: sysbox-runc lets the agent use Docker and sudo in its container. The host needs Sysbox, and the
    /// image starts with its own user and all capabilities, isolated by Sysbox
    #[arg(long, value_enum, value_name = "NAME")]
    pub runtime: Option<DockerRuntime>,

    /// Docker only: host device each session container may use, such as /dev/kvm for an Android phone
    #[arg(long, value_name = "PATH")]
    pub device: Option<String>,

    /// After --, pass the trusted executable (host) or image (Docker), then any arguments
    #[arg(last = true, required = true, value_name = "COMMAND", allow_hyphen_values = true)]
    pub agent_command: Vec<OsString>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
pub enum SandboxMode {
    Docker,
    Host,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
pub enum DockerRuntime {
    SysboxRunc,
}

impl SandboxMode {
    pub fn label(self) -> &'static str {
        match self {
            Self::Docker => "sandbox=docker",
            Self::Host => "sandbox=host",
        }
    }
}

impl RunOptions {
    pub fn check_sandbox(&self) -> Result<(), String> {
        match self.sandbox {
            SandboxMode::Docker => self.docker_image().map(drop),
            SandboxMode::Host => {
                if self.runtime.is_some() || self.device.is_some() {
                    return Err("--runtime and --device need --sandbox docker".into());
                }
                let Some(executable) = self
                    .agent_command
                    .first()
                    .filter(|command| !command.is_empty() && self.env.is_empty())
                else {
                    return Err("--sandbox host takes the agent command after --, and no --env".into());
                };
                if !executable.as_bytes().contains(&b'/')
                    && env::var_os("PATH").is_some_and(|path| env::split_paths(&path).any(|dir| dir.is_relative()))
                {
                    return Err("use a path for the agent executable when PATH contains relative entries".into());
                }
                Ok(())
            }
        }
    }

    pub(crate) fn docker_image(&self) -> Result<&str, String> {
        self.agent_command
            .first()
            .and_then(|image| image.to_str())
            .filter(|image| !image.is_empty() && !image.starts_with('-'))
            .ok_or_else(|| "--sandbox docker takes an image after --, such as denrei-agent-claude:0.117.1".into())
    }

    pub fn label_map(&self) -> BTreeMap<String, String> {
        self.labels.iter().cloned().collect()
    }
}

pub fn parse_name(value: &str) -> Result<String, String> {
    if is_runner_name(value) {
        Ok(value.to_owned())
    } else {
        Err("a name is 1 to 64 letters, digits, _ . -, starting with a letter or digit".into())
    }
}

pub async fn host_name() -> Result<String, String> {
    let output = Process::new("uname")
        .arg("-n")
        .output()
        .await
        .map_err(|error| format!("cannot read the host name, pass --name: {error}"))?;

    if !output.status.success() {
        return Err(format!(
            "cannot read the host name, pass --name: uname {}",
            output.status
        ));
    }

    parse_name(String::from_utf8_lossy(&output.stdout).trim())
        .map_err(|error| format!("the host name is not a valid runner name, pass --name: {error}"))
}

pub fn base_url(url: &Url) -> String {
    url.as_str().trim_end_matches('/').to_owned()
}

pub fn credential_key(url: &Url, name: &str) -> String {
    format!("{} {name}", base_url(url))
}

fn parse_url(value: &str) -> Result<Url, String> {
    let url = Url::parse(value).map_err(|error| error.to_string())?;

    let is_loopback = match url.host() {
        Some(Host::Domain(domain)) => domain == "localhost",
        Some(Host::Ipv4(address)) => address.is_loopback(),
        Some(Host::Ipv6(address)) => address.is_loopback(),
        None => return Err("the URL has no host".into()),
    };

    match url.scheme() {
        "https" => Ok(url),
        "http" if is_loopback => Ok(url),
        "http" => Err("http is allowed only for a loopback host, use https".into()),
        _ => Err("the URL must start with https://".into()),
    }
}

fn parse_label(value: &str) -> Result<(String, String), String> {
    match value.split_once('=') {
        Some((key, label_value)) if !key.is_empty() => Ok((key.to_string(), label_value.to_string())),
        _ => Err("a label must be key=value".into()),
    }
}
