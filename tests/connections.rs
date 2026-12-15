#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::connections::hash_secret;
use app::actions::oauth::RUNNER_CLIENT_ID;
use app::models::{Connection, OauthClient, User, UserKind, WorkspaceMember};
use http::{an_api_key, app_in_password_mode};
use laravel::db::Json;
use laravel::http::Method;
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join};
use serde_json::Value;

const PROJECTS_URL: &str = "/api/workspaces/acme/projects";
const CONNECTIONS_URL: &str = "/api/workspaces/acme/connections";

async fn a_key(app: &Application, user: &User, body: Value) -> (String, String) {
    let created = app
        .post(CONNECTIONS_URL)
        .json(body)
        .acting_as(user)
        .await
        .assert_created()
        .json();

    (
        created["token"].as_str().expect("a token").to_owned(),
        created["connection"]["connection_id"]
            .as_str()
            .expect("an id")
            .to_owned(),
    )
}

async fn remove_member(user: &User) {
    let membership = WorkspaceMember::query().filter(WorkspaceMember::user_id.eq(user.id));
    update!(membership {
        removed_at: laravel::now()
    })
    .await
    .expect("a removed member");
}

// AC-6
// GIVEN a member
// WHEN they create a write key
// THEN the token shows once as dr_key_<id>_<secret>, only its sha256 is stored, and the list never shows the secret
// AND it works on /api for reads and writes without a CSRF token
#[laravel::test]
async fn a_write_key_is_shown_once_and_works_on_the_api(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;

    let (token, connection_id) = a_key(&app, &owner, json!({ "name": "CI", "scope": "write" })).await;

    let secret = token
        .strip_prefix(&format!("dr_key_{connection_id}_"))
        .expect("the token shape");
    let stored = Connection::first_where(Connection::secret_hash.eq(hash_secret(secret)))
        .await
        .expect("a query");
    assert!(stored.is_some());
    let listed = app.get(CONNECTIONS_URL).acting_as(&owner).await.assert_ok().text();
    assert!(listed.contains(&connection_id) && !listed.contains(secret));
    app.get(PROJECTS_URL).token(&token).await.assert_ok();
    app.post(PROJECTS_URL)
        .header("sec-fetch-site", "cross-site")
        .token(&token)
        .json(json!({ "name": "Payments", "key": "PAY", "hue": "blue" }))
        .await
        .assert_created();
}

// AC-6
// GIVEN a read key
// WHEN it reads and then writes
// THEN the read is 200 and the write is 403
#[laravel::test]
async fn a_read_key_cannot_write(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "read").await;

    app.get(PROJECTS_URL).token(&token).await.assert_ok();
    app.post(PROJECTS_URL)
        .token(&token)
        .json(json!({ "name": "Payments", "key": "PAY", "hue": "blue" }))
        .await
        .assert_forbidden();
}

// AC-6, AC-10
// GIVEN keys that are revoked, expired, forged or whose approving member was removed
// WHEN each is used
// THEN every reply is 401 with a WWW-Authenticate challenge
#[laravel::test]
async fn a_dead_or_forged_token_gets_401(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let member = a_user("member@example.com").await;
    join(&workspace, &member, "member").await;
    let (revoked, revoked_id) = a_key(&app, &owner, json!({ "name": "a", "scope": "read" })).await;
    let (expired, expired_id) = a_key(
        &app,
        &owner,
        json!({ "name": "b", "scope": "read", "expires_in_days": 30 }),
    )
    .await;
    let (forged, _) = a_key(&app, &owner, json!({ "name": "c", "scope": "read" })).await;
    let (orphaned, _) = a_key(&app, &member, json!({ "name": "d", "scope": "read" })).await;
    app.delete(format!("{CONNECTIONS_URL}/{revoked_id}"))
        .acting_as(&owner)
        .await
        .assert_status(204);
    let connection =
        Connection::query().filter(Connection::id.eq(expired_id.parse::<laravel::str::Uuid>().expect("a uuid")));
    update!(connection {
        expires_at: laravel::now().minus(1.hours()).timestamp()
    })
    .await
    .expect("an expired key");
    remove_member(&member).await;
    let swapped = if forged.ends_with('x') { 'y' } else { 'x' };
    let forged = format!("{}{swapped}", &forged[..forged.len() - 1]);

    for token in [revoked, expired, forged, orphaned, "dr_key_nonsense".to_owned()] {
        app.get(PROJECTS_URL)
            .token(&token)
            .await
            .assert_unauthorized()
            .assert_header_present("www-authenticate");
    }
}

// AC-11
// GIVEN a key of "acme" whose member also belongs to "beta"
// WHEN it calls a "beta" route, a non-workspace route or one of its own
// THEN beta and workspace creation are 404 and acme is 200
#[laravel::test]
async fn a_key_stays_in_its_own_workspace(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_workspace(&owner, "beta").await;
    let token = an_api_key(&app, &owner, "write").await;

    app.get(PROJECTS_URL).token(&token).await.assert_ok();
    app.get("/api/workspaces/beta/projects")
        .token(&token)
        .await
        .assert_not_found();
    app.post("/api/workspaces")
        .token(&token)
        .json(json!({ "name": "Gamma", "slug": "gamma" }))
        .await
        .assert_not_found();
}

