#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

mod common;

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use clap::Parser;
use common::{DOCKER_OK, Scratch, fake_docker, git_repo};
use denrei_client::login::{Credential, Credentials, prepare_directory, read_credentials, write_credentials};
use denrei_client::protocol::MAX_LIVE_SESSIONS;
use denrei_runner::options::{Cli, Command, RunOptions, base_url, credential_key};
use denrei_runner::runner::{Timing, run};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::process::Child;
use tokio::time::{Instant, sleep, timeout};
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
const SENDS_PER_SECOND: usize = 40;
const WINDOW_TOLERANCE: Duration = Duration::from_millis(900);
const BURST_SESSIONS: usize = 45;
const LIVE_SESSIONS_PAST_THE_CAP: usize = MAX_LIVE_SESSIONS + 1;
const RECONNECT_CLOSE: u16 = 1012;
const POLL: Duration = Duration::from_millis(20);
const UNAUTHORIZED: StatusCode = StatusCode::UNAUTHORIZED;
const TOO_MANY_REQUESTS: StatusCode = StatusCode::TOO_MANY_REQUESTS;
const IMAGE: &str = "denrei-agent-claude:0.117.1";
const REMOVAL_IN_PROGRESS_DOCKER: &str = r#"#!/bin/sh
echo "$@" >> "$0.log"
[ -e "$0.gone" ] && exit 0
case "$1 $4" in
  "rm "*) echo "Error response from daemon: removal of container is already in progress" >&2; exit 1 ;;
  "ps name="*) touch "$0.gone"; echo 4f1c2a9e ;;
esac
"#;
const HELLO_ANSWER: &str = r#"{"jsonrpc":"2.0","id":1,"result":{"sessions":[]}}"#;
const OVER_THE_LIMIT: usize = 6 * 1024 * 1024;
const SESSION_ID: &str = "0192f0a0-1111-7000-8000-000000000001";
const PROMPT_ID: &str = "0192f0a0-2222-7000-8000-000000000002";
const NEXT_PROMPT_ID: &str = "0192f0a0-3333-7000-8000-000000000003";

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
    install_crypto_provider();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let options = options(&url);
    let home = Home::new(&options);

    (listener, options, home)
}

fn options(url: &str) -> RunOptions {
    let arguments = [
        "denrei-runner",
        "run",
        "--url",
        url,
        "--name",
        NAME,
        "--label",
        "team=infra",
        "--workspace",
        "/tmp",
        "--image",
        IMAGE,
    ];

    match Cli::parse_from(arguments).command {
        Command::Run(options) => options,
        Command::Login(_) => unreachable!("the arguments say run"),
    }
}

async fn binary(options: &RunOptions, home: &Home) -> (Child, Scratch) {
    let scratch = Scratch::new(&format!("connect-{}", options.url.port().unwrap()));
    let path = fake_docker(&scratch, DOCKER_OK);
    let workspace = scratch.root.join("workspace");
    std::fs::create_dir_all(&workspace).unwrap();
    git_repo(&workspace, 1).await;

    let runner = tokio::process::Command::new(env!("CARGO_BIN_EXE_denrei-runner"))
        .args(["run", "--url", options.url.as_str(), "--name", NAME])
        .arg("--workspace")
        .arg(&workspace)
        .args(["--image", IMAGE])
        .env("XDG_CONFIG_HOME", &home.root)
        .env("XDG_DATA_HOME", scratch.root.join("data"))
        .env("HOME", &scratch.root)
        .env("PATH", path)
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .unwrap();

    (runner, scratch)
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

async fn answer_me(listener: &TcpListener, name: &str) {
    let (mut stream, _) = listener.accept().await.unwrap();
    let mut received = String::new();
    let mut chunk = [0; 1024];
    while !received.contains("\r\n\r\n") {
        let read = stream.read(&mut chunk).await.unwrap();
        received.push_str(&String::from_utf8_lossy(&chunk[..read]));
    }
    let body = json!({ "name": name }).to_string();
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes()).await.unwrap();
    stream.shutdown().await.unwrap();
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
    close_with_reason(socket, code, "").await;
}

