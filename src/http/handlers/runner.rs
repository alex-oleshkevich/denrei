use std::collections::{HashMap, HashSet, VecDeque};
use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::response::{IntoResponse, Response};
use denrei_protocol::{
    self as protocol, Entries, HELLO, Hello, INVALID_PARAMS, Incoming, MAX_MESSAGE_BYTES, MCP_CONFIG, MCP_STATUS,
    METHOD_NOT_FOUND, McpStatus, Prompt, RUNNER_QUOTA, Release, RunnerQuota, SESSION_ENTRIES, SESSION_PROMPT,
    SESSION_RELEASE, SESSION_STATE, SESSION_STEER, SESSION_STOP, SessionState, SessionUsage, State, SteerOutcome,
    SteerReply, Stop, is_valid_id, parse_version,
};
use laravel::context::Context;
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::{Notify, mpsc};
use tokio::time::{Instant, interval_at, sleep, timeout};

use crate::actions::agents::{agent_setting, find_active_agent};
use crate::actions::mcp_runner::{mcp_snapshot, report_mcp_status};
use crate::actions::oauth::RUNNER_CLIENT_ID;
use crate::actions::runner_sessions::{
    abandon_stop, accept_prompt, accept_steer, apply_state, dispatch, fail_prompt, refuse_steer, released_sessions,
    store_entries,
};
use crate::actions::runners::{
    connect, connection_is_live, disconnect, open_sessions, register, update_options, update_quota,
};
use crate::http::principal::{Principal, principal, unauthorized};
use crate::models::UserKind;
use crate::runner::{
    CLOSE_AGENT_REMOVED, CLOSE_REPLACED, CLOSE_TOO_MANY, CLOSE_UNAUTHENTICATED, CLOSE_UPGRADE, Close,
    MIN_RUNNER_VERSION, RunnerConfig, RunnerKey, RunnerRegistry, Wakers,
};

const MAX_RUNNER_FRAME_BYTES: usize = MAX_MESSAGE_BYTES;
const MAX_MESSAGES_PER_SECOND: usize = 50;
const MESSAGE_WINDOW: Duration = Duration::from_secs(1);

const CLOSE_NORMAL: u16 = 1000;
const CLOSE_TOO_BIG: u16 = 1009;
const CLOSE_SERVER_ERROR: u16 = 1011;
const CLOSE_NO_HELLO: u16 = 4422;

struct Session {
    principal: Principal,
    config: Inject<RunnerConfig>,
    registry: Inject<RunnerRegistry>,
}

struct InFlight {
    session_id: Uuid,
    prompt_id: Uuid,
    is_steer: bool,
}

