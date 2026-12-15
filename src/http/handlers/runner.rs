use std::collections::VecDeque;
use std::convert::Infallible;
use std::time::Duration;

use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::response::{IntoResponse, Response};
use laravel::context::Context;
use laravel::prelude::*;
use laravel::str::Uuid;
use serde_json::{Value, json};
use tokio::sync::mpsc;
use tokio::time::{Instant, interval_at, sleep, timeout};

use crate::actions::agents::find_active_agent;
use crate::actions::oauth::RUNNER_CLIENT_ID;
use crate::actions::runners::{agent_info, connect, disconnect, publish_state, register};
use crate::http::principal::{Principal, is_active_member, principal, unauthorized};
use crate::models::Connection;
use crate::runner::{
    AcpTraffic, AgentState, CLOSE_AGENT_REMOVED, CLOSE_TOO_MANY, CLOSE_UNAUTHENTICATED, Close, RunnerConfig,
    RunnerHello, RunnerKey, RunnerRegistry, request_id,
};

const MAX_RUNNER_FRAME_BYTES: usize = 256 * 1024;
const MAX_MESSAGES_PER_SECOND: usize = 50;
const MESSAGE_WINDOW: Duration = Duration::from_secs(1);
const INITIALIZE_ID: i64 = 1;
const PROTOCOL_VERSION: i64 = 1;
const METHOD_NOT_FOUND: i64 = -32601;

const CLOSE_NORMAL: u16 = 1000;
const CLOSE_UNSUPPORTED: u16 = 1003;
const CLOSE_TOO_BIG: u16 = 1009;
const CLOSE_SERVER_ERROR: u16 = 1011;
const CLOSE_NOT_INITIALIZED: u16 = 4422;

struct Session {
    principal: Principal,
    hello: RunnerHello,
    config: Inject<RunnerConfig>,
    registry: Inject<RunnerRegistry>,
}

struct Registered {
    generation: u64,
    runner_id: Uuid,
    traffic: AcpTraffic,
    published: AgentState,
}

struct SocketSlot {
    registry: Inject<RunnerRegistry>,
    connection_id: Uuid,
}

impl Drop for SocketSlot {
    fn drop(&mut self) {
        self.registry.close_socket(self.connection_id);
    }
}

pub async fn show(socket: WebSocketUpgrade, request: Request) -> laravel::Result<Response> {
    if request.header("origin").is_some() {
        return Err(laravel::abort(403));
    }

    let Some(token) = request.bearer_token().map(str::to_owned) else {
        return Ok(unauthorized(true).into_response());
    };
    let Some(principal) = principal(&token).await? else {
        return Ok(unauthorized(true).into_response());
    };
    if principal.connection.client_id.as_deref() != Some(RUNNER_CLIENT_ID) {
        return Err(laravel::abort(403));
    }

    let mut hellos = request.headers().get_all("denrei-runner").iter();
    let hello = match (hellos.next().and_then(|value| value.to_str().ok()), hellos.next()) {
        (Some(header), None) => RunnerHello::parse(header).map_err(|message| laravel::abort_with(400, message))?,
        _ => return Err(laravel::abort_with(400, "send one Denrei-Runner header")),
    };

    let registry = laravel::resolve::<RunnerRegistry>().await?;
    if !registry.open_socket(principal.connection.id) {
        return Err(laravel::abort(429));
    }
    let slot = SocketSlot {
        registry: registry.clone(),
        connection_id: principal.connection.id,
    };
    let session = Session {
        principal,
        hello,
        config: laravel::resolve::<RunnerConfig>().await?,
        registry,
    };
    let context = Context::current().ok_or_else(|| laravel::Error::msg("no application context"))?;

    Ok(socket
        .max_message_size(MAX_RUNNER_FRAME_BYTES)
        .max_frame_size(MAX_RUNNER_FRAME_BYTES)
        .on_upgrade(move |socket| context.scope(serve(socket, session, slot))))
}

async fn serve(mut socket: WebSocket, session: Session, _slot: SocketSlot) {
    let workspace_id = session.principal.connection.workspace_id;
    let close = match connect(workspace_id, &session.principal.user, &session.hello).await {
        Err(error) => server_error(&error),
        Ok(Err(close)) => close,
        Ok(Ok(key)) => {
            let mut registered = None;
            let Err(close) = drive(&mut socket, &session, &key, &mut registered).await;
            let generation = registered.map(|registered: Registered| registered.generation);
            let is_removed = close.code == CLOSE_AGENT_REMOVED;
            if let Err(error) = disconnect(&key, generation, &close.reason, is_removed).await {
                tracing::error!(%error, "could not record a runner disconnect");
            }

            close
        }
    };

    let frame = Message::Close(Some(CloseFrame {
        code: close.code,
        reason: close.reason.into(),
    }));
    let _ = send_frame(&mut socket, frame, session.config.heartbeat_timeout).await;
}

