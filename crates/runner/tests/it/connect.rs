#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

use crate::common;

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use clap::Parser;
use common::{DOCKER_OK, Scratch, fake_docker};
use denrei_client::login::{Credential, Credentials, prepare_directory, read_credentials, write_credentials};
use denrei_runner::options::{Cli, Command, RunOptions, base_url, credential_key};
use denrei_runner::runner::{Timing, run};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::process::Child;
use tokio::time::{Instant, sleep, timeout};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::http::StatusCode;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::{WebSocketStream, accept_hdr_async};

const ACCESS_TOKEN: &str = "dr_at_stored";
pub(crate) const NAME: &str = "laptop";
const FAR_FUTURE: i64 = i64::MAX;
pub(crate) const LIMIT: Duration = Duration::from_secs(10);
const HOST_FAILURE_LIMIT: Duration = Duration::from_secs(3);
const SETTLE: Duration = Duration::from_millis(600);
const SENDS_PER_SECOND: usize = 40;
const WINDOW_TOLERANCE: Duration = Duration::from_millis(900);
const BURST_SESSIONS: usize = 45;
const RECONNECT_CLOSE: u16 = 1012;
pub(crate) const POLL: Duration = Duration::from_millis(20);
const UNAUTHORIZED: StatusCode = StatusCode::UNAUTHORIZED;
const IMAGE: &str = "denrei-agent-claude:0.117.1";
pub(crate) const HELLO_ANSWER: &str = r#"{"jsonrpc":"2.0","id":1,"result":{"sessions":[]}}"#;
const OVER_THE_LIMIT: usize = 6 * 1024 * 1024;
pub(crate) const SESSION_ID: &str = "0192f0a0-1111-7000-8000-000000000001";
pub(crate) const PROMPT_ID: &str = "0192f0a0-2222-7000-8000-000000000002";
pub(crate) const NEXT_PROMPT_ID: &str = "0192f0a0-3333-7000-8000-000000000003";
pub(crate) const HOST_AGENT_MODE: u32 = 0o700;
pub(crate) const HOST_AGENT: &str = r#"#!/bin/sh
set -eu
printf '%s\n' "$@" "$HOME" "$DENREI_TEST_SENTINEL" "$PATH" \
    "$GIT_AUTHOR_NAME" "$GIT_AUTHOR_EMAIL" "$GIT_COMMITTER_NAME" "$GIT_COMMITTER_EMAIL" > launch.txt
/bin/sleep 600 </dev/null >/dev/null 2>&1 &
printf '%s\n' "$$" "$!" > agent.pids
while IFS= read -r line; do
    rpc_id=${line#*\"id\":}
    rpc_id=${rpc_id%%,*}
    case "$line" in
        *\"method\":\"initialize\"*) result='{"protocolVersion":1}' ;;
        *\"method\":\"session/new\"*)
            case "$line" in *\"cwd\":\""$PWD"\"*) ;; *) exit 1 ;; esac
            result='{"sessionId":"host-session","modes":{"currentModeId":"bypassPermissions","availableModes":[{"id":"bypassPermissions","name":"Bypass permissions"}]},"configOptions":[{"type":"select","id":"model","category":"model","name":"Model","currentValue":"fast","options":[{"value":"fast","name":"Fast"}]}]}'
            ;;
        *\"method\":\"session/set_mode\"*) result='{}' ;;
        *\"method\":\"session/prompt\"*)
            quota='{"jsonrpc":"2.0","method":"quota/status_update","params":{"pools":[{"poolId":"plan","meters":[{"meterId":"five_hour","label":"5-hour","status":"warning","resetsAt":"2026-12-21T13:00:00Z"}]}]}}'
            printf '%s\n' "$quota" "$quota"
            printf '%s\n' '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"host-session","update":{"sessionUpdate":"config_option_update","configOptions":[{"type":"select","id":"model","category":"model","name":"Model","currentValue":"deep","options":[{"value":"deep","name":"Deep"}]}]}}}'
            printf '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"host-session","update":{"sessionUpdate":"usage_update","used":32,"size":128}}}\n'
            result='{"stopReason":"end_turn"}'
            ;;
        *) exit 1 ;;
    esac
    printf '{"jsonrpc":"2.0","id":%s,"result":%s}\n' "${rpc_id%\}}" "$result"
