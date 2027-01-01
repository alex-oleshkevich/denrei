use crate::common;
use crate::common::http;
use crate::common::roster::{a_user, a_workspace};

use std::net::SocketAddr;
use std::time::Duration;

use app::actions::connections::{TokenKind, format_token, hash_secret};
use app::sync::{Action, Change, record_change, written_by};
use common::ws::{APP_URL, FIN_TEXT_FRAME, Socket, closed_with, next_frame, send_frame, serving, upgrade};
use common::{CommittedRow, a_committed_workspace, committing, slug_for};
use hmac::{Hmac, KeyInit, Mac};
use jsonwebtoken::{Algorithm, EncodingKey, Header, encode, get_current_timestamp};
use laravel::db::{self, Connection};
use laravel::http::client;
use laravel::str::{Uuid, uuid};
use laravel::stream::StreamExt;
use laravel::testing::prelude::*;
use serde_json::Value;
use sha2::Sha256;
use tokio_tungstenite::tungstenite::Message;

const QUIET: Duration = Duration::from_millis(300);
const SOCKETS_PER_USER: usize = 20;
const REFUSED: u16 = 4429;
const FORBIDDEN: u16 = 4403;
const UNAUTHENTICATED: u16 = 4401;

const TEST_KEY: &[u8] = include_bytes!("fixtures/clerk_test_key.der");
const TEST_JWKS: &str = include_str!("fixtures/clerk_jwks.json");
const KEY_ID: &str = "ins_test";
const SUBJECT: &str = "user_2abc";
const AN_HOUR: u64 = 3600;

const GITHUB_WEBHOOK_KEY: &str = "github-live-test-key";

fn app_in_mode(mode: &str) -> Application {
    app::testing::configure()
        .with_envs([
            ("AUTH_MODE", mode),
            ("APP_URL", APP_URL),
            ("CLERK_PUBLISHABLE_KEY", "pk_test_not_decoded"),
            ("CLERK_SECRET_KEY", "sk_test_not_a_secret"),
            ("CLERK_API_URL", "https://api.clerk.com/v1"),
        ])
        .create()
}

fn app_in_none_mode() -> Application {
    app_in_mode("none")
}

fn app_in_password_mode() -> Application {
    app_in_mode("password")
}

fn app_in_clerk_mode() -> Application {
    app_in_mode("clerk")
}

async fn connect_with_origin(
    address: SocketAddr,
    slug: &str,
    origin: &str,
) -> Result<Socket, tokio_tungstenite::tungstenite::Error> {
    upgrade(address, &format!("/api/workspaces/{slug}/ws"), ("origin", origin)).await
}

async fn connect(address: SocketAddr, slug: &str) -> Socket {
    connect_with_origin(address, slug, APP_URL)
        .await
        .expect("an upgraded socket")
}

async fn next_json(socket: &mut Socket) -> Value {
    loop {
        match next_frame(socket).await.expect("an open socket") {
            Message::Text(text) => return serde_json::from_str(text.as_str()).expect("a JSON frame"),
            Message::Ping(_) | Message::Pong(_) => {}
            other => panic!("expected a text frame, got {other:?}"),
        }
    }
}

async fn hello(socket: &mut Socket) -> Value {
    let frame = next_json(socket).await;
    assert_eq!(frame["type"], "hello");

    frame
}

async fn a_committed_user(connection: &Connection, url: &str, email: &str, external_id: Option<&str>) -> CommittedRow {
    let user_id = uuid();
    db::query!(
        connection,
        "INSERT INTO users (id, name, email, external_id, created_at, updated_at) VALUES ({user_id}, 'Member', {email}, {external_id}, now(), now())"
    )
    .statement()
    .await
    .expect("an inserted user");

    CommittedRow::new(user_id, "users", url)
}

async fn make_member(connection: &Connection, workspace: &CommittedRow, user_id: Uuid) {
    let workspace_id = workspace.id;
    db::query!(
        connection,
        "INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES ({workspace_id}, {user_id}, 'owner', now())"
    )
    .statement()
    .await
    .expect("an inserted member");
}

async fn owner_in_workspaces(connection: &Connection, url: &str, workspaces: &[&CommittedRow]) -> CommittedRow {
    let owner = a_committed_user(connection, url, "owner@localhost", None).await;
    for workspace in workspaces {
        make_member(connection, workspace, owner.id).await;
    }

    owner
}

async fn a_project(connection: &Connection, url: &str, workspace: &CommittedRow, key: &str) -> CommittedRow {
    let project_id = uuid();
    let workspace_id = workspace.id;
    db::query!(
        connection,
        "INSERT INTO projects (id, workspace_id, key, name, hue, created_at, updated_at) VALUES ({project_id}, {workspace_id}, {key}, 'Payments', 'blue', now(), now())"
    )
    .statement()
    .await
    .expect("an inserted project");

    CommittedRow::new(project_id, "projects", url)
}

async fn a_status(connection: &Connection, project: &CommittedRow) -> Uuid {
    let status_id = uuid();
    let project_id = project.id;
    db::query!(
        connection,
        "INSERT INTO statuses (id, project_id, name, category, sort_order, created_at, updated_at) VALUES ({status_id}, {project_id}, 'Backlog', 'backlog', 1, now(), now())"
    )
    .statement()
    .await
    .expect("an inserted status");

    status_id
}

