use crate::common::roster;

use std::net::SocketAddr;
use std::time::Duration;

use app::actions::agent_sessions::{
    NewPrompt, NewSession, PromptContext, SendMode, agent_choices, release_queue, send_prompt, session_detail,
    session_summary, set_options, start_session, steer_prompt, stop_session,
};
use app::actions::agents::create_agent;
use app::actions::connections::{
    SECRET_LENGTH, TokenKind, close_runners, create_api_key, format_token, hash_secret, parse_token, revoke,
    revoke_granted_runners, revoke_visible,
};
use app::actions::members::lock_workspace;
use app::actions::oauth::{CLI_CLIENT_ID, RUNNER_CLIENT_ID};
use app::actions::plans::{NewPlan, create_plan, start_plan_session};
use app::actions::projects::ProjectScope;
use app::actions::references::{NewReference, attach_plan_reference};
use app::actions::runner_sessions::{accept_prompt, apply_state, fail_prompt, released_sessions};
use app::actions::runners::{
    delete_runner, release_dispatched, runner_view, sweep_runners, update_options, update_quota,
};
use app::models::{
    AgentSession, CodeHost, CodeHostKind, CodeHostState, Connection, Hue, Issue, IssueType, McpAuthKind,
    McpCredentials, McpServer, McpServerStatus, McpServerTool, Project, PullRequest, PullRequestIssue,
    PullRequestState, Repository, Runner, SessionEntry, SessionEntryKind, SessionErrorReason, SessionStatus, Status,
    StatusCategory, SteerState, User, Workspace, WorkspaceMember,
};
use app::runner::{AgentState, RunnerConfig, RunnerKey, RunnerRegistry};
use app::sync::{Action, mcp_change, record_change};
use denrei_protocol::{AgentOptions, MAX_BODY_BYTES, RunnerQuota, SessionState};
use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::stream::StreamExt;
use laravel::testing::prelude::*;
use laravel::validation::Sometimes;
use roster::{a_user, a_workspace, join, last_sync_id};
use serde_json::Value;
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::{WebSocketStream, client_async};

const WAIT: Duration = Duration::from_secs(10);
const QUIET: Duration = Duration::from_millis(300);
const FRAME_LIMIT: usize = 5 * 1024 * 1024;
const SERIALIZED_REPLY_OVERHEAD: usize = 11;
const SLOW_PING: Duration = Duration::from_secs(60);
const MESSAGE_CAP: usize = 50;
const FIN_BIT: u8 = 0x80;
const MASK_BIT: u8 = 0x80;
const TEXT_OPCODE: u8 = 1;
const BINARY_OPCODE: u8 = 2;
const SIXTEEN_BIT_LENGTH: u8 = 126;
const SIXTY_FOUR_BIT_LENGTH: u8 = 127;
const ZERO_MASK_KEY: [u8; 4] = [0; 4];

pub(crate) type Socket = WebSocketStream<TcpStream>;

fn app_with_fast_timings() -> Application {
    app::testing::configure()
        .with_services(|app| {
            app.instance(RunnerConfig {
                ping_every: Duration::from_millis(200),
                heartbeat_timeout: Duration::from_secs(2),
                hello_timeout: Duration::from_secs(1),
                release_every: SLOW_PING,
            });
        })
        .create()
}

pub(crate) fn app_with_slow_pings() -> Application {
    app::testing::configure()
        .with_services(|app| {
            app.instance(RunnerConfig {
                ping_every: SLOW_PING,
                heartbeat_timeout: SLOW_PING * 2,
                hello_timeout: SLOW_PING,
                release_every: SLOW_PING,
            });
        })
        .create()
}

fn app_with_fast_releases() -> Application {
    app::testing::configure()
        .with_services(|app| {
            app.instance(RunnerConfig {
                ping_every: SLOW_PING,
                heartbeat_timeout: SLOW_PING * 2,
                hello_timeout: SLOW_PING,
                release_every: Duration::from_millis(200),
            });
        })
        .create()
}

pub(crate) struct World {
    pub(crate) workspace: Workspace,
    pub(crate) owner_id: Uuid,
    address: SocketAddr,
}

pub(crate) async fn world(app: Application) -> World {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    app.boot().await.expect("a booted application");
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let address = listener.local_addr().expect("an address");
    laravel::task::spawn(async move { axum::serve(listener, app.into_router()).await });

    World {
        workspace,
        owner_id: owner.id,
        address,
    }
}