async fn drive(
    socket: &mut WebSocket,
    session: &Session,
    key: &RunnerKey,
    registered: &mut Option<Registered>,
) -> Result<Infallible, Close> {
    let config = &session.config;
    let (close_sender, mut close_receiver) = mpsc::channel(1);
    send(socket, config, initialize_request()).await?;

    let mut ping = interval_at(Instant::now() + config.ping_every, config.ping_every);
    let heartbeat = sleep(config.heartbeat_timeout);
    let initialize_deadline = sleep(config.initialize_timeout);
    tokio::pin!(heartbeat, initialize_deadline);
    let mut recent = VecDeque::new();

    loop {
        tokio::select! {
            frame = socket.recv() => {
                let message = frame
                    .ok_or_else(connection_lost)?
                    .map_err(|error| frame_error(&error.to_string()))?;
                heartbeat.as_mut().reset(Instant::now() + config.heartbeat_timeout);
                if !within_rate(&mut recent) {
                    return Err(Close::new(CLOSE_TOO_MANY, "too many messages"));
                }

                match message {
                    Message::Text(text) => {
                        handle_text(socket, session, key, registered, &close_sender, text.as_str()).await?;
                        publish_change(session, key, registered).await;
                    }
                    Message::Binary(_) => return Err(Close::new(CLOSE_UNSUPPORTED, "binary frame")),
                    Message::Close(frame) => return Err(runner_close(frame)),
                    Message::Ping(_) | Message::Pong(_) => {}
                }
            }
            _ = ping.tick() => {
                check_credentials(session, key).await?;
                send_frame(socket, Message::Ping(Vec::new().into()), config.heartbeat_timeout).await?;
            }
            () = &mut heartbeat => return Err(Close::new(CLOSE_SERVER_ERROR, "heartbeat timed out")),
            () = &mut initialize_deadline, if registered.is_none() => {
                return Err(Close::new(CLOSE_NOT_INITIALIZED, "agent did not initialize"));
            }
            Some(close) = close_receiver.recv() => return Err(close),
        }
    }
}

async fn handle_text(
    socket: &mut WebSocket,
    session: &Session,
    key: &RunnerKey,
    registered: &mut Option<Registered>,
    close_sender: &mpsc::Sender<Close>,
    text: &str,
) -> Result<(), Close> {
    let Ok(message) = serde_json::from_str::<Value>(text) else {
        return Ok(());
    };
    if message.get("jsonrpc") != Some(&json!("2.0")) {
        return Ok(());
    }
    let has_method = message.get("method").is_some_and(Value::is_string);

    match (has_method, message.get("id")) {
        (true, Some(id)) if request_id(&message).is_some() => {
            let reply = json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": METHOD_NOT_FOUND, "message": "Method not found" },
            });
            if let Some(registered) = registered {
                registered.traffic.agent_sent(&message);
                registered.traffic.host_sent(&reply);
            }
            send(socket, &session.config, reply).await?;
        }
        (false, Some(id)) => match registered {
            Some(registered) => registered.traffic.agent_sent(&message),
            None if id == &json!(INITIALIZE_ID) => {
                let result = initialize_result(&message)?;
                let info = agent_info(result);
                let (generation, runner_id) = register(key, &session.hello, info, close_sender.clone())
                    .await
                    .map_err(|error| server_error(&error))?
                    .ok_or_else(|| Close::new(CLOSE_AGENT_REMOVED, "agent removed"))?;
                *registered = Some(Registered {
                    generation,
                    runner_id,
                    traffic: AcpTraffic::default(),
                    published: AgentState::Idle,
                });
            }
            None => {}
        },
        _ => {}
    }

    Ok(())
}