async fn an_issue(
    connection: &Connection,
    url: &str,
    workspace: &CommittedRow,
    project: &CommittedRow,
    reporter_id: Uuid,
) -> CommittedRow {
    let issue_id = uuid();
    let status_id = a_status(connection, project).await;
    let (workspace_id, project_id) = (workspace.id, project.id);
    db::query!(
        connection,
        "INSERT INTO issues (id, workspace_id, project_id, number, type, title, status_id, reporter_id, created_at, updated_at) VALUES ({issue_id}, {workspace_id}, {project_id}, 1, 'task', 'Pay', {status_id}, {reporter_id}, now(), now())"
    )
    .statement()
    .await
    .expect("an inserted issue");

    CommittedRow::new(issue_id, "issues", url)
}

async fn an_invitation(
    connection: &Connection,
    url: &str,
    workspace: &CommittedRow,
    invited_by: Uuid,
    email: &str,
) -> CommittedRow {
    let invitation_id = uuid();
    let workspace_id = workspace.id;
    let token_hash = invitation_id.to_string();
    db::query!(
        connection,
        "INSERT INTO workspace_invitations (id, workspace_id, email, role, token_hash, invited_by, created_at, expires_at) VALUES ({invitation_id}, {workspace_id}, {email}, 'member', {token_hash}, {invited_by}, now(), now() + interval '7 days')"
    )
    .statement()
    .await
    .expect("an inserted invitation");

    CommittedRow::new(invitation_id, "workspace_invitations", url)
}

fn a_change(model: &'static str, id: Uuid, action: Action) -> Change {
    Change { model, id, action }
}

async fn record(connection: &Connection, workspace_id: Uuid, changes: Vec<Change>) -> i64 {
    connection
        .transaction(async |tx| record_change(tx, workspace_id, &changes).await)
        .await
        .expect("a commit")
}

fn token_for(subject: &str, authorized_party: &str) -> String {
    let mut header = Header::new(Algorithm::RS256);
    header.kid = Some(KEY_ID.to_owned());
    let claims = json!({ "sub": subject, "azp": authorized_party, "exp": get_current_timestamp() + AN_HOUR });

    encode(&header, &claims, &EncodingKey::from_rsa_der(TEST_KEY)).expect("a signed token")
}

fn auth_frame(token: &str) -> String {
    json!({ "v": 1, "type": "auth", "token": token }).to_string()
}

// GIVEN two sockets of active members of workspace W and one socket of workspace V
// WHEN a committed transaction calls record_change(W, [workspaces W U])
// THEN both W sockets receive delta{sync_id, changes:[{model:"workspaces", id, action:"U", data:{id,name,slug}}]} and the V socket receives nothing
#[laravel::test(app = app_in_none_mode)]
async fn a_change_reaches_every_socket_of_its_workspace_only(app: Application) {
    let (connection, url) = committing().await;
    let (workspace, other) = (
        a_committed_workspace(&connection, &url).await,
        a_committed_workspace(&connection, &url).await,
    );
    let _owner = owner_in_workspaces(&connection, &url, &[&workspace, &other]).await;
    let address = serving(app).await;
    let mut first = connect(address, &slug_for(workspace.id)).await;
    let mut second = connect(address, &slug_for(workspace.id)).await;
    let mut elsewhere = connect(address, &slug_for(other.id)).await;
    for socket in [&mut first, &mut second, &mut elsewhere] {
        hello(socket).await;
    }

    let sync_id = record(
        &connection,
        workspace.id,
        vec![a_change("workspaces", workspace.id, Action::Update)],
    )
    .await;

    for socket in [&mut first, &mut second] {
        let frame = next_json(socket).await;
        assert_eq!(frame["type"], "delta");
        assert_eq!(frame["sync_id"], sync_id);
        assert_eq!(
            frame["changes"],
            json!([{
                "model": "workspaces",
                "id": workspace.id.to_string(),
                "action": "U",
                "data": { "id": workspace.id.to_string(), "name": "Sync", "slug": slug_for(workspace.id) },
            }])
        );
    }
    assert!(tokio::time::timeout(QUIET, elsewhere.next()).await.is_err());
}

// GIVEN a connected socket
// WHEN it opens
// THEN its first frame is hello{sync_id} equal to workspaces.last_sync_id at subscribe time
#[laravel::test(app = app_in_none_mode)]
async fn the_first_frame_is_hello_with_the_current_sync_id(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let _owner = owner_in_workspaces(&connection, &url, &[&workspace]).await;
    record(
        &connection,
        workspace.id,
        vec![a_change("workspaces", workspace.id, Action::Update)],
    )
    .await;
    let sync_id = record(
        &connection,
        workspace.id,
        vec![a_change("workspaces", workspace.id, Action::Update)],
    )
    .await;
    let address = serving(app).await;

    let mut socket = connect(address, &slug_for(workspace.id)).await;

    assert_eq!(hello(&mut socket).await["sync_id"], sync_id);
}

// GIVEN a user who is not an active member of W
// WHEN they open W's socket
// THEN it closes 4403 and receives no hello
#[laravel::test(app = app_in_none_mode)]
async fn a_non_member_is_closed_with_4403(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let _owner = a_committed_user(&connection, &url, "owner@localhost", None).await;
    let address = serving(app).await;

    let mut socket = connect(address, &slug_for(workspace.id)).await;

    assert_eq!(closed_with(&mut socket).await.map(|(code, _)| code), Some(FORBIDDEN));
}

