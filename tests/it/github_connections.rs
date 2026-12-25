use app::models::{CodeHost, CodeHostKind, CodeHostState, Repository, User, UserKind};
use laravel::http::client::{self, HttpFake, reqwest::Url};
use laravel::model::{create, update};
use laravel::str::{Uuid, uuid};
use laravel::testing::{TestResponse, prelude::*};
use serde_json::{Value, json};

use crate::common::http;
use crate::common::roster;

use http::{a_project, a_workspace_with_member, an_api_key};
use roster::{a_user, a_workspace, join, last_sync_id};

const START: &str = "/api/workspaces/acme/github/start";
const CALLBACK: &str = "/api/github/callback";
const PICK: &str = "/api/github/installations";
const HOSTS: &str = "/api/workspaces/acme/github";

fn configured_app() -> Application {
    app::testing::configure()
        .with_envs([
            ("AUTH_MODE", "password"),
            ("CACHE_STORE", "database"),
            ("SESSION_DRIVER", "cookie"),
            ("GITHUB_APP_ID", "1"),
            ("GITHUB_APP_SLUG", "denrei-test"),
            ("GITHUB_APP_PRIVATE_KEY", "unused-by-connect"),
            ("GITHUB_APP_WEBHOOK_SECRET", "unused-by-connect"),
            ("GITHUB_APP_CLIENT_ID", "test-client"),
            ("GITHUB_APP_CLIENT_SECRET", "fake-only"),
        ])
        .create()
}

fn installation(id: u64, account_id: u64, login: &str, kind: &str) -> Value {
    json!({ "id": id, "account": { "id": account_id, "login": login, "type": kind } })
}

fn github() -> HttpFake {
    client::fake()
        .prevent_stray_requests()
        .with(
            "github.com/login/oauth/access_token",
            json!({ "access_token": "fixture-token" }),
        )
        .with("api.github.com/user", json!({ "id": 11 }))
}

async fn start(app: &Application, member: &User, flow: &str) -> (String, TestResponse) {
    let response = app.post(START).acting_as(member).json(json!({ "flow": flow })).await;
    let body = response.assert_ok().json();
    let url = Url::parse(body["url"].as_str().expect("a GitHub URL")).expect("an absolute URL");
    let state = url
        .query_pairs()
        .find(|(key, _)| key == "state")
        .expect("state in the link")
        .1;
    (state.into_owned(), response)
}

async fn finish(app: &Application, browser: &TestResponse, member: &User, body: Value) -> TestResponse {
    app.post(CALLBACK)
        .with_cookies_from(browser)
        .acting_as(member)
        .json(body)
        .await
}

// A human member connects and reconnects a GitHub installation.
// GIVEN installation 101 belongs to the member
// WHEN they finish installation, disconnect, then select 101 after signing in again
// THEN the same host becomes active again.
#[laravel::test(app = configured_app)]
async fn member_connects_disconnects_and_reconnects(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let sync_before = last_sync_id(&workspace).await;
    let _github = github().with(
        "api.github.com/user/installations?*",
        json!({"installations": [installation(101, 11, "octocat", "User")]}),
    );
    let (state, browser) = start(&app, &member, "install").await;
    let host = finish(
        &app,
        &browser,
        &member,
        json!({
            "state": state, "code": "install-code", "installation_id": "101",
        }),
    )
    .await
    .assert_ok()
    .assert_json_path("status", "connected")
    .json()["code_host_id"]
        .clone();
    assert_eq!(last_sync_id(&workspace).await, sync_before + 1);
    assert_host_state(&app, &member, "active").await;

    let host_path = format!("{HOSTS}/{}", host.as_str().unwrap());
    app.delete(&host_path).acting_as(&member).await.assert_no_content();
    assert_host_state(&app, &member, "disconnected").await;

    let (state, browser) = start(&app, &member, "sign_in").await;
    finish(
        &app,
        &browser,
        &member,
        json!({ "state": state, "code": "signin-code" }),
    )
    .await
    .assert_ok()
    .assert_json_path("status", "pick")
    .assert_json_path(
        "installations",
        json!([{ "installation_id": "101", "account_name": "octocat" }]),
    );
    let selection = json!({ "state": state, "installation_id": "101" });
    app.post(PICK)
        .with_cookies_from(&browser)
        .acting_as(&member)
        .json(&selection)
        .await
        .assert_ok()
        .assert_json_path("code_host_id", host);
    app.post(PICK)
        .with_cookies_from(&browser)
        .acting_as(&member)
        .json(&selection)
        .await
        .assert_bad_request();
    assert_host_state(&app, &member, "active").await;
}

