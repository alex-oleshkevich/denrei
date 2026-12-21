#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use app::actions::oauth::{DEVICE_GRANT_TYPE, RUNNER_CLIENT_ID, app_url};
use app::models::{Connection, OauthCode, Runner, User, UserKind, Workspace, WorkspaceMember};
use laravel::model::{create, update};
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use roster::{a_workspace, join};
use serde_json::Value;

const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const RUNNER_REDIRECT_URI: &str = "http://127.0.0.1:53117/callback";
const CHOOSE_AN_AGENT: &str = "Choose an agent.";

struct Acme {
    owner: User,
    workspace: Workspace,
    builder: User,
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

async fn a_person(name: &str, email: &str) -> User {
    create!(User { name, email }).await.expect("a person")
}

async fn an_agent(workspace: &Workspace, name: &str) -> User {
    let agent = create!(User {
        name,
        email: format!("{}@agents.invalid", name.to_lowercase()),
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    join(workspace, &agent, "member").await;

    agent
}

async fn acme() -> Acme {
    let owner = a_person("Alex", "alex@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let builder = an_agent(&workspace, "Builder").await;

    Acme {
        owner,
        workspace,
        builder,
    }
}

async fn a_runner_connection(workspace: &Workspace, agent: &User, granter: &User) -> Connection {
    create!(Connection {
        workspace_id: workspace.id,
        user_id: agent.id,
        client_id: RUNNER_CLIENT_ID,
        scope: "write",
        secret_hash: vec![1],
        expires_at: laravel::now().plus(30.days()).timestamp(),
        granted_by: granter.id,
    })
    .await
    .expect("a runner connection")
}

async fn a_runner_row(workspace: &Workspace, agent: &User, name: &str) {
    create!(Runner {
        workspace_id: workspace.id,
        user_id: agent.id,
        name,
        status: "disconnected",
        status_changed_at: laravel::now(),
    })
    .await
    .expect("a runner");
}

async fn consent(app: &Application, user: &User, client_id: &str, extra: Value) -> TestResponse {
    let body = json!({
        "request": {
            "client_id": client_id,
            "redirect_uri": RUNNER_REDIRECT_URI,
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

async fn approved_code(app: &Application, user: &User, agent: &User) -> String {
    let redirect = text(
        &consent(app, user, RUNNER_CLIENT_ID, json!({ "agent_id": agent.id }))
            .await
            .assert_ok()
            .json(),
        "redirect_url",
    );

    redirect
        .split("code=")
        .nth(1)
        .and_then(|rest| rest.split('&').next())
        .expect("a code")
        .to_owned()
}

async fn exchange(app: &Application, code: &str) -> TestResponse {
    app.post("/oauth/token")
        .form([
            ("grant_type", "authorization_code"),
            ("client_id", RUNNER_CLIENT_ID),
            ("code", code),
            ("code_verifier", VERIFIER),
            ("redirect_uri", RUNNER_REDIRECT_URI),
        ])
        .await
}

async fn started_device(app: &Application) -> Value {
    app.post("/oauth/device_authorization")
        .form([("client_id", RUNNER_CLIENT_ID)])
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

async fn device_tokens(app: &Application, user: &User, agent: &User) -> Value {
    let device = started_device(app).await;
    decide_device(app, user, &device, json!({ "agent_id": agent.id }))
        .await
        .assert_status(204);

    app.post("/oauth/token")
        .form([
            ("grant_type", DEVICE_GRANT_TYPE),
            ("client_id", RUNNER_CLIENT_ID),
            ("device_code", &text(&device, "device_code")),
        ])
        .await
        .assert_ok()
        .json()
}

async fn runner_connection() -> Connection {
    Connection::first_where(Connection::client_id.eq(RUNNER_CLIENT_ID))
        .await
        .expect("a query")
        .expect("a runner connection")
}

async fn assert_refused(response: TestResponse, message: &str) {
    let reply = response.assert_unprocessable().assert_invalid(&["agent_id"]).json();

    assert!(reply.to_string().contains(message), "{reply}");
}

// AC-19
// GIVEN a device sign-in for denrei-runner
// WHEN the owner approves it with agent_id Builder and the runner polls
// THEN the connection is Builder's, granted by the owner, scope write, with no project limit
// AND the access token acts as Builder
// AND the agent token cannot list loops.
#[laravel::test]
async fn a_device_sign_in_acts_as_the_chosen_agent(app: Application) {
    let Acme { owner, builder, .. } = acme().await;

    let tokens = device_tokens(&app, &owner, &builder).await;

    let connection = runner_connection().await;
    assert_eq!(connection.user_id, builder.id);
    assert_eq!(connection.granted_by, Some(owner.id));
    assert_eq!(connection.scope, "write");
    assert!(connection.project_ids.is_none());
    app.get("/api/me")
        .token(text(&tokens, "access_token"))
        .await
        .assert_ok()
        .assert_json_path("name", "Builder");
    app.get("/api/workspaces/acme/loops")
        .token(text(&tokens, "access_token"))
        .await
        .assert_forbidden();
}

// AC-20
// GIVEN a consent for denrei-runner with agent_id Builder that also sends scope read and a project list
// WHEN the code is exchanged
// THEN the code row and the connection are Builder's, granted by the owner, scope write, with no project limit
#[laravel::test]
async fn a_consent_sign_in_acts_as_the_chosen_agent(app: Application) {
    let Acme { owner, builder, .. } = acme().await;
    let extra = json!({ "agent_id": builder.id, "scope": "read", "project_ids": [laravel::str::uuid()] });
    let redirect = text(
        &consent(&app, &owner, RUNNER_CLIENT_ID, extra).await.assert_ok().json(),
        "redirect_url",
    );
    let code = redirect
        .split("code=")
        .nth(1)
        .and_then(|rest| rest.split('&').next())
        .expect("a code");

    exchange(&app, code).await.assert_ok();

    let row = OauthCode::first_where(OauthCode::kind.eq("authorization"))
        .await
        .expect("a query")
        .expect("a code row");
    let connection = runner_connection().await;
    assert_eq!(row.user_id, Some(builder.id));
    assert_eq!(row.granted_by, Some(owner.id));
    assert_eq!(row.scope.as_deref(), Some("write"));
    assert!(row.project_ids.is_none());
    assert_eq!(connection.user_id, builder.id);
    assert_eq!(connection.granted_by, Some(owner.id));
    assert_eq!(connection.scope, "write");
    assert!(connection.project_ids.is_none());
}

// AC-21
// GIVEN Builder has a live runner connection and a runner row named laptop
// WHEN the owner gives consent for denrei-runner as Builder
// THEN it is 422 on agent_id with the delete-it-first text and no code row is created
#[laravel::test]
async fn an_agent_with_a_runner_cannot_be_signed_in_again(app: Application) {
    let Acme {
        owner,
        workspace,
        builder,
    } = acme().await;
    a_runner_connection(&workspace, &builder, &owner).await;
    a_runner_row(&workspace, &builder, "laptop").await;

    let response = consent(&app, &owner, RUNNER_CLIENT_ID, json!({ "agent_id": builder.id })).await;

    assert_refused(
        response,
        "Builder already has a runner (laptop). Delete it in Settings → Runners first.",
    )
    .await;
    app.assert_database_empty("oauth_codes").await;
}

// AC-23
// GIVEN two approved codes for Builder
// WHEN both are exchanged at the same time
// THEN one answers 200 and the other 400 invalid_grant, and Builder has one live connection
#[laravel::test]
async fn two_exchanges_for_one_agent_make_one_connection(app: Application) {
    let Acme { owner, builder, .. } = acme().await;
    let first_code = approved_code(&app, &owner, &builder).await;
    let second_code = approved_code(&app, &owner, &builder).await;

    let (first, second) = tokio::join!(exchange(&app, &first_code), exchange(&app, &second_code));

    let mut statuses = [first.status().as_u16(), second.status().as_u16()];
    statuses.sort_unstable();
    assert_eq!(statuses, [200, 400]);
    let refused = if first.status().as_u16() == 400 { first } else { second };
    refused.assert_json(json!({ "error": "invalid_grant" }));
    app.assert_database_count("connections", 1).await;
}

// AC-27
// GIVEN a consent for denrei-runner
// WHEN agent_id is missing, a person's id, or an agent of another workspace
// THEN each is 422 on agent_id with "Choose an agent." and no code row is created
#[laravel::test]
async fn the_runner_consent_needs_an_agent_of_the_workspace(app: Application) {
    let Acme { owner, .. } = acme().await;
    let globex = create!(Workspace {
        name: "Globex",
        slug: "globex"
    })
    .await
    .expect("a workspace");
    let outside = an_agent(&globex, "Outsider").await;

    for extra in [
        json!({}),
        json!({ "agent_id": owner.id }),
        json!({ "agent_id": outside.id }),
    ] {
        assert_refused(consent(&app, &owner, RUNNER_CLIENT_ID, extra).await, CHOOSE_AN_AGENT).await;
    }

    app.assert_database_empty("oauth_codes").await;
}

// AC-28
// GIVEN an agent signed in as a user
// WHEN it calls the consent, device lookup and device decision endpoints
// THEN each answers 403
#[laravel::test]
async fn an_agent_cannot_approve_a_sign_in(app: Application) {
    let Acme { builder, .. } = acme().await;

    for (path, body) in [
        ("/api/oauth/consent", json!({})),
        ("/api/oauth/device/lookup", json!({ "user_code": "BCDF-GHJK" })),
        ("/api/oauth/device", json!({})),
    ] {
        app.post(path).json(body).acting_as(&builder).await.assert_status(403);
    }
}

// AC-31
// GIVEN a runner token granted by the owner
// WHEN the owner is removed from the workspace
// THEN the token no longer works on /api/me
#[laravel::test]
async fn a_runner_token_stops_when_its_granter_leaves(app: Application) {
    let Acme {
        owner,
        workspace,
        builder,
    } = acme().await;
    let tokens = device_tokens(&app, &owner, &builder).await;
    let access_token = text(&tokens, "access_token");
    app.get("/api/me").token(access_token.clone()).await.assert_ok();

    let members = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(workspace.id) & WorkspaceMember::user_id.eq(owner.id));
    update!(members {
        removed_at: laravel::now()
    })
    .await
    .expect("the owner is removed");

    app.get("/api/me").token(access_token).await.assert_unauthorized();
}
