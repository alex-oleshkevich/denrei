#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

use std::path::Path;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use clap::Parser;
use denrei_runner::options::Options;
use denrei_runner::runner::{Timing, run};
use futures_util::{SinkExt, StreamExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::http::StatusCode;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::{WebSocketStream, accept_hdr_async};

const TOKEN: &str = "dr_key_test";
const LIMIT: Duration = Duration::from_secs(10);

type HostSocket = WebSocketStream<TcpStream>;

async fn host() -> (TcpListener, Options) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let options = options(&url, &["cat"]);

    (listener, options)
}

fn options(url: &str, agent: &[&str]) -> Options {
    let mut arguments = vec![
        "denrei-runner",
        "--url",
        url,
        "--agent",
        "Builder",
        "--name",
        "laptop",
        "--label",
        "team=infra",
        "--",
    ];
    arguments.extend(agent);

    Options::parse_from(arguments)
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
    let (stream, _) = listener.accept().await.unwrap();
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
    let (listener, options) = host().await;
    let runner = tokio::spawn(async move { run(&options, TOKEN, &Timing::default()).await });

    let (mut socket, request) = accept(&listener).await;
    assert_eq!(request.uri().path(), "/runner/ws");
    assert_eq!(request.headers()["authorization"], format!("Bearer {TOKEN}"));
    let hello = URL_SAFE_NO_PAD
        .decode(request.headers()["denrei-runner"].as_bytes())
        .unwrap();
    let hello: serde_json::Value = serde_json::from_slice(&hello).unwrap();
    assert_eq!(hello["agent"], "Builder");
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
    let (listener, mut options) = host().await;
    options.agent_command = shell("exit 3");
    let runner = tokio::spawn(async move { run(&options, TOKEN, &Timing::default()).await });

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
    let (listener, mut options) = host().await;
    options.agent_command = shell("echo '{\"last\":1}'");
    let runner = tokio::spawn(async move { run(&options, TOKEN, &Timing::default()).await });

    let (mut socket, _) = accept(&listener).await;
    let first = timeout(LIMIT, socket.next()).await.unwrap().unwrap().unwrap();

    assert_eq!(first, Message::text(r#"{"last":1}"#));
    while let Ok(Some(Ok(_))) = timeout(LIMIT, socket.next()).await {}
    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 0);
}

#[tokio::test]
async fn exits_128_plus_the_signal_when_a_signal_ends_the_agent() {
    // GIVEN an agent killed by signal 9 WHEN it ends THEN the runner exits 137 (AC-4)
    let (listener, mut options) = host().await;
    options.agent_command = shell("kill -9 $$");
    let runner = tokio::spawn(async move { run(&options, TOKEN, &Timing::default()).await });

    let (mut socket, _) = accept(&listener).await;
    while let Ok(Some(Ok(_))) = timeout(LIMIT, socket.next()).await {}

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 137);
}

#[tokio::test]
async fn a_rejected_attempt_starts_no_agent_and_stops() {
    // GIVEN a host that answers 401 WHEN the runner connects THEN no agent starts and the runner exits (AC-5)
    let (listener, mut options) = host().await;
    let marker = std::env::temp_dir().join(format!("denrei-runner-refused-{}", std::process::id()));
    options.agent_command = shell(&format!("echo started >> {}; cat", marker.display()));
    let runner = tokio::spawn(async move { run(&options, TOKEN, &Timing::default()).await });

    refuse(&listener, StatusCode::UNAUTHORIZED).await;

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
    assert_eq!(runs(&marker), 0);
}

#[tokio::test]
async fn reconnects_after_a_drop_and_starts_a_fresh_agent() {
    // GIVEN a dropped connection WHEN the runner backs off THEN it reconnects and starts the agent again (AC-5)
    let (listener, mut options) = host().await;
    let marker = std::env::temp_dir().join(format!("denrei-runner-reconnect-{}", std::process::id()));
    options.agent_command = shell(&format!("echo started >> {}; cat", marker.display()));
    let runner = tokio::spawn(async move { run(&options, TOKEN, &Timing::default()).await });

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
    let (listener, options) = host().await;
    let timing = Timing {
        ping_timeout: Duration::from_millis(200),
        ..Timing::default()
    };
    let runner = tokio::spawn(async move { run(&options, TOKEN, &timing).await });

    let (_silent, _) = accept(&listener).await;
    let (mut second, _) = timeout(LIMIT, accept(&listener)).await.unwrap();
    close_with(&mut second, 4409).await;

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
}

#[tokio::test]
async fn an_agent_line_over_the_limit_stops_the_agent() {
    // GIVEN an agent that writes 300000 bytes with no newline WHEN read THEN the runner stops (AC-18)
    let (listener, mut options) = host().await;
    options.agent_command = shell("head -c 300000 /dev/zero | tr '\\0' a; sleep 30");
    let runner = tokio::spawn(async move { run(&options, TOKEN, &Timing::default()).await });

    let (mut socket, _) = accept(&listener).await;
    while let Ok(Some(Ok(_))) = timeout(LIMIT, socket.next()).await {}

    assert_eq!(timeout(LIMIT, runner).await.unwrap().unwrap(), 1);
}

#[tokio::test]
async fn refuses_a_user_label_that_the_runner_sets() {
    // GIVEN --label os=x WHEN run THEN the runner exits 2 without connecting (AC-18)
    let mut options = options("http://127.0.0.1:1", &["cat"]);
    options.labels.push(("os".into(), "x".into()));

    assert_eq!(run(&options, TOKEN, &Timing::default()).await, 2);
}