// GIVEN no credentials
// WHEN they open W's socket
// THEN it closes 4401 and receives no hello
#[laravel::test(app = app_in_password_mode)]
async fn a_socket_without_credentials_is_closed_with_4401(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let address = serving(app).await;

    let mut socket = connect(address, &slug_for(workspace.id)).await;

    assert_eq!(
        closed_with(&mut socket).await.map(|(code, _)| code),
        Some(UNAUTHENTICATED)
    );
}

// GIVEN a member's open socket
// WHEN a delta for model workspace_members marks that member removed
// THEN that socket closes with 4403 (revoked)
#[laravel::test(app = app_in_none_mode)]
async fn a_removed_member_socket_closes_with_4403(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let owner = owner_in_workspaces(&connection, &url, &[&workspace]).await;
    let owner_id = owner.id;
    let address = serving(app).await;
    let mut socket = connect(address, &slug_for(workspace.id)).await;
    hello(&mut socket).await;

    let workspace_id = workspace.id;
    connection
        .transaction(async |tx| {
            db::query!(
                tx,
                "UPDATE workspace_members SET removed_at = now() WHERE workspace_id = {workspace_id} AND user_id = {owner_id}"
            )
            .statement()
            .await?;

            record_change(tx, workspace_id, &[a_change("workspace_members", owner_id, Action::Update)]).await
        })
        .await
        .expect("a commit");

    assert_eq!(closed_with(&mut socket).await, Some((FORBIDDEN, "revoked".to_owned())));
}

// GIVEN a member's open socket
// WHEN a delta deletes their workspace
// THEN that socket closes with 4403 (revoked)
#[laravel::test(app = app_in_none_mode)]
async fn a_deleted_workspace_closes_its_sockets_with_4403(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let _owner = owner_in_workspaces(&connection, &url, &[&workspace]).await;
    let address = serving(app).await;
    let mut socket = connect(address, &slug_for(workspace.id)).await;
    hello(&mut socket).await;

    let change = a_change("workspaces", workspace.id, Action::Delete);
    record(&connection, workspace.id, vec![change]).await;

    assert_eq!(closed_with(&mut socket).await, Some((FORBIDDEN, "revoked".to_owned())));
}

// GIVEN workspaces W and V, and an invitation in each
// WHEN committed changes name a W member, a W invitation, and V's invitation under W
// THEN the deltas carry the member view and the invitation view, and null for V's invitation
#[laravel::test(app = app_in_none_mode)]
async fn member_and_invitation_deltas_carry_their_views(app: Application) {
    let (connection, url) = committing().await;
    let (workspace, other) = (
        a_committed_workspace(&connection, &url).await,
        a_committed_workspace(&connection, &url).await,
    );
    let owner = owner_in_workspaces(&connection, &url, &[&workspace, &other]).await;
    let (own_invitation, foreign_invitation) = (
        an_invitation(&connection, &url, &workspace, owner.id, "in@example.com").await,
        an_invitation(&connection, &url, &other, owner.id, "out@example.com").await,
    );
    let address = serving(app).await;
    let mut socket = connect(address, &slug_for(workspace.id)).await;
    hello(&mut socket).await;

    for (model, id) in [
        ("workspace_members", owner.id),
        ("workspace_invitations", own_invitation.id),
        ("workspace_invitations", foreign_invitation.id),
    ] {
        record(&connection, workspace.id, vec![a_change(model, id, Action::Update)]).await;
    }

    let member = next_json(&mut socket).await["changes"][0]["data"].clone();
    assert_eq!(member["user_id"], owner.id.to_string());
    assert_eq!(member["email"], "owner@localhost");
    assert_eq!(member["role"], "owner");
    assert_eq!(member["status"], "active");
    let invitation = next_json(&mut socket).await["changes"][0]["data"].clone();
    assert_eq!(invitation["invitation_id"], own_invitation.id.to_string());
    assert_eq!(invitation["email"], "in@example.com");
    assert!(invitation.get("token_hash").is_none());
    assert!(next_json(&mut socket).await["changes"][0]["data"].is_null());
}

// GIVEN workspaces W and V, and a project in each
// WHEN committed changes name W's project, and V's project under W
// THEN the first delta carries the project view and the second carries null
#[laravel::test(app = app_in_none_mode)]
async fn project_deltas_carry_their_view_and_never_a_foreign_one(app: Application) {
    let (connection, url) = committing().await;
    let (workspace, other) = (
        a_committed_workspace(&connection, &url).await,
        a_committed_workspace(&connection, &url).await,
    );
    let _owner = owner_in_workspaces(&connection, &url, &[&workspace, &other]).await;
    let (own_project, foreign_project) = (
        a_project(&connection, &url, &workspace, "PAY").await,
        a_project(&connection, &url, &other, "API").await,
    );
    let address = serving(app).await;
    let mut socket = connect(address, &slug_for(workspace.id)).await;
    hello(&mut socket).await;

    for id in [own_project.id, foreign_project.id] {
        record(
            &connection,
            workspace.id,
            vec![a_change("projects", id, Action::Update)],
        )
        .await;
    }

    let project = next_json(&mut socket).await["changes"][0]["data"].clone();
    assert_eq!(
        project,
        json!({
            "project_id": own_project.id.to_string(), "key": "PAY", "name": "Payments", "hue": "blue", "close_on_merge": true,
            "version_scheme": "none", "calver_format": "YYYYMMDD.PATCH",
            "require_passed_criteria": true,
            "wake_on_ci_errors": false,
            "wake_on_reviews": false,
            "assistant_provider_id": null,
            "assistant_model": null,
            "assistant_effort": null,
            "repositories": []
        })
    );
    assert!(next_json(&mut socket).await["changes"][0]["data"].is_null());
}