// AC-17
// GIVEN a member's personal key
// WHEN another member and an admin list and revoke
// THEN neither sees it nor can revoke it, and its owner can
#[laravel::test]
async fn people_see_only_their_own_connections(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let (member, other) = (a_user("member@example.com").await, a_user("other@example.com").await);
    join(&workspace, &member, "member").await;
    join(&workspace, &other, "member").await;
    let (_, key_id) = a_key(&app, &member, json!({ "name": "mine", "scope": "read" })).await;

    for stranger in [&other, &owner] {
        app.get(CONNECTIONS_URL)
            .acting_as(stranger)
            .await
            .assert_ok()
            .assert_json_count_at("", 0);
        app.delete(format!("{CONNECTIONS_URL}/{key_id}"))
            .acting_as(stranger)
            .await
            .assert_not_found();
    }
    app.delete(format!("{CONNECTIONS_URL}/{key_id}"))
        .acting_as(&member)
        .await
        .assert_status(204);
}

// GIVEN an OAuth connection and a personal key
// WHEN the owner lists connections
// THEN the connection carries its client's name and the key carries none
#[laravel::test]
async fn an_oauth_connection_lists_its_client_name(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    create!(OauthClient {
        id: "client-1",
        name: "LT client",
        redirect_uris: Json(vec!["http://localhost/cb".to_owned()])
    })
    .await
    .expect("a client");
    create!(Connection {
        workspace_id: workspace.id,
        user_id: owner.id,
        client_id: "client-1",
        scope: "read",
        secret_hash: hash_secret("secret")
    })
    .await
    .expect("a connection");
    a_key(&app, &owner, json!({ "name": "mine", "scope": "read" })).await;

    let listed = app.get(CONNECTIONS_URL).acting_as(&owner).await.assert_ok().json();
    let names: Vec<_> = listed
        .as_array()
        .expect("a list")
        .iter()
        .map(|connection| connection["client_name"].as_str())
        .collect();

    assert!(names.contains(&Some("LT client")) && names.contains(&None));
}

// AC-33
// GIVEN the owner granted a denrei-runner connection that acts as Builder
// WHEN the owner lists connections, edits its projects and then revokes it
// THEN the row carries client_name "Denrei Runner" and agent_name "Builder", the edit is 404, and the revoke is 204 with revoked_at set
#[laravel::test]
async fn the_granter_sees_and_revokes_a_runner_connection(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let agent = create!(User {
        name: "Builder",
        email: "builder@agents.invalid",
        kind: UserKind::Agent
    })
    .await
    .expect("an agent");
    join(&workspace, &agent, "member").await;
    let connection = create!(Connection {
        workspace_id: workspace.id,
        user_id: agent.id,
        client_id: RUNNER_CLIENT_ID,
        scope: "write",
        granted_by: owner.id,
        secret_hash: hash_secret("secret")
    })
    .await
    .expect("a connection");
    let target = format!("{CONNECTIONS_URL}/{}", connection.id);

    let listed = app.get(CONNECTIONS_URL).acting_as(&owner).await.assert_ok().json();
    app.patch(&target)
        .json(json!({ "project_ids": null }))
        .acting_as(&owner)
        .await
        .assert_not_found();
    app.delete(&target).acting_as(&owner).await.assert_status(204);

    assert_eq!(listed[0]["client_name"], "Denrei Runner");
    assert_eq!(listed[0]["agent_name"], "Builder");
    let revoked = Connection::find_or_fail(connection.id).await.expect("a connection");
    assert!(revoked.revoked_at.is_some());
}

// GIVEN a token and a session cookie on a cross-site write
// WHEN the request arrives
// THEN the CSRF check still runs and the reply is 403
#[laravel::test(app = app_in_password_mode)]
async fn a_bearer_request_with_a_session_cookie_keeps_the_csrf_check(app: Application) {
    let owner = create!(User {
        name: "Ada",
        email: "owner@example.com",
        password: "correct-horse-battery"
    })
    .await
    .expect("a user");
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let login = app
        .post("/api/login")
        .json(json!({ "email": "owner@example.com", "password": "correct-horse-battery" }))
        .await;
    login.assert_ok();
    let session = login;

    app.post(PROJECTS_URL)
        .with_cookies_from(&session)
        .header("sec-fetch-site", "cross-site")
        .token(&token)
        .json(json!({ "name": "Payments", "key": "PAY", "hue": "blue" }))
        .await
        .assert_status(403)
        .assert_header("x-csrf-error", "token-mismatch");
}

// GIVEN a cross-origin preflight
// WHEN it targets /mcp and /api
// THEN /mcp allows the origin with the Authorization header and /api does not
#[laravel::test]
async fn cors_covers_the_stateless_paths_only(app: Application) {
    let preflight = |path: &str| {
        app.request(Method::OPTIONS, path)
            .header("origin", "https://client.example")
            .header("access-control-request-method", "POST")
            .header("access-control-request-headers", "authorization")
    };

    preflight("/mcp")
        .await
        .assert_header_present("access-control-allow-origin");
    preflight("/api/me")
        .await
        .assert_header_missing("access-control-allow-origin");
}

// GIVEN a write key
// WHEN it tries to create another key
// THEN the reply is 401 and no connection row is added
#[laravel::test]
async fn a_key_cannot_mint_keys(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;

    app.post(CONNECTIONS_URL)
        .token(&token)
        .json(json!({ "name": "evil", "scope": "write" }))
        .await
        .assert_unauthorized();

    app.assert_database_count("connections", 1).await;
}