async fn close_with_reason(socket: &mut HostSocket, code: u16, reason: &str) {
    let frame = CloseFrame {
        code: code.into(),
        reason: reason.into(),
    };
    socket.send(Message::Close(Some(frame))).await.unwrap();
    while let Some(Ok(_)) = socket.next().await {}
}

async fn first_text(socket: &mut HostSocket) -> String {
    timeout(LIMIT, async {
        loop {
            if let Message::Text(text) = socket.next().await.unwrap().unwrap() {
                break text.to_string();
            }
        }
    })
    .await
    .unwrap()
}

async fn hello_back(socket: &mut HostSocket) {
    first_text(socket).await;
    socket.send(Message::text(HELLO_ANSWER)).await.unwrap();
}

// GIVEN a host that accepts the connection
// WHEN the runner connects
// THEN the upgrade carries "Authorization: Bearer dr_at_stored" and no denrei-runner header
// AND the first text frame is a runner/hello request with the name, the labels, the version and max_running 2
#[tokio::test]
async fn sends_the_key_then_the_hello_message() {
    let (listener, options, home) = host().await;
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    let (mut socket, request) = accept(&listener).await;
    let hello = first_text(&mut socket).await;

    assert_eq!(request.uri().path(), "/runner/ws");
    assert_eq!(request.headers()["authorization"], format!("Bearer {ACCESS_TOKEN}"));
    assert!(request.headers().get("denrei-runner").is_none());
    assert_eq!(
        serde_json::from_str::<Value>(&hello).unwrap(),
        json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "runner/hello",
            "params": {
                "name": "laptop",
                "labels": [
                    format!("os={}", std::env::consts::OS),
                    format!("arch={}", std::env::consts::ARCH),
                    "team=infra",
                ],
                "runner_version": "0.3.0",
                "max_running": 2,
                "running": [],
            },
        })
    );

    close_with(&mut socket, 4403).await;
    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
}

// GIVEN a host that answers the hello
// WHEN it then sends one 6 MiB text frame
// THEN the runner drops that connection
// AND connects again
#[tokio::test]
async fn a_message_over_5_mib_from_the_host_drops_the_connection() {
    let (listener, options, home) = host().await;
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    let (mut first, _) = accept(&listener).await;
    hello_back(&mut first).await;
    let _ = first.send(Message::text("a".repeat(OVER_THE_LIMIT))).await;
    let (mut second, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
    close_with(&mut second, 4409).await;

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
}

// GIVEN a host that answers the hello with -32602 "too many labels"
// WHEN the runner reads the answer
// THEN run returns 2
// AND the runner makes no second connection
#[tokio::test]
async fn a_refused_hello_exits_2() {
    let (listener, options, home) = host().await;
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    let (mut socket, _) = accept(&listener).await;
    first_text(&mut socket).await;
    let refusal = r#"{"jsonrpc":"2.0","id":1,"error":{"code":-32602,"message":"too many labels"}}"#;
    socket.send(Message::text(refusal)).await.unwrap();
    while let Some(Ok(_)) = socket.next().await {}

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 2);
    assert!(timeout(SETTLE, listener.accept()).await.is_err());
}

// GIVEN a host that closes 4426 "upgrade denrei-runner"
// WHEN the binary runs
// THEN it exits 1
// AND stderr says "upgrade denrei-runner"
#[tokio::test]
async fn a_4426_close_exits_1_and_says_to_upgrade() {
    let (listener, options, home) = host().await;
    let (runner, _scratch) = binary(&options, &home).await;

    let (mut socket, _) = accept(&listener).await;
    close_with_reason(&mut socket, 4426, "upgrade denrei-runner").await;

    let output = timeout(LIMIT, runner.wait_with_output()).await.unwrap().unwrap();
    assert_eq!(output.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&output.stderr).contains("upgrade denrei-runner"));
}