// GIVEN workspaces W and V, and a project with an epic in each
// WHEN committed changes name W's epic, and V's epic under W
// THEN the first delta carries the epic view with its state and the second carries null
#[laravel::test(app = app_in_none_mode)]
async fn epic_deltas_carry_their_view_and_never_a_foreign_one(app: Application) {
    let (connection, url) = committing().await;
    let (workspace, other) = (
        a_committed_workspace(&connection, &url).await,
        a_committed_workspace(&connection, &url).await,
    );
    let _owner = owner_in_workspaces(&connection, &url, &[&workspace, &other]).await;
    let (own_project, foreign_project) = (
        a_project(&connection, &url, &workspace, "PAY").await,
        a_project(&connection, &url, &other, "API").await,
    );
    let mut epic_ids = Vec::new();
    for (workspace_id, project_id) in [(workspace.id, own_project.id), (other.id, foreign_project.id)] {
        let epic_id = uuid();
        db::query!(
            &connection,
            "INSERT INTO epics (id, workspace_id, project_id, title, hue, created_at, updated_at) VALUES ({epic_id}, {workspace_id}, {project_id}, 'Offline sync', 'teal', now(), now())"
        )
        .statement()
        .await
        .expect("an inserted epic");
        epic_ids.push(epic_id);
    }
    let address = serving(app).await;
    let mut socket = connect(address, &slug_for(workspace.id)).await;
    hello(&mut socket).await;

    for id in epic_ids.iter().copied() {
        record(&connection, workspace.id, vec![a_change("epics", id, Action::Update)]).await;
    }

    let epic = next_json(&mut socket).await["changes"][0]["data"].clone();
    assert_eq!(epic["epic_id"], epic_ids[0].to_string());
    assert_eq!(epic["title"], "Offline sync");
    assert_eq!(epic["state"], "planned");
    assert!(next_json(&mut socket).await["changes"][0]["data"].is_null());
}

// GIVEN workspaces W and V, each with a project and an issue
// WHEN committed changes name W's issue, and V's issue under W
// AND the first issue carries a label
// THEN the first delta carries the issue view with its label_ids and the second carries null
#[laravel::test(app = app_in_none_mode)]
async fn issue_deltas_carry_their_view_and_never_a_foreign_one(app: Application) {
    let (connection, url) = committing().await;
    let (workspace, other) = (
        a_committed_workspace(&connection, &url).await,
        a_committed_workspace(&connection, &url).await,
    );
    let owner = owner_in_workspaces(&connection, &url, &[&workspace, &other]).await;
    let (own_project, foreign_project) = (
        a_project(&connection, &url, &workspace, "PAY").await,
        a_project(&connection, &url, &other, "API").await,
    );
    let own_issue = an_issue(&connection, &url, &workspace, &own_project, owner.id).await;
    let foreign_issue = an_issue(&connection, &url, &other, &foreign_project, owner.id).await;
    let (label_id, workspace_id, issue_id) = (uuid(), workspace.id, own_issue.id);
    let _label = CommittedRow::new(label_id, "labels", &url);
    connection
        .transaction(async |tx| {
            db::query!(
                tx,
                "INSERT INTO labels (id, workspace_id, name, hue, created_at, updated_at) VALUES ({label_id}, {workspace_id}, 'Bug', 'red', now(), now())"
            )
            .statement()
            .await?;
            db::query!(tx, "INSERT INTO issue_labels (issue_id, label_id) VALUES ({issue_id}, {label_id})")
                .statement()
                .await
        })
        .await
        .expect("a commit");
    let address = serving(app).await;
    let mut socket = connect(address, &slug_for(workspace.id)).await;
    hello(&mut socket).await;

    for (model, id) in [("issues", own_issue.id), ("issues", foreign_issue.id)] {
        record(&connection, workspace.id, vec![a_change(model, id, Action::Update)]).await;
    }

    let issue = next_json(&mut socket).await["changes"][0]["data"].clone();
    assert_eq!(issue["issue_id"], own_issue.id.to_string());
    assert_eq!(issue["title"], "Pay");
    assert_eq!(issue["label_ids"], json!([label_id.to_string()]));
    assert!(next_json(&mut socket).await["changes"][0]["data"].is_null());
}

