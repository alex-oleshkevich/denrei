#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use clap::Parser;
use denrei_client::login::{Credential, Credentials, prepare_directory, read_credentials, write_credentials};
use denrei_runner::options::{Cli, Command, RunOptions, base_url, credential_key};
use denrei_runner::runner::{Timing, run};
use futures_util::{SinkExt, StreamExt};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::http::StatusCode;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::{WebSocketStream, accept_hdr_async};

const ACCESS_TOKEN: &str = "dr_at_stored";
const NAME: &str = "laptop";
const FAR_FUTURE: i64 = i64::MAX;
const LIMIT: Duration = Duration::from_secs(10);
const SETTLE: Duration = Duration::from_millis(600);
const UNAUTHORIZED: StatusCode = StatusCode::UNAUTHORIZED;

type HostSocket = WebSocketStream<TcpStream>;

struct Home {
    root: PathBuf,
    key: String,
}

impl Home {
    fn new(options: &RunOptions) -> Self {
        let port = options.url.port().unwrap();
        let home = Self {
            root: std::env::temp_dir().join(format!("denrei-runner-home-{}-{port}", std::process::id())),
            key: credential_key(&options.url, NAME),
        };
        home.write(ACCESS_TOKEN, "dr_rt_stored", FAR_FUTURE);

        home
    }

    fn file(&self) -> PathBuf {
        self.root.join("denrei").join("runners.json")
    }

    fn write(&self, access_token: &str, refresh_token: &str, expires_at: i64) {
        let mut credentials = Credentials::new();
        credentials.insert(
            self.key.clone(),
            Credential {
                access_token: access_token.to_owned(),
                refresh_token: refresh_token.to_owned(),
                expires_at,
            },
        );
        prepare_directory(&self.file()).unwrap();
        write_credentials(&self.file(), &credentials).unwrap();
    }

