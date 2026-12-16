#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use std::net::SocketAddr;
use std::time::Duration;

use app::actions::agent_sessions::{
    NewSession, PromptChange, SendMode, change_prompt, release_queue, remove_prompt, send_prompt, session_detail,
    start_session, steer_prompt, stop_session,
};
use app::actions::agents::create_agent;
use app::actions::connections::{
    SECRET_LENGTH, TokenKind, close_runners, create_api_key, format_token, hash_secret, parse_token, revoke,
    revoke_granted_runners, revoke_visible,
};
use app::actions::members::lock_workspace;
use app::actions::oauth::{CLI_CLIENT_ID, RUNNER_CLIENT_ID};
use app::actions::runner_sessions::{accept_prompt, dispatch, fail_prompt, interrupt_lost_turns};
use app::actions::runners::{delete_runner, publish_state, release_dispatched, runner_view, sweep_runners};
use app::models::{
    AgentSession, Connection, Runner, SessionEntry, SessionEntryKind, SessionErrorReason, SessionStatus, SteerState,
    User, Workspace, WorkspaceMember,
};
use app::runner::{AgentState, RunnerConfig, RunnerKey, RunnerRegistry};
use denrei_client::protocol::{MAX_BODY_BYTES, MAX_ENTRIES, ToolBody, ToolCall, ToolKind, ToolStatus};
use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::stream::StreamExt;
use laravel::testing::prelude::*;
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
const CLOSE_OPCODE: u8 = 8;
const SIXTEEN_BIT_LENGTH: u8 = 126;
const SIXTY_FOUR_BIT_LENGTH: u8 = 127;
const ZERO_MASK_KEY: [u8; 4] = [0; 4];

type Socket = WebSocketStream<TcpStream>;

fn app_with_fast_timings() -> Application {
    app::testing::configure()
        .with_services(|app| {
            app.instance(RunnerConfig {
                ping_every: Duration::from_millis(200),
                heartbeat_timeout: Duration::from_secs(2),
                hello_timeout: Duration::from_secs(1),
            });
        })
        .create()
}

fn app_with_slow_pings() -> Application {
    app::testing::configure()
        .with_services(|app| {
            app.instance(RunnerConfig {
                ping_every: SLOW_PING,
                heartbeat_timeout: SLOW_PING * 2,
                hello_timeout: SLOW_PING,
            });
        })
        .create()
}

struct World {
    workspace: Workspace,
    owner_id: Uuid,
    address: SocketAddr,
}