// A GitHub installation state change reaches an open issue.
// GIVEN PAY-1 with a linked pull request from an active installation
// WHEN GitHub suspends the installation
// THEN one code host delta tells the issue to refetch the suspended pull request.
#[laravel::test(app = app_in_none_mode)]
async fn issue_pull_requests_read_and_follow_sync_and_installation_changes(_app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let owner = owner_in_workspaces(&connection, &url, &[&workspace]).await;
    let project = a_project(&connection, &url, &workspace, "PAY").await;
    let issue = an_issue(&connection, &url, &workspace, &project, owner.id).await;
    let (workspace_id, issue_id) = (workspace.id, issue.id);
    let (code_host_id, repository_id, pull_request_id) = (uuid(), uuid(), uuid());
    let installation_id = u64::from(code_host_id.as_fields().0);
    let installation = installation_id.to_string();
    db::query!(
        &connection,
        "WITH host AS (
             INSERT INTO code_hosts (id, workspace_id, kind, state, account_id, account_name, installation_id, created_at, updated_at)
             VALUES ({code_host_id}, {workspace_id}, 'github', 'active', {installation}, 'acme', {installation}, now(), now())
             RETURNING id
         ), repo AS (
             INSERT INTO repositories (id, workspace_id, code_host_id, host_repository_id, path, created_at, updated_at)
             SELECT {repository_id}, {workspace_id}, id, 1, 'acme/pay', now(), now() FROM host RETURNING id
         ), pr AS (
             INSERT INTO pull_requests (id, workspace_id, repository_id, number, title, state, checks, head_sha, created_at, updated_at)
             SELECT {pull_request_id}, {workspace_id}, id, 9, 'Fix PAY-1', 'open', 'running', repeat('a', 40), now(), now()
             FROM repo RETURNING id
         )
         INSERT INTO pull_request_issues (pull_request_id, issue_id) SELECT id, {issue_id} FROM pr"
    )
    .statement()
    .await
    .expect("a linked pull request");

    let server = app::configure()
        .for_testing(env!("CARGO_MANIFEST_DIR"))
        .with_envs([
            ("APP_ENV", "testing"),
            ("APP_URL", APP_URL),
            ("AUTH_MODE", "none"),
            ("SESSION_DRIVER", "memory"),
            ("GITHUB_APP_WEBHOOK_SECRET", GITHUB_WEBHOOK_KEY),
            ("DATABASE_URL", &url),
        ])
        .create();
    let address = serving(server).await;
    let slug = slug_for(workspace_id);
    let mut socket = connect(address, &slug).await;
    hello(&mut socket).await;

    let read_pull_requests = async || {
        client::get(format!(
            "http://{address}/api/workspaces/{slug}/issues/PAY-1/pull-requests"
        ))
        .header("host", "localhost:8040")
        .send()
        .await
        .expect("an HTTP response")
        .json::<Value>()
        .expect("a pull request view")
    };
    let mut expected = json!({
        "issue_id": issue_id,
        "pull_requests": [{
            "pull_request_id": pull_request_id, "state": "open", "checks": "running", "path": "acme/pay",
            "number": 9, "title": "Fix PAY-1", "link": "https://github.com/acme/pay/pull/9", "code_host_state": "active"
        }]
    });
    assert_eq!(read_pull_requests().await, expected);

    let body = json!({ "action": "suspend", "installation": { "id": installation_id } }).to_string();
    let mut mac = Hmac::<Sha256>::new_from_slice(GITHUB_WEBHOOK_KEY.as_bytes()).expect("test MAC");
    mac.update(body.as_bytes());
    let signature = format!("sha256={}", hex::encode(mac.finalize().into_bytes()));
    let response = client::post(format!("http://{address}/hooks/github"))
        .header("host", "localhost:8040")
        .header("x-github-event", "installation")
        .header("x-hub-signature-256", signature)
        .body(body, "application/json")
        .send()
        .await
        .expect("a webhook response");
    assert_eq!(response.status().as_u16(), 202);

    expected["pull_requests"][0]["code_host_state"] = json!("suspended");
    let frame = next_json(&mut socket).await;
    assert_eq!(frame["changes"].as_array().unwrap().len(), 1);
    let change = &frame["changes"][0];
    assert_eq!(change["model"], "code_hosts");
    assert_eq!(change["id"], json!(code_host_id));
    assert!(change["data"].is_null());
    assert_eq!(read_pull_requests().await, expected);
}

// The issue list gets one pull request per issue.
// GIVEN PAY-1 with open, merged and newer draft pull requests, PAY-2 with only a closed one, and PAY-3 with none
// WHEN the owner asks for the project's pull requests
// THEN PAY-1 has the failing open pull request and PAY-2 the closed one
// AND PAY-3 is absent
// AND an outsider gets 404
#[laravel::test]
async fn a_project_lists_one_pull_request_per_issue(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let project = http::a_project(&app, "acme", &owner, "PAY").await;
    let first = http::an_issue(&app, "acme", &project, &owner, "First").await;
    let second = http::an_issue(&app, "acme", &project, &owner, "Second").await;
    http::an_issue(&app, "acme", &project, &owner, "Third").await;
    let workspace_id = workspace.id;
    let (code_host_id, repository_id) = (uuid(), uuid());
    db::query!(
        "WITH host AS (
             INSERT INTO code_hosts (id, workspace_id, kind, state, account_id, account_name, installation_id, created_at, updated_at)
             VALUES ({code_host_id}, {workspace_id}, 'github', 'active', '1', 'acme', '1', now(), now())
             RETURNING id
         )
         INSERT INTO repositories (id, workspace_id, code_host_id, host_repository_id, path, created_at, updated_at)
         SELECT {repository_id}, {workspace_id}, id, 1, 'acme/pay', now(), now() FROM host"
    )
    .statement()
    .await
    .expect("a repository");
    for (issue, number, state, checks) in [
        (&first, 1, "open", "failing"),
        (&first, 2, "open", "passing"),
        (&first, 3, "merged", "passing"),
        (&second, 4, "closed", "failing"),
        (&first, 5, "draft", "failing"),
    ] {
        let pull_request_id = uuid();
        let issue_id: Uuid = issue["issue_id"]
            .as_str()
            .and_then(|id| id.parse().ok())
            .expect("an issue id");
        db::query!(
            "WITH pr AS (
                 INSERT INTO pull_requests (id, workspace_id, repository_id, number, title, state, checks, head_sha, created_at, updated_at)
                 VALUES ({pull_request_id}, {workspace_id}, {repository_id}, {number}, 'Fix', {state}, {checks}, repeat('a', 40), now(), now())
                 RETURNING id
             )
             INSERT INTO pull_request_issues (pull_request_id, issue_id) SELECT id, {issue_id} FROM pr"
        )
        .statement()
        .await
        .expect("a linked pull request");
    }
    let url = format!(
        "/api/workspaces/acme/projects/{}/pull-requests",
        project["project_id"].as_str().expect("a project id")
    );

    app.get(&url)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_exact_json(json!([
            {
                "issue_id": second["issue_id"], "state": "closed", "checks": "failing", "number": 4, "title": "Fix",
                "link": "https://github.com/acme/pay/pull/4", "code_host_state": "active"
            },
            {
                "issue_id": first["issue_id"], "state": "open", "checks": "failing", "number": 1, "title": "Fix",
                "link": "https://github.com/acme/pay/pull/1", "code_host_state": "active"
            }
        ]));
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "other").await;
    app.get(&url).acting_as(&outsider).await.assert_not_found();
}

