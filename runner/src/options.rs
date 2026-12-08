use std::collections::BTreeMap;

use clap::Parser;
use url::{Host, Url};

#[derive(Debug, Parser)]
#[command(name = "denrei-runner", about = "Connect a local ACP agent to Denrei")]
pub struct Options {
    /// Denrei address, e.g. https://denrei.dev; http is accepted only for a loopback host
    #[arg(long, value_parser = parse_url)]
    pub url: Url,

    /// Agent name; created on first connect
    #[arg(long)]
    pub agent: String,

    /// Runner name
    #[arg(long)]
    pub name: String,

    /// Label as key=value; repeat for more
    #[arg(long = "label", value_parser = parse_label)]
    pub labels: Vec<(String, String)>,

    /// Command that starts the agent, after `--`
    #[arg(last = true, required = true)]
    pub agent_command: Vec<String>,
}

impl Options {
    pub fn label_map(&self) -> BTreeMap<String, String> {
        self.labels.iter().cloned().collect()
    }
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