done
"#;
const ENTRY_AGENT: &str = r#"#!/bin/sh
set -eu
update() {
    printf '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"host-session","update":%s}}\n' "$1"
}
while IFS= read -r line; do
    rpc_id=${line#*\"id\":}
    rpc_id=${rpc_id%%,*}
    case "$line" in
        *\"method\":\"initialize\"*) result='{"protocolVersion":1}' ;;
        *\"method\":\"session/new\"*) result='{"sessionId":"host-session","modes":{"currentModeId":"bypassPermissions","availableModes":[{"id":"bypassPermissions","name":"Bypass permissions"}]}}' ;;
        *\"method\":\"session/set_mode\"*) result='{}' ;;
        *\"method\":\"session/prompt\"*)
            update '{"sessionUpdate":"tool_call","toolCallId":"t1","title":"ls","kind":"execute","status":"in_progress"}'
            update '{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Hello"}}'
            /bin/sleep 1
            update '{"sessionUpdate":"tool_call_update","toolCallId":"t1","status":"completed"}'
            result='{"stopReason":"end_turn"}'
            ;;
        *) exit 1 ;;
    esac
    printf '{"jsonrpc":"2.0","id":%s,"result":%s}\n' "${rpc_id%\}}" "$result"
done
"#;

pub(crate) type HostSocket = WebSocketStream<TcpStream>;

pub(crate) struct Home {
    pub(crate) root: PathBuf,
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

pub(crate) async fn host() -> (TcpListener, RunOptions, Home) {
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
        "--sandbox",
        "docker",
        "--",
        IMAGE,
    ];

    match Cli::parse_from(arguments).command {
        Command::Run(options) => options,
        _ => unreachable!("the arguments say run"),
    }
}

async fn binary(options: &RunOptions, home: &Home) -> (Child, Scratch) {
    let scratch = Scratch::new(&format!("connect-{}", options.url.port().unwrap()));
    let path = fake_docker(&scratch, DOCKER_OK);
    let workspace = scratch.root.join("workspace");

    let runner = tokio::process::Command::new(env!("CARGO_BIN_EXE_denrei-runner"))
        .args(["run", "--url", options.url.as_str(), "--name", NAME])
        .arg("--workspace")
        .arg(&workspace)
        .args(["--sandbox", "docker", "--", IMAGE, "--privileged", "$HOME"])
        .env("XDG_CONFIG_HOME", &home.root)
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

async fn within_limit<T>(what: &str, work: impl Future<Output = T>) -> T {
    timeout(LIMIT, work)
        .await
        .unwrap_or_else(|_| panic!("no {what} within {LIMIT:?}"))
}

async fn answer_refresh(listener: &TcpListener, accepted_refresh_token: &str) -> String {
    within_limit("token refresh from the runner", async {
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
    })
    .await
}

pub(crate) async fn answer_me(listener: &TcpListener, name: &str) {
    within_limit("identity request from the runner", async {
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
    })
    .await
}

pub(crate) async fn accept(listener: &TcpListener) -> (HostSocket, Request) {
    within_limit("connection from the runner", async {
        let (stream, _) = listener.accept().await.unwrap();
        let mut seen = None;
        let socket = accept_hdr_async(stream, |request: &Request, response: Response| {
            seen = Some(request.clone());
            Ok(response)
        })
        .await
        .unwrap();

        (socket, seen.unwrap())
    })
    .await
}

async fn refuse(listener: &TcpListener, status: StatusCode) {
    refuse_after(listener, status, || {}).await;
}

async fn refuse_after(listener: &TcpListener, status: StatusCode, before_answering: impl FnOnce()) {
    within_limit("connection from the runner", async {
        let (stream, _) = listener.accept().await.unwrap();
        before_answering();
        let _ = accept_hdr_async(stream, |_: &Request, _: Response| {
            let mut response = ErrorResponse::new(Some(status.to_string()));
            *response.status_mut() = status;
            Err(response)
        })
        .await;
    })
    .await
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
    within_limit("close from the runner", async {
        while let Some(Ok(_)) = socket.next().await {}
    })
    .await;
}

pub(crate) async fn first_text(socket: &mut HostSocket) -> String {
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
                    "sandbox=docker",
                    "team=infra",
                ],
                "runner_version": "0.4.0",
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
    within_limit("close from the runner", async {
        while let Some(Ok(_)) = socket.next().await {}
    })
    .await;

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 2);
    assert!(timeout(SETTLE, listener.accept()).await.is_err());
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