// GIVEN an open socket on a workspace with an issue
// WHEN an activity row done by the owner on behalf of another user is committed with its change
// THEN the delta names model "activity" and carries the full row
#[laravel::test(app = app_in_none_mode)]
async fn activity_deltas_carry_the_full_row(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let owner = owner_in_workspaces(&connection, &url, &[&workspace]).await;
    let delegator = a_committed_user(&connection, &url, "delegator@example.com", None).await;
    let project = a_project(&connection, &url, &workspace, "PAY").await;
    let issue = an_issue(&connection, &url, &workspace, &project, owner.id).await;
    let address = serving(app).await;
    let mut socket = connect(address, &slug_for(workspace.id)).await;
    hello(&mut socket).await;
    let (activity_id, workspace_id, issue_id, actor_id, on_behalf_of) =
        (uuid(), workspace.id, issue.id, owner.id, delegator.id);
    let _activity = CommittedRow::new(activity_id, "activity", &url);

    connection
        .transaction(async |tx| {
            db::query!(
                tx,
                "INSERT INTO activity (id, workspace_id, issue_id, actor_id, on_behalf_of, kind, data, created_at) VALUES ({activity_id}, {workspace_id}, {issue_id}, {actor_id}, {on_behalf_of}, 'issue.changed', jsonb_build_object('field', 'priority', 'from', 0, 'to', 3), now())"
            )
            .statement()
            .await?;
            record_change(tx, workspace_id, &[a_change("activity", activity_id, Action::Insert)]).await
        })
        .await
        .expect("a commit");

    let frame = next_json(&mut socket).await;
    assert_eq!(frame["changes"][0]["model"], "activity");
    let row = &frame["changes"][0]["data"];
    assert_eq!(row["activity_id"], activity_id.to_string());
    assert_eq!(row["issue_id"], issue_id.to_string());
    assert_eq!(row["actor_id"], actor_id.to_string());
    assert_eq!(row["on_behalf_of"], on_behalf_of.to_string());
    assert_eq!(row["kind"], "issue.changed");
    assert_eq!(row["data"], json!({ "field": "priority", "from": 0, "to": 3 }));
}

// A live delta names the agent that wrote it, and no agent for what a person did.
// GIVEN an open socket on a workspace with an issue and an agent
// WHEN the agent's request sends the activity row of a person, such as what that person typed
// THEN the delta names no agent
// AND a delta of the agent's request with no activity row names the agent
// AND so does the delta of the agent's activity row written outside a request
#[laravel::test(app = app_in_none_mode)]
async fn a_delta_names_the_agent_that_wrote_it(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let owner = owner_in_workspaces(&connection, &url, &[&workspace]).await;
    let typist = a_committed_user(&connection, &url, "typist@example.com", None).await;
    let project = a_project(&connection, &url, &workspace, "PAY").await;
    let issue = an_issue(&connection, &url, &workspace, &project, owner.id).await;
    let address = serving(app).await;
    let mut socket = connect(address, &slug_for(workspace.id)).await;
    hello(&mut socket).await;
    let (activity_id, workspace_id, issue_id, agent_id, typist_id) =
        (uuid(), workspace.id, issue.id, owner.id, typist.id);
    let _activity = CommittedRow::new(activity_id, "activity", &url);
    db::query!(
        &connection,
        "WITH agent AS (UPDATE users SET kind = 'agent' WHERE id = {agent_id})
         INSERT INTO activity (id, workspace_id, issue_id, actor_id, kind, data, created_at)
         VALUES ({activity_id}, {workspace_id}, {issue_id}, {typist_id}, 'issue.changed', jsonb_build_object('field', 'priority', 'from', 0, 'to', 3), now())"
    )
    .statement()
    .await
    .expect("an agent and a person's activity");
    let activity_change = |action| vec![a_change("activity", activity_id, action)];

    written_by(
        agent_id,
        record(&connection, workspace_id, activity_change(Action::Insert)),
    )
    .await;
    assert!(next_json(&mut socket).await["agent"].is_null());

    let agent = json!({ "user_id": agent_id.to_string(), "name": "Member" });
    let issue_change = a_change("issues", issue_id, Action::Update);
    written_by(agent_id, record(&connection, workspace_id, vec![issue_change])).await;
    assert_eq!(next_json(&mut socket).await["agent"], agent);

    db::query!(
        &connection,
        "WITH outsider AS (UPDATE users SET kind = 'agent' WHERE id = {typist_id})
         UPDATE activity SET actor_id = {agent_id} WHERE id = {activity_id}"
    )
    .statement()
    .await
    .expect("the agent's activity and an agent of no workspace");
    record(&connection, workspace_id, activity_change(Action::Update)).await;
    assert_eq!(next_json(&mut socket).await["agent"], agent);

    let issue_change = a_change("issues", issue_id, Action::Update);
    written_by(typist_id, record(&connection, workspace_id, vec![issue_change])).await;
    assert!(next_json(&mut socket).await["agent"].is_null());
}