struct Link {
    generation: u64,
    wake: Arc<Notify>,
    mcp_changed: Arc<Notify>,
    max_running: u8,
    in_flight: HashMap<u64, InFlight>,
    stops: HashMap<u64, Uuid>,
    checkouts: HashSet<Uuid>,
    next_request_id: u64,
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

struct OpenSocket {
    registry: Inject<RunnerRegistry>,
    key: RunnerKey,
    socket_id: u64,
}

impl Drop for OpenSocket {
    fn drop(&mut self) {
        self.registry.forget(&self.key, self.socket_id);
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
    if principal.connection.client_id.as_deref() != Some(RUNNER_CLIENT_ID)
        || agent_setting(principal.connection.workspace_id, principal.user.id)
            .await?
            .is_some_and(|s| s.provider_id.is_some())
    {
        return Err(laravel::abort(403));
    }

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
    let close = if session.principal.user.kind == UserKind::Agent {
        run(&mut socket, &session).await
    } else {
        Close::new(CLOSE_AGENT_REMOVED, "not an agent")
    };

    let frame = Message::Close(Some(CloseFrame {
        code: close.code,
        reason: close.reason.into(),
    }));
    let _ = send_frame(&mut socket, frame, session.config.heartbeat_timeout).await;
}

async fn run(socket: &mut WebSocket, session: &Session) -> Close {
    let key = RunnerKey {
        workspace_id: session.principal.connection.workspace_id,
        user_id: session.principal.user.id,
    };
    let (close_sender, close_receiver) = mpsc::channel(1);
    let socket_id = session.registry.start(key.clone(), close_sender.clone());
    let open = OpenSocket {
        registry: session.registry.clone(),
        key: key.clone(),
        socket_id,
    };

    let mut link = None;
    let Err(close) = drive(socket, session, &key, &mut link, &close_sender, close_receiver).await;
    drop(open);

    if let Some(link) = link {
        let is_removed = close.code == CLOSE_AGENT_REMOVED;
        if let Err(error) = disconnect(&key, link.generation, &close.reason, is_removed).await {
            tracing::error!(%error, "could not record a runner disconnect");
        }
    }

    close
}

async fn drive(
    socket: &mut WebSocket,
    session: &Session,
    key: &RunnerKey,
    link: &mut Option<Link>,
    close_sender: &mpsc::Sender<Close>,
    mut close_receiver: mpsc::Receiver<Close>,
) -> Result<Infallible, Close> {
    check_credentials(session, key).await?;

    let config = &session.config;
    let mut ping = interval_at(Instant::now() + config.ping_every, config.ping_every);
    let heartbeat = sleep(config.heartbeat_timeout);
    let hello_deadline = sleep(config.hello_timeout);
    let mut release = interval_at(Instant::now() + config.release_every, config.release_every);
    tokio::pin!(heartbeat, hello_deadline);
    let mut recent = VecDeque::new();

    loop {
        let wake = link.as_ref().map(|link| link.wake.clone()).unwrap_or_default();
        let mcp_changed = link.as_ref().map(|link| link.mcp_changed.clone()).unwrap_or_default();
        tokio::select! {
            biased;
            Some(close) = close_receiver.recv() => return Err(close),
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
                        handle_text(socket, session, key, link, close_sender, text.as_str()).await?;
                    }
                    Message::Close(frame) => return Err(runner_close(frame)),
                    Message::Binary(_) | Message::Ping(_) | Message::Pong(_) => {}
                }
            }
            () = mcp_changed.notified(), if link.is_some() => send_mcp_config(socket, session, key).await?,
            () = wake.notified(), if link.is_some() => {
                if let Some(link) = link.as_mut() {
                    send_prompts(socket, session, key, link).await?;
                }
            }
            _ = ping.tick() => {
                check_credentials(session, key).await?;
                send_frame(socket, Message::Ping(Vec::new().into()), config.heartbeat_timeout).await?;
            }
            _ = release.tick(), if link.is_some() => {
                if let Some(link) = link.as_mut() {
                    send_releases(socket, session, key, link).await?;
                }
            }
            () = &mut heartbeat => return Err(Close::new(CLOSE_SERVER_ERROR, "heartbeat timed out")),
            () = &mut hello_deadline, if link.is_none() => {
                return Err(Close::new(CLOSE_NO_HELLO, "no hello in time"));
            }
        }
    }
}

async fn handle_text(
    socket: &mut WebSocket,
    session: &Session,
    key: &RunnerKey,
    link: &mut Option<Link>,
    close_sender: &mpsc::Sender<Close>,
    text: &str,
) -> Result<(), Close> {
    let Ok(message) = serde_json::from_str::<Incoming>(text) else {
        return Ok(());
    };
    if message.jsonrpc != "2.0" {
        return Ok(());
    }

    match (message.method.as_deref(), message.id.as_ref()) {
        (Some(method), Some(id)) if is_valid_id(id) => {
            let is_linked = link.is_some();
            let reply = match method {
                HELLO => say_hello(session, key, link, close_sender, id, message.params).await?,
                SESSION_ENTRIES if is_linked => handle_entries(key, id, message.params).await?,
                _ => protocol::error(id, METHOD_NOT_FOUND, "Method not found"),
            };

            send_frame(socket, Message::Text(reply.into()), session.config.heartbeat_timeout).await
        }
        (Some(protocol::RUNNER_OPTIONS), None) => {
            if let Some(link) = link
                && let Some(options) = message.params.and_then(|params| serde_json::from_value(params).ok())
            {
                update_options(key, link.generation, options)
                    .await
                    .map_err(|error| server_error(&error))?;
            }
            Ok(())
        }
        (Some(MCP_STATUS), None) if link.is_some() => handle_mcp_status(key, message.params).await,
        (Some(SESSION_STATE), None) => match link.as_mut() {
            Some(link) => handle_state(key, link, message.params).await,
            None => Ok(()),
        },
        (Some(RUNNER_QUOTA), None) => {
            if let Some(link) = link.as_ref()
                && let Some(quota) = message
                    .params
                    .and_then(|params| serde_json::from_value::<RunnerQuota>(params).ok())
            {
                update_quota(key, link.generation, quota)
                    .await
                    .map_err(|error| server_error(&error))?;
            }

            Ok(())
        }
        (None, Some(_)) => match link.as_mut() {
            Some(link) => handle_reply(key, link, message).await,
            None => Ok(()),
        },
        _ => Ok(()),
    }
}

