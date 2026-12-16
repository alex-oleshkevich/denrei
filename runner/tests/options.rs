use clap::Parser;
use denrei_runner::options::{Cli, Command, LoginOptions, RunOptions, credential_key, parse_name};
use url::Url;

const IMAGE: &str = "denrei-agent-claude:0.117.1";
const URL: &str = "https://denrei.dev";

fn parse_run(arguments: &[&str]) -> Result<RunOptions, clap::Error> {
    let cli = Cli::try_parse_from(["denrei-runner", "run"].into_iter().chain(arguments.iter().copied()))?;

    match cli.command {
        Command::Run(options) => Ok(options),
        Command::Login(_) => unreachable!("the arguments say run"),
    }
}

fn parse(url: &str) -> Result<RunOptions, clap::Error> {
    parse_run(&[
        "--url",
        url,
        "--name",
        "laptop",
        "--label",
        "team=infra",
        "--label",
        "os=linux",
        "--workspace",
        "/tmp/app",
        "--image",
        IMAGE,
        "--env",
        "A",
        "--env",
        "B",
    ])
}

#[test]
fn accepts_https_and_reads_every_option() {
    // GIVEN https and all options WHEN parsed THEN each field is set (AC-18)
    let options = parse("https://denrei.dev").unwrap();

    assert_eq!(options.name.as_deref(), Some("laptop"));
    assert_eq!(options.workspace.to_str(), Some("/tmp/app"));
    assert_eq!(options.image, IMAGE);
    assert_eq!(options.env, ["A", "B"]);
    assert_eq!(options.max_running, 2);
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

// The sandbox needs a workspace and an image.
// GIVEN run with no --workspace, then run with no --image
// WHEN the arguments are parsed
// THEN both are refused
#[test]
fn requires_workspace_and_image() {
    assert!(parse_run(&["--url", URL, "--image", IMAGE]).is_err());
    assert!(parse_run(&["--url", URL, "--workspace", "/tmp/app"]).is_err());
}

// A runner runs 1 to 16 sessions at once.
// GIVEN run with no --max-running
// WHEN the arguments are parsed
// THEN max_running is 2
// AND --max-running 0 and 17 are refused, 1 and 16 are accepted
#[test]
fn max_running_is_1_to_16() {
    let with = |value: &str| {
        parse_run(&[
            "--url",
            URL,
            "--workspace",
            "/tmp/app",
            "--image",
            IMAGE,
            "--max-running",
            value,
        ])
    };

    assert_eq!(parse(URL).unwrap().max_running, 2);
    for value in ["0", "17"] {
        assert!(with(value).is_err(), "{value}");
    }
    for value in ["1", "16"] {
        assert!(with(value).is_ok(), "{value}");
    }
}

// GIVEN run with no --cpus and no --memory, then run with --cpus 4 --memory 8g
// WHEN the arguments are parsed
// THEN cpus is "2" and memory is "4g" for the first
// AND cpus is "4" and memory is "8g" for the second
#[test]
fn cpus_and_memory_default_to_2_and_4g() {
    let with_limits = parse_run(&[
        "--url",
        URL,
        "--workspace",
        "/tmp/app",
        "--image",
        IMAGE,
        "--cpus",
        "4",
        "--memory",
        "8g",
    ])
    .unwrap();
    let defaults = parse(URL).unwrap();

    assert_eq!((defaults.cpus.as_str(), defaults.memory.as_str()), ("2", "4g"));
    assert_eq!((with_limits.cpus.as_str(), with_limits.memory.as_str()), ("4", "8g"));
}

#[test]
fn refuses_a_label_without_a_key_or_equals() {
    for label in ["novalue", "=value"] {
        let result = parse_run(&[
            "--url",
            URL,
            "--name",
            "n",
            "--workspace",
            "/tmp/app",
            "--image",
            IMAGE,
            "--label",
            label,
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