impl World {
    pub(crate) async fn an_agent(&self, name: &str) -> User {
        let workspace_id = self.workspace.id;
        let (agent, _) = db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            create_agent(tx, workspace_id, name).await
        })
        .await
        .expect("an agent");

        agent
    }

    pub(crate) async fn access_token(
        &self,
        client_id: &str,
        user_id: Uuid,
        granted_by: Option<Uuid>,
    ) -> (Connection, String) {
        let secret = laravel::str::random(SECRET_LENGTH);
        let connection = create!(Connection {
            id: laravel::str::uuid7(),
            workspace_id: self.workspace.id,
            user_id,
            client_id,
            scope: "write",
            granted_by,
            secret_hash: hash_secret("refresh"),
            access_token_hash: hash_secret(&secret),
            access_expires_at: laravel::now().plus(1.hours()).timestamp(),
            expires_at: laravel::now().plus(30.days()).timestamp(),
        })
        .await
        .expect("a connection");
        let token = format_token(TokenKind::Access, connection.id, &secret);

        (connection, token)
    }

    async fn agent_token(&self, name: &str) -> String {
        let agent = self.an_agent(name).await;

        self.access_token(RUNNER_CLIENT_ID, agent.id, Some(self.owner_id))
            .await
            .1
    }

    pub(crate) async fn agent_connection(&self, name: &str, granted_by: Uuid) -> (User, Connection, String) {
        let agent = self.an_agent(name).await;
        let (connection, token) = self.access_token(RUNNER_CLIENT_ID, agent.id, Some(granted_by)).await;

        (agent, connection, token)
    }

    pub(crate) async fn runner(&self, token: &str) -> Result<Socket, u16> {
        let mut request = "ws://localhost:8040/runner/ws"
            .into_client_request()
            .expect("a request");
        request
            .headers_mut()
            .insert("authorization", format!("Bearer {token}").parse().expect("a header"));
        let stream = TcpStream::connect(self.address).await.expect("a connection");

        match client_async(request, stream).await {
            Ok((socket, _)) => Ok(socket),
            Err(tokio_tungstenite::tungstenite::Error::Http(response)) => Err(response.status().as_u16()),
            Err(error) => panic!("unexpected {error}"),
        }
    }

    pub(crate) async fn online(&self, token: &str, name: &str) -> Socket {
        let mut socket = self.runner(token).await.expect("an upgrade");
        let reply = say_hello(&mut socket, name).await;
        assert!(reply["result"].is_object(), "{reply}");

        socket
    }

    async fn a_session(&self, agent_id: Uuid, hours_ago: i64) -> AgentSession {
        let started = laravel::now().minus(hours_ago.hours());
        let now = laravel::now();

        create!(AgentSession {
            workspace_id: self.workspace.id,
            agent_id,
            started_by_id: self.owner_id,
            title: "A session",
            status: SessionStatus::Idle,
            last_activity_at: &now,
            started_at: &started,
        })
        .await
        .expect("a session")
    }

    async fn runner_row(&self, name: &str) -> Option<Runner> {
        Runner::first_where(Runner::workspace_id.eq(self.workspace.id) & Runner::name.eq(name))
            .await
            .expect("a query")
    }

    async fn when_row(&self, name: &str, status: &str) -> Runner {
        for _ in 0..100 {
            if let Some(runner) = self.runner_row(name).await.filter(|runner| runner.status == status) {
                return runner;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("runner {name} never read {status}");
    }

    async fn state(&self, runner: &Runner) -> AgentState {
        let key = RunnerKey {
            workspace_id: self.workspace.id,
            user_id: runner.user_id,
        };

        laravel::resolve::<RunnerRegistry>()
            .await
            .expect("a registry")
            .state(&key)
    }
}

pub(crate) async fn next_json(socket: &mut Socket) -> Value {
    loop {
        let frame = next_frame(socket).await;
        if frame["method"] != "mcp/config" {
            return frame;
        }
    }
}

async fn next_frame(socket: &mut Socket) -> Value {
    loop {
        match tokio::time::timeout(WAIT, socket.next())
            .await
            .expect("a frame in time")
        {
            Some(Ok(Message::Text(text))) => return serde_json::from_str(text.as_str()).expect("JSON"),
            Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
            other => panic!("expected a text frame, got {other:?}"),
        }
    }
}

async fn next_close(socket: &mut Socket) -> (u16, String) {
    loop {
        match tokio::time::timeout(WAIT, socket.next())
            .await
            .expect("a frame in time")
        {
            Some(Ok(Message::Close(Some(CloseFrame { code, reason })))) => {
                return (u16::from(code), reason.to_string());
            }
            Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
            Some(Ok(Message::Text(text))) if text.contains("\"mcp/config\"") => {}
            other => panic!("expected a close, got {other:?}"),
        }
    }
}

async fn write_frame(socket: &mut Socket, opcode: u8, payload: &[u8]) -> std::io::Result<()> {
    let mut frame = vec![FIN_BIT | opcode];
    match payload.len() {
        length if length < usize::from(SIXTEEN_BIT_LENGTH) => frame.push(MASK_BIT | length as u8),
        length if length <= usize::from(u16::MAX) => {
            frame.push(MASK_BIT | SIXTEEN_BIT_LENGTH);
            frame.extend((length as u16).to_be_bytes());
        }
        length => {
            frame.push(MASK_BIT | SIXTY_FOUR_BIT_LENGTH);
            frame.extend((length as u64).to_be_bytes());
        }
    }
    frame.extend(ZERO_MASK_KEY);
    frame.extend(payload);

    socket.get_mut().write_all(&frame).await
}

async fn send_frame(socket: &mut Socket, opcode: u8, payload: &[u8]) {
    write_frame(socket, opcode, payload).await.expect("a written frame");
}

async fn send_text(socket: &mut Socket, text: String) {
    send_frame(socket, TEXT_OPCODE, text.as_bytes()).await;
}

fn hello_params(name: &str) -> Value {
    json!({ "name": name, "labels": ["os=linux"], "runner_version": "0.4.0", "max_running": 2 })
}

pub(crate) async fn send_hello(socket: &mut Socket, params: Value) {
    let request = json!({ "jsonrpc": "2.0", "id": 1, "method": "runner/hello", "params": params });
    send_text(socket, request.to_string()).await;
}

async fn probe(socket: &mut Socket) {
    let request = json!({ "jsonrpc": "2.0", "id": 2, "method": "probe", "params": {} });
    send_text(socket, request.to_string()).await;

    let reply = next_json(socket).await;
    assert_eq!(reply["error"]["code"], -32601, "{reply}");
}

async fn say_hello(socket: &mut Socket, name: &str) -> Value {
    send_hello(socket, hello_params(name)).await;

    next_json(socket).await
}

// GIVEN an agent with open sessions A (started first) and B, a closed session C, and a runner row with agent info
// from an old runner
// WHEN a runner of that agent says hello
// THEN the reply lists B then A and not C
// AND the row reads online, the view reads idle and the old agent info is gone
#[laravel::test(app = app_with_fast_timings)]
async fn a_hello_registers_the_runner_idle_and_lists_open_sessions(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    create!(Runner {
        workspace_id: world.workspace.id,
        user_id: agent.id,
        name: "laptop",
        agent_info: Some(json!({ "name": "Claude Code", "version": "0.115.1" })),
        status: "disconnected",
        status_changed_at: laravel::now(),
    })
    .await
    .expect("a runner");
    let first = world.a_session(agent.id, 2).await;
    let second = world.a_session(agent.id, 1).await;
    let closed = world.a_session(agent.id, 3).await.id;
    db::query!("UPDATE agent_sessions SET status = 'closed', closed_at = now() WHERE id = {closed}")
        .statement()
        .await
        .expect("a closed session");

    let mut runner = world.runner(&token).await.expect("an upgrade");
    let reply = say_hello(&mut runner, "laptop").await;

    assert_eq!(reply["id"], 1);
    assert_eq!(
        reply["result"],
        json!({ "sessions": [
            { "session_id": second.id },
            { "session_id": first.id },
        ], "released": [] })
    );
    let row = world.when_row("laptop", "online").await;
    assert_eq!(world.state(&row).await, AgentState::Idle);
    let view = runner_view(world.workspace.id, row.id)
        .await
        .expect("a view")
        .expect("a runner");
    let view = serde_json::to_value(view).expect("JSON");
    assert_eq!(view["state"], "idle");
    assert_eq!(view["agent_info"], Value::Null);
    assert_eq!(view["labels"]["os"], "linux");
}

// GIVEN runner "laptop" online
// WHEN a second socket of the same agent says hello as "laptop"
// THEN the first closes 4409 and the row stays online and idle
#[laravel::test(app = app_with_fast_timings)]
async fn a_second_hello_replaces_the_first_socket(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut first = world.online(&key, "laptop").await;
    world.when_row("laptop", "online").await;

    let _second = world.online(&key, "laptop").await;

    assert_eq!(
        next_close(&mut first).await,
        (4409, "replaced by a new connection".to_owned())
    );
    tokio::time::sleep(QUIET).await;
    let row = world.when_row("laptop", "online").await;
    assert_eq!(world.state(&row).await, AgentState::Idle);
}

// GIVEN a socket that sends no hello
// WHEN the hello timeout of 1 second passes
// THEN the socket closes 4422 "no hello in time" and no runner row exists
#[laravel::test(app = app_with_fast_timings)]
async fn no_hello_in_time_closes_4422(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut socket = world.runner(&key).await.expect("an upgrade");

    assert_eq!(next_close(&mut socket).await, (4422, "no hello in time".to_owned()));
    assert!(world.runner_row("laptop").await.is_none());
}

// GIVEN a socket
// WHEN it sends a hello with 17 labels, then a good hello, then a second good hello
// THEN the first gets -32602 "too many labels" and the socket stays open
// AND the good one registers the runner
// AND the second good one gets -32602 "hello already received"
#[laravel::test(app = app_with_fast_timings)]
async fn a_bad_hello_gets_32602_and_a_second_hello_too(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut runner = world.runner(&key).await.expect("an upgrade");

    let labels: Vec<String> = (0..17).map(|index| format!("k{index}=v")).collect();
    send_hello(
        &mut runner,
        json!({ "name": "laptop", "labels": labels, "runner_version": "0.4.0", "max_running": 2 }),
    )
    .await;
    let refused = next_json(&mut runner).await;
    assert_eq!(refused["id"], 1);
    assert_eq!(refused["error"]["code"], -32602);
    assert_eq!(refused["error"]["message"], "too many labels");
    assert!(world.runner_row("laptop").await.is_none());

    let accepted = say_hello(&mut runner, "laptop").await;
    assert!(accepted["result"].is_object());
    world.when_row("laptop", "online").await;

    let again = say_hello(&mut runner, "laptop").await;
    assert_eq!(again["error"]["code"], -32602);
    assert_eq!(again["error"]["message"], "hello already received");
}

// GIVEN a socket
// WHEN it says hello with runner_version "0.1.9"
// THEN the socket closes 4426 "upgrade denrei-runner" and no runner row is written
#[laravel::test(app = app_with_fast_timings)]
async fn an_old_runner_closes_4426(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut runner = world.runner(&key).await.expect("an upgrade");

    send_hello(
        &mut runner,
        json!({ "name": "laptop", "labels": [], "runner_version": "0.1.9", "max_running": 2 }),
    )
    .await;

    assert_eq!(
        next_close(&mut runner).await,
        (4426, "upgrade denrei-runner".to_owned())
    );
    assert!(world.runner_row("laptop").await.is_none());
}

// GIVEN a registered runner
// WHEN it sends 51 text messages at once
// THEN the socket closes 4429 "too many messages"
#[laravel::test(app = app_with_slow_pings)]
async fn fifty_one_messages_in_a_second_close_4429(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut runner = world.online(&key, "laptop").await;

    for _ in 1..MESSAGE_CAP {
        send_text(&mut runner, "{}".to_owned()).await;
    }
    assert!(tokio::time::timeout(QUIET, next_close(&mut runner)).await.is_err());
    send_text(&mut runner, "{}".to_owned()).await;

    assert_eq!(next_close(&mut runner).await, (4429, "too many messages".to_owned()));
}

// GIVEN a registered runner and a second registered runner
// WHEN the first sends "not json", a binary frame and a request for the unknown method "runner/nothing" with id 7
// THEN "not json" gets nothing, the binary frame is ignored and the socket stays open
// AND the request gets -32601 "Method not found" with id 7
// AND a text frame over 5 MiB from the second closes 1009 "frame too large"
#[laravel::test(app = app_with_fast_timings)]
async fn bad_frames_after_hello_are_answered_ignored_or_closed(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut runner = world.online(&key, "laptop").await;

    send_text(&mut runner, "not json".to_owned()).await;
    send_frame(&mut runner, BINARY_OPCODE, &[1]).await;
    send_text(
        &mut runner,
        json!({ "jsonrpc": "2.0", "id": 7, "method": "runner/nothing", "params": {} }).to_string(),
    )
    .await;

    let reply = next_json(&mut runner).await;
    assert_eq!(reply["id"], 7);
    assert_eq!(reply["error"]["code"], -32601);
    assert_eq!(reply["error"]["message"], "Method not found");
    assert!(tokio::time::timeout(QUIET, next_json(&mut runner)).await.is_err());

    let mut big = world.online(&world.agent_token("Reviewer").await, "desktop").await;
    let _ = write_frame(&mut big, TEXT_OPCODE, "x".repeat(FRAME_LIMIT + 1).as_bytes()).await;
    assert_eq!(next_close(&mut big).await, (1009, "frame too large".to_owned()));
}

// GIVEN four agents with one socket each that have not said hello, one with a runner row and one whose key a member granted
// WHEN the runner is deleted, a connection is revoked, an agent is removed and the granter is disabled
// THEN each socket closes 4401 within a second, "runner deleted" for the first and "connection revoked" for the others
#[laravel::test(app = app_with_slow_pings)]
async fn a_socket_before_its_hello_closes_4401_at_once(app: Application) {
    let world = world(app).await;
    let owner = User::find(world.owner_id).await.expect("a query").expect("an owner");
    let granter = a_user("granter@example.com").await;
    join(&world.workspace, &granter, "member").await;
    let (first, _, first_token) = world.agent_connection("First", world.owner_id).await;
    let (_, second_connection, second_token) = world.agent_connection("Second", world.owner_id).await;
    let (third, _, third_token) = world.agent_connection("Third", world.owner_id).await;
    let (_, _, fourth_token) = world.agent_connection("Fourth", granter.id).await;
    let row = create!(Runner {
        workspace_id: world.workspace.id,
        user_id: first.id,
        name: "laptop",
        status: "disconnected",
        status_changed_at: laravel::now(),
    })
    .await
    .expect("a runner");
    let key = |agent: &User| RunnerKey {
        workspace_id: world.workspace.id,
        user_id: agent.id,
    };
    let mut sockets = Vec::new();
    for token in [&first_token, &second_token, &third_token, &fourth_token] {
        let mut socket = world.runner(token).await.expect("an upgrade");
        probe(&mut socket).await;
        sockets.push(socket);
    }

    delete_runner(world.workspace.id, row.id).await.expect("a delete");
    revoke_visible(world.workspace.id, &owner, second_connection.id)
        .await
        .expect("a revoked connection");
    revoke(Connection::user_id.eq(third.id) & Connection::client_id.eq(RUNNER_CLIENT_ID))
        .await
        .expect("a revoked key");
    close_runners(&[key(&third)]).await.expect("a push");
    let membership = WorkspaceMember::query().filter(WorkspaceMember::user_id.eq(granter.id));
    update!(membership {
        removed_at: laravel::now()
    })
    .await
    .expect("a removed granter");
    let granted = revoke_granted_runners(world.workspace.id, granter.id)
        .await
        .expect("granted runners");
    close_runners(&granted).await.expect("a push");

    let reasons = [
        "runner deleted",
        "connection revoked",
        "connection revoked",
        "connection revoked",
    ];
    for (socket, reason) in sockets.iter_mut().zip(reasons) {
        let closed = tokio::time::timeout(Duration::from_secs(1), next_close(socket))
            .await
            .expect("a close within a second");
        assert_eq!(closed, (4401, reason.to_owned()));
    }
}

// AC-7
// GIVEN an online runner
// WHEN its key is revoked and the ping tick runs
// THEN the socket closes 4401 and the row reads "token revoked or expired"
#[laravel::test(app = app_with_fast_timings)]
async fn a_revoked_key_closes_4401(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut runner = world.online(&key, "laptop").await;
    world.when_row("laptop", "online").await;

    let (_, connection_id, _) = parse_token(&key).expect("a key");
    revoke(Connection::id.eq(connection_id)).await.expect("a revoked key");

    assert_eq!(
        next_close(&mut runner).await,
        (4401, "token revoked or expired".to_owned())
    );
    let row = world.when_row("laptop", "disconnected").await;
    assert_eq!(row.status_reason.as_deref(), Some("token revoked or expired"));
}

// AC-7
// GIVEN an online runner
// WHEN its agent is removed from the workspace and the ping tick runs
// THEN the socket closes 4403 and the row is deleted
#[laravel::test(app = app_with_fast_timings)]
async fn a_removed_agent_closes_4403_and_loses_its_row(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut runner = world.online(&key, "laptop").await;
    let row = world.when_row("laptop", "online").await;

    let membership = WorkspaceMember::query().filter(WorkspaceMember::user_id.eq(row.user_id));
    update!(membership {
        removed_at: laravel::now()
    })
    .await
    .expect("a removed agent");

    assert_eq!(next_close(&mut runner).await, (4403, "agent removed".to_owned()));
    for _ in 0..100 {
        if world.runner_row("laptop").await.is_none() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the row was never deleted");
}

// AC-6
// GIVEN an online runner that goes silent
// WHEN the heartbeat timeout passes
// THEN the row reads disconnected with "heartbeat timed out"
#[laravel::test(app = app_with_fast_timings)]
async fn a_silent_runner_is_disconnected(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let _runner = world.online(&key, "laptop").await;
    world.when_row("laptop", "online").await;

    let row = world.when_row("laptop", "disconnected").await;

    assert_eq!(row.status_reason.as_deref(), Some("heartbeat timed out"));
}

// AC-37
// GIVEN a person's API key, a denrei-cli access token and a forged token
// WHEN each connects, and then a denrei-runner access token connects
// THEN the key and the cli token get 403, the forged one 401, no runner row exists, and the runner token upgrades
#[laravel::test(app = app_with_fast_timings)]
async fn only_a_runner_token_connects(app: Application) {
    let world = world(app).await;
    let agent = world.an_agent("Builder").await;
    let (_, key) = create_api_key(world.workspace.id, world.owner_id, "runner", "write", None, None)
        .await
        .expect("a key");
    let (_, cli) = world.access_token(CLI_CLIENT_ID, agent.id, None).await;

    for token in [key, cli] {
        assert_eq!(world.runner(&token).await.err(), Some(403));
    }
    assert_eq!(world.runner("dr_key_nope").await.err(), Some(401));
    assert!(world.runner_row("laptop").await.is_none());

    let (_, token) = world
        .access_token(RUNNER_CLIENT_ID, agent.id, Some(world.owner_id))
        .await;
    assert!(world.runner(&token).await.is_ok());
}

// AC-39
// GIVEN a denrei-runner access token whose user is a person
// WHEN it connects
// THEN the socket closes 4403 "not an agent" and no runner row exists
#[laravel::test(app = app_with_fast_timings)]
async fn a_persons_token_closes_4403(app: Application) {
    let world = world(app).await;
    let (_, token) = world
        .access_token(RUNNER_CLIENT_ID, world.owner_id, Some(world.owner_id))
        .await;

    let mut socket = world.runner(&token).await.expect("an upgrade");

    assert_eq!(next_close(&mut socket).await, (4403, "not an agent".to_owned()));
    assert!(world.runner_row("laptop").await.is_none());
}

// AC-40
// GIVEN an online runner whose granter then leaves the workspace and another whose connection then expires
// WHEN the ping tick runs
// THEN each socket closes 4401 "token revoked or expired"
#[laravel::test(app = app_with_fast_timings)]
async fn a_granter_who_left_or_an_expired_window_closes_4401(app: Application) {
    let world = world(app).await;
    let granter = a_user("granter@example.com").await;
    join(&world.workspace, &granter, "member").await;
    let builder = world.an_agent("Builder").await;
    let (_, granted) = world.access_token(RUNNER_CLIENT_ID, builder.id, Some(granter.id)).await;
    let expiring = world.agent_token("Reviewer").await;
    let mut first = world.online(&granted, "laptop").await;
    let mut second = world.online(&expiring, "desktop").await;
    world.when_row("laptop", "online").await;
    world.when_row("desktop", "online").await;

    let membership = WorkspaceMember::query().filter(WorkspaceMember::user_id.eq(granter.id));
    update!(membership {
        removed_at: laravel::now()
    })
    .await
    .expect("a removed granter");
    let (_, expiring_id, _) = parse_token(&expiring).expect("a token");
    let connection = Connection::query().filter(Connection::id.eq(expiring_id));
    update!(connection {
        expires_at: laravel::now().minus(1.hours()).timestamp()
    })
    .await
    .expect("an expired connection");

    let reason = (4401, "token revoked or expired".to_owned());
    assert_eq!(next_close(&mut first).await, reason);
    assert_eq!(next_close(&mut second).await, reason);
}

// AC-44
// GIVEN an online runner in "acme"
// WHEN the owner of "globex" deletes it by id
// THEN it is a 404, the socket stays open and the row stays
#[laravel::test(app = app_with_fast_timings)]
async fn a_delete_from_another_workspace_sends_no_close(app: Application) {
    let world = world(app).await;
    let globex_owner = a_user("globex@example.com").await;
    let globex = a_workspace(&globex_owner, "globex").await;
    let token = world.agent_token("Builder").await;
    let mut runner = world.online(&token, "laptop").await;
    let row = world.when_row("laptop", "online").await;

    assert!(delete_runner(globex.id, row.id).await.is_err());

    assert!(tokio::time::timeout(QUIET, next_close(&mut runner)).await.is_err());
    world.when_row("laptop", "online").await;
}

async fn eventually<T>(mut check: impl AsyncFnMut() -> Option<T>) -> T {
    for _ in 0..100 {
        if let Some(found) = check().await {
            return found;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the condition never held");
}

pub(crate) async fn when_status(session_id: Uuid, status: SessionStatus) -> AgentSession {
    eventually(async || {
        AgentSession::find(session_id)
            .await
            .expect("a query")
            .filter(|session| session.status == status)
    })
    .await
}

async fn when_view_state(world: &World, runner: &Runner, state: &str) {
    eventually(async || {
        let view = runner_view(world.workspace.id, runner.id)
            .await
            .expect("a view")
            .expect("a runner");

        (serde_json::to_value(view).expect("JSON")["state"] == state).then_some(())
    })
    .await;
}

async fn offline_agent(world: &World, name: &str) -> (User, String) {
    let (agent, _, token) = world.agent_connection(name, world.owner_id).await;
    create!(Runner {
        workspace_id: world.workspace.id,
        user_id: agent.id,
        name: "laptop",
        status: "disconnected",
        status_changed_at: laravel::now(),
    })
    .await
    .expect("a runner");

    (agent, token)
}

pub(crate) async fn running_session(world: &World, agent_id: Uuid) -> AgentSession {
    let session = world.a_session(agent_id, 1).await;
    let session_id = session.id;
    db::query!("UPDATE agent_sessions SET status = 'running' WHERE id = {session_id}")
        .statement()
        .await
        .expect("a running session");

    session
}

async fn entry_rows(session_id: Uuid) -> Vec<SessionEntry> {
    SessionEntry::query()
        .filter(SessionEntry::session_id.eq(session_id))
        .order_by(SessionEntry::id.asc())
        .get()
        .await
        .expect("entries")
}

pub(crate) async fn error_bodies(session_id: Uuid) -> Vec<Value> {
    entry_rows(session_id)
        .await
        .into_iter()
        .filter(|entry| entry.kind == SessionEntryKind::Error)
        .map(|entry| entry.body)
        .collect()
}

async fn queued(world: &World, agent_id: Uuid, text: &str) -> (AgentSession, SessionEntry) {
    queued_in(world, agent_id, text, None).await
}

async fn queued_in(
    world: &World,
    agent_id: Uuid,
    text: &str,
    project_id: Option<Uuid>,
) -> (AgentSession, SessionEntry) {
    let session_id = start_session(
        world.workspace.id,
        world.owner_id,
        NewSession {
            is_direct_human: false,
            project_id,
            agent_id: Some(agent_id),
            provider_id: None,
            text: text.to_owned(),
            file_ids: Vec::new(),
            context: PromptContext::default(),
            model: None,
            effort: Sometimes::Missing,
            title: None,
            loop_id: None,
            plan_id: None,
        },
    )
    .await
    .expect("a session");
    let session = AgentSession::find_or_fail(session_id).await.expect("a session");
    let entry = entry_rows(session_id).await.remove(0);

    (session, entry)
}

async fn timeline(session_id: Uuid) -> Vec<Value> {
    let session = AgentSession::find_or_fail(session_id).await.expect("a session");
    let detail = serde_json::to_value(session_detail(session).await.expect("a detail")).expect("JSON");

    detail["entries"].as_array().expect("entries").clone()
}

pub(crate) async fn next_prompt(socket: &mut Socket) -> Value {
    let frame = next_json(socket).await;
    assert_eq!(frame["method"], "session/prompt", "{frame}");

    frame
}

async fn nothing_within_quiet(socket: &mut Socket) {
    assert!(tokio::time::timeout(QUIET, next_json(socket)).await.is_err());
}

pub(crate) async fn answer(socket: &mut Socket, request: &Value, result: Value) {
    let reply = json!({ "jsonrpc": "2.0", "id": request["id"], "result": result });
    send_text(socket, reply.to_string()).await;
}

async fn fail(socket: &mut Socket, request: &Value, code: i32, message: &str) {
    let reply = json!({ "jsonrpc": "2.0", "id": request["id"], "error": { "code": code, "message": message } });
    send_text(socket, reply.to_string()).await;
}

async fn send_entries(socket: &mut Socket, id: u64, session_id: Uuid, entries: Value) -> Value {
    let request = json!({
        "jsonrpc": "2.0",
        "id": id,
        "method": "session/entries",
        "params": { "session_id": session_id, "entries": entries },
    });
    send_text(socket, request.to_string()).await;

    next_json(socket).await
}

pub(crate) async fn send_state(socket: &mut Socket, params: Value) {
    let notification = json!({ "jsonrpc": "2.0", "method": "session/state", "params": params });
    send_text(socket, notification.to_string()).await;
}

fn a_reply(entry_id: &str, text: &str) -> Value {
    json!([{ "entry_id": entry_id, "kind": "reply", "body": { "text": text } }])
}

// GIVEN a connected runner with a model and an effort
// WHEN it publishes those choices and then sends a malformed update
// THEN the composer still offers the valid choices and the selected values reach the next prompt
#[laravel::test(app = app_with_slow_pings)]
async fn runner_choices_reach_the_composer_and_return_on_the_prompt(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let options = json!({
        "models": [{"id":"sonnet","name":"Sonnet"}],
        "efforts": [{"id":"low","name":"Low"}]
    });
    for params in [options.clone(), json!({"models":[{"id":"","name":"Bad"}],"efforts":[]})] {
        send_text(
            &mut runner,
            json!({"jsonrpc":"2.0","method":"runner/options","params":params}).to_string(),
        )
        .await;
    }
    send_entries(&mut runner, 100, laravel::str::uuid7(), json!([])).await;
    eventually(async || {
        let choices = agent_choices(world.workspace.id, None).await.expect("agent choices");
        let value = serde_json::to_value(choices).expect("json");
        (value[0]["runner"]["models"] == options["models"] && value[0]["runner"]["efforts"] == options["efforts"])
            .then_some(())
    })
    .await;
    start_session(
        world.workspace.id,
        world.owner_id,
        NewSession {
            is_direct_human: false,
            project_id: None,
            agent_id: Some(agent.id),
            provider_id: None,
            text: "Hello".into(),
            file_ids: Vec::new(),
            context: PromptContext::default(),
            model: Some("sonnet".into()),
            effort: Sometimes::Present(Some("low".into())),
            title: None,
            loop_id: None,
            plan_id: None,
        },
    )
    .await
    .expect("session");
    let frame = next_prompt(&mut runner).await;
    assert_eq!(frame["params"]["model"], "sonnet");
    assert_eq!(frame["params"]["effort"], "low");
}

// The agent of a plan's chat is told which plan it works on.
// GIVEN a plan with a link as a reference, and an online runner
// WHEN a person sends to the plan's chat
// THEN the runner gets the plan's title, id and references before the text
// AND the chat still shows only "Draft it"
#[laravel::test(app = app_with_slow_pings)]
async fn a_plan_chat_names_its_plan_to_the_agent_only(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = NewSession {
        is_direct_human: false,
        project_id: None,
        agent_id: Some(agent.id),
        provider_id: None,
        text: "Draft it".into(),
        file_ids: Vec::new(),
        context: PromptContext::default(),
        model: None,
        effort: Sometimes::Missing,
        title: Some("Offline".into()),
        loop_id: None,
        plan_id: None,
    };
    let plan = NewPlan {
        project_id: None,
        session: None,
    };

    let view = create_plan(world.workspace.id, world.owner_id, plan)
        .await
        .expect("a plan");
    let plan_id: Uuid = serde_json::to_value(view).expect("JSON")["plan_id"]
        .as_str()
        .expect("a plan id")
        .parse()
        .expect("a uuid");
    let link = NewReference {
        file_id: None,
        url: Some("https://example.com/map".into()),
        name: Some("Map".into()),
    };
    attach_plan_reference(world.workspace.id, world.owner_id, plan_id, link, &ProjectScope::All)
        .await
        .expect("a reference");
    let view = start_plan_session(world.workspace.id, world.owner_id, plan_id, session)
        .await
        .expect("a chat");
    let view = serde_json::to_value(view).expect("JSON");

    let frame = next_prompt(&mut runner).await;
    let sent = frame["params"]["text"].as_str().expect("a text");
    assert!(sent.contains(view["plan_id"].as_str().expect("a plan id")), "{sent}");
    assert!(
        sent.contains("plan \"New plan\"") && sent.ends_with("\n\nDraft it"),
        "{sent}"
    );
    assert!(sent.contains("- \"Map\": \"https://example.com/map\""), "{sent}");
    let session_id: Uuid = view["session_id"].as_str().expect("a session").parse().expect("a uuid");
    assert_eq!(timeline(session_id).await[0]["text"], "Draft it");
}

// Session choices do not replace another session's choices or the new-session defaults.
// GIVEN one runner with global shared/low choices and two sessions
// WHEN it reports fast/low for the first session and deep/high for the second
// THEN each session offers and accepts its own choices, rejecting the other session's values
// AND reports for foreign or closed sessions are ignored.
#[laravel::test(app = app_with_slow_pings)]
async fn runner_choices_are_scoped_to_the_owned_session(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let first = world.a_session(agent.id, 0).await;
    let second = world.a_session(agent.id, 0).await;
    let choices = [
        (None, "shared", "low"),
        (Some(first.id), "fast", "low"),
        (Some(second.id), "deep", "high"),
    ];
    for (session_id, model, effort) in choices {
        send_text(
            &mut runner,
            json!({ "jsonrpc":"2.0", "method":"runner/options", "params": {
                "session_id": session_id, "models":[{"id":model,"name":model}], "efforts":[{"id":effort,"name":effort}]
            }})
            .to_string(),
        )
        .await;
    }
    assert!(send_entries(&mut runner, 100, first.id, json!([])).await["result"].is_object());
    for (session_id, model, effort) in choices {
        let choices =
            serde_json::to_value(agent_choices(world.workspace.id, session_id).await.expect("choices")).expect("JSON");
        assert_eq!(choices[0]["runner"]["models"][0]["id"], model);
        assert_eq!(choices[0]["runner"]["efforts"][0]["id"], effort);
    }
    let choose = |session_id, model: &str, effort: &str| {
        set_options(
            world.workspace.id,
            session_id,
            world.owner_id,
            None,
            Sometimes::Present(Some(model.into())),
            Sometimes::Present(Some(effort.into())),
        )
    };
    choose(first.id, "fast", "low").await.expect("first choices");
    choose(second.id, "deep", "high").await.expect("second choices");
    assert!(choose(first.id, "deep", "low").await.is_err());
    assert!(choose(second.id, "deep", "low").await.is_err());

    check_rejected_options(&world, runner, &agent, &first).await;
}

async fn check_rejected_options(world: &World, mut runner: Socket, agent: &User, first: &AgentSession) {
    let global = json!({ "models": [{"id":"shared","name":"Shared"}], "efforts": [{"id":"low","name":"Low"}] });
    let other = world.an_agent("Other").await;
    let foreign = world.a_session(other.id, 0).await;
    let mut closed = world.a_session(agent.id, 0).await;
    update!(closed {
        status: SessionStatus::Closed,
        closed_at: laravel::now()
    })
    .await
    .expect("closed");
    for session_id in [foreign.id, closed.id] {
        let mut options = global.clone();
        options["session_id"] = json!(session_id);
        options["models"][0]["id"] = json!("refused");
        send_text(
            &mut runner,
            json!({"jsonrpc":"2.0","method":"runner/options","params":options}).to_string(),
        )
        .await;
    }
    assert!(send_entries(&mut runner, 101, first.id, json!([])).await["result"].is_object());
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("registry");
    let key = RunnerKey {
        workspace_id: world.workspace.id,
        user_id: agent.id,
    };
    for session_id in [foreign.id, closed.id] {
        assert_eq!(
            registry
                .options_for_session(&key, Some(session_id))
                .expect("fallback")
                .models[0]
                .id,
            "shared"
        );
    }
    let owner = User::find_or_fail(world.owner_id).await.expect("owner");
    let other_workspace = a_workspace(&owner, "other").await;
    assert!(agent_choices(other_workspace.id, Some(first.id)).await.is_err());

    let (sender, _) = tokio::sync::mpsc::channel(1);
    let stale = registry.register(key.clone(), sender.clone());
    let current = registry.register(key.clone(), sender);
    let fallback: AgentOptions = serde_json::from_value(global.clone()).expect("options");
    registry.set_options(&key, current, None, fallback.clone());
    let mut stale_options = global;
    stale_options["session_id"] = json!(first.id);
    stale_options["models"][0]["id"] = json!("refused");
    update_options(&key, stale, serde_json::from_value(stale_options).expect("options"))
        .await
        .expect("ignored");
    assert_eq!(registry.options_for_session(&key, Some(first.id)), Some(fallback));
}

async fn session_after_state(runner: &mut Socket, session_id: Uuid, state: Value) -> AgentSession {
    send_state(runner, state).await;
    // The request after the notification waits for the server to apply the state.
    assert!(send_entries(runner, 100, session_id, json!([])).await["result"].is_object());
    AgentSession::find_or_fail(session_id).await.expect("a session")
}

// Usage adds each original prompt once.
// GIVEN two prompts in one session, each reporting 120 input tokens and 5,000 active milliseconds
// WHEN the first completion is replayed while the second prompt is running
// THEN the second prompt stays running and the first usage is counted once
// AND completing the second prompt doubles totals and replaces context usage
#[laravel::test(app = app_with_slow_pings)]
async fn terminal_usage_adds_once_and_replay_preserves_the_next_turn(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let (session, first) = queued(&world, agent.id, "First").await;
    let request = next_prompt(&mut runner).await;
    answer(&mut runner, &request, json!({})).await;
    let mut terminal = json!({
        "session_id": session.id, "state": "idle", "stop_reason": "end_turn",
        "usage": { "prompt_id": first.id, "active_ms": 5000,
            "context": { "used_tokens": 500, "window_tokens": 1000 },
            "tokens": { "input": 120, "output": 30, "cached_input": 20 }, "cost_micro_usd": 250000 }
    });
    let mut running = terminal.clone();
    running["state"] = json!("running");
    let active = session_after_state(&mut runner, session.id, running).await;
    assert_eq!(active.active_ms, 0);
    session_after_state(&mut runner, session.id, terminal.clone()).await;

    send_prompt(
        world.workspace.id,
        session.id,
        world.owner_id,
        NewPrompt::queued("Second"),
    )
    .await
    .expect("a prompt");
    let request = next_prompt(&mut runner).await;
    answer(&mut runner, &request, json!({})).await;
    let current = session_after_state(&mut runner, session.id, terminal.clone()).await;
    assert_eq!(current.status, SessionStatus::Running);
    assert_eq!(current.active_ms, 5000);
    assert_eq!(current.input_tokens, Some(120));

    terminal["usage"]["prompt_id"] = request["params"]["prompt_id"].clone();
    terminal["usage"]["context"]["used_tokens"] = json!(700);
    terminal["state"] = json!("error");
    terminal["error_reason"] = json!("turn_failed");
    let current = session_after_state(&mut runner, session.id, terminal).await;
    check_usage_totals(world.workspace.id, current).await;
}

async fn check_usage_totals(workspace_id: Uuid, current: AgentSession) {
    let session_id = current.id;
    assert_eq!(current.status, SessionStatus::Error);
    let detail = serde_json::to_value(session_detail(current).await.expect("detail")).expect("JSON");
    assert_eq!(detail["working_ms"], 10000);
    assert_eq!(
        detail["tokens"],
        json!({ "input": 240, "output": 60, "cached_input": 40 })
    );
    assert_eq!(detail["context"], json!({ "used_tokens": 700, "window_tokens": 1000 }));
    assert_eq!(detail["cost_usd"], 0.5);
    let summary = session_summary(workspace_id, session_id)
        .await
        .expect("summary")
        .expect("session");
    assert_eq!(serde_json::to_value(summary).expect("JSON")["working_ms"], 10000);
}

// Invalid telemetry cannot prevent a turn from ending.
// GIVEN a running prompt
// WHEN its completion carries malformed or overflowing usage
// THEN the session becomes idle and no usage totals are stored
#[laravel::test(app = app_with_slow_pings)]
async fn invalid_usage_does_not_block_terminal_state(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    for (stored_ms, active_ms, bad_id) in [
        (0, json!("bad"), false),
        (0, json!(u64::MAX), false),
        (i64::MAX, json!(1), false),
        (0, json!(1), true),
    ] {
        let (mut session, prompt) = queued(&world, agent.id, "First").await;
        let prompt_id = if bad_id {
            "invalid".to_owned()
        } else {
            prompt.id.to_string()
        };
        update!(session { active_ms: stored_ms }).await.expect("stored usage");
        let request = next_prompt(&mut runner).await;
        answer(&mut runner, &request, json!({})).await;
        let current = session_after_state(
            &mut runner,
            session.id,
            json!({ "session_id": session.id, "state": "idle",
                "usage": { "prompt_id": prompt_id, "active_ms": active_ms }
            }),
        )
        .await;
        assert_eq!(current.status, SessionStatus::Idle);
        assert_eq!(current.active_ms, stored_ms);
        assert_eq!(current.input_tokens, None);
        let stored_prompt = SessionEntry::find_or_fail(prompt.id).await.expect("prompt");
        assert_eq!(stored_prompt.body["usage_recorded"] == true, !bad_id);
    }
}

// Runner quotas survive disconnects and remain scoped to their agent.
// GIVEN two agents with separate sessions
// WHEN one runner reports a window, one with a reset time that is no time, then an invalid percentage
// THEN only its session shows both windows, the time in UTC and the bad one as none
// AND the same snapshot remains after the runner disconnects
#[laravel::test(app = app_with_slow_pings)]
async fn quota_notifications_persist_the_last_valid_snapshot(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let other = world.an_agent("Other").await;
    let other_session = world.a_session(other.id, 0).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = world.a_session(agent.id, 0).await;
    let mut quota = json!({ "jsonrpc": "2.0", "method": "runner/quota",
        "params": { "windows": [
            { "name": "Weekly", "used_percent": 80, "resets_at": "1970-01-01T02:00:00+02:00", "state": "warning" },
            { "name": "5-hour", "used_percent": null, "resets_at": "<b>soon</b>", "state": "ok" }
        ] }
    });
    send_text(&mut runner, quota.to_string()).await;
    quota["params"]["windows"][0]["used_percent"] = json!(101);
    send_text(&mut runner, quota.to_string()).await;
    assert!(send_entries(&mut runner, 100, session.id, json!([])).await["result"].is_object());
    let detail = serde_json::to_value(session_detail(session).await.expect("detail")).expect("JSON");
    assert_eq!(
        detail["quotas"]["windows"],
        json!([
            { "name": "Weekly", "used_percent": 80, "resets_at": "1970-01-01T00:00:00Z", "state": "warning" },
            { "name": "5-hour", "used_percent": null, "resets_at": null, "state": "ok" }
        ])
    );
    assert!(detail["quotas"]["reported_at"].is_string());
    let other_detail = serde_json::to_value(session_detail(other_session).await.expect("detail")).expect("JSON");
    assert!(other_detail["quotas"].is_null());
    runner.close(None).await.expect("closed");
    let row = world.when_row("laptop", "disconnected").await;
    assert_eq!(
        row.quotas.expect("stored quotas")["windows"],
        detail["quotas"]["windows"]
    );
}

// Superseded runners and other agents cannot change a session's usage or state.
// GIVEN an original prompt and a replacement runner generation
// WHEN the old generation or another agent reports completion
// THEN the session stays running with no usage recorded
// AND a stale quota report does not replace the current snapshot
#[laravel::test(app = app_with_slow_pings)]
async fn usage_and_quota_reject_stale_generations_and_foreign_sessions(app: Application) {
    let world = world(app).await;
    let agent = world.an_agent("Builder").await;
    let other = world.an_agent("Other").await;
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("registry");
    let key = RunnerKey {
        workspace_id: world.workspace.id,
        user_id: agent.id,
    };
    let row = create!(Runner {
        workspace_id: world.workspace.id,
        user_id: agent.id,
        name: "laptop",
        status: "online",
        status_changed_at: laravel::now(),
    })
    .await
    .expect("runner row");
    let (sender, _) = tokio::sync::mpsc::channel(1);
    let old = registry.register(key.clone(), sender.clone());
    let current = registry.register(key.clone(), sender.clone());
    let (session, prompt) = queued(&world, agent.id, "First").await;
    accept_prompt(&key, current, session.id, prompt.id)
        .await
        .expect("accepted");
    let terminal = json!({ "session_id": session.id, "state": "idle",
        "usage": { "prompt_id": prompt.id, "active_ms": 5000 }
    });
    let state: SessionState = serde_json::from_value(terminal.clone()).expect("state");
    assert!(!apply_state(&key, old, state).await.expect("ignored"));
    let other_key = RunnerKey {
        workspace_id: world.workspace.id,
        user_id: other.id,
    };
    let other_generation = registry.register(other_key.clone(), sender.clone());
    let state = serde_json::from_value(terminal.clone()).expect("state");
    assert!(!apply_state(&other_key, other_generation, state).await.expect("ignored"));
    let owner = User::find_or_fail(world.owner_id).await.expect("owner");
    let foreign_workspace = a_workspace(&owner, "other").await;
    let foreign_key = RunnerKey {
        workspace_id: foreign_workspace.id,
        user_id: agent.id,
    };
    let foreign_generation = registry.register(foreign_key.clone(), sender);
    let state = serde_json::from_value(terminal).expect("state");
    assert!(
        !apply_state(&foreign_key, foreign_generation, state)
            .await
            .expect("ignored")
    );
    let session = AgentSession::find_or_fail(session.id).await.expect("session");
    assert_eq!(session.status, SessionStatus::Running);
    assert_eq!(session.active_ms, 0);
    let mut quota: RunnerQuota = serde_json::from_value(json!({ "windows": [{
        "name": "Weekly", "used_percent": 80, "resets_at": null, "state": "warning"
    }] }))
    .expect("quota");
    update_quota(&key, current, quota.clone()).await.expect("stored");
    quota.windows[0].used_percent = Some(99);
    update_quota(&key, old, quota).await.expect("ignored");
    let row = Runner::find_or_fail(row.id).await.expect("runner");
    assert_eq!(row.quotas.expect("quotas")["windows"][0]["used_percent"], 80);
}

// GIVEN an online runner
// WHEN a member starts a session with the text "Say hello"
// THEN the runner gets a session/prompt request with request id 1, the session, the prompt entry and the text
// AND the request has no files, model or effort
#[laravel::test(app = app_with_slow_pings)]
async fn a_started_session_sends_its_prompt_to_the_online_runner(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;

    let (session, entry) = queued(&world, agent.id, "Say hello").await;

    assert_eq!(
        next_json(&mut runner).await,
        json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "session/prompt",
            "params": {
                "session_id": session.id,
                "prompt_id": entry.id,
                "text": "Say hello",
                "files": [],
                "project_id": null,
            },
        })
    );
}

// GIVEN an online runner that got a prompt
// WHEN the runner answers the request with an empty result
// THEN the prompt is no longer queued, the session reads running and the sync id moves
// AND the runner view reads working
#[laravel::test(app = app_with_slow_pings)]
async fn an_answered_prompt_starts_the_session_and_the_runner_works(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let row = world.when_row("laptop", "online").await;
    let (session, entry) = queued(&world, agent.id, "Say hello").await;
    let request = next_prompt(&mut runner).await;
    let before = last_sync_id(&world.workspace).await;

    answer(&mut runner, &request, json!({})).await;

    when_status(session.id, SessionStatus::Running).await;
    assert!(
        SessionEntry::find_or_fail(entry.id)
            .await
            .expect("an entry")
            .sent_at
            .is_some()
    );
    assert!(last_sync_id(&world.workspace).await > before);
    when_view_state(&world, &row, "working").await;
}

// GIVEN a running session
// WHEN a member sends it a second prompt "Next"
// THEN the runner gets nothing for 300 ms
// AND after the runner reports the session idle, the prompt "Next" arrives and the session still reads idle
// AND once the runner answers it, the session reads running
#[laravel::test(app = app_with_slow_pings)]
async fn a_running_session_gets_its_next_prompt_only_after_it_goes_idle(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;

    send_prompt(
        world.workspace.id,
        session.id,
        world.owner_id,
        NewPrompt::queued("Next"),
    )
    .await
    .expect("a prompt");
    nothing_within_quiet(&mut runner).await;

    send_state(
        &mut runner,
        json!({ "session_id": session.id, "state": "idle", "stop_reason": "end_turn" }),
    )
    .await;
    when_status(session.id, SessionStatus::Idle).await;
    let request = next_prompt(&mut runner).await;

    assert_eq!(request["params"]["text"], "Next");
    assert_eq!(request["params"]["session_id"], json!(session.id));
    let current = AgentSession::find_or_fail(session.id).await.expect("a session");
    assert_eq!(current.status, SessionStatus::Idle);
    answer(&mut runner, &request, json!({})).await;
    when_status(session.id, SessionStatus::Running).await;
}

// GIVEN an online runner and an idle session
// WHEN the runner sends the reply entry "p:0" with the text "Hel" and then the same entry with the text "Hello"
// THEN both answers are an empty result with their request ids
// AND the session has one entry "p:0", a reply with the text "Hello", and its last activity moved
#[laravel::test(app = app_with_slow_pings)]
async fn a_growing_entry_is_stored_once_with_its_latest_text(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = world.a_session(agent.id, 1).await;
    let session_id = session.id;
    db::query!("UPDATE agent_sessions SET last_activity_at = now() - interval '1 hour' WHERE id = {session_id}")
        .statement()
        .await
        .expect("an old activity");
    let before = AgentSession::find_or_fail(session.id)
        .await
        .expect("a session")
        .last_activity_at;

    let first = send_entries(&mut runner, 2, session.id, a_reply("p:0", "Hel")).await;
    let second = send_entries(&mut runner, 3, session.id, a_reply("p:0", "Hello")).await;

    assert_eq!(first, json!({ "jsonrpc": "2.0", "id": 2, "result": {} }));
    assert_eq!(second, json!({ "jsonrpc": "2.0", "id": 3, "result": {} }));
    let rows = entry_rows(session.id).await;
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].acp_id.as_deref(), Some("p:0"));
    assert_eq!(rows[0].kind, SessionEntryKind::Reply);
    assert_eq!(rows[0].body, json!({ "text": "Hello" }));
    let after = AgentSession::find_or_fail(session.id)
        .await
        .expect("a session")
        .last_activity_at;
    assert!(after > before);
}