async fn say_hello(
    session: &Session,
    key: &RunnerKey,
    link: &mut Option<Link>,
    close_sender: &mpsc::Sender<Close>,
    id: &Value,
    params: Option<Value>,
) -> Result<String, Close> {
    let refuse = |reason: &str| Ok(protocol::error(id, INVALID_PARAMS, reason));
    if link.is_some() {
        return refuse("hello already received");
    }
    let Ok(hello) = serde_json::from_value::<Hello>(params.unwrap_or(Value::Null)) else {
        return refuse("hello is not the expected JSON");
    };
    if let Err(reason) = hello.validate() {
        return refuse(reason);
    }
    if parse_version(&hello.runner_version).is_some_and(|version| version < MIN_RUNNER_VERSION) {
        return Err(Close::new(CLOSE_UPGRADE, "upgrade denrei-runner"));
    }

    connect(key, &session.principal.connection, &hello)
        .await
        .map_err(|error| server_error(&error))??;
    let generation = register(key, &hello, close_sender.clone())
        .await
        .map_err(|error| server_error(&error))?
        .ok_or_else(|| Close::new(CLOSE_AGENT_REMOVED, "agent removed"))?;
    let Wakers {
        prompts: wake,
        mcp: mcp_changed,
    } = session
        .registry
        .wakers(key, generation)
        .ok_or_else(|| Close::new(CLOSE_REPLACED, "replaced by a new connection"))?;
    // The drive loop polls this branch before `wake`, so the config goes out after the hello reply and before any prompt.
    mcp_changed.notify_one();
    wake.notify_one();
    let mut checkouts: HashSet<Uuid> = hello
        .checkouts
        .iter()
        .filter_map(|id| Uuid::parse_str(id).ok())
        .collect();
    let released = take_released(key, &mut checkouts)
        .await
        .map_err(|error| server_error(&error))?;
    *link = Some(Link {
        generation,
        wake,
        mcp_changed,
        max_running: hello.max_running,
        in_flight: HashMap::new(),
        stops: HashMap::new(),
        checkouts,
        next_request_id: 1,
    });

    let sessions = open_sessions(key).await.map_err(|error| server_error(&error))?;

    Ok(protocol::reply(
        id,
        &json!({ "sessions": sessions, "released": released }),
    ))
}

async fn take_released(key: &RunnerKey, checkouts: &mut HashSet<Uuid>) -> laravel::Result<Vec<Uuid>> {
    let session_ids: Vec<Uuid> = checkouts.iter().copied().collect();
    let released = released_sessions(key, &session_ids).await?;
    for session_id in &released {
        checkouts.remove(session_id);
    }

    Ok(released)
}

async fn send_releases(
    socket: &mut WebSocket,
    session: &Session,
    key: &RunnerKey,
    link: &mut Link,
) -> Result<(), Close> {
    let released = take_released(key, &mut link.checkouts)
        .await
        .map_err(|error| server_error(&error))?;
    for session_id in released {
        let release = Release {
            session_id: session_id.to_string(),
        };
        let frame = protocol::notification(SESSION_RELEASE, &release);
        send_frame(socket, Message::Text(frame.into()), session.config.heartbeat_timeout).await?;
    }

    Ok(())
}

