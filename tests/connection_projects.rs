#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared MCP helpers are used by other test files")]
#[path = "common/mcp.rs"]
mod mcp;

use app::actions::oauth::app_url;
use app::models::{Connection, OauthCode, User, Workspace};
use http::a_project;
use laravel::model::update;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use mcp::tool;
use roster::{a_user, a_workspace, join};
use serde_json::Value;

const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const REDIRECT_URI: &str = "http://127.0.0.1:8080/callback";
const CONNECTIONS_URL: &str = "/api/workspaces/acme/connections";
const MAX_PROJECT_IDS: usize = 100;

struct Acme {
    owner: User,
    workspace: Workspace,
    pay: String,
    web: String,
}

fn id_of(project: &Value) -> String {
    project["project_id"].as_str().expect("a project id").to_owned()
}

fn text(value: &Value, field: &str) -> String {
    value[field].as_str().expect("a string field").to_owned()
}

fn with(mut body: Value, extra: Value) -> Value {
    body.as_object_mut()
        .expect("an object")
        .extend(extra.as_object().expect("an object").clone());

    body
}

async fn acme_with_projects(app: &Application) -> Acme {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let pay = id_of(&a_project(app, "acme", &owner, "PAY").await);
    let web = id_of(&a_project(app, "acme", &owner, "WEB").await);

    Acme {
        owner,
        workspace,
        pay,
        web,
    }
}

async fn a_client(app: &Application) -> String {
    text(
        &app.post("/oauth/register")
            .json(json!({ "client_name": "Claude Code", "redirect_uris": [REDIRECT_URI] }))
            .await
            .assert_created()
            .json(),
        "client_id",
    )
}

async fn consent(app: &Application, user: &User, client_id: &str, extra: Value) -> TestResponse {
    let body = json!({
        "request": {
            "client_id": client_id,
            "redirect_uri": REDIRECT_URI,
            "response_type": "code",
            "code_challenge": CHALLENGE,
            "code_challenge_method": "S256",
            "resource": format!("{}/mcp", app_url()),
        },
        "workspace": "acme",
        "scope": "write",
        "allow": true,
    });

    app.post("/api/oauth/consent")
        .json(with(body, extra))
        .acting_as(user)
        .await
}

async fn tokens_from_consent(app: &Application, user: &User, client_id: &str, extra: Value) -> Value {
    let redirect = text(
        &consent(app, user, client_id, extra).await.assert_ok().json(),
        "redirect_url",
    );
    let code = redirect
        .split("code=")
        .nth(1)
        .and_then(|rest| rest.split('&').next())
        .expect("a code");

    app.post("/oauth/token")
        .form([
            ("grant_type", "authorization_code"),
            ("client_id", client_id),
            ("code", code),
            ("code_verifier", VERIFIER),
            ("redirect_uri", REDIRECT_URI),
        ])
        .await
        .assert_ok()
        .json()
}

async fn started_device(app: &Application) -> Value {
    app.post("/oauth/device_authorization")
        .form([("client_id", "denrei-cli"), ("resource", &format!("{}/mcp", app_url()))])
        .await
        .assert_ok()
        .json()
}

async fn decide_device(app: &Application, user: &User, device: &Value, extra: Value) -> TestResponse {
    let body = json!({
        "user_code": text(device, "user_code"),
        "workspace": "acme",
        "scope": "write",
        "allow": true,
    });

    app.post("/api/oauth/device")
        .json(with(body, extra))
        .acting_as(user)
        .await
}

async fn listed_keys(app: &Application, token: &str) -> Vec<String> {
    let result = tool(app, token, "project_list", json!({})).await;
    let mut keys: Vec<String> = result["structuredContent"]["projects"]
        .as_array()
        .expect("projects")
        .iter()
        .map(|project| text(project, "key"))
        .collect();
    keys.sort();

    keys
}