// GIVEN agent Builder online, a session of agent Reviewer and a closed session of Builder
// WHEN Builder's runner sends reply entries for each of them
// THEN each answer is -32602 "unknown session"
// AND no entry is written and the sync id does not move
#[laravel::test(app = app_with_slow_pings)]
async fn entries_for_a_foreign_or_closed_session_are_refused(app: Application) {
    let world = world(app).await;
    let (builder, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let reviewer = world.an_agent("Reviewer").await;
    let mut runner = world.online(&token, "laptop").await;
    let foreign = world.a_session(reviewer.id, 1).await;
    let closed = world.a_session(builder.id, 1).await;
    let closed_id = closed.id;
    db::query!("UPDATE agent_sessions SET status = 'closed', closed_at = now() WHERE id = {closed_id}")
        .statement()
        .await
        .expect("a closed session");
    let before = last_sync_id(&world.workspace).await;

    for (id, session) in [(2, &foreign), (3, &closed)] {
        let reply = send_entries(&mut runner, id, session.id, a_reply("p:0", "Hello")).await;

        assert_eq!(reply["id"], id);
        assert_eq!(reply["error"]["code"], -32602);
        assert_eq!(reply["error"]["message"], "unknown session");
        assert!(entry_rows(session.id).await.is_empty());
    }
    assert_eq!(last_sync_id(&world.workspace).await, before);
}

// GIVEN an online runner and an idle session
// WHEN the runner sends a reply entry whose body is 1,100,001 bytes
// THEN the answer is -32602 "entry too large"
// AND no entry is written
#[laravel::test(app = app_with_slow_pings)]
async fn an_entry_over_the_body_limit_is_refused(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = world.a_session(agent.id, 1).await;
    let text = "x".repeat(MAX_BODY_BYTES + 1 - SERIALIZED_REPLY_OVERHEAD);

    let reply = send_entries(&mut runner, 2, session.id, a_reply("p:0", &text)).await;

    assert_eq!(reply["error"]["code"], -32602);
    assert_eq!(reply["error"]["message"], "entry too large");
    assert!(entry_rows(session.id).await.is_empty());
}

// GIVEN an online runner that got a prompt
// WHEN the runner answers the request with the error "boom"
// THEN the prompt is no longer queued and the session reads error with the reason turn_failed
// AND the session has one error entry with the reason turn_failed and no reset time
#[laravel::test(app = app_with_slow_pings)]
async fn a_failed_prompt_puts_the_session_in_error(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let (session, entry) = queued(&world, agent.id, "Say hello").await;
    let request = next_prompt(&mut runner).await;

    fail(&mut runner, &request, -32603, "boom").await;

    let failed = when_status(session.id, SessionStatus::Error).await;
    assert_eq!(failed.error_reason, Some(SessionErrorReason::TurnFailed));
    assert!(
        SessionEntry::find_or_fail(entry.id)
            .await
            .expect("an entry")
            .sent_at
            .is_some()
    );
    assert_eq!(
        error_bodies(session.id).await,
        [json!({ "reason": "turn_failed", "resets_at": null })]
    );
}

// GIVEN an agent whose runner is offline and a member who starts a session with it
// WHEN the session starts and then the runner says hello
// THEN the prompt stays queued until the hello
// AND after the hello the session/prompt request arrives with the text
#[laravel::test(app = app_with_slow_pings)]
async fn a_prompt_queued_for_an_offline_runner_is_sent_at_hello(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let (session, entry) = queued(&world, agent.id, "Say hello").await;
    assert!(entry.sent_at.is_none());

    let mut runner = world.online(&token, "laptop").await;

    let request = next_prompt(&mut runner).await;
    assert_eq!(request["params"]["session_id"], json!(session.id));
    assert_eq!(request["params"]["prompt_id"], json!(entry.id));
    assert_eq!(request["params"]["text"], "Say hello");
}

// GIVEN a runner that was sent the prompt of one session and has not answered it
// WHEN a member sends that session a second prompt
// THEN the runner gets nothing within 300 ms, so the first prompt is not sent again
#[laravel::test(app = app_with_slow_pings)]
async fn an_unanswered_prompt_is_not_sent_again(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let (session, _) = queued(&world, agent.id, "First").await;
    next_prompt(&mut runner).await;

    send_prompt(
        world.workspace.id,
        session.id,
        world.owner_id,
        NewPrompt::queued("Again"),
    )
    .await
    .expect("a prompt");

    nothing_within_quiet(&mut runner).await;
}

// GIVEN a running turn and a second prompt "Next" queued during it
// WHEN the turn's reply "Hello" is stored and then the runner takes the second prompt
// THEN the session detail lists the first prompt, the reply, then "Next", in that order
#[laravel::test(app = app_with_slow_pings)]
async fn a_prompt_takes_its_place_in_the_timeline_when_the_runner_takes_it(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let (session, _) = queued(&world, agent.id, "First").await;
    let first = next_prompt(&mut runner).await;
    answer(&mut runner, &first, json!({})).await;
    when_status(session.id, SessionStatus::Running).await;
    send_prompt(
        world.workspace.id,
        session.id,
        world.owner_id,
        NewPrompt::queued("Next"),
    )
    .await
    .expect("a prompt");
    send_entries(&mut runner, 2, session.id, a_reply("p:0", "Hello")).await;

    send_state(
        &mut runner,
        json!({ "session_id": session.id, "state": "idle", "stop_reason": "end_turn" }),
    )
    .await;
    let second = next_prompt(&mut runner).await;
    answer(&mut runner, &second, json!({})).await;
    when_status(session.id, SessionStatus::Running).await;

    let texts: Vec<_> = timeline(session.id)
        .await
        .iter()
        .map(|entry| entry["text"].clone())
        .collect();
    assert_eq!(texts, [json!("First"), json!("Hello"), json!("Next")]);
}

async fn online_with_limit(world: &World, token: &str, max_running: u8) -> Socket {
    let mut socket = world.runner(token).await.expect("an upgrade");
    let mut params = hello_params("laptop");
    params["max_running"] = json!(max_running);
    send_hello(&mut socket, params).await;
    let reply = next_json(&mut socket).await;
    assert!(reply["result"].is_object(), "{reply}");

    socket
}

async fn next_steer(socket: &mut Socket) -> Value {
    let frame = next_json(socket).await;
    assert_eq!(frame["method"], "session/steer", "{frame}");

    frame
}

async fn steer_into(world: &World, runner: &mut Socket, session: &AgentSession, text: &str) -> (Uuid, Value) {
    let entry_id = send_prompt(
        world.workspace.id,
        session.id,
        world.owner_id,
        NewPrompt {
            mode: SendMode::Steer,
            ..NewPrompt::queued(text)
        },
    )
    .await
    .expect("a steer");

    (entry_id, next_steer(runner).await)
}

fn steer_result(session_id: Uuid, entry_id: Uuid, outcome: &str) -> Value {
    json!({ "session_id": session_id, "prompt_id": entry_id, "outcome": outcome })
}

async fn reply_with_id(socket: &mut Socket, id: u64, result: Value) {
    send_text(
        socket,
        json!({ "jsonrpc": "2.0", "id": id, "result": result }).to_string(),
    )
    .await;
}

async fn entry(entry_id: Uuid) -> SessionEntry {
    SessionEntry::find_or_fail(entry_id).await.expect("an entry")
}

async fn when_entry(entry_id: Uuid, check: impl Fn(&SessionEntry) -> bool) -> SessionEntry {
    eventually(async || Some(entry(entry_id).await).filter(&check)).await
}

async fn request_steer(entry_id: Uuid) {
    db::query!("UPDATE session_entries SET steer = 'requested' WHERE id = {entry_id}")
        .statement()
        .await
        .expect("a requested steer");
}

// GIVEN a runner with a limit of 1 whose one session is running
// WHEN a member sends "Use staging." in steer mode
// THEN the runner gets a session/steer request with the session, the prompt entry, the text and no files
// AND the request carries no model or effort
#[laravel::test(app = app_with_slow_pings)]
async fn a_steer_is_sent_to_a_running_session_even_with_no_free_slot(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = online_with_limit(&world, &token, 1).await;
    let session = running_session(&world, agent.id).await;

    let (entry_id, request) = steer_into(&world, &mut runner, &session, "Use staging.").await;

    assert_eq!(
        request,
        json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "session/steer",
            "params": {
                "session_id": session.id,
                "prompt_id": entry_id,
                "text": "Use staging.",
                "files": [],
                "project_id": null,
            },
        })
    );
}

