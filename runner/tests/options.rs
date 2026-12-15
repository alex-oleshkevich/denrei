use clap::Parser;
use denrei_runner::options::{Cli, Command, LoginOptions, RunOptions, credential_key, parse_name};
use url::Url;

fn parse(url: &str) -> Result<RunOptions, clap::Error> {
    let cli = Cli::try_parse_from([
        "denrei-runner",
        "run",
        "--url",
        url,
        "--name",
        "laptop",
        "--label",
        "team=infra",
        "--label",
        "os=linux",
        "--",
        "npx",
        "-y",
        "agent",
    ])?;

    match cli.command {
        Command::Run(options) => Ok(options),
        Command::Login(_) => unreachable!("the arguments say run"),
    }
}

#[test]
fn accepts_https_and_reads_every_option() {
    // GIVEN https and all options WHEN parsed THEN each field is set (AC-18)
    let options = parse("https://denrei.dev").unwrap();

    assert_eq!(options.name.as_deref(), Some("laptop"));
    assert_eq!(options.agent_command, ["npx", "-y", "agent"]);
    assert_eq!(options.label_map().len(), 2);
    assert_eq!(options.label_map()["team"], "infra");
}

#[test]
fn accepts_http_for_loopback_hosts() {
    // GIVEN http on a loopback host WHEN parsed THEN it is accepted (AC-18)
    for url in ["http://localhost:8040", "http://127.0.0.1:8040", "http://[::1]:8040"] {
        assert!(parse(url).is_ok(), "{url}");
    }
}

#[test]
fn refuses_http_for_other_hosts_and_other_schemes() {
    // GIVEN http on a non-loopback host or another scheme WHEN parsed THEN it is refused (AC-18)
    for url in [
        "http://example.com",
        "http://10.0.0.5:8040",
        "ftp://localhost",
        "ws://localhost",
    ] {
        assert!(parse(url).is_err(), "{url}");
    }
}

#[test]
fn requires_the_agent_command() {
    let result = Cli::try_parse_from([
        "denrei-runner",
        "run",
        "--url",
        "https://denrei.dev",
        "--name",
        "laptop",
    ]);

    assert!(result.is_err());
}

#[test]
fn refuses_a_label_without_a_key_or_equals() {
    for label in ["novalue", "=value"] {
        let result = Cli::try_parse_from([
            "denrei-runner",
            "run",
            "--url",
            "https://denrei.dev",
            "--name",
            "n",
            "--label",
            label,
            "--",
            "cmd",
        ]);

        assert!(result.is_err(), "{label}");
    }
}

#[test]
fn login_reads_the_device_flag_and_defaults_the_name() {
    // GIVEN login with --device and no --name WHEN parsed THEN device is set and the name is left for the host name (AC-49)
    let cli = Cli::try_parse_from(["denrei-runner", "login", "--url", "https://denrei.dev", "--device"]).unwrap();

    let Command::Login(LoginOptions { device, name, .. }) = cli.command else {
        panic!("expected login");
    };
    assert!(device);
    assert_eq!(name, None);
}

#[test]
fn names_follow_the_servers_rule() {
    // GIVEN names the server accepts and refuses WHEN parsed THEN the same ones pass (AC-49)
    for name in ["laptop", "a", "Build_1.x-2", &"a".repeat(64)] {
        assert!(parse_name(name).is_ok(), "{name}");
    }
    for name in ["", "-laptop", "my laptop", "naïve", &"a".repeat(65)] {
        assert!(parse_name(name).is_err(), "{name}");
    }
}

#[test]
fn the_credential_key_is_the_url_without_a_trailing_slash_and_the_name() {
    // GIVEN a URL parsed with a trailing slash WHEN the key is built THEN it reads "<url> <name>" (AC-49)
    let url = Url::parse("https://denrei.dev").unwrap();

    assert_eq!(credential_key(&url, "laptop"), "https://denrei.dev laptop");
}
