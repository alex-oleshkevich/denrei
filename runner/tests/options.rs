use clap::Parser;
use denrei_runner::options::Options;

fn parse(url: &str) -> Result<Options, clap::Error> {
    Options::try_parse_from([
        "denrei-runner",
        "--url",
        url,
        "--agent",
        "Builder",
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
    ])
}

#[test]
fn accepts_https_and_reads_every_option() {
    // GIVEN https and all options WHEN parsed THEN each field is set (AC-18)
    let options = parse("https://denrei.dev").unwrap();

    assert_eq!(options.agent, "Builder");
    assert_eq!(options.name, "laptop");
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
    let result = Options::try_parse_from([
        "denrei-runner",
        "--url",
        "https://denrei.dev",
        "--agent",
        "Builder",
        "--name",
        "laptop",
    ]);

    assert!(result.is_err());
}

#[test]
fn refuses_a_label_without_a_key_or_equals() {
    for label in ["novalue", "=value"] {
        let result = Options::try_parse_from([
            "denrei-runner",
            "--url",
            "https://denrei.dev",
            "--agent",
            "A",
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