// A new installation starts without the links of the one it replaces.
// GIVEN the project PAY has a repository linked through installation 100 of an account
// WHEN a member installs the app on that account again, as installation 101
// THEN the project lists no repository
#[laravel::test(app = configured_app)]
async fn a_new_installation_drops_the_old_links(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let host = create!(CodeHost {
        workspace_id: workspace.id,
        kind: CodeHostKind::Github,
        state: CodeHostState::Disconnected,
        account_id: "11",
        account_name: "octocat",
        installation_id: "100",
    })
    .await
    .unwrap();
    create!(Repository {
        workspace_id: workspace.id,
        code_host_id: host.id,
        host_repository_id: 201,
        path: "octocat/api",
        project_id: project["project_id"].as_str().unwrap().parse::<Uuid>().unwrap(),
    })
    .await
    .unwrap();
    let _github = github().with(
        "api.github.com/user/installations?*",
        json!({"installations": [installation(101, 11, "octocat", "User")]}),
    );

    let (state, browser) = start(&app, &member, "install").await;
    let callback = json!({ "state": state, "code": "install-code", "installation_id": "101" });
    finish(&app, &browser, &member, callback).await.assert_ok();

    app.get("/api/workspaces/acme/projects")
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_path("0.repositories", json!([]));
}

async fn assert_host_state(app: &Application, member: &User, state: &str) {
    app.get(HOSTS)
        .acting_as(member)
        .await
        .assert_ok()
        .assert_json_path("is_configured", true)
        .assert_json_count_at("data", 1)
        .assert_json_path("data.0.state", state);
}

// GitHub permissions and workspace ownership both gate the connection.
// GIVEN installations the member cannot manage and an owned installation held by another workspace
// WHEN the member tries to claim them
// THEN the callback returns 403 or 409 and creates no connection.
#[laravel::test(app = configured_app)]
async fn callback_requires_manage_permission_and_workspace_ownership(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let other = a_workspace(&member, "other").await;
    create!(CodeHost {
        workspace_id: other.id,
        kind: CodeHostKind::Github,
        state: CodeHostState::Disconnected,
        account_id: "11",
        account_name: "octocat",
        installation_id: "105",
    })
    .await
    .unwrap();
    let _github = github()
        .with(
            "api.github.com/user/installations?*",
            json!({ "installations": [
                installation(102, 22, "member", "Organization"),
                installation(103, 23, "pending", "Organization"),
                installation(104, 24, "someone-else", "User"),
                installation(105, 11, "octocat", "User")
            ] }),
        )
        .with(
            "api.github.com/user/memberships/orgs/member",
            json!({ "state": "active", "role": "member", "organization": { "id": 22 } }),
        )
        .with(
            "api.github.com/user/memberships/orgs/pending",
            json!({ "state": "pending", "role": "admin", "organization": { "id": 23 } }),
        );
    for (installation_id, status) in [("102", 403), ("103", 403), ("104", 403), ("106", 403), ("105", 409)] {
        let (state, browser) = start(&app, &member, "install").await;
        finish(
            &app,
            &browser,
            &member,
            json!({
                "state": state, "code": "callback-code", "installation_id": installation_id,
            }),
        )
        .await
        .assert_status(status);
    }
    app.get(HOSTS)
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_count_at("data", 0);
}

// A request sent to an owner leaves the workspace unchanged.
// GIVEN an install link started by one member
// WHEN a different member uses its state, or the initiator returns with setup_action=request
// AND the initiator tries again after ten minutes
// THEN the foreign and expired requests are rejected and the owner request reports its status.
#[laravel::test(app = configured_app)]
async fn callback_checks_state_before_handling_owner_request(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let other = a_user("other@example.com").await;
    join(&workspace, &other, "member").await;
    let _github = client::fake().prevent_stray_requests();
    let (state, browser) = start(&app, &member, "install").await;
    let (_, second_browser) = start(&app, &member, "install").await;
    let altered_state = format!("{state}x");
    for (browser, user, state) in [
        (&browser, &other, &state),
        (&second_browser, &member, &state),
        (&browser, &member, &altered_state),
    ] {
        finish(
            &app,
            browser,
            user,
            json!({ "state": state, "setup_action": "request" }),
        )
        .await
        .assert_bad_request();
    }
    let request = json!({ "state": state, "setup_action": "request" });
    finish(&app, &browser, &member, request.clone())
        .await
        .assert_ok()
        .assert_json_path("status", "requested");
    app.travel(11.minutes());
    finish(&app, &browser, &member, request).await.assert_bad_request();
    app.get(HOSTS)
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_count_at("data", 0);
}

// Only human browser sessions may connect or disconnect GitHub.
// GIVEN an agent and a human member's API key
// WHEN either tries to start, complete, pick, or disconnect
// THEN each endpoint returns 403.
#[laravel::test(app = configured_app)]
async fn integration_mutations_refuse_agent_and_bearer_authentication(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let mut agent = a_user("agent@example.com").await;
    update!(agent { kind: UserKind::Agent }).await.expect("an agent");
    join(&workspace, &agent, "member").await;
    let key = an_api_key(&app, &member, "write").await;
    let disconnect = format!("{HOSTS}/{}", uuid());

    for (path, body) in [
        (START, json!({ "flow": "install" })),
        (CALLBACK, json!({ "state": "fixture" })),
        (PICK, json!({ "state": "fixture", "installation_id": "1" })),
    ] {
        app.post(path).acting_as(&agent).json(&body).await.assert_forbidden();
        app.post(path).token(&key).json(&body).await.assert_status(401);
    }
    app.delete(&disconnect).acting_as(&agent).await.assert_forbidden();
    app.delete(&disconnect).token(&key).await.assert_status(401);
}
