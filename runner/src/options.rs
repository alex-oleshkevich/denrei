use std::collections::BTreeMap;
use std::path::PathBuf;

use clap::{Parser, Subcommand};
use denrei_client::protocol::{MAX_RUNNING, is_runner_name};
use tokio::process::Command as Process;
use url::{Host, Url};

#[derive(Debug, Parser)]
#[command(name = "denrei-runner", about = "Run a Denrei agent on this machine")]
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
}

#[derive(Debug, Parser)]
pub struct LoginOptions {
    /// Denrei address, e.g. https://denrei.dev; http is accepted only for a loopback host
    #[arg(long, value_parser = parse_url)]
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
    /// Denrei address, e.g. https://denrei.dev; http is accepted only for a loopback host
    #[arg(long, value_parser = parse_url)]
    pub url: Url,

    /// Runner name the sign-in was made for; defaults to the host name
    #[arg(long, value_parser = parse_name)]
    pub name: Option<String>,

    /// Label as key=value; repeat for more
    #[arg(long = "label", value_parser = parse_label)]
    pub labels: Vec<(String, String)>,

    /// Working directory for private sessions under DIR/sessions/<uuid>; created if missing
    #[arg(long, value_name = "DIR")]
    pub workspace: PathBuf,

    /// Agent image, e.g. denrei-agent-claude:0.117.1; restart the runner to change it
    #[arg(long)]
    pub image: String,

    /// Variable passed to the agent by name, never with its value; repeat for more
    #[arg(long = "env", value_name = "NAME")]
    pub env: Vec<String>,

    /// Sessions that may run a turn at once, 1 to 16
    #[arg(long, default_value_t = 2, value_parser = clap::value_parser!(u8).range(1..=i64::from(MAX_RUNNING)))]
    pub max_running: u8,

    /// CPUs each session container may use, as Docker's --cpus
    #[arg(long, default_value = "2")]
    pub cpus: String,

    /// Memory each session container may use, as Docker's --memory
    #[arg(long, default_value = "4g")]
    pub memory: String,
}

impl RunOptions {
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
