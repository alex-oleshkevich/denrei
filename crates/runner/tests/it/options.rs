use clap::Parser;
use denrei_runner::options::{Cli, Command, RunOptions, parse_name};

const IMAGE: &str = "denrei-agent-claude:0.117.1";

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
        "--sandbox",
        "docker",
        "--env",
        "A",
        "--env",
        "B",
        "--",
        IMAGE,
    ])
}

#[test]
fn login_and_run_default_to_denrei() -> Result<(), clap::Error> {
    let cli = Cli::try_parse_from(["denrei-runner", "login"])?;
    let Command::Login(login) = cli.command else {
        unreachable!("the arguments say login")
    };
    assert_eq!(login.url.as_str(), "https://denrei.dev/");
    assert_eq!(parse_run(&["--", "/bin/true"])?.url, login.url);
    Ok(())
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
fn names_follow_the_servers_rule() {
    // GIVEN names the server accepts and refuses WHEN parsed THEN the same ones pass (AC-49)
    for name in ["laptop", "a", "Build_1.x-2", &"a".repeat(64)] {
        assert!(parse_name(name).is_ok(), "{name}");
    }
    for name in ["", "-laptop", "my laptop", "naïve", &"a".repeat(65)] {
        assert!(parse_name(name).is_err(), "{name}");
    }
}