// GIVEN an open socket on a workspace with an issue and a committed comment holding a thumbs up
// WHEN the comment's change is committed
// THEN the delta names model "comments" and carries the full row with its reactions
#[laravel::test(app = app_in_none_mode)]
async fn comment_deltas_carry_the_full_row_with_reactions(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let owner = owner_in_workspaces(&connection, &url, &[&workspace]).await;
    let project = a_project(&connection, &url, &workspace, "PAY").await;
    let issue = an_issue(&connection, &url, &workspace, &project, owner.id).await;
    let address = serving(app).await;
    let mut socket = connect(address, &slug_for(workspace.id)).await;
    hello(&mut socket).await;
    let (comment_id, workspace_id, issue_id, author_id) = (uuid(), workspace.id, issue.id, owner.id);
    let _comment = CommittedRow::new(comment_id, "comments", &url);

    connection
        .transaction(async |tx| {
            db::query!(
                tx,
                "INSERT INTO comments (id, workspace_id, issue_id, author_id, body, created_at, updated_at) VALUES ({comment_id}, {workspace_id}, {issue_id}, {author_id}, 'Nice', now(), now())"
            )
            .statement()
            .await?;
            db::query!(
                tx,
                "INSERT INTO comment_reactions (comment_id, user_id, emoji, created_at) VALUES ({comment_id}, {author_id}, '👍', now())"
            )
            .statement()
            .await?;
            record_change(tx, workspace_id, &[a_change("comments", comment_id, Action::Insert)]).await
        })
        .await
        .expect("a commit");

    let frame = next_json(&mut socket).await;
    assert_eq!(frame["changes"][0]["model"], "comments");
    let row = &frame["changes"][0]["data"];
    assert_eq!(row["comment_id"], comment_id.to_string());
    assert_eq!(row["issue_id"], issue_id.to_string());
    assert_eq!(row["author_id"], author_id.to_string());
    assert_eq!(row["body"], "Nice");
    assert_eq!(row["reactions"], json!({ "👍": [author_id.to_string()] }));
}

// GIVEN an open socket on a workspace with a session and a prompt entry
// WHEN both are committed with their changes
// THEN the deltas carry the session summary and the entry view
#[laravel::test(app = app_in_none_mode)]
async fn session_deltas_carry_the_summary_and_the_entry(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let owner = owner_in_workspaces(&connection, &url, &[&workspace]).await;
    let address = serving(app).await;
    let mut socket = connect(address, &slug_for(workspace.id)).await;
    hello(&mut socket).await;
    let (session_id, entry_id, workspace_id, owner_id) = (uuid(), uuid(), workspace.id, owner.id);
    let _session = CommittedRow::new(session_id, "agent_sessions", &url);

    connection
        .transaction(async |tx| {
            db::query!(
                tx,
                "INSERT INTO agent_sessions (id, workspace_id, agent_id, started_by_id, title, status, last_activity_at, started_at) VALUES ({session_id}, {workspace_id}, {owner_id}, {owner_id}, 'Fix the login', 'idle', now(), now())"
            )
            .statement()
            .await?;
            db::query!(
                tx,
                "INSERT INTO session_entries (id, workspace_id, session_id, kind, author_id, body, created_at, updated_at) VALUES ({entry_id}, {workspace_id}, {session_id}, 'prompt', {owner_id}, '{{\"text\": \"Hello\"}}'::jsonb, now(), now())"
            )
            .statement()
            .await?;
            record_change(
                tx,
                workspace_id,
                &[
                    a_change("agent_sessions", session_id, Action::Insert),
                    a_change("session_entries", entry_id, Action::Insert),
                ],
            )
            .await
        })
        .await
        .expect("a commit");

    let frame = next_json(&mut socket).await;
    let changes = frame["changes"].as_array().expect("changes");
    assert_eq!(changes[0]["model"], "agent_sessions");
    assert_eq!(changes[0]["data"]["session_id"], session_id.to_string());
    assert_eq!(changes[0]["data"]["title"], "Fix the login");
    assert_eq!(changes[1]["model"], "session_entries");
    assert_eq!(changes[1]["data"]["entry_id"], entry_id.to_string());
    assert_eq!(changes[1]["data"]["kind"], "prompt");
    assert_eq!(changes[1]["data"]["text"], "Hello");
}