// GIVEN a steer in flight, and the reply "Before." stored before the runner answers
// WHEN the runner answers the steer with the outcome injected and then stores the reply "After."
// THEN the entry has a sent time and still reads steer requested, and the session still runs
// AND the timeline reads "Before.", "Use staging.", "After." in that order
#[laravel::test(app = app_with_slow_pings)]
async fn an_injected_steer_takes_its_place_inside_the_turn(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    let (entry_id, request) = steer_into(&world, &mut runner, &session, "Use staging.").await;
    send_entries(&mut runner, 2, session.id, a_reply("s:0", "Before.")).await;

    answer(&mut runner, &request, steer_result(session.id, entry_id, "injected")).await;
    let taken = when_entry(entry_id, |entry| entry.sent_at.is_some()).await;
    send_entries(&mut runner, 3, session.id, a_reply("s:1", "After.")).await;

    assert_eq!(taken.steer, Some(SteerState::Requested));
    let current = AgentSession::find_or_fail(session.id).await.expect("a session");
    assert_eq!(current.status, SessionStatus::Running);
    let texts: Vec<_> = timeline(session.id)
        .await
        .iter()
        .map(|entry| entry["text"].clone())
        .collect();
    assert_eq!(texts, [json!("Before."), json!("Use staging."), json!("After.")]);
}