async fn handle_entries(key: &RunnerKey, id: &Value, params: Option<Value>) -> Result<String, Close> {
    let Some(entries) = params.and_then(|params| serde_json::from_value::<Entries>(params).ok()) else {
        return Ok(protocol::error(id, INVALID_PARAMS, "invalid entries"));
    };

    match store_entries(key, entries)
        .await
        .map_err(|error| server_error(&error))?
    {
        Ok(()) => Ok(protocol::reply(id, &json!({}))),
        Err(reason) => {
            tracing::warn!(method = SESSION_ENTRIES, reason, "runner entries refused");

            Ok(protocol::error(id, INVALID_PARAMS, reason))
        }
    }
}

async fn handle_mcp_status(key: &RunnerKey, params: Option<Value>) -> Result<(), Close> {
    let Some(status) = params.and_then(|params| serde_json::from_value::<McpStatus>(params).ok()) else {
        tracing::warn!(method = MCP_STATUS, "runner status refused");

        return Ok(());
    };

    report_mcp_status(key, status)
        .await
        .map_err(|error| server_error(&error))
}

/// A snapshot over the frame limit fails closed: the runner gets no servers, so every removal still applies.
async fn send_mcp_config(socket: &mut WebSocket, session: &Session, key: &RunnerKey) -> Result<(), Close> {
    let mut config = mcp_snapshot(key.workspace_id)
        .await
        .map_err(|error| server_error(&error))?;
    let mut frame = protocol::notification(MCP_CONFIG, &config);
    if frame.len() > MAX_MESSAGE_BYTES {
        tracing::warn!(workspace_id = %key.workspace_id, bytes = frame.len(), "MCP config too large; sending no servers");
        config.servers.clear();
        frame = protocol::notification(MCP_CONFIG, &config);
    }

    send_frame(socket, Message::Text(frame.into()), session.config.heartbeat_timeout).await
}

async fn handle_state(key: &RunnerKey, link: &mut Link, params: Option<Value>) -> Result<(), Close> {
    let Some(mut params) = params else {
        return Ok(());
    };
    let usage = params.as_object_mut().and_then(|params| params.remove("usage"));
    let Ok(mut state) = serde_json::from_value::<SessionState>(params) else {
        tracing::warn!(method = SESSION_STATE, "runner state refused");

        return Ok(());
    };
    state.usage = usage.and_then(|usage| {
        SessionUsage::deserialize(&usage).ok().or_else(|| {
            Some(SessionUsage {
                prompt_id: usage.get("prompt_id")?.as_str()?.to_owned(),
                ..SessionUsage::default()
            })
        })
    });

    let session_id = Uuid::parse_str(&state.session_id).ok();
    let ends_turn = matches!(state.state, State::Idle | State::Error);
    let is_applied = apply_state(key, link.generation, state)
        .await
        .map_err(|error| server_error(&error))?;
    if let Some(session_id) = session_id.filter(|_| ends_turn && is_applied) {
        refuse_steers_of(key, link, session_id)
            .await
            .map_err(|error| server_error(&error))?;
    }
    link.wake.notify_one();

    Ok(())
}

async fn handle_reply(key: &RunnerKey, link: &mut Link, message: Incoming) -> Result<(), Close> {
    if message.result.is_none() && message.error.is_none() {
        return Ok(());
    }

    let steer_reply = message
        .result
        .as_ref()
        .and_then(|result| SteerReply::deserialize(result).ok());
    if let Some(reply) = steer_reply {
        return apply_steer_reply(key, link, reply).await;
    }

    let request_id = message.id.as_ref().and_then(Value::as_u64);
    if let Some(session_id) = request_id.and_then(|id| link.stops.remove(&id)) {
        if message.error.is_some() {
            abandon_stop(key, session_id)
                .await
                .map_err(|error| server_error(&error))?;
            link.wake.notify_one();
        }

        return Ok(());
    }

    let Some(in_flight) = request_id.and_then(|id| link.in_flight.remove(&id)) else {
        return Ok(());
    };

    let InFlight {
        session_id,
        prompt_id,
        is_steer,
    } = in_flight;
    let outcome = if is_steer {
        refuse_steer(key, session_id, prompt_id).await
    } else if message.error.is_some() {
        fail_prompt(key, link.generation, session_id, prompt_id).await
    } else {
        accept_prompt(key, link.generation, session_id, prompt_id).await
    };
    outcome.map_err(|error| server_error(&error))?;
    link.wake.notify_one();

    Ok(())
}