// GIVEN a host that closes 4429
// WHEN the runner sees the close
// THEN it connects again
// AND its first text frame is a runner/hello request
#[tokio::test]
async fn a_4429_close_reconnects_and_says_hello_again() {
    let (listener, options, home) = host().await;
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    let (mut first, _) = accept(&listener).await;
    close_with(&mut first, 4429).await;
    let (mut second, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
    let hello: Value = serde_json::from_str(&first_text(&mut second).await).unwrap();
    close_with(&mut second, 4409).await;

    assert_eq!(hello["method"], "runner/hello");
    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
}

// GIVEN a host that closes with 4401, 4403, 4409, 4422, 4426 and 1009 in turn
// WHEN the runner sees each close
// THEN run returns 1
// AND the runner makes no second connection within 600 ms
#[tokio::test]
async fn stop_codes_end_the_runner() {
    for code in [4401, 4403, 4409, 4422, 4426, 1009] {
        let (listener, options, home) = host().await;
        let credentials = home.file();
        let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

        let (mut socket, _) = accept(&listener).await;
        close_with(&mut socket, code).await;

        assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1, "{code}");
        assert!(timeout(SETTLE, listener.accept()).await.is_err(), "{code}");
    }
}

// GIVEN a host that answers the first upgrade with HTTP 429
// WHEN the runner sees the refusal
// THEN it connects again
#[tokio::test]
async fn a_429_at_the_upgrade_retries() {
    let (listener, options, home) = host().await;
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    refuse(&listener, TOO_MANY_REQUESTS).await;
    let (mut socket, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
    close_with(&mut socket, 4409).await;

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
}

// GIVEN a host that answers 401 while the credentials file is rewritten
// WHEN the runner retries once
// THEN the second upgrade carries the refreshed token "dr_at_new"
#[tokio::test]
async fn retries_once_with_a_rotated_token() {
    let (listener, options, home) = host().await;
    let credentials = home.file();
    let runner = tokio::spawn(async move { run(&options, &credentials, &Timing::default()).await });

    refuse_after(&listener, UNAUTHORIZED, || {
        home.write("dr_at_rotated", "dr_rt_rotated", FAR_FUTURE);
    })
    .await;
    answer_refresh(&listener, "dr_rt_rotated").await;
    let (mut socket, request) = timeout(LIMIT, accept(&listener)).await.unwrap();

    assert_eq!(request.headers()["authorization"], "Bearer dr_at_new");
    close_with(&mut socket, 4403).await;
    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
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
async fn refuses_a_user_label_that_the_runner_sets() {
    // GIVEN --label os=x WHEN run THEN the runner exits 2 without connecting (AC-18)
    let mut options = options("http://127.0.0.1:1");
    options.labels.push(("os".into(), "x".into()));

    assert_eq!(run(&options, Path::new("unused"), &Timing::default()).await, 2);
}

#[tokio::test]
async fn a_second_401_exits_1_and_says_how_to_sign_in_again() {
    // GIVEN a host that answers 401 twice WHEN the binary runs THEN it exits 1 and stderr has the sign-in hint (AC-42)
    let (listener, options, home) = host().await;
    let (runner, _scratch) = binary(&options, &home).await;

    refuse(&listener, UNAUTHORIZED).await;
    answer_refresh(&listener, "dr_rt_stored").await;
    refuse(&listener, UNAUTHORIZED).await;

    assert_sign_in_hint(runner, &options).await;
}

#[tokio::test]
async fn a_4401_close_exits_1_and_says_how_to_sign_in_again() {
    // GIVEN a host that closes the socket with 4401 WHEN the binary runs THEN it exits 1 and stderr has the sign-in hint (AC-42)
    let (listener, options, home) = host().await;
    let (runner, _scratch) = binary(&options, &home).await;

    let (mut socket, _) = accept(&listener).await;
    close_with(&mut socket, 4401).await;

    assert_sign_in_hint(runner, &options).await;
}

#[tokio::test]
async fn refreshes_while_connected() {
    // GIVEN an expired stored token and refresh_every of 200 ms WHEN the runner connects THEN one refresh request is posted and runners.json holds the new access token (AC-43)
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

fn request(id: u64, method: &str, params: &Value) -> String {
    json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }).to_string()
}

fn prompt_request(id: u64, session_id: &str) -> String {
    let params = json!({ "session_id": session_id, "prompt_id": PROMPT_ID, "text": "hi", "files": [] });

    request(id, "session/prompt", &params)
}

fn steer_request(id: u64, session_id: &str) -> String {
    let params = json!({ "session_id": session_id, "prompt_id": PROMPT_ID, "text": "stop", "files": [] });

    request(id, "session/steer", &params)
}

fn stop_request(id: u64, session_id: &str) -> String {
    request(id, "session/stop", &json!({ "session_id": session_id }))
}

async fn answer_of(socket: &mut HostSocket) -> Value {
    serde_json::from_str(&first_text(socket).await).unwrap()
}

async fn stop_runner(socket: &mut HostSocket, mut runner: Child) {
    close_with(socket, 4403).await;

    assert_eq!(timeout(LIMIT, runner.wait()).await.unwrap().unwrap().code(), Some(1));
}

fn docker_lines(scratch: &Scratch) -> Vec<String> {
    std::fs::read_to_string(scratch.root.join("bin").join("docker.log"))
        .unwrap()
        .lines()
        .map(str::to_owned)
        .collect()
}

fn started_containers(scratch: &Scratch) -> usize {
    docker_lines(scratch)
        .iter()
        .filter(|line| line.starts_with("run "))
        .count()
}

async fn wait_for_stop(scratch: &Scratch) {
    while !docker_lines(scratch).iter().any(|line| line.starts_with("stop ")) {
        sleep(POLL).await;
    }
}

async fn hello_running(socket: &mut HostSocket) -> Value {
    let hello: Value = serde_json::from_str(&first_text(socket).await).unwrap();

    hello["params"]["running"].clone()
}

// GIVEN a host that answers the hello, sends a session/prompt, and sends it again after the fake docker log shows the container stopped
// WHEN the runner answers both
// THEN both answers are {"jsonrpc":"2.0","id":<id>,"result":{}}
// AND the runner asks /api/me only once
// AND the fake docker log has exactly one line that starts with "run "
#[tokio::test]
async fn the_same_prompt_twice_starts_one_container() {
    let (listener, options, home) = host().await;
    let (runner, scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    hello_back(&mut socket).await;

    socket
        .send(Message::text(prompt_request(10, SESSION_ID)))
        .await
        .unwrap();
    let first = answer_of(&mut socket).await;
    timeout(LIMIT, answer_me(&listener, "Builder")).await.unwrap();
    let state = answer_of(&mut socket).await;
    timeout(LIMIT, wait_for_stop(&scratch)).await.unwrap();
    socket
        .send(Message::text(prompt_request(11, SESSION_ID)))
        .await
        .unwrap();
    let second = answer_of(&mut socket).await;

    assert_eq!(state["method"], "session/state");
    assert_eq!(first, json!({ "jsonrpc": "2.0", "id": 10, "result": {} }));
    assert_eq!(second, json!({ "jsonrpc": "2.0", "id": 11, "result": {} }));
    assert!(timeout(SETTLE, answer_me(&listener, "Builder")).await.is_err());
    assert_eq!(started_containers(&scratch), 1);
    stop_runner(&mut socket, runner).await;
}

// GIVEN a host that answers the hello, sends a session/prompt, and sends it again after the runner sent the session/state
// WHEN the runner answers both
// THEN the second answer is {"jsonrpc":"2.0","id":11,"result":{}}
// AND the next frame is the same session/state frame again
#[tokio::test]
async fn a_duplicate_prompt_after_its_turn_ended_gets_the_state_again() {
    let (listener, options, home) = host().await;
    let (runner, _scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    hello_back(&mut socket).await;

    socket
        .send(Message::text(prompt_request(10, SESSION_ID)))
        .await
        .unwrap();
    answer_of(&mut socket).await;
    timeout(LIMIT, answer_me(&listener, "Builder")).await.unwrap();
    let state = answer_of(&mut socket).await;
    socket
        .send(Message::text(prompt_request(11, SESSION_ID)))
        .await
        .unwrap();
    let second = answer_of(&mut socket).await;
    let resent = answer_of(&mut socket).await;
    stop_runner(&mut socket, runner).await;

    assert_eq!(state["method"], "session/state");
    assert_eq!(second, json!({ "jsonrpc": "2.0", "id": 11, "result": {} }));
    assert_eq!(resent, state);
}

// GIVEN a runner that was handed a prompt and whose first connection dropped before it sent the session/state
// WHEN the runner says hello again
// THEN the hello has running with that session
// AND after the host takes the session/state and the connection drops again, the next hello has running []
#[tokio::test]
async fn the_hello_lists_the_sessions_that_have_not_reported_a_state() {
    let (listener, options, home) = host().await;
    let (runner, _scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    let first = hello_running(&mut socket).await;
    socket
        .send(Message::text(prompt_request(10, SESSION_ID)))
        .await
        .unwrap();
    answer_of(&mut socket).await;
    timeout(LIMIT, answer_me(&listener, "Builder")).await.unwrap();
    close_with(&mut socket, RECONNECT_CLOSE).await;

    let (mut socket, _) = accept(&listener).await;
    let second = hello_running(&mut socket).await;
    socket.send(Message::text(HELLO_ANSWER)).await.unwrap();
    let state = answer_of(&mut socket).await;
    close_with(&mut socket, RECONNECT_CLOSE).await;

    let (mut socket, _) = accept(&listener).await;
    let third = hello_running(&mut socket).await;
    stop_runner(&mut socket, runner).await;

    assert_eq!(first, json!([]));
    assert_eq!(second, json!([SESSION_ID]));
    assert_eq!(state["method"], "session/state");
    assert_eq!(third, json!([]));
}

// GIVEN a host that sends 501 session/prompt requests for 501 sessions and reads every answer
// AND the stored sign-in is hidden until every session has failed to start, so none of them calls the host
// WHEN the connection drops and the runner says hello again
// THEN the hello has running with 500 session ids, the lowest ones
#[tokio::test]
async fn the_hello_lists_at_most_500_running_sessions() {
    let (listener, options, home) = host().await;
    let (mut runner, _scratch) = binary(&options, &home).await;
    let mut log = BufReader::new(runner.stderr.take().unwrap()).lines();
    let (mut socket, _) = accept(&listener).await;
    first_text(&mut socket).await;
    let stored_sign_in = std::fs::read(home.file()).unwrap();
    std::fs::remove_file(home.file()).unwrap();
    let sessions: Vec<String> = (0..LIVE_SESSIONS_PAST_THE_CAP)
        .map(|number| burst_id("1111", number))
        .collect();
    for (number, session_id) in sessions.iter().enumerate() {
        let params =
            json!({ "session_id": session_id, "prompt_id": burst_id("2222", number), "text": "hi", "files": [] });
        let frame = request(number as u64 + 10, "session/prompt", &params);
        socket.send(Message::text(frame)).await.unwrap();
    }
    timeout(LIMIT * 3, async {
        tokio::join!(
            async {
                for _ in &sessions {
                    first_text(&mut socket).await;
                }
            },
            async {
                let mut failed = 0;
                while failed < sessions.len() {
                    if log
                        .next_line()
                        .await
                        .unwrap()
                        .unwrap()
                        .contains("cannot start the session")
                    {
                        failed += 1;
                    }
                }
            }
        )
    })
    .await
    .unwrap();
    close_with(&mut socket, RECONNECT_CLOSE).await;
    std::fs::write(home.file(), stored_sign_in).unwrap();

    let (mut socket, _) = accept(&listener).await;
    let running = hello_running(&mut socket).await;
    stop_runner(&mut socket, runner).await;

    assert_eq!(running, json!(&sessions[..MAX_LIVE_SESSIONS]));
}

// GIVEN a host that answers the hello
// WHEN it sends a session/prompt with session_id "../x"
// THEN the answer is -32602 "invalid prompt"
// AND the fake docker log has no line that starts with "run "
#[tokio::test]
async fn a_prompt_with_a_bad_session_id_is_refused() {
    let (listener, options, home) = host().await;
    let (runner, scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    hello_back(&mut socket).await;

    socket.send(Message::text(prompt_request(7, "../x"))).await.unwrap();
    let answer = answer_of(&mut socket).await;
    stop_runner(&mut socket, runner).await;

    assert_eq!(
        answer,
        json!({ "jsonrpc": "2.0", "id": 7, "error": { "code": -32602, "message": "invalid prompt" } })
    );
    assert_eq!(started_containers(&scratch), 0);
}

// GIVEN a host that answers the hello
// WHEN it sends a session/steer for a session the runner never started
// THEN the answer, with the same id, says the steer is refused for that session and prompt
// AND the fake docker log has no line that starts with "run "
#[tokio::test]
async fn a_steer_for_an_unknown_session_is_refused() {
    let (listener, options, home) = host().await;
    let (runner, scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    hello_back(&mut socket).await;

    socket.send(Message::text(steer_request(8, SESSION_ID))).await.unwrap();
    let answer = answer_of(&mut socket).await;
    stop_runner(&mut socket, runner).await;

    let result = json!({ "session_id": SESSION_ID, "prompt_id": PROMPT_ID, "outcome": "refused" });
    assert_eq!(answer, json!({ "jsonrpc": "2.0", "id": 8, "result": result }));
    assert_eq!(started_containers(&scratch), 0);
}

// GIVEN a host that answers the hello
// WHEN it sends a session/steer with session_id "../x"
// THEN the answer is -32602 "invalid prompt"
#[tokio::test]
async fn a_steer_with_a_bad_session_id_is_refused() {
    let (listener, options, home) = host().await;
    let (runner, _scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    hello_back(&mut socket).await;

    socket.send(Message::text(steer_request(7, "../x"))).await.unwrap();
    let answer = answer_of(&mut socket).await;
    stop_runner(&mut socket, runner).await;

    assert_eq!(
        answer,
        json!({ "jsonrpc": "2.0", "id": 7, "error": { "code": -32602, "message": "invalid prompt" } })
    );
}

// GIVEN a host that answers the hello
// WHEN it sends a request "session/answer" with id 9
// THEN the answer is -32601 "Method not found"
#[tokio::test]
async fn an_unknown_request_gets_method_not_found() {
    let (listener, options, home) = host().await;
    let (runner, _scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    hello_back(&mut socket).await;

    socket
        .send(Message::text(request(9, "session/answer", &json!({}))))
        .await
        .unwrap();
    let answer = answer_of(&mut socket).await;
    stop_runner(&mut socket, runner).await;

    assert_eq!(
        answer,
        json!({ "jsonrpc": "2.0", "id": 9, "error": { "code": -32601, "message": "Method not found" } })
    );
}

fn burst_id(group: &str, number: usize) -> String {
    format!("0192f0a0-{group}-7000-8000-{number:012}")
}

async fn arrival_times(socket: &mut HostSocket, count: usize) -> Vec<Instant> {
    let mut times = Vec::new();
    while times.len() < count {
        first_text(socket).await;
        times.push(Instant::now());
    }

    times
}

async fn serve_identities(listener: &TcpListener, count: usize) {
    for _ in 0..count {
        answer_me(listener, "Builder").await;
    }
}

// GIVEN a host that answers the hello and then sends 45 session/prompt requests for 45 sessions at once
// WHEN the runner answers each and each session ends with a session/state error
// THEN the host receives 90 messages
// AND any 41 messages in a row span at least 900 ms
#[tokio::test]
async fn the_runner_sends_at_most_40_messages_in_one_second() {
    let (listener, options, home) = host().await;
    let (runner, _scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    hello_back(&mut socket).await;
    for number in 0..BURST_SESSIONS {
        let params = json!({
            "session_id": burst_id("1111", number),
            "prompt_id": burst_id("2222", number),
            "text": "hi",
            "files": [],
        });
        let frame = request(number as u64 + 10, "session/prompt", &params);
        socket.send(Message::text(frame)).await.unwrap();
    }

    let (_, times) = timeout(LIMIT * 3, async {
        tokio::join!(
            serve_identities(&listener, BURST_SESSIONS),
            arrival_times(&mut socket, 2 * BURST_SESSIONS)
        )
    })
    .await
    .unwrap();

    for burst in times.windows(SENDS_PER_SECOND + 1) {
        assert!(burst[SENDS_PER_SECOND] - burst[0] >= WINDOW_TOLERANCE);
    }
    stop_runner(&mut socket, runner).await;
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

// GIVEN a host that answers the hello
// WHEN it sends a session/stop for a session the runner never started
// THEN the answer is {"jsonrpc":"2.0","id":8,"result":{}}
// AND the next frame is a session/state idle with the stop reason "cancelled" for that session
// AND the fake docker log has no line that starts with "run "
#[tokio::test]
async fn a_stop_for_an_unknown_session_is_answered_and_reported_idle() {
    let (listener, options, home) = host().await;
    let (runner, scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    hello_back(&mut socket).await;

    socket.send(Message::text(stop_request(8, SESSION_ID))).await.unwrap();
    let answer = answer_of(&mut socket).await;
    let state = answer_of(&mut socket).await;
    stop_runner(&mut socket, runner).await;

    assert_eq!(answer, json!({ "jsonrpc": "2.0", "id": 8, "result": {} }));
    assert_eq!(state["method"], "session/state");
    assert_eq!(
        state["params"],
        json!({ "session_id": SESSION_ID, "state": "idle", "stop_reason": "cancelled" })
    );
    assert_eq!(started_containers(&scratch), 0);
}

// GIVEN a host that answers the hello
// WHEN it sends a session/stop whose session_id is "../x"
// THEN the answer, with the same id, is error -32602 "invalid stop"
#[tokio::test]
async fn a_stop_with_a_bad_session_id_is_refused() {
    let (listener, options, home) = host().await;
    let (runner, _scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    hello_back(&mut socket).await;

    socket.send(Message::text(stop_request(7, "../x"))).await.unwrap();
    let answer = answer_of(&mut socket).await;
    stop_runner(&mut socket, runner).await;

    assert_eq!(
        answer,
        json!({ "jsonrpc": "2.0", "id": 7, "error": { "code": -32602, "message": "invalid stop" } })
    );
}

// GIVEN a host that sends a session/prompt and a session/stop while the runner still waits for /api/me
// WHEN the runner starts the session
// THEN the stop is answered {} first, then the runner reports session/state idle with the stop reason "cancelled"
// AND the fake docker log shows "rm -f" of the session's container before that state
// AND a new prompt for the same session starts one more container
#[tokio::test]
async fn a_stop_while_the_session_starts_removes_the_container_and_the_next_prompt_runs() {
    let (listener, options, home) = host().await;
    let (runner, scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    hello_back(&mut socket).await;

    socket
        .send(Message::text(prompt_request(10, SESSION_ID)))
        .await
        .unwrap();
    answer_of(&mut socket).await;
    socket.send(Message::text(stop_request(11, SESSION_ID))).await.unwrap();
    let answer = answer_of(&mut socket).await;
    timeout(LIMIT, answer_me(&listener, "Builder")).await.unwrap();
    let state = answer_of(&mut socket).await;
    let removed = docker_lines(&scratch)
        .iter()
        .any(|line| line == &format!("rm -f denrei-laptop-{SESSION_ID}"));
    let started_before = started_containers(&scratch);

    let next = json!({ "session_id": SESSION_ID, "prompt_id": NEXT_PROMPT_ID, "text": "hi", "files": [] });
    socket
        .send(Message::text(request(12, "session/prompt", &next)))
        .await
        .unwrap();
    answer_of(&mut socket).await;
    timeout(LIMIT, answer_me(&listener, "Builder")).await.unwrap();
    answer_of(&mut socket).await;
    stop_runner(&mut socket, runner).await;

    assert_eq!(answer, json!({ "jsonrpc": "2.0", "id": 11, "result": {} }));
    assert_eq!(
        state["params"],
        json!({ "session_id": SESSION_ID, "state": "idle", "stop_reason": "cancelled" })
    );
    assert!(removed);
    assert_eq!(started_containers(&scratch), started_before + 1);
}

// A container that is still going away after the stop is removed before the runner reports idle.
// GIVEN a host that sends a session/prompt and a session/stop while the runner still waits for /api/me
// AND a docker whose first `rm -f` fails because the removal is already in progress, and whose first `ps` still lists the container
// WHEN the runner starts the session
// THEN the stop is answered {"jsonrpc":"2.0","id":11,"result":{}}
// AND the next frame is session/state idle with the stop reason "cancelled"
// AND before that frame the docker log shows, for the session's container: rm -f, ps, rm -f, ps, in that order
#[tokio::test]
async fn a_stopped_container_that_is_still_going_away_is_removed_before_the_runner_reports_idle() {
    let (listener, options, home) = host().await;
    let (runner, scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    // startup's docker calls are done once the runner connects
    fake_docker(&scratch, REMOVAL_IN_PROGRESS_DOCKER);
    hello_back(&mut socket).await;

    socket
        .send(Message::text(prompt_request(10, SESSION_ID)))
        .await
        .unwrap();
    answer_of(&mut socket).await;
    socket.send(Message::text(stop_request(11, SESSION_ID))).await.unwrap();
    let answer = answer_of(&mut socket).await;
    timeout(LIMIT, answer_me(&listener, "Builder")).await.unwrap();
    let state = answer_of(&mut socket).await;
    let session_calls: Vec<String> = docker_lines(&scratch)
        .into_iter()
        .filter(|line| line.contains(SESSION_ID) && !line.starts_with("run "))
        .collect();
    stop_runner(&mut socket, runner).await;

    let remove = format!("rm -f denrei-laptop-{SESSION_ID}");
    let list = format!("ps -aq --filter name=^denrei-laptop-{SESSION_ID}$");
    assert_eq!(answer, json!({ "jsonrpc": "2.0", "id": 11, "result": {} }));
    assert_eq!(
        state["params"],
        json!({ "session_id": SESSION_ID, "state": "idle", "stop_reason": "cancelled" })
    );
    assert_eq!(session_calls, [remove.clone(), list.clone(), remove, list]);
}

// GIVEN a host that has not answered the hello, so the runner holds back its own messages
// AND a session whose container failed to start, so its error state waits in the runner
// WHEN the host sends a session/stop for that session, then answers the hello
// THEN the stop is answered {} and the next frame is the session's error state, not an idle
#[tokio::test]
async fn a_stop_for_a_session_with_a_state_still_waiting_sends_no_idle() {
    let (listener, options, home) = host().await;
    let (runner, _scratch) = binary(&options, &home).await;
    let (mut socket, _) = accept(&listener).await;
    first_text(&mut socket).await;

    socket
        .send(Message::text(prompt_request(10, SESSION_ID)))
        .await
        .unwrap();
    answer_of(&mut socket).await;
    timeout(LIMIT, answer_me(&listener, "Builder")).await.unwrap();
    sleep(SETTLE).await;
    socket.send(Message::text(stop_request(11, SESSION_ID))).await.unwrap();
    let answer = answer_of(&mut socket).await;
    socket.send(Message::text(HELLO_ANSWER)).await.unwrap();
    let next = answer_of(&mut socket).await;
    stop_runner(&mut socket, runner).await;

    assert_eq!(answer, json!({ "jsonrpc": "2.0", "id": 11, "result": {} }));
    assert_eq!(next["method"], "session/state");
    assert_eq!(next["params"]["state"], "error");
}