async fn a_key(app: &Application, user: &User, extra: Value) -> Value {
    app.post(CONNECTIONS_URL)
        .json(with(json!({ "name": "CI", "scope": "write" }), extra))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn edit(app: &Application, user: &User, connection_id: &str, body: Value) -> TestResponse {
    app.patch(format!("{CONNECTIONS_URL}/{connection_id}"))
        .json(body)
        .acting_as(user)
        .await
}

async fn forget_last_poll() {
    let codes = OauthCode::query();
    update!(codes {
        last_polled_at: laravel::now().minus(1.minutes()).timestamp()
    })
    .await
    .expect("an old poll");
}

fn stored_ids(connection: &Connection) -> Vec<String> {
    connection
        .project_ids
        .as_ref()
        .map(|ids| ids.0.iter().map(ToString::to_string).collect())
        .unwrap_or_default()
}

// AC-1
// GIVEN projects PAY and WEB
// WHEN I allow consent with Chosen = PAY
// THEN the Connection has project_ids [PAY]
// AND project_list over its token returns PAY only
#[laravel::test]
async fn consent_with_chosen_projects_limits_the_connection(app: Application) {
    let Acme { owner, pay, .. } = acme_with_projects(&app).await;
    let client_id = a_client(&app).await;

    let pair = tokens_from_consent(&app, &owner, &client_id, json!({ "project_ids": [pay] })).await;

    let connection = Connection::first_where(Connection::client_id.eq(client_id))
        .await
        .expect("a query")
        .expect("a connection");
    assert_eq!(stored_ids(&connection), [pay]);
    assert_eq!(listed_keys(&app, &text(&pair, "access_token")).await, ["PAY"]);
}

// AC-2
// GIVEN consent with project_ids absent
// WHEN a project NEW is created later
// THEN project_list shows NEW
#[laravel::test]
async fn an_unlimited_connection_sees_projects_created_later(app: Application) {
    let Acme { owner, .. } = acme_with_projects(&app).await;
    let client_id = a_client(&app).await;
    let pair = tokens_from_consent(&app, &owner, &client_id, json!({})).await;
    let token = text(&pair, "access_token");

    a_project(&app, "acme", &owner, "NEW").await;

    assert_eq!(listed_keys(&app, &token).await, ["NEW", "PAY", "WEB"]);
}

// AC-3
// GIVEN a pending device code
// WHEN I allow with Chosen = PAY
// THEN the polled token is limited to PAY
#[laravel::test]
async fn device_approval_with_chosen_projects_limits_the_connection(app: Application) {
    let Acme { owner, pay, .. } = acme_with_projects(&app).await;
    let device = started_device(&app).await;

    decide_device(&app, &owner, &device, json!({ "project_ids": [pay] }))
        .await
        .assert_status(204);
    forget_last_poll().await;
    let pair = app
        .post("/oauth/token")
        .form([
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ("client_id", "denrei-cli"),
            ("device_code", &text(&device, "device_code")),
        ])
        .await
        .assert_ok()
        .json();

    assert_eq!(listed_keys(&app, &text(&pair, "access_token")).await, ["PAY"]);
}

// AC-4
// GIVEN New API key with Chosen = PAY
// THEN the key lists PAY only
// AND GET …/connections shows project_ids [PAY]
#[laravel::test]
async fn a_key_with_chosen_projects_lists_only_them(app: Application) {
    let Acme { owner, pay, .. } = acme_with_projects(&app).await;

    let created = a_key(&app, &owner, json!({ "project_ids": [pay] })).await;

    assert_eq!(listed_keys(&app, &text(&created, "token")).await, ["PAY"]);
    let listed: Value = app.get(CONNECTIONS_URL).acting_as(&owner).await.assert_ok().json();
    assert_eq!(listed[0]["project_ids"], json!([pay]));
}

// AC-5
// GIVEN a connection limited to PAY
// WHEN I PATCH project_ids [PAY, WEB]
// THEN the next tool call sees WEB
// AND WHEN I PATCH null THEN it sees all projects
// AND another person's or a revoked connection answers 404
#[laravel::test]
async fn editing_projects_applies_to_the_next_request(app: Application) {
    let Acme {
        owner,
        workspace,
        pay,
        web,
    } = acme_with_projects(&app).await;
    let created = a_key(&app, &owner, json!({ "project_ids": [pay] })).await;
    let token = text(&created, "token");
    let connection_id = text(&created["connection"], "connection_id");
    assert_eq!(listed_keys(&app, &token).await, ["PAY"]);

    edit(&app, &owner, &connection_id, json!({ "project_ids": [pay, web] }))
        .await
        .assert_ok();
    assert_eq!(listed_keys(&app, &token).await, ["PAY", "WEB"]);

    let edited: Value = edit(&app, &owner, &connection_id, json!({ "project_ids": null }))
        .await
        .assert_ok()
        .json();
    assert_eq!(edited["project_ids"], Value::Null);
    a_project(&app, "acme", &owner, "NEW").await;
    assert_eq!(listed_keys(&app, &token).await, ["NEW", "PAY", "WEB"]);

    let other = a_user("other@example.com").await;
    join(&workspace, &other, "member").await;
    edit(&app, &other, &connection_id, json!({ "project_ids": null }))
        .await
        .assert_not_found();
    app.delete(format!("{CONNECTIONS_URL}/{connection_id}"))
        .acting_as(&owner)
        .await
        .assert_status(204);
    edit(&app, &owner, &connection_id, json!({ "project_ids": null }))
        .await
        .assert_not_found();
}

// AC-6
// GIVEN project_ids [], 101 ids, an unknown id or a project of another workspace
// WHEN I create a key, consent, approve a device or edit
// THEN 422 with field project_ids and nothing changes
// AND PATCH {} answers 422
#[laravel::test]
async fn project_ids_must_be_projects_of_the_workspace(app: Application) {
    let Acme { owner, pay, .. } = acme_with_projects(&app).await;
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;
    let foreign = id_of(&a_project(&app, "other", &stranger, "FOR").await);
    let too_many: Vec<String> = (0..=MAX_PROJECT_IDS)
        .map(|_| laravel::str::uuid().to_string())
        .collect();
    let unknown = laravel::str::uuid().to_string();
    let created = a_key(&app, &owner, json!({ "project_ids": [pay] })).await;
    let connection_id = text(&created["connection"], "connection_id");
    let client_id = a_client(&app).await;
    let device = started_device(&app).await;

    for bad in [
        json!([]),
        json!(too_many),
        json!([unknown]),
        json!([foreign]),
        json!([pay, foreign]),
    ] {
        let refused: Value = app
            .post(CONNECTIONS_URL)
            .json(json!({ "name": "CI", "scope": "write", "project_ids": bad }))
            .acting_as(&owner)
            .await
            .assert_status(422)
            .json();
        assert!(refused["errors"]["project_ids"].is_array(), "{refused}");
        consent(&app, &owner, &client_id, json!({ "project_ids": bad }))
            .await
            .assert_status(422);
        decide_device(&app, &owner, &device, json!({ "project_ids": bad }))
            .await
            .assert_status(422);
        edit(&app, &owner, &connection_id, json!({ "project_ids": bad }))
            .await
            .assert_status(422);
    }
    edit(&app, &owner, &connection_id, json!({})).await.assert_status(422);

    let connections = Connection::query().get().await.expect("connections");
    assert_eq!(connections.len(), 1);
    assert_eq!(stored_ids(&connections[0]), [pay]);
    let pending = OauthCode::first_where(OauthCode::kind.eq("device"))
        .await
        .expect("a query")
        .expect("a device row");
    assert_eq!(pending.status, "pending");
}

// AC-7
// GIVEN a limited key
// WHEN it PATCHes or POSTs …/connections
// THEN 401
#[laravel::test]
async fn a_token_cannot_edit_connection_projects(app: Application) {
    let Acme { owner, pay, web, .. } = acme_with_projects(&app).await;
    let created = a_key(&app, &owner, json!({ "project_ids": [pay] })).await;
    let token = text(&created, "token");
    let connection_id = text(&created["connection"], "connection_id");

    app.patch(format!("{CONNECTIONS_URL}/{connection_id}"))
        .token(&token)
        .json(json!({ "project_ids": [pay, web] }))
        .await
        .assert_unauthorized();
    app.post(CONNECTIONS_URL)
        .token(&token)
        .json(json!({ "name": "Wider", "scope": "write" }))
        .await
        .assert_unauthorized();

    assert_eq!(listed_keys(&app, &token).await, ["PAY"]);
}

// AC-15
// GIVEN a PAY-only token
// WHEN PAY is deleted
// THEN project_list is empty
#[laravel::test]
async fn deleting_every_allowed_project_leaves_the_connection_empty(app: Application) {
    let Acme { owner, pay, .. } = acme_with_projects(&app).await;
    let created = a_key(&app, &owner, json!({ "project_ids": [pay] })).await;
    let token = text(&created, "token");

    app.delete(format!("/api/workspaces/acme/projects/{pay}"))
        .acting_as(&owner)
        .await
        .assert_status(204);

    assert!(listed_keys(&app, &token).await.is_empty());
}

// AC-18
// GIVEN an OAuth connection limited to PAY
// WHEN its client refreshes the token
// THEN the new access token is still limited to PAY
#[laravel::test]
async fn refreshing_a_token_keeps_its_projects(app: Application) {
    let Acme { owner, pay, .. } = acme_with_projects(&app).await;
    let client_id = a_client(&app).await;
    let pair = tokens_from_consent(&app, &owner, &client_id, json!({ "project_ids": [pay] })).await;

    let refreshed = app
        .post("/oauth/token")
        .form([
            ("grant_type", "refresh_token"),
            ("client_id", client_id.as_str()),
            ("refresh_token", &text(&pair, "refresh_token")),
        ])
        .await
        .assert_ok()
        .json();

    assert_eq!(listed_keys(&app, &text(&refreshed, "access_token")).await, ["PAY"]);
}