// GIVEN a steer in flight
// WHEN the runner answers it with the outcome refused
// THEN the entry has no sent time and reads steer refused
// AND after the runner reports the session idle, the next request is session/prompt for that entry
#[laravel::test(app = app_with_slow_pings)]
async fn a_refused_steer_stays_waiting_and_goes_as_a_prompt_when_the_turn_ends(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    let (entry_id, request) = steer_into(&world, &mut runner, &session, "Use staging.").await;

    answer(&mut runner, &request, steer_result(session.id, entry_id, "refused")).await;

    let refused = when_entry(entry_id, |entry| entry.steer == Some(SteerState::Refused)).await;
    assert!(refused.sent_at.is_none());
    nothing_within_quiet(&mut runner).await;
    send_state(
        &mut runner,
        json!({ "session_id": session.id, "state": "idle", "stop_reason": "end_turn" }),
    )
    .await;
    assert_eq!(next_prompt(&mut runner).await["params"]["prompt_id"], json!(entry_id));
}

// GIVEN a waiting prompt of another agent's session, marked for a steer
// WHEN this agent's runner sends a steer reply naming that session and prompt with the outcome injected
// THEN the other agent's prompt has no sent time and still reads steer requested
#[laravel::test(app = app_with_slow_pings)]
async fn a_steer_reply_for_another_agents_session_changes_nothing(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let (other, _) = offline_agent(&world, "Reviewer").await;
    let mut runner = world.online(&token, "laptop").await;
    let (foreign, foreign_entry) = queued(&world, other.id, "Not yours").await;
    request_steer(foreign_entry.id).await;
    running_session(&world, agent.id).await;

    reply_with_id(&mut runner, 999, steer_result(foreign.id, foreign_entry.id, "injected")).await;
    probe(&mut runner).await;

    let current = entry(foreign_entry.id).await;
    assert!(current.sent_at.is_none());
    assert_eq!(current.steer, Some(SteerState::Requested));
}