async fn apply_steer_reply(key: &RunnerKey, link: &mut Link, reply: SteerReply) -> Result<(), Close> {
    let (Ok(session_id), Ok(prompt_id)) = (Uuid::parse_str(&reply.session_id), Uuid::parse_str(&reply.prompt_id))
    else {
        return Ok(());
    };

    link.in_flight.retain(|_, in_flight| {
        !(in_flight.is_steer && in_flight.session_id == session_id && in_flight.prompt_id == prompt_id)
    });
    let outcome = match reply.outcome {
        SteerOutcome::Injected => accept_steer(key, session_id, prompt_id).await,
        SteerOutcome::Refused => refuse_steer(key, session_id, prompt_id).await,
    };
    outcome.map_err(|error| server_error(&error))?;
    link.wake.notify_one();

    Ok(())
}

async fn refuse_steers_of(key: &RunnerKey, link: &mut Link, session_id: Uuid) -> laravel::Result<()> {
    let dropped: Vec<u64> = link
        .in_flight
        .iter()
        .filter(|(_, in_flight)| in_flight.is_steer && in_flight.session_id == session_id)
        .map(|(request_id, _)| *request_id)
        .collect();

    for request_id in dropped {
        if let Some(in_flight) = link.in_flight.remove(&request_id) {
            refuse_steer(key, session_id, in_flight.prompt_id).await?;
        }
    }

    Ok(())
}

async fn send_prompts(
    socket: &mut WebSocket,
    session: &Session,
    key: &RunnerKey,
    link: &mut Link,
) -> Result<(), Close> {
    let dispatched = dispatch(key, link.generation, link.max_running)
        .await
        .map_err(|error| server_error(&error))?;

    let mut frames = stop_frames(link, dispatched.stops)?;
    frames.extend(request_frames(link, dispatched.steers, true)?);
    frames.extend(request_frames(link, dispatched.prompts, false)?);
    for frame in frames {
        send_frame(socket, Message::Text(frame.into()), session.config.heartbeat_timeout).await?;
    }

    Ok(())
}

fn stop_frames(link: &mut Link, stops: Vec<Stop>) -> Result<Vec<String>, Close> {
    stops
        .into_iter()
        .map(|stop| {
            let session_id = Uuid::parse_str(&stop.session_id).map_err(|error| server_error(&error.into()))?;
            let request_id = link.next_request_id;
            link.next_request_id += 1;
            link.stops.insert(request_id, session_id);

            Ok(protocol::request(request_id, SESSION_STOP, &stop))
        })
        .collect()
}

fn request_frames(link: &mut Link, prompts: Vec<Prompt>, is_steer: bool) -> Result<Vec<String>, Close> {
    let method = if is_steer { SESSION_STEER } else { SESSION_PROMPT };

    prompts
        .into_iter()
        .map(|prompt| {
            let (session_id, prompt_id) = Uuid::parse_str(&prompt.session_id)
                .and_then(|session_id| Uuid::parse_str(&prompt.prompt_id).map(|prompt_id| (session_id, prompt_id)))
                .map_err(|error| server_error(&error.into()))?;
            let request_id = link.next_request_id;
            link.next_request_id += 1;
            link.checkouts.insert(session_id);
            link.in_flight.insert(
                request_id,
                InFlight {
                    session_id,
                    prompt_id,
                    is_steer,
                },
            );

            Ok(protocol::request(request_id, method, &prompt))
        })
        .collect()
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
    let reason = match frame.as_ref().map_or("", |frame| frame.reason.as_str()) {
        "runner stopped" => "runner stopped",
        _ => "runner closed",
    };

    Close::new(CLOSE_NORMAL, reason)
}