fn initialize_result(message: &Value) -> Result<&Value, Close> {
    let not_initialized = || Close::new(CLOSE_NOT_INITIALIZED, "agent did not initialize");
    let result = message.get("result").ok_or_else(not_initialized)?;
    let version = result
        .get("protocolVersion")
        .and_then(Value::as_i64)
        .ok_or_else(not_initialized)?;
    if version != PROTOCOL_VERSION {
        return Err(Close::new(
            CLOSE_NOT_INITIALIZED,
            format!("unsupported protocol version {version}"),
        ));
    }

    Ok(result)
}

async fn publish_change(session: &Session, key: &RunnerKey, registered: &mut Option<Registered>) {
    let Some(registered) = registered else {
        return;
    };
    let state = registered.traffic.state();
    if state == registered.published {
        return;
    }
    registered.published = state;

    if session.registry.set_state(key, registered.generation, state)
        && let Err(error) = publish_state(key.workspace_id, registered.runner_id).await
    {
        tracing::error!(%error, "could not publish a runner state");
    }
}

async fn check_credentials(session: &Session, key: &RunnerKey) -> Result<(), Close> {
    match connection_is_live(&session.principal.connection).await {
        Ok(true) => {}
        Ok(false) => return Err(Close::new(CLOSE_UNAUTHENTICATED, "token revoked or expired")),
        Err(error) => tracing::error!(%error, "could not re-check a runner token"),
    }

    match find_active_agent(key.workspace_id, key.user_id).await {
        Ok(None) => return Err(Close::new(CLOSE_AGENT_REMOVED, "agent removed")),
        Ok(Some(_)) => {}
        Err(error) => tracing::error!(%error, "could not re-check a runner agent"),
    }

    Ok(())
}

async fn connection_is_live(held: &Connection) -> laravel::Result<bool> {
    let Some(connection) = Connection::find(held.id).await? else {
        return Ok(false);
    };
    let is_open = connection.revoked_at.is_none()
        && connection
            .expires_at
            .is_none_or(|expires_at| expires_at > laravel::now().timestamp());
    if !is_open {
        return Ok(false);
    }

    match connection.granted_by {
        Some(granter) => is_active_member(connection.workspace_id, granter).await,
        None => Ok(false),
    }
}

fn within_rate(recent: &mut VecDeque<Instant>) -> bool {
    let now = Instant::now();
    while recent
        .front()
        .is_some_and(|sent| now.duration_since(*sent) > MESSAGE_WINDOW)
    {
        recent.pop_front();
    }
    if recent.len() >= MAX_MESSAGES_PER_SECOND {
        return false;
    }
    recent.push_back(now);

    true
}

fn initialize_request() -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": INITIALIZE_ID,
        "method": "initialize",
        "params": {
            "protocolVersion": PROTOCOL_VERSION,
            "clientCapabilities": { "fs": { "readTextFile": false, "writeTextFile": false }, "terminal": false },
            "clientInfo": { "name": "denrei", "title": "Denrei", "version": env!("CARGO_PKG_VERSION") },
        },
    })
}

async fn send(socket: &mut WebSocket, config: &RunnerConfig, message: Value) -> Result<(), Close> {
    send_frame(
        socket,
        Message::Text(message.to_string().into()),
        config.heartbeat_timeout,
    )
    .await
}

async fn send_frame(socket: &mut WebSocket, message: Message, limit: Duration) -> Result<(), Close> {
    timeout(limit, socket.send(message))
        .await
        .map_err(|_| connection_lost())?
        .map_err(|_| connection_lost())
}

fn connection_lost() -> Close {
    Close::new(CLOSE_SERVER_ERROR, "connection lost")
}

fn frame_error(error: &str) -> Close {
    if error.contains("too long") || error.contains("limit exceeded") {
        return Close::new(CLOSE_TOO_BIG, "frame too large");
    }

    connection_lost()
}

fn server_error(error: &laravel::Error) -> Close {
    tracing::error!(%error, "runner socket failed");

    Close::new(CLOSE_SERVER_ERROR, "server error")
}

fn runner_close(frame: Option<CloseFrame>) -> Close {
    let reason = frame.as_ref().map_or("", |frame| frame.reason.as_str());
    let exit_code = reason
        .strip_prefix("agent exited (code ")
        .and_then(|rest| rest.strip_suffix(')'))
        .and_then(|code| code.parse::<i32>().ok());
    let reason = match (reason, exit_code) {
        ("runner stopped" | "agent killed by signal", _) => reason.to_owned(),
        (_, Some(code)) => format!("agent exited (code {code})"),
        _ => "runner closed".to_owned(),
    };

    Close::new(CLOSE_NORMAL, reason)
}