// GIVEN a prompt and a steer sent to a runner and not answered
// WHEN the runner's socket closes
// THEN neither one is marked as sent any more
#[laravel::test(app = app_with_slow_pings)]
async fn closing_the_socket_releases_the_prompts_in_flight(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let running = running_session(&world, agent.id).await;
    let (steer_id, _) = steer_into(&world, &mut runner, &running, "Use staging.").await;
    let (_, prompt) = queued(&world, agent.id, "Say hello").await;
    next_prompt(&mut runner).await;
    assert!(entry(steer_id).await.dispatched_at.is_some() && entry(prompt.id).await.dispatched_at.is_some());

    drop(runner);

    when_entry(steer_id, |entry| entry.dispatched_at.is_none()).await;
    when_entry(prompt.id, |entry| entry.dispatched_at.is_none()).await;
}

// GIVEN a waiting prompt marked as sent to a runner that never answered, as after a server restart
// WHEN the agent's runner says hello
// THEN the runner gets session/prompt for that prompt again, with the same prompt id
#[laravel::test(app = app_with_slow_pings)]
async fn a_hello_after_a_restart_sends_a_dispatched_prompt_again(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let (_, entry) = queued(&world, agent.id, "Say hello").await;
    let entry_id = entry.id;
    db::query!("UPDATE session_entries SET dispatched_at = now() WHERE id = {entry_id}")
        .statement()
        .await
        .expect("a dispatched prompt");

    let mut runner = world.online(&token, "laptop").await;

    assert_eq!(next_prompt(&mut runner).await["params"]["prompt_id"], json!(entry_id));
}

// A terminal state confirms a prompt whose confirmation was lost.
// GIVEN a runner that was sent a prompt and whose socket dropped before its answer arrived
// WHEN it says hello again and reports idle with 5000 ms of usage for that prompt
// THEN the prompt counts as sent, the usage is stored and the session is idle
// AND a late "{}" for the prompt sent again leaves the session idle and sends nothing
#[laravel::test(app = app_with_slow_pings)]
async fn a_terminal_state_confirms_a_prompt_whose_answer_was_lost(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let (session, prompt) = queued(&world, agent.id, "Say hello").await;
    next_prompt(&mut runner).await;
    drop(runner);
    when_entry(prompt.id, |entry| entry.dispatched_at.is_none()).await;
    let mut runner = world.online(&token, "laptop").await;
    let resent = next_prompt(&mut runner).await;

    let state = json!({ "session_id": session.id, "state": "idle",
        "usage": { "prompt_id": prompt.id, "active_ms": 5000 } });
    let ended = session_after_state(&mut runner, session.id, state).await;

    let confirmed = entry(prompt.id).await;
    assert!(confirmed.sent_at.is_some());
    assert_eq!(confirmed.sent_at, confirmed.dispatched_at);
    assert_eq!((ended.status, ended.active_ms), (SessionStatus::Idle, 5000));

    answer(&mut runner, &resent, json!({})).await;
    probe(&mut runner).await;
    nothing_within_quiet(&mut runner).await;
    assert_eq!(session_status(session.id).await, SessionStatus::Idle);
}

async fn mark_dispatched() {
    db::query!("UPDATE session_entries SET dispatched_at = now() WHERE sent_at IS NULL")
        .statement()
        .await
        .expect("dispatched prompts");
}

// GIVEN sent prompts of two agents in one workspace and of an agent in another workspace
// WHEN the first agent's prompts are released
// THEN the first agent's prompt is no longer marked as sent
// AND the other agent's prompt and the other workspace's prompt still are
#[laravel::test(app = app_with_slow_pings)]
async fn releasing_an_agents_prompts_leaves_other_agents_and_workspaces_alone(app: Application) {
    let world = world(app).await;
    let (agent, _) = offline_agent(&world, "Builder").await;
    let (other_agent, _) = offline_agent(&world, "Reviewer").await;
    let (_, mine) = queued(&world, agent.id, "Mine").await;
    let (_, colleagues) = queued(&world, other_agent.id, "Colleague's").await;
    let stranger = a_user("stranger@example.com").await;
    let other_workspace = a_workspace(&stranger, "globex").await;
    let other_workspace_id = other_workspace.id;
    let (foreign_agent, _) = db::transaction(async |tx| {
        lock_workspace(other_workspace_id).await?;
        create_agent(tx, other_workspace_id, "Builder").await
    })
    .await
    .expect("an agent");
    create!(Runner {
        workspace_id: other_workspace_id,
        user_id: foreign_agent.id,
        name: "laptop",
        status: "disconnected",
        status_changed_at: laravel::now(),
    })
    .await
    .expect("a runner");
    let foreign_session_id = start_session(
        other_workspace_id,
        stranger.id,
        NewSession {
            is_direct_human: false,
            project_id: None,
            agent_id: Some(foreign_agent.id),
            provider_id: None,
            text: "Elsewhere".to_owned(),
            file_ids: Vec::new(),
            context: PromptContext::default(),
            model: None,
            effort: Sometimes::Missing,
            title: None,
            loop_id: None,
            plan_id: None,
        },
    )
    .await
    .expect("a session");
    let foreign = entry_rows(foreign_session_id).await.remove(0);
    mark_dispatched().await;

    release_dispatched(&RunnerKey {
        workspace_id: world.workspace.id,
        user_id: agent.id,
    })
    .await
    .expect("a release");

    assert!(entry(mine.id).await.dispatched_at.is_none());
    assert!(entry(colleagues.id).await.dispatched_at.is_some());
    assert!(entry(foreign.id).await.dispatched_at.is_some());
}

