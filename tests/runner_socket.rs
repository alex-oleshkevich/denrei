#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use std::net::SocketAddr;
use std::time::Duration;

use app::actions::agents::create_agent;
use app::actions::connections::{
    SECRET_LENGTH, TokenKind, create_api_key, format_token, hash_secret, parse_token, revoke, revoke_visible,
};
use app::actions::members::lock_workspace;
use app::actions::oauth::{CLI_CLIENT_ID, RUNNER_CLIENT_ID};
use app::actions::runners::{delete_runner, publish_state, runner_view};
use app::models::{Connection, Runner, User, Workspace, WorkspaceMember};
use app::runner::{AgentState, RunnerConfig, RunnerKey, RunnerRegistry};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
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
const FRAME_LIMIT: usize = 256 * 1024;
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
                initialize_timeout: Duration::from_secs(1),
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

    async fn runner(&self, token: &str, name: &str) -> Result<Socket, u16> {
        let hello = serde_json::json!({ "name": name, "labels": ["os=linux"] }).to_string();
        let mut request = "ws://localhost:8040/runner/ws"
            .into_client_request()
            .expect("a request");
        request
            .headers_mut()
            .insert("authorization", format!("Bearer {token}").parse().expect("a header"));
        request.headers_mut().insert(
            "denrei-runner",
            URL_SAFE_NO_PAD.encode(hello).parse().expect("a header"),
        );
        let stream = TcpStream::connect(self.address).await.expect("a connection");

        match client_async(request, stream).await {
            Ok((socket, _)) => Ok(socket),
            Err(tokio_tungstenite::tungstenite::Error::Http(response)) => Err(response.status().as_u16()),
            Err(error) => panic!("unexpected {error}"),
        }
    }

    async fn agent_count(&self) -> i64 {
        let workspace_id = self.workspace.id;

        db::query!(
            "SELECT count(*) FROM users u JOIN workspace_members m ON m.user_id = u.id WHERE m.workspace_id = {workspace_id} AND u.kind = 'agent'"
        )
        .scalar::<i64>()
        .await
        .expect("a count")
        .unwrap_or(0)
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

async fn send_frame(socket: &mut Socket, opcode: u8, payload: &[u8]) {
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

    socket.get_mut().write_all(&frame).await.expect("a written frame");
}

async fn send_text(socket: &mut Socket, text: String) {
    send_frame(socket, TEXT_OPCODE, text.as_bytes()).await;
}

async fn initialize(runner: &mut Socket, mut reply: Value) {
    let request = next_json(runner).await;
    assert_eq!(request["method"], "initialize");
    assert_eq!(request["params"]["protocolVersion"], 1);
    reply["jsonrpc"] = "2.0".into();
    reply["id"] = request["id"].clone();
    send_text(runner, reply.to_string()).await;
}

fn initialized() -> Value {
    json!({ "result": { "protocolVersion": 1, "agentInfo": { "name": "fake", "version": "1.0" } } })
}

// AC-1, AC-2, AC-3, AC-20, AC-21
// GIVEN a write key
// WHEN a runner connects, answers initialize, then closes
// THEN the agent exists and the row reads starting, idle with its agent info, then disconnected
#[laravel::test(app = app_with_fast_timings)]
async fn a_runner_goes_from_starting_to_idle_to_disconnected(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;

    let mut runner = world.runner(&key, "laptop").await.expect("an upgrade");
    let row = world.when_row("laptop", "disconnected").await;
    assert_eq!(world.state(&row).await, AgentState::Starting);
    initialize(&mut runner, initialized()).await;
    let row = world.when_row("laptop", "online").await;
    assert_eq!(world.state(&row).await, AgentState::Idle);
    let view = runner_view(world.workspace.id, row.id)
        .await
        .expect("a view")
        .expect("a runner");
    let view = serde_json::to_value(view).expect("JSON");
    assert_eq!(
        (view["state"].as_str(), view["agent_name"].as_str()),
        (Some("idle"), Some("Builder"))
    );
    assert_eq!(view["agent_info"]["name"], "fake");
    assert_eq!(view["labels"]["os"], "linux");

    let _other = world
        .runner(&world.agent_token("Reviewer").await, "desktop")
        .await
        .expect("an upgrade");
    world.when_row("desktop", "disconnected").await;
    assert_eq!(world.agent_count().await, 2);

    send_frame(&mut runner, CLOSE_OPCODE, &1000_u16.to_be_bytes()).await;
    let row = world.when_row("laptop", "disconnected").await;
    assert_eq!(row.status_reason.as_deref(), Some("runner closed"));
    assert_eq!(world.state(&row).await, AgentState::Disconnected);
}

// AC-9
// GIVEN runner "laptop" online
// WHEN a second "laptop" of the same agent initializes
// THEN the first closes 4409 and the row stays online
#[laravel::test(app = app_with_fast_timings)]
async fn a_second_connection_replaces_the_first(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut first = world.runner(&key, "laptop").await.expect("an upgrade");
    initialize(&mut first, initialized()).await;
    world.when_row("laptop", "online").await;

    let mut second = world.runner(&key, "laptop").await.expect("an upgrade");
    initialize(&mut second, initialized()).await;

    assert_eq!(
        next_close(&mut first).await,
        (4409, "replaced by a new connection".to_owned())
    );
    tokio::time::sleep(QUIET).await;
    let row = world.when_row("laptop", "online").await;
    assert_eq!(world.state(&row).await, AgentState::Idle);
}

// AC-12
// GIVEN a runner whose agent answers protocolVersion 2, and one that never answers
// WHEN initialize completes or times out
// THEN each socket closes 4422 with its reason, the row reads disconnected and one agent stays
#[laravel::test(app = app_with_fast_timings)]
async fn a_failed_initialize_closes_4422(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;

    let mut wrong = world.runner(&key, "laptop").await.expect("an upgrade");
    initialize(&mut wrong, json!({ "result": { "protocolVersion": 2 } })).await;
    assert_eq!(
        next_close(&mut wrong).await,
        (4422, "unsupported protocol version 2".to_owned())
    );
    let row = world.when_row("laptop", "disconnected").await;
    assert_eq!(row.status_reason.as_deref(), Some("unsupported protocol version 2"));
    assert_eq!(world.state(&row).await, AgentState::Disconnected);

    let mut silent = world
        .runner(&world.agent_token("Reviewer").await, "desktop")
        .await
        .expect("an upgrade");
    assert_eq!(next_json(&mut silent).await["method"], "initialize");
    assert_eq!(
        next_close(&mut silent).await,
        (4422, "agent did not initialize".to_owned())
    );
    assert_eq!(world.agent_count().await, 2);
}

// AC-11, AC-13
// GIVEN an initialized runner
// WHEN it sends noise, a request, a binary frame and an oversized frame
// THEN noise is dropped, the request gets -32601, the binary frame closes 1003 and the big one 1009
#[laravel::test(app = app_with_fast_timings)]
async fn bad_frames_are_dropped_or_closed(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut runner = world.runner(&key, "laptop").await.expect("an upgrade");
    initialize(&mut runner, initialized()).await;
    for noise in [
        "npx: warming up",
        "[]",
        r#"{"id":4,"method":"x"}"#,
        r#"{"jsonrpc":"2.0","method":"note"}"#,
    ] {
        send_text(&mut runner, noise.to_owned()).await;
    }
    send_text(
        &mut runner,
        json!({ "jsonrpc": "2.0", "id": "p1", "method": "fs/read" }).to_string(),
    )
    .await;

    let reply = next_json(&mut runner).await;
    assert_eq!(reply["id"], "p1");
    assert_eq!(reply["error"]["code"], -32601);
    assert!(tokio::time::timeout(QUIET, next_json(&mut runner)).await.is_err());

    send_frame(&mut runner, BINARY_OPCODE, &[1]).await;
    assert_eq!(next_close(&mut runner).await.0, 1003);

    let mut big = world
        .runner(&world.agent_token("Reviewer").await, "desktop")
        .await
        .expect("an upgrade");
    initialize(&mut big, initialized()).await;
    send_text(&mut big, "x".repeat(FRAME_LIMIT + 1)).await;
    assert_eq!(next_close(&mut big).await.0, 1009);
}

// AC-7
// GIVEN an online runner
// WHEN its key is revoked and the ping tick runs
// THEN the socket closes 4401 and the row reads "token revoked or expired"
#[laravel::test(app = app_with_fast_timings)]
async fn a_revoked_key_closes_4401(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut runner = world.runner(&key, "laptop").await.expect("an upgrade");
    initialize(&mut runner, initialized()).await;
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
    let mut runner = world.runner(&key, "laptop").await.expect("an upgrade");
    initialize(&mut runner, initialized()).await;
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
    let mut first = world.runner(&key, "laptop").await.expect("an upgrade");
    initialize(&mut first, initialized()).await;
    world.when_row("laptop", "online").await;

    let mut second = world.runner(&key, "desktop").await.expect("an upgrade");
    initialize(&mut second, initialized()).await;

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
    let mut runner = world.runner(&key, "laptop").await.expect("an upgrade");
    initialize(&mut runner, initialized()).await;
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
    let mut runner = world.runner(&key, "laptop").await.expect("an upgrade");
    initialize(&mut runner, initialized()).await;
    world.when_row("laptop", "online").await;

    let row = world.when_row("laptop", "disconnected").await;

    assert_eq!(row.status_reason.as_deref(), Some("heartbeat timed out"));
}

// AC-15
// GIVEN a runner whose row is deleted while it is Starting
// WHEN its initialize succeeds
// THEN the socket closes 4403 and no row exists
#[laravel::test(app = app_with_fast_timings)]
async fn a_row_deleted_while_starting_closes_4403(app: Application) {
    let world = world(app).await;
    let key = world.agent_token("Builder").await;
    let mut runner = world.runner(&key, "laptop").await.expect("an upgrade");
    let row = world.when_row("laptop", "disconnected").await;
    Runner::query()
        .filter(Runner::id.eq(row.id))
        .delete()
        .await
        .expect("a deleted row");

    initialize(&mut runner, initialized()).await;

    assert_eq!(next_close(&mut runner).await, (4403, "agent removed".to_owned()));
    assert!(world.runner_row("laptop").await.is_none());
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
        assert_eq!(world.runner(&token, "laptop").await.err(), Some(403));
    }
    assert_eq!(world.runner("dr_key_nope", "laptop").await.err(), Some(401));
    assert!(world.runner_row("laptop").await.is_none());

    let (_, token) = world
        .access_token(RUNNER_CLIENT_ID, agent.id, Some(world.owner_id))
        .await;
    assert!(world.runner(&token, "laptop").await.is_ok());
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

    let mut socket = world.runner(&token, "laptop").await.expect("an upgrade");

    assert_eq!(next_close(&mut socket).await, (4403, "not an agent".to_owned()));
    assert!(world.runner_row("laptop").await.is_none());
}