// GIVEN a request whose Origin does not match APP_URL
// THEN the upgrade is refused with 403
#[laravel::test(app = app_in_none_mode)]
async fn a_foreign_origin_is_refused_with_403(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let _owner = owner_in_workspaces(&connection, &url, &[&workspace]).await;
    let address = serving(app).await;

    let refused = connect_with_origin(address, &slug_for(workspace.id), "http://evil.example").await;

    let Err(tokio_tungstenite::tungstenite::Error::Http(response)) = refused else {
        panic!("the upgrade should be refused");
    };
    assert_eq!(response.status(), 403);
}

// GIVEN a user with 20 open sockets on this node
// WHEN the 21st opens
// THEN it closes with 4429
#[laravel::test(app = app_in_none_mode)]
async fn the_21st_socket_of_a_user_is_closed_with_4429(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let _owner = owner_in_workspaces(&connection, &url, &[&workspace]).await;
    let address = serving(app).await;
    let mut open = Vec::new();
    for _ in 0..SOCKETS_PER_USER {
        let mut socket = connect(address, &slug_for(workspace.id)).await;
        hello(&mut socket).await;
        open.push(socket);
    }

    let mut extra = connect(address, &slug_for(workspace.id)).await;

    assert_eq!(closed_with(&mut extra).await.map(|(code, _)| code), Some(REFUSED));
}

async fn clerk_member(connection: &Connection, url: &str, workspace: &CommittedRow) -> CommittedRow {
    let user = a_committed_user(connection, url, "ada@example.com", Some(SUBJECT)).await;
    make_member(connection, workspace, user.id).await;

    user
}

fn fake_clerk() -> client::HttpFake {
    let jwks: Value = serde_json::from_str(TEST_JWKS).expect("a JWKS");

    client::fake().with("api.clerk.com/v1/jwks", jwks)
}

// GIVEN Clerk mode
// WHEN the client sends auth{token} with a valid Clerk token as its first frame within 5 s
// THEN it gets hello; with no or an invalid token it closes 4401
#[laravel::test(app = app_in_clerk_mode)]
async fn a_clerk_socket_authenticates_with_its_first_frame(app: Application) {
    let _http = fake_clerk();
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let _user = clerk_member(&connection, &url, &workspace).await;
    let address = serving(app).await;

    let mut valid = connect(address, &slug_for(workspace.id)).await;
    send_frame(
        &mut valid,
        FIN_TEXT_FRAME,
        auth_frame(&token_for(SUBJECT, APP_URL)).as_bytes(),
    )
    .await;
    assert_eq!(hello(&mut valid).await["type"], "hello");

    let mut invalid = connect(address, &slug_for(workspace.id)).await;
    send_frame(&mut invalid, FIN_TEXT_FRAME, auth_frame("not-a-token").as_bytes()).await;
    assert_eq!(
        closed_with(&mut invalid).await.map(|(code, _)| code),
        Some(UNAUTHENTICATED)
    );

    let mut wrong_audience = connect(address, &slug_for(workspace.id)).await;
    send_frame(
        &mut wrong_audience,
        FIN_TEXT_FRAME,
        auth_frame(&token_for(SUBJECT, "http://evil.example")).as_bytes(),
    )
    .await;
    assert_eq!(
        closed_with(&mut wrong_audience).await.map(|(code, _)| code),
        Some(UNAUTHENTICATED)
    );
}

// GIVEN an open socket on a workspace
// WHEN a commit records projects D for a project
// THEN the socket receives a projects delta with action D and no data
#[laravel::test(app = app_in_none_mode)]
async fn a_project_delete_reaches_other_sockets(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let _owner = owner_in_workspaces(&connection, &url, &[&workspace]).await;
    let address = serving(app).await;
    let mut socket = connect(address, &slug_for(workspace.id)).await;
    hello(&mut socket).await;
    let project_id = uuid();

    record(
        &connection,
        workspace.id,
        vec![a_change("projects", project_id, Action::Delete)],
    )
    .await;

    let frame = next_json(&mut socket).await;
    assert_eq!(frame["changes"][0]["model"], "projects");
    assert_eq!(frame["changes"][0]["id"], project_id.to_string());
    assert_eq!(frame["changes"][0]["action"], "D");
    assert!(frame["changes"][0]["data"].is_null());
}

// AC-14
// GIVEN a dr_ key of a member of W
// WHEN it opens W's socket
// THEN the socket closes 4401 and receives no hello
#[laravel::test(app = app_in_none_mode)]
async fn a_connection_token_cannot_open_the_live_socket(app: Application) {
    let (connection, url) = committing().await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let owner = owner_in_workspaces(&connection, &url, &[&workspace]).await;
    let (connection_id, secret) = (uuid(), "s".repeat(43));
    let (workspace_id, user_id, secret_hash) = (workspace.id, owner.id, hash_secret(&secret));
    db::query!(
        &connection,
        "INSERT INTO connections (id, workspace_id, user_id, name, scope, secret_hash, created_at) VALUES ({connection_id}, {workspace_id}, {user_id}, 'CI', 'write', {secret_hash}, now())"
    )
    .statement()
    .await
    .expect("an inserted connection");
    let token = format_token(TokenKind::Key, connection_id, &secret);
    let address = serving(app).await;

    let path = format!("/api/workspaces/{}/ws", slug_for(workspace.id));
    let mut socket = upgrade(address, &path, ("authorization", &format!("Bearer {token}")))
        .await
        .expect("an upgraded socket");

    assert_eq!(
        closed_with(&mut socket).await.map(|(code, _)| code),
        Some(UNAUTHENTICATED)
    );
}