async fn world(app: Application) -> World {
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
    async fn an_agent(&self, name: &str) -> User {
        let workspace_id = self.workspace.id;
        let (agent, _) = db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            create_agent(tx, workspace_id, name).await
        })
        .await
        .expect("an agent");

        agent
    }

    async fn access_token(&self, client_id: &str, user_id: Uuid, granted_by: Option<Uuid>) -> (Connection, String) {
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

    async fn agent_connection(&self, name: &str, granted_by: Uuid) -> (User, Connection, String) {
        let agent = self.an_agent(name).await;
        let (connection, token) = self.access_token(RUNNER_CLIENT_ID, agent.id, Some(granted_by)).await;

        (agent, connection, token)
    }

    async fn runner(&self, token: &str) -> Result<Socket, u16> {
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

    async fn online(&self, token: &str, name: &str) -> Socket {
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

async fn next_json(socket: &mut Socket) -> Value {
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
    json!({ "name": name, "labels": ["os=linux"], "runner_version": "0.2.0", "max_running": 2 })
}

async fn send_hello(socket: &mut Socket, params: Value) {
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
        ] })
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

// GIVEN an online runner
// WHEN it closes the socket
// THEN the row reads disconnected with "runner closed"
#[laravel::test(app = app_with_fast_timings)]
async fn a_closed_runner_reads_disconnected(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut runner = world.online(&key, "laptop").await;
    world.when_row("laptop", "online").await;

    send_frame(&mut runner, CLOSE_OPCODE, &1000_u16.to_be_bytes()).await;

    let row = world.when_row("laptop", "disconnected").await;
    assert_eq!(row.status_reason.as_deref(), Some("runner closed"));
    assert_eq!(world.state(&row).await, AgentState::Disconnected);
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
        json!({ "name": "laptop", "labels": labels, "runner_version": "0.2.0", "max_running": 2 }),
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

// GIVEN a socket whose connection is revoked without any push
// WHEN it then says hello
// THEN the socket closes 4401 "token revoked or expired" and no runner row is written
#[laravel::test(app = app_with_slow_pings)]
async fn a_hello_after_a_revoke_writes_no_row(app: Application) {
    let world = world(app).await;
    let token = world.agent_token("Builder").await;
    let mut runner = world.runner(&token).await.expect("an upgrade");
    probe(&mut runner).await;
    let (_, connection_id, _) = parse_token(&token).expect("a token");
    revoke(Connection::id.eq(connection_id)).await.expect("a revoked key");

    send_hello(&mut runner, hello_params("laptop")).await;

    assert_eq!(
        next_close(&mut runner).await,
        (4401, "token revoked or expired".to_owned())
    );
    assert!(world.runner_row("laptop").await.is_none());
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

// GIVEN runner "laptop" online
// WHEN a second hello for the same agent names itself "desktop"
// THEN one row remains, renamed, and the first socket closes 4409
#[laravel::test(app = app_with_fast_timings)]
async fn a_second_hello_renames_the_agents_one_runner(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut first = world.online(&key, "laptop").await;
    world.when_row("laptop", "online").await;

    let _second = world.online(&key, "desktop").await;

    assert_eq!(
        next_close(&mut first).await,
        (4409, "replaced by a new connection".to_owned())
    );
    world.when_row("desktop", "online").await;
    assert!(world.runner_row("laptop").await.is_none());
    assert_eq!(Runner::query().count().await.expect("a count"), 1);
}

// AC-3
// GIVEN an online runner
// WHEN its state changes and is published
// THEN the runner view reads working and the workspace sync id moves by one
#[laravel::test(app = app_with_fast_timings)]
async fn a_state_change_is_published(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let _runner = world.online(&key, "laptop").await;
    let row = world.when_row("laptop", "online").await;
    let runner_key = RunnerKey {
        workspace_id: world.workspace.id,
        user_id: row.user_id,
    };
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("a registry");
    let (sender, _closed) = tokio::sync::mpsc::channel(1);
    let generation = registry.register(runner_key.clone(), sender);
    let before = last_sync_id(&world.workspace).await;

    assert!(registry.set_state(&runner_key, generation, AgentState::Working));
    publish_state(world.workspace.id, row.id)
        .await
        .expect("a published state");

    assert_eq!(last_sync_id(&world.workspace).await, before + 1);
    let view = runner_view(world.workspace.id, row.id)
        .await
        .expect("a view")
        .expect("a runner");
    assert_eq!(serde_json::to_value(view).expect("JSON")["state"], "working");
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

// AC-35
// GIVEN an online runner
// WHEN its runner is deleted
// THEN the socket closes 4401 "runner deleted" within a second, the agent's runner connection is revoked and the row is gone
#[laravel::test(app = app_with_slow_pings)]
async fn deleting_a_runner_closes_its_socket_4401(app: Application) {
    let world = world(app).await;
    let token = world.agent_token("Builder").await;
    let mut runner = world.online(&token, "laptop").await;
    let row = world.when_row("laptop", "online").await;
    let (_, connection_id, _) = parse_token(&token).expect("a token");

    delete_runner(world.workspace.id, row.id).await.expect("a delete");

    let closed = tokio::time::timeout(Duration::from_secs(1), next_close(&mut runner))
        .await
        .expect("a close within a second");
    assert_eq!(closed, (4401, "runner deleted".to_owned()));
    assert!(world.runner_row("laptop").await.is_none());
    let connection = Connection::find_or_fail(connection_id).await.expect("a connection");
    assert!(connection.revoked_at.is_some());
}

// AC-36
// GIVEN an online runner signed in by the owner
// WHEN the owner revokes its connection
// THEN the socket closes 4401 "connection revoked" within a second and the row reads disconnected with that reason
#[laravel::test(app = app_with_slow_pings)]
async fn revoking_the_connection_closes_the_socket_4401(app: Application) {
    let world = world(app).await;
    let token = world.agent_token("Builder").await;
    let mut runner = world.online(&token, "laptop").await;
    world.when_row("laptop", "online").await;
    let (_, connection_id, _) = parse_token(&token).expect("a token");
    let owner = User::find(world.owner_id).await.expect("a query").expect("an owner");

    revoke_visible(world.workspace.id, &owner, connection_id)
        .await
        .expect("a revoked connection");

    let closed = tokio::time::timeout(Duration::from_secs(1), next_close(&mut runner))
        .await
        .expect("a close within a second");
    assert_eq!(closed, (4401, "connection revoked".to_owned()));
    let row = world.when_row("laptop", "disconnected").await;
    assert_eq!(row.status_reason.as_deref(), Some("connection revoked"));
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

async fn when_status(session_id: Uuid, status: SessionStatus) -> AgentSession {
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

async fn running_session(world: &World, agent_id: Uuid) -> AgentSession {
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

async fn error_bodies(session_id: Uuid) -> Vec<Value> {
    entry_rows(session_id)
        .await
        .into_iter()
        .filter(|entry| entry.kind == SessionEntryKind::Error)
        .map(|entry| entry.body)
        .collect()
}

async fn queued(world: &World, agent_id: Uuid, text: &str) -> (AgentSession, SessionEntry) {
    let session_id = start_session(
        world.workspace.id,
        world.owner_id,
        NewSession {
            project_id: None,
            agent_id,
            text: text.to_owned(),
            file_ids: Vec::new(),
            model: None,
            effort: None,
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

async fn next_prompt(socket: &mut Socket) -> Value {
    let frame = next_json(socket).await;
    assert_eq!(frame["method"], "session/prompt", "{frame}");

    frame
}

async fn nothing_within_quiet(socket: &mut Socket) {
    assert!(tokio::time::timeout(QUIET, next_json(socket)).await.is_err());
}

async fn answer(socket: &mut Socket, request: &Value, result: Value) {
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

async fn send_state(socket: &mut Socket, params: Value) {
    let notification = json!({ "jsonrpc": "2.0", "method": "session/state", "params": params });
    send_text(socket, notification.to_string()).await;
}

fn a_reply(entry_id: &str, text: &str) -> Value {
    json!([{ "entry_id": entry_id, "kind": "reply", "body": { "text": text } }])
}

// GIVEN an online runner and an idle session
// WHEN the runner sends the thought entry "p:0" and then the same entry as a reply with the text "Hello"
// THEN the session has one entry "p:0", a reply with the text "Hello"
#[laravel::test(app = app_with_slow_pings)]
async fn an_entry_sent_again_with_another_kind_keeps_kind_and_body_together(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = world.a_session(agent.id, 1).await;
    let thought = json!([{
        "entry_id": "p:0",
        "kind": "thought",
        "body": { "text": "Hmm", "started_at": "2026-12-15T10:00:00Z", "ended_at": null },
    }]);

    send_entries(&mut runner, 2, session.id, thought).await;
    send_entries(&mut runner, 3, session.id, a_reply("p:0", "Hello")).await;

    let rows = entry_rows(session.id).await;
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].kind, SessionEntryKind::Reply);
    assert_eq!(rows[0].body, json!({ "text": "Hello" }));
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
            },
        })
    );
}

// GIVEN a session with model "sonnet" and effort "low" and a queued prompt, and an agent whose runner is offline
// WHEN the runner says hello
// THEN the prompt arrives right after the hello reply, with model "sonnet" and effort "low"
#[laravel::test(app = app_with_slow_pings)]
async fn a_queued_prompt_carries_the_sessions_model_and_effort(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let (session, entry) = queued(&world, agent.id, "Say hello").await;
    let session_id = session.id;
    db::query!("UPDATE agent_sessions SET model = 'sonnet', effort = 'low' WHERE id = {session_id}")
        .statement()
        .await
        .expect("options");

    let mut runner = world.online(&token, "laptop").await;

    assert_eq!(
        next_prompt(&mut runner).await["params"],
        json!({
            "session_id": session.id,
            "prompt_id": entry.id,
            "text": "Say hello",
            "files": [],
            "model": "sonnet",
            "effort": "low",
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
        "Next",
        &[],
        SendMode::Queue,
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

// GIVEN a runner that runs two sessions at its limit of two, and a prompt queued in a third session
// WHEN the runner has been quiet for 300 ms and then reports one session idle
// THEN nothing was sent during the quiet time
// AND the third session's prompt arrives after the idle report
#[laravel::test(app = app_with_slow_pings)]
async fn a_prompt_waits_while_the_runner_is_at_its_running_limit(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let first = running_session(&world, agent.id).await;
    running_session(&world, agent.id).await;
    let (third, _) = queued(&world, agent.id, "Third").await;

    nothing_within_quiet(&mut runner).await;
    send_state(&mut runner, json!({ "session_id": first.id, "state": "idle" })).await;

    let request = next_prompt(&mut runner).await;
    assert_eq!(request["params"]["session_id"], json!(third.id));
    assert_eq!(request["params"]["text"], "Third");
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

// GIVEN an online runner and an idle session
// WHEN the runner reports the session in error with the reason agent_crashed
// THEN the session reads error with the reason agent_crashed
// AND the session has one error entry with the reason agent_crashed and no reset time
#[laravel::test(app = app_with_slow_pings)]
async fn a_crash_report_puts_the_session_in_error(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = world.a_session(agent.id, 1).await;

    send_state(
        &mut runner,
        json!({ "session_id": session.id, "state": "error", "error_reason": "agent_crashed" }),
    )
    .await;

    let failed = when_status(session.id, SessionStatus::Error).await;
    assert_eq!(failed.error_reason, Some(SessionErrorReason::AgentCrashed));
    assert_eq!(
        error_bodies(session.id).await,
        [json!({ "reason": "agent_crashed", "resets_at": null })]
    );
}

// GIVEN an online runner and an idle session
// WHEN the runner reports it idle with the stop reasons max_tokens, end_turn and cancelled, and then running
// THEN the session has one error entry, for max_tokens, with the reason turn_failed and no reset time
// AND end_turn and cancelled wrote no entry
#[laravel::test(app = app_with_slow_pings)]
async fn only_an_abnormal_stop_reason_leaves_an_error_entry(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = world.a_session(agent.id, 1).await;

    for stop_reason in ["max_tokens", "end_turn", "cancelled"] {
        send_state(
            &mut runner,
            json!({ "session_id": session.id, "state": "idle", "stop_reason": stop_reason }),
        )
        .await;
    }
    send_state(&mut runner, json!({ "session_id": session.id, "state": "running" })).await;

    when_status(session.id, SessionStatus::Running).await;
    assert_eq!(
        error_bodies(session.id).await,
        [json!({ "reason": "turn_failed", "resets_at": null, "stop_reason": "max_tokens" })]
    );
}

// GIVEN agent Builder online and an idle session of agent Reviewer
// WHEN Builder's runner reports Reviewer's session running
// THEN the session still reads idle with no entry
// AND no frame comes back for the report
#[laravel::test(app = app_with_slow_pings)]
async fn a_state_report_for_a_foreign_session_changes_nothing(app: Application) {
    let world = world(app).await;
    let (builder, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let reviewer = world.an_agent("Reviewer").await;
    let mut runner = world.online(&token, "laptop").await;
    let foreign = world.a_session(reviewer.id, 1).await;
    let own = world.a_session(builder.id, 1).await;

    send_state(&mut runner, json!({ "session_id": foreign.id, "state": "running" })).await;
    let sentinel = send_entries(&mut runner, 2, own.id, a_reply("p:0", "Hello")).await;

    assert_eq!(sentinel, json!({ "jsonrpc": "2.0", "id": 2, "result": {} }));
    let current = AgentSession::find_or_fail(foreign.id).await.expect("a session");
    assert_eq!(current.status, SessionStatus::Idle);
    assert!(entry_rows(foreign.id).await.is_empty());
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

// GIVEN a runner at its limit of two running turns that was sent two prompts and answered neither
// WHEN a member queues a prompt in a third session, and then in a fourth
// THEN the runner gets neither of them within 300 ms
#[laravel::test(app = app_with_slow_pings)]
async fn unanswered_prompts_count_toward_the_running_limit(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    queued(&world, agent.id, "First").await;
    next_prompt(&mut runner).await;
    queued(&world, agent.id, "Second").await;
    next_prompt(&mut runner).await;

    queued(&world, agent.id, "Third").await;
    nothing_within_quiet(&mut runner).await;
    queued(&world, agent.id, "Fourth").await;

    nothing_within_quiet(&mut runner).await;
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
        "Again",
        &[],
        SendMode::Queue,
    )
    .await
    .expect("a prompt");

    nothing_within_quiet(&mut runner).await;
}

// GIVEN an online runner and an idle session
// WHEN the runner sends entries with the kind "prompt", and then 101 reply entries
// THEN the first answer is -32602 "invalid entries" with its request id
// AND the second answer is -32602 "too many entries" with its request id
// AND no entry is written
#[laravel::test(app = app_with_slow_pings)]
async fn malformed_entries_are_refused_with_the_reason(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = world.a_session(agent.id, 1).await;
    let not_entries = json!([{ "entry_id": "p:0", "kind": "prompt", "body": { "text": "Hi" } }]);
    let too_many: Vec<Value> = (0..=MAX_ENTRIES)
        .map(|index| json!({ "entry_id": format!("p:{index}"), "kind": "reply", "body": { "text": "Hi" } }))
        .collect();

    let invalid = send_entries(&mut runner, 2, session.id, not_entries).await;
    let crowded = send_entries(&mut runner, 3, session.id, json!(too_many)).await;

    assert_eq!(invalid["id"], 2);
    assert_eq!(invalid["error"]["code"], -32602);
    assert_eq!(invalid["error"]["message"], "invalid entries");
    assert_eq!(crowded["id"], 3);
    assert_eq!(crowded["error"]["code"], -32602);
    assert_eq!(crowded["error"]["message"], "too many entries");
    assert!(entry_rows(session.id).await.is_empty());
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
        "Next",
        &[],
        SendMode::Queue,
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

// GIVEN a running turn
// WHEN a member queues the prompt "Next" and then the runner stores the reply "Hello"
// THEN the session detail ends with "Next", queued and with no sent time, after the reply
#[laravel::test(app = app_with_slow_pings)]
async fn a_queued_prompt_is_last_in_the_timeline(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    send_prompt(
        world.workspace.id,
        session.id,
        world.owner_id,
        "Next",
        &[],
        SendMode::Queue,
    )
    .await
    .expect("a prompt");

    send_entries(&mut runner, 2, session.id, a_reply("p:0", "Hello")).await;

    let entries = timeline(session.id).await;
    assert_eq!(entries[0]["kind"], "reply");
    assert_eq!(entries[1]["text"], "Next");
    assert_eq!(entries[1]["is_queued"], true);
    assert_eq!(entries[1]["sent_at"], Value::Null);
}

// GIVEN an online runner that got a prompt
// WHEN the runner answers the request with the error "boom"
// THEN the session detail lists the prompt with a sent time, then the error entry
#[laravel::test(app = app_with_slow_pings)]
async fn a_failed_prompt_sits_before_its_error_in_the_timeline(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let (session, _) = queued(&world, agent.id, "Say hello").await;
    let request = next_prompt(&mut runner).await;

    fail(&mut runner, &request, -32603, "boom").await;

    when_status(session.id, SessionStatus::Error).await;
    let entries = timeline(session.id).await;
    assert_eq!(entries[0]["kind"], "prompt");
    assert_eq!(entries[0]["is_queued"], false);
    assert!(entries[0]["sent_at"].is_string());
    assert_eq!(entries[1]["kind"], "error");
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
        text,
        &[],
        SendMode::Steer,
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

// GIVEN a steer in flight
// WHEN the runner answers it with the error -32601 "Method not found"
// THEN the entry has no sent time and reads steer refused
// AND after the runner reports the session idle, the next request is session/prompt for that entry
#[laravel::test(app = app_with_slow_pings)]
async fn a_steer_an_old_runner_does_not_know_counts_as_refused(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    let (entry_id, request) = steer_into(&world, &mut runner, &session, "Use staging.").await;

    fail(&mut runner, &request, -32601, "Method not found").await;

    let refused = when_entry(entry_id, |entry| entry.steer == Some(SteerState::Refused)).await;
    assert!(refused.sent_at.is_none());
    send_state(
        &mut runner,
        json!({ "session_id": session.id, "state": "idle", "stop_reason": "end_turn" }),
    )
    .await;
    assert_eq!(next_prompt(&mut runner).await["params"]["prompt_id"], json!(entry_id));
}

// GIVEN a steer in flight
// WHEN the runner answers with request id 999, which is not in flight, and the outcome injected
// THEN the entry has a sent time
#[laravel::test(app = app_with_slow_pings)]
async fn a_steer_reply_is_matched_by_its_ids_not_its_request_id(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    let (entry_id, _) = steer_into(&world, &mut runner, &session, "Use staging.").await;

    reply_with_id(&mut runner, 999, steer_result(session.id, entry_id, "injected")).await;

    when_entry(entry_id, |entry| entry.sent_at.is_some()).await;
}

// GIVEN a steer in flight for a session and no reply
// WHEN the runner reports that session in error with the reason agent_crashed
// THEN the entry reads steer refused and has no sent time
// AND the next request is session/prompt for that entry
#[laravel::test(app = app_with_slow_pings)]
async fn a_session_that_ends_its_turn_drops_its_steer_in_flight(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    let (entry_id, _) = steer_into(&world, &mut runner, &session, "Use staging.").await;

    send_state(
        &mut runner,
        json!({ "session_id": session.id, "state": "error", "error_reason": "agent_crashed" }),
    )
    .await;

    let refused = when_entry(entry_id, |entry| entry.steer == Some(SteerState::Refused)).await;
    assert!(refused.sent_at.is_none());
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

// GIVEN a steer in flight for a session
// WHEN a member asks to steer a second waiting prompt of that session
// THEN the runner gets no second session/steer within 300 ms
// AND after the first reply, the second steer arrives
#[laravel::test(app = app_with_slow_pings)]
async fn a_session_has_one_steer_in_flight_at_a_time(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    let (first_id, first) = steer_into(&world, &mut runner, &session, "First").await;

    let second_id = send_prompt(
        world.workspace.id,
        session.id,
        world.owner_id,
        "Second",
        &[],
        SendMode::Steer,
    )
    .await
    .expect("a steer");
    nothing_within_quiet(&mut runner).await;
    answer(&mut runner, &first, steer_result(session.id, first_id, "injected")).await;

    let second = next_steer(&mut runner).await;
    assert_eq!(second["params"]["prompt_id"], json!(second_id));
}

// GIVEN an idle session with one waiting prompt marked for a steer
// WHEN the runner says hello
// THEN the runner gets a session/prompt request for it and no session/steer
// AND after the runner answers with an empty result, its steer is null
#[laravel::test(app = app_with_slow_pings)]
async fn an_idle_session_gets_a_marked_prompt_as_a_normal_prompt(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let (session, entry_id) = {
        let (session, entry) = queued(&world, agent.id, "Use staging.").await;
        (session, entry.id)
    };
    request_steer(entry_id).await;

    let mut runner = world.online(&token, "laptop").await;

    let request = next_prompt(&mut runner).await;
    assert_eq!(request["params"]["prompt_id"], json!(entry_id));
    answer(&mut runner, &request, json!({})).await;
    when_status(session.id, SessionStatus::Running).await;
    let taken = entry(entry_id).await;
    assert!(taken.sent_at.is_some());
    assert_eq!(taken.steer, None);
    nothing_within_quiet(&mut runner).await;
}

// GIVEN a runner with a limit of 2, a running session with a steer in flight, and an idle session with a waiting prompt
// WHEN dispatch runs
// THEN the runner gets session/prompt for the idle session
#[laravel::test(app = app_with_slow_pings)]
async fn a_steer_in_flight_does_not_take_a_running_slot(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let running = running_session(&world, agent.id).await;
    steer_into(&world, &mut runner, &running, "Use staging.").await;

    let (idle, _) = queued(&world, agent.id, "Next").await;

    let request = next_prompt(&mut runner).await;
    assert_eq!(request["params"]["session_id"], json!(idle.id));
}

// GIVEN an idle session with waiting prompts A at position 1 and B at position 0
// WHEN the runner says hello
// THEN the runner gets session/prompt for B
#[laravel::test(app = app_with_slow_pings)]
async fn an_idle_session_sends_its_first_waiting_prompt_by_position(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let (session, first) = queued(&world, agent.id, "A").await;
    let second_id = send_prompt(
        world.workspace.id,
        session.id,
        world.owner_id,
        "B",
        &[],
        SendMode::Queue,
    )
    .await
    .expect("a prompt");
    let first_id = first.id;
    db::query!("UPDATE session_entries SET queue_position = 1 WHERE id = {first_id}")
        .statement()
        .await
        .expect("a position");
    db::query!("UPDATE session_entries SET queue_position = 0 WHERE id = {second_id}")
        .statement()
        .await
        .expect("a position");

    let mut runner = world.online(&token, "laptop").await;

    let request = next_prompt(&mut runner).await;
    assert_eq!(request["params"]["prompt_id"], json!(second_id));
    assert_eq!(request["params"]["text"], "B");
}

// GIVEN a runner that was sent the prompt of one session and has not answered it
// WHEN a member removes that prompt
// THEN the answer is 409 "The agent already took this message." and the prompt row stays
// AND once the runner answers, the session reads running
#[laravel::test(app = app_with_slow_pings)]
async fn a_prompt_in_flight_to_the_runner_cannot_be_removed(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let (session, entry) = queued(&world, agent.id, "Say hello").await;
    let request = next_prompt(&mut runner).await;
    assert!(
        SessionEntry::find_or_fail(entry.id)
            .await
            .expect("an entry")
            .dispatched_at
            .is_some()
    );

    let error = remove_prompt(world.workspace.id, session.id, entry.id)
        .await
        .expect_err("a refusal");

    assert_eq!(error.to_string(), "The agent already took this message.");
    assert!(SessionEntry::find(entry.id).await.expect("a query").is_some());
    answer(&mut runner, &request, json!({})).await;
    when_status(session.id, SessionStatus::Running).await;
}

// GIVEN a steer in flight for a session and no reply
// WHEN the runner reports that session in error, and then sends a late injected reply for the steer
// THEN the entry still reads steer refused and has no sent time
#[laravel::test(app = app_with_slow_pings)]
async fn a_late_injected_reply_for_a_dropped_steer_changes_nothing(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    let (entry_id, _) = steer_into(&world, &mut runner, &session, "Use staging.").await;
    send_state(
        &mut runner,
        json!({ "session_id": session.id, "state": "error", "error_reason": "agent_crashed" }),
    )
    .await;
    when_entry(entry_id, |entry| entry.steer == Some(SteerState::Refused)).await;
    next_prompt(&mut runner).await;

    reply_with_id(&mut runner, 999, steer_result(session.id, entry_id, "injected")).await;
    probe(&mut runner).await;

    let current = entry(entry_id).await;
    assert!(current.sent_at.is_none());
    assert_eq!(current.steer, Some(SteerState::Refused));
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

async fn mark_dispatched() {
    db::query!("UPDATE session_entries SET dispatched_at = now() WHERE sent_at IS NULL")
        .statement()
        .await
        .expect("dispatched prompts");
}

// GIVEN a runner that was sent a prompt and has not answered it
// WHEN the agent's runner connects a second socket, which gets the prompt, and the first socket closes
// THEN the second socket got the prompt once, the first socket's close does not release it, and it still reads as sent
#[laravel::test(app = app_with_slow_pings)]
async fn a_replaced_socket_does_not_release_the_prompt_the_new_socket_took(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut first = world.online(&token, "laptop").await;
    let (_, queued_entry) = queued(&world, agent.id, "Say hello").await;
    next_prompt(&mut first).await;

    let mut second = world.online(&token, "laptop").await;
    let request = next_prompt(&mut second).await;
    let (code, _) = next_close(&mut first).await;

    assert_eq!(code, 4409);
    assert_eq!(request["params"]["prompt_id"], json!(queued_entry.id));
    assert!(entry(queued_entry.id).await.dispatched_at.is_some());
    nothing_within_quiet(&mut second).await;
}

// GIVEN an agent without a runner connected and a waiting prompt
// WHEN a socket that no longer owns the runner dispatches
// THEN it gets nothing and the prompt is not marked as sent
#[laravel::test(app = app_with_slow_pings)]
async fn a_dispatch_from_a_socket_that_lost_the_runner_sends_nothing(app: Application) {
    let world = world(app).await;
    let (agent, _) = offline_agent(&world, "Builder").await;
    let (_, queued_entry) = queued(&world, agent.id, "Say hello").await;
    let key = RunnerKey {
        workspace_id: world.workspace.id,
        user_id: agent.id,
    };

    let dispatched = dispatch(&key, u64::MAX, 2).await.expect("a dispatch");

    assert!(dispatched.prompts.is_empty() && dispatched.steers.is_empty());
    assert!(entry(queued_entry.id).await.dispatched_at.is_none());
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
            project_id: None,
            agent_id: foreign_agent.id,
            text: "Elsewhere".to_owned(),
            file_ids: Vec::new(),
            model: None,
            effort: None,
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

// GIVEN an idle session whose prompt the agent already took
// WHEN a late accept for that prompt arrives
// THEN the session still reads idle
#[laravel::test(app = app_with_slow_pings)]
async fn a_late_accept_for_a_sent_prompt_leaves_an_idle_session_idle(app: Application) {
    let world = world(app).await;
    let (agent, _) = offline_agent(&world, "Builder").await;
    let (session, queued_entry) = queued(&world, agent.id, "Say hello").await;
    let entry_id = queued_entry.id;
    db::query!("UPDATE session_entries SET sent_at = now() WHERE id = {entry_id}")
        .statement()
        .await
        .expect("a sent prompt");
    let key = RunnerKey {
        workspace_id: world.workspace.id,
        user_id: agent.id,
    };

    let registry = laravel::resolve::<RunnerRegistry>().await.expect("a registry");
    let generation = registry.register(key.clone(), tokio::sync::mpsc::channel(1).0);

    accept_prompt(&key, generation, session.id, entry_id)
        .await
        .expect("an accept");

    let current = AgentSession::find_or_fail(session.id).await.expect("a session");
    assert_eq!(current.status, SessionStatus::Idle);
}

// GIVEN a runner that was sent a prompt and has not answered it
// WHEN a member edits that prompt, and then asks to steer it now
// THEN both answers are 409 "The agent already took this message."
#[laravel::test(app = app_with_slow_pings)]
async fn a_prompt_in_flight_to_the_runner_cannot_be_edited_or_steered(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let (session, queued_entry) = queued(&world, agent.id, "Say hello").await;
    next_prompt(&mut runner).await;
    let change: PromptChange = serde_json::from_value(json!({ "text": "Fixed" })).expect("a change");

    let edit = change_prompt(world.workspace.id, session.id, world.owner_id, queued_entry.id, change)
        .await
        .expect_err("a refusal");
    let steer = steer_prompt(world.workspace.id, session.id, queued_entry.id)
        .await
        .expect_err("a refusal");

    assert_eq!(edit.to_string(), "The agent already took this message.");
    assert_eq!(steer.to_string(), "The agent already took this message.");
}

// GIVEN a waiting prompt marked as sent, and a runner row left online by a server that crashed
// WHEN the server starts and sweeps the runners
// THEN the prompt is no longer marked as sent
#[laravel::test(app = app_with_slow_pings)]
async fn a_startup_sweep_releases_prompts_marked_as_sent(app: Application) {
    let world = world(app).await;
    let (agent, _) = offline_agent(&world, "Builder").await;
    let (_, queued_entry) = queued(&world, agent.id, "Say hello").await;
    mark_dispatched().await;

    sweep_runners().await.expect("a sweep");

    assert!(entry(queued_entry.id).await.dispatched_at.is_none());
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

    assert_eq!(session.status, SessionStatus::Idle);
    assert!(session.error_reason.is_none());
    assert_eq!(error_bodies(session_id).await, vec![interrupted]);
}

fn hello_listing(running: Value) -> Value {
    let mut params = hello_params("laptop");
    params["running"] = running;

    params
}

// GIVEN a running session and a runner of its agent that is offline
// WHEN the runner says hello without a running list, as a 0.2.0 runner does
// THEN the session still reads running and has no error entry
#[laravel::test(app = app_with_slow_pings)]
async fn a_hello_without_a_running_list_leaves_sessions_alone(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let session = running_session(&world, agent.id).await;

    let _runner = world.online(&token, "laptop").await;

    assert_eq!(session_status(session.id).await, SessionStatus::Running);
    assert!(error_bodies(session.id).await.is_empty());
}

// GIVEN sessions A running, B asking, C running and D idle
// AND a running session of another agent, and a running session of this agent's id in another workspace
// WHEN the agent's runner says hello listing C and an id that is no session
// THEN A and B read idle with no error reason and one "interrupted" error entry each
// AND C and D keep their status and the two foreign sessions stay running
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

    for session in [&lost, &asking] {
        assert_interrupted(session.id).await;
    }
    for (session, status) in [
        (&alive, SessionStatus::Running),
        (&idle, SessionStatus::Idle),
        (&other_agents, SessionStatus::Running),
        (&other_workspaces, SessionStatus::Running),
    ] {
        assert_eq!(session_status(session.id).await, status);
        assert!(error_bodies(session.id).await.is_empty());
    }
}

// GIVEN sessions A running, B asking and C running
// WHEN the turns are reconciled against a runner that has only C
// THEN the changes are an update of A, an insert of A's error entry, and the same for B, and nothing for C
#[laravel::test(app = app_with_slow_pings)]
async fn interrupting_lost_turns_returns_the_changes_to_sync(app: Application) {
    let world = world(app).await;
    let (agent, _) = offline_agent(&world, "Builder").await;
    let lost = running_session(&world, agent.id).await;
    let asking = world.a_session(agent.id, 2).await;
    set_session_status(asking.id, "asking").await;
    let alive = running_session(&world, agent.id).await;
    let key = RunnerKey {
        workspace_id: world.workspace.id,
        user_id: agent.id,
    };

    let changes = interrupt_lost_turns(&key, &[alive.id.to_string()])
        .await
        .expect("an interrupt");

    let mut actual: Vec<String> = changes
        .iter()
        .map(|change| json!({ "model": change.model, "id": change.id, "action": change.action }).to_string())
        .collect();
    let mut expected = Vec::new();
    for session in [&lost, &asking] {
        let error = entry_rows(session.id).await.pop().expect("an error entry");
        expected.push(json!({ "model": "agent_sessions", "id": session.id, "action": "U" }).to_string());
        expected.push(json!({ "model": "session_entries", "id": error.id, "action": "I" }).to_string());
    }
    actual.sort();
    expected.sort();
    assert_eq!(actual, expected);
}

// GIVEN session A running with an open and a finished tool call, and session C running with an open one
// WHEN the turns are reconciled against a runner that has only C
// THEN A's open tool call is in the changes as an update and reads failed
// AND A's finished tool call and C's open one are untouched
#[laravel::test(app = app_with_slow_pings)]
async fn interrupting_lost_turns_fails_their_open_tool_calls(app: Application) {
    let world = world(app).await;
    let (agent, _) = offline_agent(&world, "Builder").await;
    let lost = running_session(&world, agent.id).await;
    let alive = running_session(&world, agent.id).await;
    let open = a_tool_call(&world, &lost, ToolStatus::InProgress).await;
    let finished = a_tool_call(&world, &lost, ToolStatus::Completed).await;
    let alive_open = a_tool_call(&world, &alive, ToolStatus::InProgress).await;
    let key = RunnerKey {
        workspace_id: world.workspace.id,
        user_id: agent.id,
    };

    let changes = interrupt_lost_turns(&key, &[alive.id.to_string()])
        .await
        .expect("an interrupt");

    let updated: Vec<_> = changes
        .iter()
        .filter(|change| change.model == "session_entries" && change.id == open.id)
        .collect();
    assert_eq!(updated.len(), 1);
    assert_eq!(json!(updated[0].action), "U");
    assert_eq!(entry(open.id).await.body["tool"]["status"], "failed");
    assert_eq!(entry(finished.id).await.body["tool"]["status"], "completed");
    assert_eq!(entry(alive_open.id).await.body["tool"]["status"], "in_progress");
}

async fn a_tool_call(world: &World, session: &AgentSession, status: ToolStatus) -> SessionEntry {
    let tool = ToolCall {
        title: "Run tests".to_owned(),
        kind: ToolKind::Execute,
        status,
        content: Vec::new(),
        locations: Vec::new(),
        is_truncated: false,
    };

    create!(SessionEntry {
        workspace_id: world.workspace.id,
        session_id: session.id,
        kind: SessionEntryKind::Tool,
        body: serde_json::to_value(ToolBody { tool }).expect("a tool body"),
        sent_at: laravel::now(),
    })
    .await
    .expect("a tool call")
}

// GIVEN a running session with one waiting prompt
// WHEN its runner says hello listing no running sessions
// THEN the first frame after the hello reply is session/prompt for that prompt
#[laravel::test(app = app_with_slow_pings)]
async fn a_lost_turn_lets_its_next_waiting_prompt_go_out(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let (session, entry) = queued(&world, agent.id, "Again").await;
    set_session_status(session.id, "running").await;

    let mut socket = world.runner(&token).await.expect("an upgrade");
    send_hello(&mut socket, hello_listing(json!([]))).await;
    let reply = next_json(&mut socket).await;
    assert!(reply["result"].is_object(), "{reply}");

    let request = next_prompt(&mut socket).await;
    assert_eq!(request["params"]["prompt_id"], json!(entry.id));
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

// GIVEN a running session whose runner is offline, stopped by a member, who then sends "Next"
// WHEN the runner says hello listing that session
// THEN session/stop is the first frame and the prompt "Next" stays back
// AND after the runner reports idle, session/prompt for "Next" goes out and the stop is no longer pending
#[laravel::test(app = app_with_slow_pings)]
async fn a_prompt_waits_for_the_runners_idle_after_an_offline_stop(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let session = running_session(&world, agent.id).await;
    stop_by_owner(&world, &session).await;
    let prompt_id = send_prompt(
        world.workspace.id,
        session.id,
        world.owner_id,
        "Next",
        &[],
        SendMode::Queue,
    )
    .await
    .expect("a prompt");

    let mut runner = world.runner(&token).await.expect("an upgrade");
    send_hello(&mut runner, hello_listing(json!([session.id]))).await;
    assert!(next_json(&mut runner).await["result"].is_object());
    next_stop(&mut runner).await;
    nothing_within_quiet(&mut runner).await;
    report_cancelled(&mut runner, &session).await;

    assert_eq!(next_prompt(&mut runner).await["params"]["prompt_id"], json!(prompt_id));
    assert_eq!(
        stop_flags(session.id).await,
        json!({ "holds_queue": false, "is_pending": false })
    );
}

// GIVEN a running session with a steer in flight and two waiting messages
// WHEN a member stops it and the runner reports idle
// THEN the steer ends waiting with steer refused and no sent mark
// AND no session/prompt or session/steer follows, for the two messages or the refused steer
#[laravel::test(app = app_with_slow_pings)]
async fn a_held_queue_sends_nothing_when_the_stopped_turn_ends(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    let (steer_id, _) = steer_into(&world, &mut runner, &session, "Use staging.").await;
    for text in ["B", "C"] {
        send_prompt(
            world.workspace.id,
            session.id,
            world.owner_id,
            text,
            &[],
            SendMode::Queue,
        )
        .await
        .expect("a waiting message");
    }

    stop_by_owner(&world, &session).await;
    next_stop(&mut runner).await;
    report_cancelled(&mut runner, &session).await;

    let refused = when_entry(steer_id, |entry| entry.steer == Some(SteerState::Refused)).await;
    assert!(refused.sent_at.is_none() && refused.dispatched_at.is_none());
    nothing_within_quiet(&mut runner).await;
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

// GIVEN a pending stop that was sent to the runner
// WHEN the runner answers it with {}
// THEN the stop is still pending and still holds the queue, and the socket stays open
#[laravel::test(app = app_with_slow_pings)]
async fn a_runners_empty_answer_to_a_stop_leaves_it_pending(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    stop_by_owner(&world, &session).await;
    let request = next_stop(&mut runner).await;

    answer(&mut runner, &request, json!({})).await;
    probe(&mut runner).await;

    assert_eq!(
        stop_flags(session.id).await,
        json!({ "holds_queue": true, "is_pending": true })
    );
}

// GIVEN a session stopped while its runner was offline, then a member sends "Next"
// WHEN an old runner that does not know session/stop answers the stop with -32601
// THEN the stop is no longer pending and session/prompt for "Next" goes out
#[laravel::test(app = app_with_slow_pings)]
async fn a_runner_that_does_not_know_stop_does_not_block_the_session(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let session = running_session(&world, agent.id).await;
    stop_by_owner(&world, &session).await;
    let prompt_id = send_prompt(
        world.workspace.id,
        session.id,
        world.owner_id,
        "Next",
        &[],
        SendMode::Queue,
    )
    .await
    .expect("a prompt");

    let mut runner = world.runner(&token).await.expect("an upgrade");
    send_hello(&mut runner, hello_listing(json!([]))).await;
    assert!(next_json(&mut runner).await["result"].is_object());
    let request = next_stop(&mut runner).await;
    fail(&mut runner, &request, -32601, "unknown method").await;

    assert_eq!(next_prompt(&mut runner).await["params"]["prompt_id"], json!(prompt_id));
    assert_eq!(
        stop_flags(session.id).await,
        json!({ "holds_queue": false, "is_pending": false })
    );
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
            "Next",
            &[],
            SendMode::Queue,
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

// GIVEN a running session with a pending stop that no runner ever got
// WHEN its runner says hello listing no sessions
// THEN the session reads idle with the "interrupted" error entry
// AND the stop is no longer pending, still holds the queue, and no session/stop is sent
#[laravel::test(app = app_with_slow_pings)]
async fn a_lost_turn_ends_its_pending_stop(app: Application) {
    let world = world(app).await;
    let (agent, token) = offline_agent(&world, "Builder").await;
    let session = running_session(&world, agent.id).await;
    create!(SessionEntry {
        workspace_id: world.workspace.id,
        session_id: session.id,
        kind: SessionEntryKind::Stop,
        author_id: world.owner_id,
        body: json!({ "holds_queue": true, "is_pending": true }),
        sent_at: laravel::now(),
    })
    .await
    .expect("a stop entry");

    let mut runner = world.runner(&token).await.expect("an upgrade");
    send_hello(&mut runner, hello_listing(json!([]))).await;
    assert!(next_json(&mut runner).await["result"].is_object());

    assert_interrupted(session.id).await;
    assert_eq!(
        stop_flags(session.id).await,
        json!({ "holds_queue": true, "is_pending": false })
    );
    nothing_within_quiet(&mut runner).await;
}

// GIVEN a steer sent to a running session, and then a member stops the session
// WHEN the socket drops before the steer is answered and the runner says hello again
// THEN the new socket gets session/stop
// AND no session/steer follows for the steer that was in flight
#[laravel::test(app = app_with_slow_pings)]
async fn a_steer_in_flight_at_a_stop_is_not_sent_again_after_a_reconnect(app: Application) {
    let world = world(app).await;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut first = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    steer_into(&world, &mut first, &session, "Use staging.").await;
    stop_by_owner(&world, &session).await;
    next_stop(&mut first).await;

    drop(first);
    let mut second = world.online(&token, "laptop").await;

    next_stop(&mut second).await;
    nothing_within_quiet(&mut second).await;
}