async fn set_session_status(session_id: Uuid, status: &str) {
    db::query!("UPDATE agent_sessions SET status = {status} WHERE id = {session_id}")
        .statement()
        .await
        .expect("a session status");
}

async fn session_status(session_id: Uuid) -> SessionStatus {
    AgentSession::find_or_fail(session_id).await.expect("a session").status
}

async fn a_running_session_in_another_workspace(agent_id: Uuid) -> AgentSession {
    let stranger = a_user("stranger@example.com").await;
    let workspace = a_workspace(&stranger, "globex").await;
    create!(AgentSession {
        workspace_id: workspace.id,
        agent_id,
        started_by_id: stranger.id,
        title: "Elsewhere",
        status: SessionStatus::Running,
        last_activity_at: laravel::now(),
        started_at: laravel::now(),
    })
    .await
    .expect("a session")
}

async fn assert_interrupted(session_id: Uuid) {
    let session = AgentSession::find_or_fail(session_id).await.expect("a session");
    let interrupted = json!({ "reason": "turn_failed", "resets_at": null, "stop_reason": "interrupted" });

    assert_eq!(session.status, SessionStatus::Error);
    assert_eq!(session.error_reason, Some(SessionErrorReason::TurnFailed));
    assert_eq!(error_bodies(session_id).await, vec![interrupted]);
}

pub(crate) fn hello_listing(running: Value) -> Value {
    let mut params = hello_params("laptop");
    params["running"] = running;

    params
}

// GIVEN sessions A running, B asking, C running and D idle
// AND a running session of another agent, and a running session of this agent's id in another workspace
// WHEN the agent's runner says hello listing C and an id that is no session
// THEN A reads error with reason turn_failed and one "interrupted" error entry
// AND B, C and D keep their status and the two foreign sessions stay running
#[laravel::test(app = app_with_slow_pings)]
async fn a_hello_interrupts_the_turns_the_runner_no_longer_has(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let (other, _) = offline_agent(&world, "Reviewer").await;
    let lost = running_session(&world, agent.id).await;
    let asking = world.a_session(agent.id, 2).await;
    set_session_status(asking.id, "asking").await;
    let alive = running_session(&world, agent.id).await;
    let idle = world.a_session(agent.id, 3).await;
    let other_agents = running_session(&world, other.id).await;
    let other_workspaces = a_running_session_in_another_workspace(agent.id).await;

    let mut socket = world.runner(&token).await.expect("an upgrade");
    send_hello(&mut socket, hello_listing(json!([alive.id, "not-a-session"]))).await;
    let reply = next_json(&mut socket).await;
    assert!(reply["result"].is_object(), "{reply}");

    assert_interrupted(lost.id).await;
    for (session, status) in [
        (&asking, SessionStatus::Asking),
        (&alive, SessionStatus::Running),
        (&idle, SessionStatus::Idle),
        (&other_agents, SessionStatus::Running),
        (&other_workspaces, SessionStatus::Running),
    ] {
        assert_eq!(session_status(session.id).await, status);
        assert!(error_bodies(session.id).await.is_empty());
    }
}

// GIVEN a prompt sent to a first socket, and a second hello that replaced that socket and got the prompt again
// WHEN the replaced socket's generation reports the prompt accepted, and then failed
// THEN the prompt stays waiting and the session reads idle
// AND the second socket's answer still starts the session
#[laravel::test(app = app_with_slow_pings)]
async fn an_answer_from_a_replaced_socket_changes_nothing(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut first = world.online(&token, "laptop").await;
    let (session, entry) = queued(&world, agent.id, "Say hello").await;
    next_prompt(&mut first).await;
    let mut second = world.online(&token, "laptop").await;
    let request = next_prompt(&mut second).await;
    let key = RunnerKey {
        workspace_id: world.workspace.id,
        user_id: agent.id,
    };

    accept_prompt(&key, u64::MAX, session.id, entry.id)
        .await
        .expect("an accept");
    fail_prompt(&key, u64::MAX, session.id, entry.id).await.expect("a fail");

    assert!(self::entry(entry.id).await.sent_at.is_none());
    assert_eq!(session_status(session.id).await, SessionStatus::Idle);
    answer(&mut second, &request, json!({})).await;
    when_status(session.id, SessionStatus::Running).await;
}

async fn stop_entry(session_id: Uuid) -> SessionEntry {
    entry_rows(session_id)
        .await
        .into_iter()
        .find(|entry| entry.kind == SessionEntryKind::Stop)
        .expect("a stop entry")
}

async fn stop_flags(session_id: Uuid) -> Value {
    stop_entry(session_id).await.body
}

async fn stop_by_owner(world: &World, session: &AgentSession) {
    stop_session(world.workspace.id, session.id, world.owner_id)
        .await
        .expect("a stop");
}

async fn next_stop(socket: &mut Socket) -> Value {
    let frame = next_json(socket).await;
    assert_eq!(frame["method"], "session/stop", "{frame}");

    frame
}

async fn report_cancelled(socket: &mut Socket, session: &AgentSession) {
    send_state(
        socket,
        json!({ "session_id": session.id, "state": "idle", "stop_reason": "cancelled" }),
    )
    .await;
}

async fn when_stop_ended(session_id: Uuid) {
    eventually(async || (stop_flags(session_id).await["is_pending"] == false).then_some(())).await;
}

// GIVEN an online runner with two running sessions
// WHEN a member stops each
// THEN the runner gets one session/stop request for each, with the session id, and the stop entries read sent
// AND nothing more arrives
// AND when the runner reports idle for the first and error for the second, is_pending is false and holds_queue true
#[laravel::test(app = app_with_slow_pings)]
async fn a_stop_goes_to_the_runner_once_and_the_runners_end_of_turn_ends_it(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let (first, second) = (
        running_session(&world, agent.id).await,
        running_session(&world, agent.id).await,
    );

    stop_by_owner(&world, &first).await;
    let request = next_stop(&mut runner).await;
    stop_by_owner(&world, &second).await;
    next_stop(&mut runner).await;

    assert_eq!(
        request,
        json!({
            "jsonrpc": "2.0",
            "id": request["id"],
            "method": "session/stop",
            "params": { "session_id": first.id },
        })
    );
    assert!(stop_entry(first.id).await.dispatched_at.is_some());
    nothing_within_quiet(&mut runner).await;
    report_cancelled(&mut runner, &first).await;
    send_state(&mut runner, json!({ "session_id": second.id, "state": "error" })).await;
    when_stop_ended(first.id).await;
    when_stop_ended(second.id).await;
    assert_eq!(
        stop_flags(first.id).await,
        json!({ "holds_queue": true, "is_pending": false })
    );
}

// GIVEN a pending stop that was sent to a runner
// WHEN the socket drops and the runner says hello again
// THEN the new socket gets session/stop again
// AND after the startup sweep, which a server restart runs, the next hello gets it once more
#[laravel::test(app = app_with_slow_pings)]
async fn a_pending_stop_is_sent_again_after_a_drop_or_a_restart(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut first = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    stop_by_owner(&world, &session).await;
    next_stop(&mut first).await;

    drop(first);
    let mut second = world.online(&token, "laptop").await;
    next_stop(&mut second).await;
    sweep_runners().await.expect("a sweep");
    drop(second);
    let mut third = world.online(&token, "laptop").await;

    next_stop(&mut third).await;
}

// GIVEN two running sessions with a waiting message each, both stopped
// WHEN the runner reports idle for both, then a member releases the first and steers the second now
// THEN nothing is sent before the release
// AND the first message goes out as session/prompt, and the second goes out as session/prompt, never as session/steer
#[laravel::test(app = app_with_slow_pings)]
async fn a_stopped_sessions_messages_go_out_only_after_a_release_or_a_steer_now(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = online_with_limit(&world, &token, 4).await;
    let (released, steered) = (
        running_session(&world, agent.id).await,
        running_session(&world, agent.id).await,
    );
    let mut waiting = Vec::new();
    for session in [&released, &steered] {
        let entry_id = send_prompt(
            world.workspace.id,
            session.id,
            world.owner_id,
            NewPrompt::queued("Next"),
        )
        .await
        .expect("a waiting message");
        stop_by_owner(&world, session).await;
        next_stop(&mut runner).await;
        waiting.push(entry_id);
    }

    steer_prompt(world.workspace.id, steered.id, waiting[1])
        .await
        .expect("a steer now");
    nothing_within_quiet(&mut runner).await;
    report_cancelled(&mut runner, &released).await;
    report_cancelled(&mut runner, &steered).await;
    let request = next_prompt(&mut runner).await;
    assert_eq!(request["params"]["prompt_id"], json!(waiting[1]));
    nothing_within_quiet(&mut runner).await;
    release_queue(world.workspace.id, released.id).await.expect("a release");

    assert_eq!(next_prompt(&mut runner).await["params"]["prompt_id"], json!(waiting[0]));
}

// GIVEN a pending stop on Reviewer's session and an online runner for Builder with a waiting prompt
// WHEN Builder's runner is sent its prompt
// THEN Builder's runner gets no session/stop
#[laravel::test(app = app_with_slow_pings)]
async fn another_agents_pending_stop_never_reaches_this_runner(app: Application) {
    let world = world(app).await;
    let (builder, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let (reviewer, _) = offline_agent(&world, "Reviewer").await;
    let others = running_session(&world, reviewer.id).await;
    stop_by_owner(&world, &others).await;
    let mut runner = world.online(&token, "laptop").await;

    let (_, entry) = queued(&world, builder.id, "Say hello").await;

    assert_eq!(next_prompt(&mut runner).await["params"]["prompt_id"], json!(entry.id));
    nothing_within_quiet(&mut runner).await;
}

async fn a_server(world: &World, handle: &str) -> McpServer {
    create!(McpServer {
        workspace_id: world.workspace.id,
        name: handle,
        handle,
        url: "https://mcp.example.com/mcp",
        auth_kind: McpAuthKind::Headers,
        credentials: Some(McpCredentials::Headers {
            headers: [("x-api-key".to_owned(), "s3cret".to_owned())].into(),
        }),
        status: McpServerStatus::Connected,
        created_by: world.owner_id,
    })
    .await
    .expect("a server")
}

async fn a_tool(server: &McpServer, name: &str) -> McpServerTool {
    create!(McpServerTool {
        mcp_server_id: server.id,
        name,
        description: "",
        is_read_only: false,
        is_destructive: false,
        is_enabled: true,
    })
    .await
    .expect("a tool")
}

// GIVEN a workspace with two servers and a prompt queued for its agent
// WHEN the runner says hello
// THEN the reply comes first, then mcp/config with both servers, then the session/prompt
// AND an all-projects, all-tools server reads project_ids null and tools null
// AND the prompt carries its session's project id
#[laravel::test(app = app_with_slow_pings)]
async fn a_hello_is_followed_by_the_servers_before_any_prompt(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let project = create!(Project {
        workspace_id: world.workspace.id,
        key: "PAY",
        name: "Payments",
        hue: Hue::Blue
    })
    .await
    .expect("a project");
    queued_in(&world, agent.id, "Say hello", Some(project.id)).await;
    let mut github = a_server(&world, "github").await;
    a_server(&world, "linear").await;
    update!(github {
        all_projects: false,
        all_tools: false
    })
    .await
    .expect("a narrowed server");
    github.projects().attach(&project).await.expect("a project scope");
    a_tool(&github, "search").await;

    let mut runner = world.runner(&token).await.expect("an upgrade");
    send_hello(&mut runner, hello_params("laptop")).await;

    let reply = next_frame(&mut runner).await;
    assert!(reply["result"].is_object(), "{reply}");
    let config = next_frame(&mut runner).await;
    assert_eq!(config["method"], "mcp/config", "{config}");
    assert!(config.get("id").is_none());
    let params = &config["params"];
    assert_eq!(params["revision"], last_sync_id(&world.workspace).await);
    assert_eq!(params["allow_private_urls"], false);
    assert_eq!(
        params["servers"],
        json!([
            {
                "handle": "github",
                "url": "https://mcp.example.com/mcp",
                "headers": { "x-api-key": "s3cret" },
                "project_ids": [project.id],
                "tools": ["search"],
            },
            {
                "handle": "linear",
                "url": "https://mcp.example.com/mcp",
                "headers": { "x-api-key": "s3cret" },
                "project_ids": null,
                "tools": null,
            },
        ])
    );
    assert_eq!(
        next_prompt(&mut runner).await["params"]["project_id"],
        json!(project.id)
    );
}

// GIVEN a connected runner holding a snapshot with the tool "delete"
// WHEN a member turns the tool off and the workspace's runners are woken
// THEN the runner receives a snapshot with a higher revision that lacks the tool
#[laravel::test(app = app_with_slow_pings)]
async fn turning_a_tool_off_pushes_a_newer_snapshot(app: Application) {
    let world = world(app).await;
    let token = world.agent_token("Builder").await;
    let mut server = a_server(&world, "github").await;
    update!(server { all_tools: false }).await.expect("manual tools");
    a_tool(&server, "search").await;
    let mut delete = a_tool(&server, "delete").await;
    let mut runner = world.online(&token, "laptop").await;
    let first = next_frame(&mut runner).await;
    assert_eq!(first["params"]["servers"][0]["tools"], json!(["delete", "search"]));

    let workspace_id = world.workspace.id;
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        update!(delete { is_enabled: false }).await?;
        record_change(tx, workspace_id, &[mcp_change(server.id, Action::Update)]).await?;

        Ok(())
    })
    .await
    .expect("a switched tool");
    // A test's data stays uncommitted, so no NOTIFY arrives: wake the runners as the listener would.
    laravel::resolve::<RunnerRegistry>()
        .await
        .expect("a registry")
        .wake_mcp(Some(workspace_id));

    let second = next_frame(&mut runner).await;
    assert_eq!(second["params"]["servers"][0]["tools"], json!(["search"]));
    assert!(second["params"]["revision"].as_i64() > first["params"]["revision"].as_i64());
}