    fn access_token(&self) -> String {
        read_credentials(&self.file()).unwrap()[&self.key].access_token.clone()
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

async fn host() -> (TcpListener, RunOptions, Home) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let options = options(&url, &["cat"]);
    let home = Home::new(&options);

    (listener, options, home)
}

fn options(url: &str, agent: &[&str]) -> RunOptions {
    let mut arguments = vec![
        "denrei-runner",
        "run",
        "--url",
        url,
        "--name",
        NAME,
        "--label",
        "team=infra",
        "--",
    ];
    arguments.extend(agent);

    match Cli::parse_from(arguments).command {
        Command::Run(options) => options,
        Command::Login(_) => unreachable!("the arguments say run"),
    }
}

fn binary(options: &RunOptions, home: &Home, agent: &[&str]) -> tokio::process::Command {
    let mut command = tokio::process::Command::new(env!("CARGO_BIN_EXE_denrei-runner"));
    command
        .args(["run", "--url", options.url.as_str(), "--name", NAME, "--"])
        .args(agent)
        .env("XDG_CONFIG_HOME", &home.root)
        .env("DENREI_TOKEN", "dr_key_test")
        .env("PATH", "/usr/bin:/bin")
        .env("HOME", "/tmp/runner-home")
        .stdout(Stdio::null())
        .kill_on_drop(true);

    command
}

#[expect(deprecated, reason = "the only ring provider rustls 0.23.48 offers")]
fn install_crypto_provider() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

async fn answer_refresh(listener: &TcpListener, accepted_refresh_token: &str) -> String {
    let (mut stream, _) = listener.accept().await.unwrap();
    let mut received = String::new();
    let mut chunk = [0; 1024];
    while !received.ends_with("dr_rt_stored") && !received.ends_with("dr_rt_rotated") {
        let read = stream.read(&mut chunk).await.unwrap();
        received.push_str(&String::from_utf8_lossy(&chunk[..read]));
    }
    let (status, body) = if received.ends_with(accepted_refresh_token) {
        (
            "200 OK",
            r#"{"access_token":"dr_at_new","refresh_token":"dr_rt_new","expires_in":3600}"#,
        )
    } else {
        ("400 Bad Request", r#"{"error":"invalid_grant"}"#)
    };
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes()).await.unwrap();
    stream.shutdown().await.unwrap();

    received
}

fn shell(script: &str) -> Vec<String> {
    vec!["sh".into(), "-c".into(), script.into()]
}

async fn accept(listener: &TcpListener) -> (HostSocket, Request) {
    let (stream, _) = listener.accept().await.unwrap();
    let mut seen = None;
    let socket = accept_hdr_async(stream, |request: &Request, response: Response| {
        seen = Some(request.clone());
        Ok(response)
    })
    .await
    .unwrap();

    (socket, seen.unwrap())
}

async fn refuse(listener: &TcpListener, status: StatusCode) {
    refuse_after(listener, status, || {}).await;
}

async fn refuse_after(listener: &TcpListener, status: StatusCode, before_answering: impl FnOnce()) {
    let (stream, _) = listener.accept().await.unwrap();
    before_answering();
    let _ = accept_hdr_async(stream, |_: &Request, _: Response| {
        let mut response = ErrorResponse::new(Some(status.to_string()));
        *response.status_mut() = status;
        Err(response)
    })
    .await;
}

async fn close_with(socket: &mut HostSocket, code: u16) {
    let frame = CloseFrame {
        code: code.into(),
        reason: "".into(),
    };
    socket.send(Message::Close(Some(frame))).await.unwrap();
    while let Some(Ok(_)) = socket.next().await {}
}

fn runs(path: &Path) -> usize {
    std::fs::read_to_string(path)
        .map(|text| text.lines().count())
        .unwrap_or(0)
}

async fn started(path: &Path, count: usize) {
    timeout(LIMIT, async {
        while runs(path) < count {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
}

#[tokio::test]
async fn sends_the_key_and_hello_then_pipes_lines_both_ways() {
    // GIVEN a host that accepts WHEN the runner connects THEN it sends the key and the hello, and frames reach the agent and come back (AC-4)
    let (listener, options, home) = host().await;
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    let (mut socket, request) = accept(&listener).await;
    assert_eq!(request.uri().path(), "/runner/ws");
    assert_eq!(request.headers()["authorization"], format!("Bearer {ACCESS_TOKEN}"));
    let hello = URL_SAFE_NO_PAD
        .decode(request.headers()["denrei-runner"].as_bytes())
        .unwrap();
    let hello: serde_json::Value = serde_json::from_slice(&hello).unwrap();
    assert!(hello.get("agent").is_none());
    assert_eq!(hello["name"], "laptop");
    assert_eq!(hello["labels"][0], format!("os={}", std::env::consts::OS));
    assert_eq!(hello["labels"][1], format!("arch={}", std::env::consts::ARCH));
    assert_eq!(hello["labels"][2], "team=infra");

    socket.send(Message::text(r#"{"jsonrpc":"2.0","id":1}"#)).await.unwrap();
    let echoed = timeout(LIMIT, socket.next()).await.unwrap().unwrap().unwrap();
    assert_eq!(echoed, Message::text(r#"{"jsonrpc":"2.0","id":1}"#));

    close_with(&mut socket, 4403).await;
    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
}

#[tokio::test]
async fn exits_with_the_agent_code_and_reports_it() {
    // GIVEN an agent that exits with 3 WHEN it ends THEN the runner closes with "agent exited (code 3)" and exits 3 (AC-4)
    let (listener, mut options, home) = host().await;
    options.agent_command = shell("exit 3");
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    let (mut socket, _) = accept(&listener).await;
    let close = timeout(LIMIT, async {
        loop {
            if let Message::Close(frame) = socket.next().await.unwrap().unwrap() {
                break frame.unwrap();
            }
        }
    })
    .await
    .unwrap();

    assert_eq!(u16::from(close.code), 1000);
    assert_eq!(close.reason.as_str(), "agent exited (code 3)");
    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 3);
}

#[tokio::test]
async fn sends_the_last_agent_output_before_closing() {
    // GIVEN an agent that prints a line and exits WHEN it ends THEN the line arrives before the close frame (AC-4)
    let (listener, mut options, home) = host().await;
    options.agent_command = shell("echo '{\"last\":1}'");
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    let (mut socket, _) = accept(&listener).await;
    let first = timeout(LIMIT, socket.next()).await.unwrap().unwrap().unwrap();

    assert_eq!(first, Message::text(r#"{"last":1}"#));
    while let Ok(Some(Ok(_))) = timeout(LIMIT, socket.next()).await {}
    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 0);
}

#[tokio::test]
async fn exits_128_plus_the_signal_when_a_signal_ends_the_agent() {
    // GIVEN an agent killed by signal 9 WHEN it ends THEN the runner exits 137 (AC-4)
    let (listener, mut options, home) = host().await;
    options.agent_command = shell("kill -9 $$");
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    let (mut socket, _) = accept(&listener).await;
    while let Ok(Some(Ok(_))) = timeout(LIMIT, socket.next()).await {}

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 137);
}

#[tokio::test]
async fn a_rejected_attempt_starts_no_agent_and_stops() {
    // GIVEN a host that answers 401 WHEN the runner connects THEN no agent starts and the runner exits (AC-5)
    let (listener, mut options, home) = host().await;
    let marker = std::env::temp_dir().join(format!("denrei-runner-refused-{}", std::process::id()));
    options.agent_command = shell(&format!("echo started >> {}; cat", marker.display()));
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    refuse(&listener, UNAUTHORIZED).await;
    answer_refresh(&listener, "dr_rt_stored").await;
    refuse(&listener, UNAUTHORIZED).await;

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
    assert_eq!(runs(&marker), 0);
}

#[tokio::test]
async fn reconnects_after_a_drop_and_starts_a_fresh_agent() {
    // GIVEN a dropped connection WHEN the runner backs off THEN it reconnects and starts the agent again (AC-5)
    let (listener, mut options, home) = host().await;
    let marker = std::env::temp_dir().join(format!("denrei-runner-reconnect-{}", std::process::id()));
    options.agent_command = shell(&format!("echo started >> {}; cat", marker.display()));
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    let (first, _) = accept(&listener).await;
    started(&marker, 1).await;
    drop(first);
    let (mut second, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
    started(&marker, 2).await;
    close_with(&mut second, 4409).await;

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
    assert_eq!(runs(&marker), 2);
    let _ = std::fs::remove_file(&marker);
}

#[tokio::test]
async fn a_silent_host_makes_the_runner_reconnect() {
    // GIVEN a host that sends nothing for the ping timeout WHEN it passes THEN the runner reconnects (AC-5)
    let (listener, options, home) = host().await;
    let timing = Timing {
        ping_timeout: Duration::from_millis(200),
        ..Timing::default()
    };
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &timing).await });

    let (_silent, _) = accept(&listener).await;
    let (mut second, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
    close_with(&mut second, 4409).await;

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
}

#[tokio::test]
async fn an_agent_line_over_the_limit_stops_the_agent() {
    // GIVEN an agent that writes 300000 bytes with no newline WHEN read THEN the runner stops (AC-18)
    let (listener, mut options, home) = host().await;
    options.agent_command = shell("head -c 300000 /dev/zero | tr '\\0' a; sleep 30");
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    let (mut socket, _) = accept(&listener).await;
    while let Ok(Some(Ok(_))) = timeout(LIMIT, socket.next()).await {}

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
}

#[tokio::test]
async fn refuses_a_user_label_that_the_runner_sets() {
    // GIVEN --label os=x WHEN run THEN the runner exits 2 without connecting (AC-18)
    let mut options = options("http://127.0.0.1:1", &["cat"]);
    options.labels.push(("os".into(), "x".into()));

    assert_eq!(run(&options, Path::new("unused"), &Timing::default()).await, 2);
}

#[tokio::test]
async fn the_agent_never_sees_denrei_token() {
    // GIVEN DENREI_TOKEN in the environment and a stored sign-in WHEN the agent prints its environment THEN no line carries DENREI_TOKEN= or the stored access token, and PATH and HOME arrive (AC-1, AC-2, AC-51)
    let (listener, options, home) = host().await;
    let mut runner = binary(&options, &home, &["sh", "-c", "env; echo done; cat"])
        .spawn()
        .unwrap();

    let (mut socket, _) = accept(&listener).await;
    let mut lines = Vec::new();
    timeout(LIMIT, async {
        while let Some(Ok(Message::Text(line))) = socket.next().await {
            if line.as_str() == "done" {
                break;
            }
            lines.push(line.to_string());
        }
    })
    .await
    .unwrap();

    assert!(
        !lines
            .iter()
            .any(|line| line.contains("DENREI_TOKEN=") || line.contains(ACCESS_TOKEN))
    );
    assert!(lines.contains(&"PATH=/usr/bin:/bin".to_string()));
    assert!(lines.contains(&"HOME=/tmp/runner-home".to_string()));

    close_with(&mut socket, 4403).await;
    timeout(LIMIT, runner.wait()).await.unwrap().unwrap();
}

#[tokio::test]
async fn retries_once_with_a_rotated_token() {
    // GIVEN a host that answers 401 and a credentials file rewritten before the second attempt WHEN the runner retries THEN it sends the new token and starts the agent (AC-41)
    install_crypto_provider();
    let (listener, mut options, home) = host().await;
    let marker = std::env::temp_dir().join(format!("denrei-runner-rotated-{}", std::process::id()));
    options.agent_command = shell(&format!("echo started >> {}; cat", marker.display()));
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    refuse_after(&listener, UNAUTHORIZED, || {
        home.write("dr_at_rotated", "dr_rt_rotated", FAR_FUTURE);
    })
    .await;
    answer_refresh(&listener, "dr_rt_rotated").await;
    let (mut socket, request) = timeout(LIMIT, accept(&listener)).await.unwrap();
    started(&marker, 1).await;

    assert_eq!(request.headers()["authorization"], "Bearer dr_at_new");
    close_with(&mut socket, 4403).await;
    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
    let _ = std::fs::remove_file(&marker);
}

#[tokio::test]
async fn a_second_401_exits_1_and_says_how_to_sign_in_again() {
    // GIVEN a host that answers 401 twice WHEN the binary runs THEN it exits 1 and stderr has the sign-in hint (AC-42)
    let (listener, options, home) = host().await;
    let runner = binary(&options, &home, &["cat"])
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();

    refuse(&listener, UNAUTHORIZED).await;
    answer_refresh(&listener, "dr_rt_stored").await;
    refuse(&listener, UNAUTHORIZED).await;

    assert_sign_in_hint(runner, &options).await;
}

#[tokio::test]
async fn a_4401_close_exits_1_and_says_how_to_sign_in_again() {
    // GIVEN a host that closes the socket with 4401 WHEN the binary runs THEN it exits 1 and stderr has the sign-in hint (AC-42)
    let (listener, options, home) = host().await;
    let runner = binary(&options, &home, &["cat"])
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();

    let (mut socket, _) = accept(&listener).await;
    close_with(&mut socket, 4401).await;

    assert_sign_in_hint(runner, &options).await;
}

#[tokio::test]
async fn refreshes_while_connected() {
    // GIVEN an expired stored token and refresh_every of 200 ms WHEN the runner connects THEN one refresh request is posted and runners.json holds the new access token (AC-43)
    install_crypto_provider();
    let (listener, options, home) = host().await;
    home.write(ACCESS_TOKEN, "dr_rt_stored", 0);
    let timing = Timing {
        refresh_every: Duration::from_millis(200),
        ..Timing::default()
    };
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &timing).await });

    let request = timeout(LIMIT, answer_refresh(&listener, "dr_rt_stored")).await.unwrap();
    let (mut socket, _) = timeout(LIMIT, accept(&listener)).await.unwrap();

    assert!(request.contains("grant_type=refresh_token"));
    assert!(timeout(SETTLE, listener.accept()).await.is_err());
    assert_eq!(home.access_token(), "dr_at_new");
    close_with(&mut socket, 4403).await;
    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
}

async fn assert_sign_in_hint(runner: tokio::process::Child, options: &RunOptions) {
    let output = timeout(LIMIT, runner.wait_with_output()).await.unwrap().unwrap();
    let hint = format!(
        "Sign in again: denrei-runner login --url {} --name {NAME}",
        base_url(&options.url)
    );

    assert_eq!(output.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&output.stderr).contains(&hint));
}