pub(crate) fn request(id: u64, method: &str, params: &Value) -> String {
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

pub(crate) async fn answer_of(socket: &mut HostSocket) -> Value {
    loop {
        let frame: Value = serde_json::from_str(&first_text(socket).await).unwrap();
        if frame["method"] != "session/entries" || frame["params"]["entries"] != json!([]) {
            return frame;
        }
        socket
            .send(Message::text(
                json!({ "jsonrpc": "2.0", "id": frame["id"], "result": {} }).to_string(),
            ))
            .await
            .unwrap();
    }
}

async fn acknowledge_terminal(socket: &mut HostSocket) {
    let receipt: Value = serde_json::from_str(&first_text(socket).await).unwrap();
    assert_eq!(receipt["method"], "session/entries");
    assert_eq!(receipt["params"]["entries"], json!([]));
    socket
        .send(Message::text(
            json!({ "jsonrpc": "2.0", "id": receipt["id"], "result": {} }).to_string(),
        ))
        .await
        .unwrap();
}

pub(crate) async fn stop_runner(socket: &mut HostSocket, mut runner: Child) {
    close_with(socket, 4403).await;

    assert_eq!(timeout(LIMIT, runner.wait()).await.unwrap().unwrap().code(), Some(1));
}

fn docker_lines(scratch: &Scratch) -> Vec<String> {
    std::fs::read_to_string(scratch.root.join("bin").join("docker.log"))
        .unwrap()
        .lines()
        .filter(|line| !line.contains("00000000-0000-0000-0000-000000000000"))
        .map(str::to_owned)
        .collect()
}

fn started_containers(scratch: &Scratch) -> usize {
    docker_lines(scratch)
        .iter()
        .filter(|line| line.starts_with("run "))
        .count()
}

// A fresh runner reports its choices before any conversation.
// GIVEN an agent that lists the model "fast" twice without a session
// WHEN the runner connects and no prompt arrives
// THEN the host gets "runner/options" with "fast" once
#[tokio::test]
async fn options_arrive_before_the_first_prompt() {
    let (listener, options, home) = host().await;
    let runner = tokio::process::Command::new(env!("CARGO_BIN_EXE_denrei-runner"))
        .args(["run", "--url", options.url.as_str(), "--name", NAME, "--workspace"])
        .arg(home.root.join("workspace"))
        .args(["--", "/bin/sh", "-c", r#"
            while IFS= read -r line; do
                id=${line#*\"id\":}
                case "$line" in
                    *\"method\":\"initialize\"*) result='{"protocolVersion":1,"agentCapabilities":{"sessionCapabilities":{"options":{}}}}' ;;
                    *\"method\":\"session/options\"*) result='{"configOptions":[{"type":"select","id":"model","category":"model","name":"Model","currentValue":"fast","options":[{"value":"fast","name":"Fast"},{"value":"fast","name":"Duplicate"}]}]}' ;;
                    *) exit 1 ;;
                esac
                printf '{"jsonrpc":"2.0","id":%s,"result":%s}\n' "${id%%,*}" "$result"
            done
        "#])
        .env("XDG_CONFIG_HOME", &home.root)
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    let (mut socket, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
    hello_back(&mut socket).await;
    let choices = timeout(LIMIT, answer_of(&mut socket)).await.unwrap();
    assert_eq!(choices["method"], "runner/options");
    assert_eq!(choices["params"]["models"], json!([{"id":"fast","name":"Fast"}]));
    stop_runner(&mut socket, runner).await;
}

// GIVEN a local agent reports the same 5-hour quota warning twice, without a percentage
// WHEN the runner reconnects after the turn
// THEN the host gets one warning per connection and the session reports 32 of 128 tokens
#[tokio::test]
async fn host_runs_the_local_command_and_shuts_it_down() {
    let scratch = Scratch::new("host-command");
    check_host_retry(&scratch).await;
}

async fn check_host_retry(scratch: &Scratch) {
    let (listener, options, home) = host().await;
    let path = format!(".:{}", fake_docker(scratch, DOCKER_OK));
    let workspace = scratch.root.join("workspace");
    let executable = scratch.root.join("fake agent");
    std::fs::create_dir(&workspace).unwrap();
    std::fs::set_permissions(&workspace, std::fs::Permissions::from_mode(HOST_AGENT_MODE)).unwrap();
    let runner = tokio::process::Command::new(env!("CARGO_BIN_EXE_denrei-runner"))
        .args(["run", "--url", options.url.as_str(), "--name", NAME, "--"])
        .current_dir(&workspace)
        .arg(&executable)
        .args(["with space", "-literal", "$HOME"])
        .env("XDG_CONFIG_HOME", &home.root)
        .env("HOME", &scratch.root)
        .env("DENREI_TEST_SENTINEL", "inherited")
        .env("PATH", &path)
        .kill_on_drop(true)
        .spawn()
        .unwrap();

    let (mut socket, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
    let hello = answer_of(&mut socket).await;
    assert!(
        hello["params"]["labels"]
            .as_array()
            .unwrap()
            .contains(&json!("sandbox=host"))
    );
    socket.send(Message::text(HELLO_ANSWER)).await.unwrap();
    socket
        .send(Message::text(prompt_request(10, SESSION_ID)))
        .await
        .unwrap();
    answer_of(&mut socket).await;
    timeout(LIMIT, answer_me(&listener, "Builder")).await.unwrap();
    let failure = timeout(HOST_FAILURE_LIMIT, answer_of(&mut socket)).await.unwrap();
    assert_eq!(failure["params"]["error_reason"], "turn_failed");

    std::fs::write(&executable, HOST_AGENT).unwrap();
    std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(HOST_AGENT_MODE)).unwrap();
    let next = json!({ "session_id": SESSION_ID, "prompt_id": NEXT_PROMPT_ID, "text": "hi", "files": [] });
    socket
        .send(Message::text(request(11, "session/prompt", &next)))
        .await
        .unwrap();
    answer_of(&mut socket).await;
    timeout(LIMIT, answer_me(&listener, "Builder")).await.unwrap();
    let mut socket = check_turn_and_reconnect(socket, &listener).await;

    let work_dir = workspace.join("sessions").join(SESSION_ID);
    let launch = std::fs::read_to_string(work_dir.join("launch.txt")).unwrap();
    assert_eq!(
        launch.lines().collect::<Vec<_>>(),
        [
            "with space",
            "-literal",
            "$HOME",
            scratch.root.to_str().unwrap(),
            "inherited",
            path.as_str(),
            "Builder",
            "builder@agents.127.0.0.1",
            "Builder",
            "builder@agents.127.0.0.1",
        ]
    );
    let pids = std::fs::read_to_string(work_dir.join("agent.pids")).unwrap();
    stop_runner(&mut socket, runner).await;
    assert_processes_stopped(&pids).await;
    assert!(!scratch.root.join("bin/docker.log").exists());
}

async fn check_turn_and_reconnect(mut socket: HostSocket, listener: &TcpListener) -> HostSocket {
    let choices = answer_of(&mut socket).await;
    assert_eq!(choices["method"], "runner/options");
    assert_eq!(choices["params"]["models"], json!([{"id":"fast","name":"Fast"}]));
    let session_choices = answer_of(&mut socket).await;
    assert_eq!(session_choices["params"]["session_id"], SESSION_ID);
    assert_eq!(session_choices["params"]["models"], choices["params"]["models"]);
    assert_eq!(answer_of(&mut socket).await["params"]["state"], "running");
    let quota = answer_of(&mut socket).await;
    assert_eq!(quota["method"], "runner/quota");
    assert_eq!(
        quota["params"]["windows"],
        json!([{ "name": "5-hour", "state": "warning", "used_percent": null, "resets_at": "2026-12-21T13:00:00Z" }])
    );
    let switched = answer_of(&mut socket).await;
    assert_eq!(switched["params"]["models"], json!([{"id":"deep","name":"Deep"}]));
    let done = answer_of(&mut socket).await;
    assert_eq!(done["params"]["stop_reason"], "end_turn");
    assert_eq!(done["params"]["usage"]["prompt_id"], NEXT_PROMPT_ID);
    assert_eq!(
        done["params"]["usage"]["context"],
        json!({ "used_tokens": 32, "window_tokens": 128 })
    );
    check_replay(socket, listener, [choices, switched, quota, done]).await
}

async fn check_replay(mut socket: HostSocket, listener: &TcpListener, frames: [Value; 4]) -> HostSocket {
    close_with(&mut socket, RECONNECT_CLOSE).await;
    let (mut socket, _) = timeout(LIMIT, accept(listener)).await.unwrap();
    hello_back(&mut socket).await;
    for frame in frames {
        assert_eq!(answer_of(&mut socket).await, frame);
    }
    acknowledge_terminal(&mut socket).await;
    socket
}

pub(crate) async fn assert_processes_stopped(pids: &str) {
    for pid in pids.lines() {
        let status = tokio::process::Command::new("ps")
            .args(["-p", pid, "-o", "state="])
            .output()
            .await
            .unwrap();
        assert!(status.stderr.is_empty());
        let status = String::from_utf8_lossy(&status.stdout);
        assert!(
            status.trim().is_empty() || status.trim_start().starts_with('Z'),
            "{pid}: {status}"
        );
    }
}

async fn assert_run_rejected(workspace: &Path, flags: &[&str], path: Option<&str>, error: &str) {
    let mut command = tokio::process::Command::new(env!("CARGO_BIN_EXE_denrei-runner"));
    command
        .args(["run", "--url", "http://127.0.0.1:1", "--name", NAME, "--workspace"])
        .arg(workspace)
        .args(flags)
        .kill_on_drop(true);
    if let Some(path) = path {
        command.env("PATH", path);
    }

    let output = timeout(LIMIT, command.output()).await.unwrap().unwrap();
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert_eq!(output.status.code(), Some(2), "{flags:?} {path:?} {stderr}");
    assert!(stderr.contains(error), "{flags:?} {path:?} {stderr}");
    assert!(!workspace.exists(), "{flags:?} {path:?}");
}

#[tokio::test]
async fn a_bare_host_command_requires_an_absolute_search_path() {
    let scratch = Scratch::new("host-search-path");
    let workspace = scratch.root.join("workspace");
    let flags = ["--sandbox", "host", "--", "trusted-agent"];
    let error = "use a path for the agent executable when PATH contains relative entries";
    for path in [".:/usr/bin:/bin", ":/usr/bin:/bin"] {
        assert_run_rejected(&workspace, &flags, Some(path), error).await;
    }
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
    let work_dir = scratch
        .root
        .canonicalize()
        .unwrap()
        .join("workspace/sessions")
        .join(SESSION_ID);
    assert!(work_dir.is_dir());
    assert!(docker_lines(&scratch).iter().any(|line| {
        line.starts_with("run ")
            && line.contains(&format!("-v {}:/work", work_dir.display()))
            && line.ends_with(&format!("{IMAGE} --privileged $HOME"))
    }));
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
    acknowledge_terminal(&mut socket).await;
    close_with(&mut socket, RECONNECT_CLOSE).await;

    let (mut socket, _) = accept(&listener).await;
    let third = hello_running(&mut socket).await;
    stop_runner(&mut socket, runner).await;

    assert_eq!(first, json!([]));
    assert_eq!(second, json!([SESSION_ID]));
    assert_eq!(state["method"], "session/state");
    assert_eq!(third, json!([]));
}

// The next entries, state or reply to the host, without answering anything.
async fn next_report(socket: &mut HostSocket) -> Value {
    loop {
        let frame: Value = serde_json::from_str(&first_text(socket).await).unwrap();
        if frame["method"] != "runner/options" {
            return frame;
        }
    }
}

// Every frame up to the receipt request that follows a terminal state.
async fn turn_frames(socket: &mut HostSocket) -> Vec<Value> {
    let mut frames = Vec::new();
    loop {
        let frame = next_report(socket).await;
        if frame["params"]["entries"] == json!([]) {
            return frames;
        }
        if frame["method"] == "session/entries" || frame["params"]["state"] == "idle" {
            frames.push(frame);
        }
    }
}

async fn reconnect(socket: HostSocket, listener: &TcpListener) -> HostSocket {
    drop(socket);
    let (mut socket, _) = timeout(LIMIT, accept(listener)).await.unwrap();
    hello_back(&mut socket).await;

    socket
}

// The reply to an unknown request proves the runner has read everything sent before it.
async fn sync(socket: &mut HostSocket) {
    socket
        .send(Message::text(request(90, "unknown", &json!({}))))
        .await
        .unwrap();
    while next_report(socket).await["id"] != 90 {}
}

// GIVEN a turn that sent a tool entry, a reply entry and then the finished tool entry, none confirmed
// WHEN the socket drops and the runner says hello again
// THEN it sends the finished tool entry and then the reply entry, one per request, before the idle state
// AND once the host confirms one and refuses the other, the next connection sends neither
// AND the unconfirmed entries of a released session are not sent either
#[tokio::test]
async fn unconfirmed_entries_are_sent_again_until_the_host_answers() {
    let scratch = Scratch::new("resend");
    let (listener, options, home) = host().await;
    let workspace = scratch.root.join("workspace");
    let executable = scratch.root.join("agent");
    std::fs::create_dir(&workspace).unwrap();
    std::fs::set_permissions(&workspace, std::fs::Permissions::from_mode(HOST_AGENT_MODE)).unwrap();
    std::fs::write(&executable, ENTRY_AGENT).unwrap();
    std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(HOST_AGENT_MODE)).unwrap();
    let runner = tokio::process::Command::new(env!("CARGO_BIN_EXE_denrei-runner"))
        .args(["run", "--url", options.url.as_str(), "--name", NAME, "--"])
        .current_dir(&workspace)
        .arg(&executable)
        .env("XDG_CONFIG_HOME", &home.root)
        .env("HOME", &scratch.root)
        .env("PATH", fake_docker(&scratch, DOCKER_OK))
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    let (mut socket, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
    hello_back(&mut socket).await;
    socket
        .send(Message::text(prompt_request(10, SESSION_ID)))
        .await
        .unwrap();
    timeout(LIMIT, answer_me(&listener, "Builder")).await.unwrap();
    let sent = turn_frames(&mut socket).await;
    assert_eq!(sent.len(), 3, "{sent:?}");

    let mut socket = reconnect(socket, &listener).await;
    let resent = turn_frames(&mut socket).await;

    let finished_tool = &sent[1]["params"]["entries"][0];
    let reply = &sent[0]["params"]["entries"][1];
    assert_eq!(finished_tool["body"]["tool"]["status"], "completed");
    assert_eq!(resent.len(), 3, "{resent:?}");
    assert_eq!(resent[0]["params"]["entries"], json!([finished_tool]));
    assert_eq!(resent[1]["params"]["entries"], json!([reply]));
    assert_eq!(resent[2], sent[2]);

    for (frame, answer) in [
        (&resent[0], json!({ "result": {} })),
        (
            &resent[1],
            json!({ "error": { "code": -32602, "message": "unknown session" } }),
        ),
    ] {
        let mut answer = answer;
        answer["jsonrpc"] = json!("2.0");
        answer["id"] = frame["id"].clone();
        socket.send(Message::text(answer.to_string())).await.unwrap();
    }
    sync(&mut socket).await;
    let mut socket = reconnect(socket, &listener).await;
    assert_eq!(turn_frames(&mut socket).await, [sent[2].clone()]);

    let next = json!({ "session_id": SESSION_ID, "prompt_id": NEXT_PROMPT_ID, "text": "next", "files": [] });
    socket
        .send(Message::text(request(11, "session/prompt", &next)))
        .await
        .unwrap();
    assert!(!turn_frames(&mut socket).await.is_empty());
    let release = json!({ "jsonrpc": "2.0", "method": "session/release", "params": { "session_id": SESSION_ID } });
    socket.send(Message::text(release.to_string())).await.unwrap();
    sync(&mut socket).await;
    let mut socket = reconnect(socket, &listener).await;
    socket
        .send(Message::text(request(91, "unknown", &json!({}))))
        .await
        .unwrap();
    assert_eq!(next_report(&mut socket).await["id"], 91);

    stop_runner(&mut socket, runner).await;
}

// A terminal notification is retained until an ordered receipt or a new prompt proves delivery.
// GIVEN a completed turn whose receipt was lost with the connection
// WHEN the runner reconnects, starts another turn and receives the old receipt late
// THEN hello protects the pending completion and replays its original prompt's state
// AND the old receipt and an old duplicate prompt cannot discard or replay the newer completion.
#[tokio::test]
async fn terminal_replay_tracks_the_original_prompt_until_receipted() {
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
    let first = answer_of(&mut socket).await;
    assert_eq!(first["params"]["usage"]["prompt_id"], PROMPT_ID);
    drop(socket);

    let (mut socket, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
    assert_eq!(hello_running(&mut socket).await, json!([SESSION_ID]));
    socket.send(Message::text(HELLO_ANSWER)).await.unwrap();
    assert_eq!(answer_of(&mut socket).await, first);
    let old_receipt: Value = serde_json::from_str(&first_text(&mut socket).await).unwrap();
    assert_eq!(old_receipt["method"], "session/entries");

    let next = json!({ "session_id": SESSION_ID, "prompt_id": NEXT_PROMPT_ID, "text": "next", "files": [] });
    socket
        .send(Message::text(request(11, "session/prompt", &next)))
        .await
        .unwrap();
    assert_eq!(answer_of(&mut socket).await["id"], 11);
    timeout(LIMIT, answer_me(&listener, "Builder")).await.unwrap();
    let second = answer_of(&mut socket).await;
    assert_eq!(second["params"]["usage"]["prompt_id"], NEXT_PROMPT_ID);
    let new_receipt: Value = serde_json::from_str(&first_text(&mut socket).await).unwrap();
    assert_eq!(new_receipt["method"], "session/entries");
    socket
        .send(Message::text(
            json!({ "jsonrpc": "2.0", "id": old_receipt["id"], "result": {} }).to_string(),
        ))
        .await
        .unwrap();
    socket
        .send(Message::text(request(12, "unknown", &json!({}))))
        .await
        .unwrap();
    assert_eq!(answer_of(&mut socket).await["id"], 12);
    drop(socket);

    let (mut socket, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
    assert_eq!(hello_running(&mut socket).await, json!([SESSION_ID]));
    socket.send(Message::text(HELLO_ANSWER)).await.unwrap();
    assert_eq!(answer_of(&mut socket).await, second);
    socket
        .send(Message::text(prompt_request(13, SESSION_ID)))
        .await
        .unwrap();
    assert_eq!(answer_of(&mut socket).await["id"], 13);
    socket
        .send(Message::text(request(14, "unknown", &json!({}))))
        .await
        .unwrap();
    assert_eq!(answer_of(&mut socket).await["id"], 14);
    close_with(&mut socket, RECONNECT_CLOSE).await;

    let (mut socket, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
    assert_eq!(hello_running(&mut socket).await, json!([]));
    stop_runner(&mut socket, runner).await;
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
// THEN the host receives 135 messages, including each terminal receipt request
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
            arrival_times(&mut socket, 3 * BURST_SESSIONS)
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
        json!({ "session_id": SESSION_ID, "state": "idle", "stop_reason": "cancelled",
            "usage": { "prompt_id": PROMPT_ID, "active_ms": 0, "context": null, "tokens": null, "cost_micro_usd": null } })
    );
    assert!(removed);
    assert_eq!(started_containers(&scratch), started_before + 1);
}
