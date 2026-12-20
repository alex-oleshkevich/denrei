use app::models::{CodeHost, CodeHostKind, CodeHostState, PullRequest, PullRequestState, Repository, User, UserKind};
use laravel::http::client::{self, HttpFake, reqwest::Url};
use laravel::model::{create, update};
use laravel::str::{Uuid, uuid};
use laravel::testing::{TestResponse, prelude::*};
use serde_json::{Value, json};

#[expect(dead_code, reason = "the shared HTTP helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;
#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use http::{a_workspace_with_member, an_api_key};
use roster::{a_user, a_workspace, join};

const START: &str = "/api/workspaces/acme/github/start";
const CALLBACK: &str = "/api/github/callback";
const PICK: &str = "/api/github/installations";
const HOSTS: &str = "/api/workspaces/acme/github";
const OWNERSHIP_ERROR: &str = "This GitHub installation does not belong to your GitHub account.";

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

async fn existing_host(workspace_id: Uuid, account_id: &str, installation_id: &str, state: CodeHostState) {
    create!(CodeHost {
        workspace_id,
        kind: CodeHostKind::Github,
        state,
        account_id,
        account_name: "existing",
        installation_id,
        ..
    })
    .await
    .expect("another workspace's host");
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

// A human member connects, disconnects, and reconnects a GitHub installation.
// GIVEN installation 101 belongs to the member and another workspace holds installation 102
// WHEN the member completes the install callback, disconnects, then signs in and picks 101
// THEN the API first lists the host as active, disconnect keeps its pull request,
// AND the picker lists manageable installations from both pages, excluding 102
// AND picking 101 makes the same host active again.
#[laravel::test(app = configured_app)]
async fn member_connects_disconnects_and_reconnects(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let other = a_workspace(&member, "other").await;
    existing_host(other.id, "12", "102", CodeHostState::Active).await;
    let _github = github()
        .with(
            "api.github.com/user/installations?per_page=100&page=1",
            client::response()
                .header(
                    "link",
                    "<https://api.github.com/user/installations?per_page=100&page=2>; rel=\"next\"",
                )
                .json(json!({ "installations": [
                    installation(102, 12, "taken", "Organization"),
                    installation(103, 13, "available", "Organization"),
                    installation(104, 14, "member-only", "Organization")
                ] })),
        )
        .with(
            "api.github.com/user/installations?per_page=100&page=2",
            json!({ "installations": [installation(101, 11, "octocat", "User")] }),
        )
        .with(
            "api.github.com/user/memberships/orgs/available",
            json!({ "state": "active", "role": "admin", "organization": { "id": 13 }}),
        )
        .with(
            "api.github.com/user/memberships/orgs/member-only",
            json!({ "state": "active", "role": "member", "organization": { "id": 14 }}),
        );
    let (state, browser) = start(&app, &member, "install").await;
    let connected = app
        .post(CALLBACK)
        .with_cookies_from(&browser)
        .acting_as(&member)
        .json(json!({ "state": state, "code": "install-code", "installation_id": "101" }))
        .await;
    let host = connected.assert_ok().assert_json_path("status", "connected").json()["code_host_id"].clone();
    assert_host_state(&app, &member, "active").await;

    let code_host_id = host.as_str().expect("a host id").parse::<Uuid>().expect("a UUID");
    let repository = create!(Repository {
        workspace_id: workspace.id,
        code_host_id,
        host_repository_id: 1,
        path: "octocat/hello",
        ..
    })
    .await
    .expect("a repository");
    let pull_request = create!(PullRequest {
        workspace_id: workspace.id,
        repository_id: repository.id,
        number: 7,
        title: "DEN-7 Hello",
        state: PullRequestState::Open,
        checks: None,
        head_sha: "head",
        ..
    })
    .await
    .expect("a pull request");
    let host_path = format!("{HOSTS}/{code_host_id}");
    app.delete(&host_path).acting_as(&member).await.assert_no_content();
    assert_host_state(&app, &member, "disconnected").await;
    assert!(
        PullRequest::find(pull_request.id)
            .await
            .expect("a pull request query")
            .is_some()
    );

    let (state, browser) = start(&app, &member, "sign_in").await;
    let picker = app
        .post(CALLBACK)
        .with_cookies_from(&browser)
        .acting_as(&member)
        .json(json!({ "state": state, "code": "signin-code" }))
        .await;
    picker.assert_ok().assert_json_path("status", "pick").assert_json_path(
        "installations",
        json!([
            { "installation_id": "103", "account_name": "available" },
            { "installation_id": "101", "account_name": "octocat" },
        ]),
    );
    app.post(PICK)
        .with_cookies_from(&browser)
        .acting_as(&member)
        .json(json!({ "state": state, "installation_id": "101" }))
        .await
        .assert_ok()
        .assert_json_path("code_host_id", host);
    assert_host_state(&app, &member, "active").await;
    app.post(PICK)
        .with_cookies_from(&browser)
        .acting_as(&member)
        .json(json!({ "state": state, "installation_id": "101" }))
        .await
        .assert_bad_request();
}

async fn assert_host_state(app: &Application, member: &User, state: &str) {
    app.get(HOSTS)
        .acting_as(member)
        .await
        .assert_ok()
        .assert_json_count_at("data", 1)
        .assert_json_path("data.0.state", state);
}

// GitHub access alone does not grant Denrei permission to claim an installation.
// GIVEN an outside, non-admin, or pending organization member, another person's account,
// AND installation 105 is already held by another workspace
// WHEN the signed-in member sends those installation IDs to the callback
// THEN the first requests return 403, the last returns 409, and this workspace stays empty.
#[laravel::test(app = configured_app)]
async fn callback_requires_manage_permission_and_workspace_ownership(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let other = a_workspace(&member, "other").await;
    existing_host(other.id, "11", "105", CodeHostState::Disconnected).await;
    let _github = github()
        .with(
            "api.github.com/user/installations?*",
            json!({ "installations": [
            installation(101, 21, "outside", "Organization"),
            installation(102, 22, "member", "Organization"),
            installation(103, 23, "pending", "Organization"),
            installation(104, 24, "someone-else", "User"),
            installation(105, 11, "octocat", "User")
        ] }),
        )
        .with("api.github.com/user/memberships/orgs/outside", 404)
        .with(
            "api.github.com/user/memberships/orgs/member",
            json!({ "state": "active", "role": "member", "organization": { "id": 22 } }),
        )
        .with(
            "api.github.com/user/memberships/orgs/pending",
            json!({ "state": "pending", "role": "admin", "organization": { "id": 23 } }),
        );

    for installation_id in ["101", "102", "103", "104", "106", "105"] {
        let (state, browser) = start(&app, &member, "install").await;
        let response = app
            .post(CALLBACK)
            .with_cookies_from(&browser)
            .acting_as(&member)
            .json(json!({ "state": state, "code": "callback-code", "installation_id": installation_id }))
            .await;
        if installation_id == "105" {
            response
                .assert_status(409)
                .assert_json_path("message", "This GitHub installation is connected to another workspace.");
        } else {
            response.assert_forbidden().assert_json_path("message", OWNERSHIP_ERROR);
        }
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
    let install = json!({ "state": state, "code": "callback-code", "installation_id": "101" });

    for (browser, user, state) in [
        (&browser, &other, &state),
        (&second_browser, &member, &state),
        (&browser, &member, &altered_state),
    ] {
        app.post(CALLBACK)
            .with_cookies_from(browser)
            .acting_as(user)
            .json(json!({ "state": state, "code": "callback-code", "installation_id": "101" }))
            .await
            .assert_bad_request();
    }
    app.post(CALLBACK)
        .with_cookies_from(&browser)
        .acting_as(&member)
        .json(json!({ "state": state, "setup_action": "request" }))
        .await
        .assert_ok()
        .assert_json_path("status", "requested")
        .assert_json_path(
            "message",
            "GitHub sent your request to an organization owner. When they approve, click Sign in with GitHub.",
        );
    app.travel(11.minutes());
    app.post(CALLBACK)
        .with_cookies_from(&browser)
        .acting_as(&member)
        .json(&install)
        .await
        .assert_bad_request();
    app.get(HOSTS)
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_count_at("data", 0);
}

// Only human browser sessions may connect or disconnect GitHub.
// GIVEN an agent and a human member's API key
// WHEN either tries to start, complete, pick, or disconnect
// THEN all five actions return 403.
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
        (START, json!({ "flow": "sign_in" })),
        (CALLBACK, json!({ "state": "fixture" })),
        (PICK, json!({ "state": "fixture", "installation_id": "1" })),
    ] {
        app.post(path).acting_as(&agent).json(&body).await.assert_forbidden();
        for token in [&key, "dr_at_mcp_fixture"] {
            app.post(path).token(token).json(&body).await.assert_forbidden();
        }
    }
    app.delete(&disconnect).acting_as(&agent).await.assert_forbidden();
    for token in [&key, "dr_at_mcp_fixture"] {
        app.delete(&disconnect).token(token).await.assert_forbidden();
    }
}