// AC-35
// GIVEN an online runner
// WHEN its runner is deleted
// THEN the socket closes 4401 "runner deleted" within a second, the agent's runner connection is revoked and the row is gone
#[laravel::test(app = app_with_fast_timings)]
async fn deleting_a_runner_closes_its_socket_4401(app: Application) {
    let world = world(app).await;
    let token = world.agent_token("Builder").await;
    let mut runner = world.runner(&token, "laptop").await.expect("an upgrade");
    initialize(&mut runner, initialized()).await;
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
#[laravel::test(app = app_with_fast_timings)]
async fn revoking_the_connection_closes_the_socket_4401(app: Application) {
    let world = world(app).await;
    let token = world.agent_token("Builder").await;
    let mut runner = world.runner(&token, "laptop").await.expect("an upgrade");
    initialize(&mut runner, initialized()).await;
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
    let mut first = world.runner(&granted, "laptop").await.expect("an upgrade");
    let mut second = world.runner(&expiring, "desktop").await.expect("an upgrade");
    initialize(&mut first, initialized()).await;
    initialize(&mut second, initialized()).await;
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
    let mut runner = world.runner(&token, "laptop").await.expect("an upgrade");
    initialize(&mut runner, initialized()).await;
    let row = world.when_row("laptop", "online").await;

    assert!(delete_runner(globex.id, row.id).await.is_err());

    assert!(tokio::time::timeout(QUIET, next_close(&mut runner)).await.is_err());
    world.when_row("laptop", "online").await;
}