async fn a_repository(workspace_id: Uuid, project_id: Uuid, state: CodeHostState, number: i64, path: &str) {
    let host = create!(CodeHost {
        workspace_id,
        kind: CodeHostKind::Github,
        state,
        account_id: number.to_string(),
        account_name: "acme",
        installation_id: number.to_string(),
    })
    .await
    .expect("a code host");
    create!(Repository {
        workspace_id,
        code_host_id: host.id,
        host_repository_id: number,
        path,
        project_id,
    })
    .await
    .expect("a repository");
}

// GIVEN a project with acme/api on an active code host and acme/old on a suspended one
// WHEN a member starts a session in that project
// THEN the prompt lists https://github.com/acme/api only
// AND a prompt for an open pull request of the session's issue carries its branch
// AND the same prompt carries no branch once the pull request is closed
#[laravel::test(app = app_with_slow_pings)]
async fn a_prompt_carries_the_repositories_of_its_project(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let project = create!(Project {
        workspace_id: world.workspace.id,
        key: "PAY",
        name: "Payments",
        hue: Hue::Blue,
    })
    .await
    .expect("a project");
    a_repository(world.workspace.id, project.id, CodeHostState::Active, 1, "acme/api").await;
    a_repository(world.workspace.id, project.id, CodeHostState::Suspended, 2, "acme/old").await;
    let mut runner = world.online(&token, "laptop").await;

    let (session, entry) = queued_in(&world, agent.id, "Say hello", Some(project.id)).await;

    let prompt = next_prompt(&mut runner).await;
    assert_eq!(
        prompt["params"]["repositories"],
        json!([{ "url": "https://github.com/acme/api" }])
    );

    let (workspace_id, session_id, entry_id) = (world.workspace.id, session.id, entry.id);
    let issue_id = an_issue_with(
        &world,
        project.id,
        1,
        StatusCategory::Started,
        &[PullRequestState::Open],
    )
    .await;
    db::query!("UPDATE agent_sessions SET issue_id = {issue_id} WHERE id = {session_id}")
        .statement()
        .await
        .expect("the session's issue");
    let pull_request = db::Json(json!({ "host_repository_id": 1, "number": 11, "branch": "fix" }));
    db::query!(
        "UPDATE session_entries SET dispatched_at = NULL,
         body = body || jsonb_build_object('pull_request', {pull_request}::jsonb) WHERE id = {entry_id}"
    )
    .statement()
    .await
    .expect("a CI prompt");
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("a registry");
    let key = RunnerKey {
        workspace_id,
        user_id: agent.id,
    };

    registry.wake(&key);
    let open = next_prompt(&mut runner).await;
    db::query!("UPDATE pull_requests SET state = 'closed'")
        .statement()
        .await
        .expect("a closed pull request");
    db::query!("UPDATE session_entries SET dispatched_at = NULL")
        .statement()
        .await
        .expect("a waiting prompt");
    registry.wake(&key);
    let closed = next_prompt(&mut runner).await;

    assert_eq!(open["params"]["repositories"][0]["branches"], json!(["fix"]));
    assert_eq!(closed["params"]["repositories"][0].get("branches"), None);
}

async fn close_session(session_id: Uuid) {
    db::query!("UPDATE agent_sessions SET status = 'closed', closed_at = now() WHERE id = {session_id}")
        .statement()
        .await
        .expect("a closed session");
}

// GIVEN checkouts of this agent's closed and open sessions, another agent's closed one and an unknown id
// WHEN the runner says hello with those four
// THEN only this agent's closed session is released
#[laravel::test(app = app_with_slow_pings)]
async fn a_hello_releases_only_this_agents_finished_sessions(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let (other, _) = offline_agent(&world, "Reviewer").await;
    let closed = world.a_session(agent.id, 2).await.id;
    let open = world.a_session(agent.id, 1).await.id;
    let foreign = world.a_session(other.id, 1).await.id;
    close_session(closed).await;
    close_session(foreign).await;
    let mut params = hello_params("laptop");
    params["checkouts"] = json!([closed, open, foreign, laravel::str::uuid7()]);

    let mut runner = world.runner(&token).await.expect("an upgrade");
    send_hello(&mut runner, params).await;
    let reply = next_json(&mut runner).await;

    assert_eq!(reply["result"]["released"], json!([closed]));
}

// Issue, pull requests, session status, idle minutes, a waiting prompt, and whether the session is released.
type ReleaseCase = (
    StatusCategory,
    &'static [PullRequestState],
    SessionStatus,
    i64,
    bool,
    bool,
);

async fn an_issue_with(
    world: &World,
    project_id: Uuid,
    number: i32,
    category: StatusCategory,
    pull_requests: &[PullRequestState],
) -> Uuid {
    let status = create!(Status {
        project_id,
        name: format!("Status {number}"),
        category,
        sort_order: f64::from(number),
    })
    .await
    .expect("a status");
    let issue = create!(Issue {
        workspace_id: world.workspace.id,
        project_id,
        number,
        r#type: IssueType::Task,
        title: "Fix it",
        status_id: status.id,
        reporter_id: world.owner_id,
    })
    .await
    .expect("an issue");
    let repository = Repository::first_where(Repository::project_id.eq(project_id))
        .await
        .expect("a query")
        .expect("a repository");
    for (index, state) in (1..).zip(pull_requests) {
        let pull_request = create!(PullRequest {
            workspace_id: world.workspace.id,
            repository_id: repository.id,
            number: number * 10 + index,
            title: "Fix it",
            state: *state,
            head_sha: "a".repeat(40),
        })
        .await
        .expect("a pull request");
        create!(PullRequestIssue {
            pull_request_id: pull_request.id,
            issue_id: issue.id,
        })
        .await
        .expect("a link");
    }

    issue.id
}

// A release deletes work that was not pushed.
// GIVEN open sessions of one agent that differ in issue, pull requests, status, idle time and waiting prompt
// WHEN the server looks for sessions to release
// THEN it names those idle for over an hour with a finished issue, or with a merged pull request and none open
// AND it keeps every other session
#[laravel::test(app = app_with_slow_pings)]
async fn only_idle_sessions_with_finished_work_are_released(app: Application) {
    use PullRequestState::{Closed, Draft, Merged, Open};
    use StatusCategory::{Canceled, Completed, Duplicate, Started};

    let world = world(app).await;
    let agent = world.an_agent("Builder").await;
    let project = create!(Project {
        workspace_id: world.workspace.id,
        key: "PAY",
        name: "Payments",
        hue: Hue::Blue,
    })
    .await
    .expect("a project");
    a_repository(world.workspace.id, project.id, CodeHostState::Active, 1, "acme/api").await;

    let idle = SessionStatus::Idle;
    let cases: [ReleaseCase; 14] = [
        (Completed, &[], idle, 61, false, true),
        (Canceled, &[], idle, 61, false, true),
        (Duplicate, &[], idle, 61, false, true),
        (Completed, &[], SessionStatus::Error, 61, false, true),
        (Started, &[Merged], idle, 61, false, true),
        (Started, &[Merged, Closed], idle, 61, false, true),
        (Completed, &[], idle, 59, false, false),
        (Completed, &[], SessionStatus::Running, 61, false, false),
        (Completed, &[], idle, 61, true, false),
        (Started, &[], idle, 61, false, false),
        (Started, &[Closed], idle, 61, false, false),
        (Started, &[Merged, Open], idle, 61, false, false),
        (Started, &[Merged, Draft], idle, 61, false, false),
        (Started, &[Merged], idle, 59, false, false),
    ];
    let mut session_ids = Vec::new();
    let mut expected = Vec::new();
    for (number, (category, pull_requests, status, idle_minutes, has_waiting_prompt, is_released)) in (1..).zip(cases) {
        let issue_id = an_issue_with(&world, project.id, number, category, pull_requests).await;
        let mut session = world.a_session(agent.id, 2).await;
        let last_activity_at = laravel::now().minus(idle_minutes.minutes()).timestamp();
        update!(session {
            issue_id,
            status,
            last_activity_at
        })
        .await
        .expect("a session");
        if has_waiting_prompt {
            create!(SessionEntry {
                workspace_id: world.workspace.id,
                session_id: session.id,
                kind: SessionEntryKind::Prompt,
                body: json!({ "text": "Go on" }),
            })
            .await
            .expect("a waiting prompt");
        }
        session_ids.push(session.id);
        if is_released {
            expected.push(session.id);
        }
    }
    let key = RunnerKey {
        workspace_id: world.workspace.id,
        user_id: agent.id,
    };

    let mut released = released_sessions(&key, &session_ids).await.expect("a query");

    released.sort_unstable();
    expected.sort_unstable();
    assert_eq!(released, expected);
}

// GIVEN a connected runner that holds the checkout of an open session
// WHEN the session closes
// THEN the runner gets session/release for it
#[laravel::test(app = app_with_fast_releases)]
async fn a_session_that_closes_is_released_to_the_connected_runner(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let session_id = world.a_session(agent.id, 1).await.id;
    let mut params = hello_params("laptop");
    params["checkouts"] = json!([session_id]);
    let mut runner = world.runner(&token).await.expect("an upgrade");
    send_hello(&mut runner, params).await;
    let reply = next_json(&mut runner).await;
    assert_eq!(reply["result"]["released"], json!([]), "{reply}");

    close_session(session_id).await;

    assert_eq!(
        next_json(&mut runner).await,
        json!({ "jsonrpc": "2.0", "method": "session/release", "params": { "session_id": session_id } })
    );
}
