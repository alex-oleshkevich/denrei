#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[path = "common/logs.rs"]
mod logs;

use app::actions::oauth::{DEVICE_GRANT_TYPE, app_url, exchange_device, start_device};
use app::models::{Connection, OauthCode, User};
use http::app_in_password_mode;
use laravel::model::update;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use logs::CapturedLogs;
use roster::{a_user, a_workspace};
use serde_json::Value;
use tracing::instrument::WithSubscriber;

const USER_CODE_ALPHABET: &str = "BCDFGHJKLMNPQRSTVWXZ";

async fn started(app: &Application) -> Value {
    app.post("/oauth/device_authorization")
        .form([("client_id", "denrei-cli"), ("resource", &format!("{}/mcp", app_url()))])
        .await
        .assert_ok()
        .json()
}

async fn poll(app: &Application, device_code: &str) -> TestResponse {
    app.post("/oauth/token")
        .form([
            ("grant_type", DEVICE_GRANT_TYPE),
            ("client_id", "denrei-cli"),
            ("device_code", device_code),
        ])
        .await
}

async fn decide(app: &Application, user: &User, user_code: &str, allow: bool) -> TestResponse {
    app.post("/api/oauth/device")
        .json(json!({ "user_code": user_code, "workspace": "acme", "scope": "write", "allow": allow }))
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

fn text(value: &Value, field: &str) -> String {
    value[field].as_str().expect("a string field").to_owned()
}

// AC-5
// GIVEN the CLI asks for a device code
// WHEN the response arrives
// THEN the user code is 8 letters of the safe alphabet in two groups of four, the device code is long, and the
// verification URI is /device
#[laravel::test]
async fn the_user_code_uses_the_safe_alphabet_in_groups(app: Application) {
    let device = started(&app).await;
    let user_code = text(&device, "user_code");

    let (first, second) = user_code.split_once('-').expect("two groups");
    assert!([first, second].iter().all(|group| group.len() == 4));
    assert!(
        user_code
            .chars()
            .filter(|letter| *letter != '-')
            .all(|letter| USER_CODE_ALPHABET.contains(letter))
    );
    assert_eq!(text(&device, "device_code").len(), 43);
    assert_eq!(text(&device, "verification_uri"), format!("{}/device", app_url()));
    assert_eq!(device["expires_in"], 600);
    assert_eq!(device["interval"], 5);
}

// AC-5
// GIVEN a started device flow
// WHEN the CLI polls before approval, polls too fast, and the person approves
// THEN it gets authorization_pending, then slow_down with a longer interval, then tokens for the approving person
// AND a second use of the device code is invalid_grant and revokes the Connection
#[laravel::test]
async fn a_device_code_is_pending_then_slow_down_then_tokens_once(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let device = started(&app).await;
    let (device_code, user_code) = (text(&device, "device_code"), text(&device, "user_code"));

    poll(&app, &device_code)
        .await
        .assert_status(400)
        .assert_json(json!({ "error": "authorization_pending" }));
    poll(&app, &device_code)
        .await
        .assert_status(400)
        .assert_json(json!({ "error": "slow_down" }));
    let row = OauthCode::first_where(OauthCode::kind.eq("device"))
        .await
        .expect("a query")
        .expect("a device row");
    assert_eq!(row.interval_seconds, 10);

    decide(&app, &owner, &user_code, true).await.assert_status(204);
    forget_last_poll().await;
    let tokens = poll(&app, &device_code)
        .await
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .json();
    app.get("/api/me")
        .token(text(&tokens, "access_token"))
        .await
        .assert_ok();
    let connection = Connection::first_where(Connection::client_id.eq("denrei-cli"))
        .await
        .expect("a query")
        .expect("a connection");
    assert_eq!(connection.user_id, owner.id);
    assert_eq!(connection.scope, "write");

    forget_last_poll().await;
    poll(&app, &device_code)
        .await
        .assert_status(400)
        .assert_json(json!({ "error": "invalid_grant" }));
    app.get("/api/me")
        .token(text(&tokens, "access_token"))
        .await
        .assert_unauthorized();
}

// AC-5
// GIVEN a denied code and an expired code
// WHEN the CLI polls
// THEN they answer access_denied and expired_token, and neither is enterable again
#[laravel::test]
async fn denied_and_expired_codes_answer_their_errors(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let denied = started(&app).await;

    decide(&app, &owner, &text(&denied, "user_code"), false)
        .await
        .assert_status(204);
    poll(&app, &text(&denied, "device_code"))
        .await
        .assert_status(400)
        .assert_json(json!({ "error": "access_denied" }));
    decide(&app, &owner, &text(&denied, "user_code"), true)
        .await
        .assert_status(422);

    let expired = started(&app).await;
    let codes = OauthCode::query().filter(OauthCode::status.eq("pending"));
    update!(codes {
        expires_at: laravel::now().minus(1.seconds()).timestamp()
    })
    .await
    .expect("an expired code");
    poll(&app, &text(&expired, "device_code"))
        .await
        .assert_status(400)
        .assert_json(json!({ "error": "expired_token" }));
    decide(&app, &owner, &text(&expired, "user_code"), true)
        .await
        .assert_status(422);
}

// GIVEN a foreign client, a foreign resource and an unknown device code
// WHEN they reach the device endpoints
// THEN they are invalid_client, invalid_target and invalid_grant
#[laravel::test]
async fn the_client_resource_and_code_are_checked(app: Application) {
    app.post("/oauth/device_authorization")
        .form([("client_id", "someone-else")])
        .await
        .assert_status(400)
        .assert_json(json!({ "error": "invalid_client" }));
    app.post("/oauth/device_authorization")
        .form([("client_id", "denrei-cli"), ("resource", "https://evil.example")])
        .await
        .assert_status(400)
        .assert_json(json!({ "error": "invalid_target" }));
    poll(&app, "unknown")
        .await
        .assert_status(400)
        .assert_json(json!({ "error": "invalid_grant" }));
}

// AC-5
// GIVEN a person who types wrong codes
// WHEN they type a 6th wrong code
// THEN it is 429, even for a right code
#[laravel::test]
async fn the_sixth_wrong_code_is_429(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let device = started(&app).await;

    for _ in 0..5 {
        app.post("/api/oauth/device/lookup")
            .json(json!({ "user_code": "BBBB-BBBB" }))
            .acting_as(&owner)
            .await
            .assert_status(422);
    }
    app.post("/api/oauth/device/lookup")
        .json(json!({ "user_code": text(&device, "user_code") }))
        .acting_as(&owner)
        .await
        .assert_status(429);
}

// GIVEN a right code typed in lowercase without the dash
// WHEN the person looks it up
// THEN the client name comes back
#[laravel::test]
async fn a_code_is_found_however_it_is_typed(app: Application) {
    let owner = a_user("owner@example.com").await;
    let device = started(&app).await;
    let typed = text(&device, "user_code").replace('-', " ").to_lowercase();

    app.post("/api/oauth/device/lookup")
        .json(json!({ "user_code": typed }))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .assert_json_path("name", json!("Denrei CLI"))
        .assert_json_path("first_party", json!(true));
}

// GIVEN a signed-out visitor, a cross-site write and a person outside the workspace
// WHEN they approve a code
// THEN they get 401, 403 and 404, and the code stays pending
#[laravel::test(app = app_in_password_mode)]
async fn approval_needs_a_session_csrf_and_membership(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let stranger = a_user("stranger@example.com").await;
    let user_code = text(&started(&app).await, "user_code");
    let body = json!({ "user_code": user_code, "workspace": "acme", "scope": "write", "allow": true });

    app.post("/api/oauth/device")
        .json(body.clone())
        .await
        .assert_unauthorized();
    app.post("/api/oauth/device")
        .header("sec-fetch-site", "cross-site")
        .json(body)
        .acting_as(&owner)
        .await
        .assert_status(403)
        .assert_header("x-csrf-error", "token-mismatch");
    decide(&app, &stranger, &user_code, true).await.assert_status(404);

    let row = OauthCode::first_where(OauthCode::kind.eq("device"))
        .await
        .expect("a query")
        .expect("a device row");
    assert_eq!(row.status, "pending");
}

// AC-14
// GIVEN the /device page and the device authorization endpoint
// WHEN they are fetched
// THEN the page forbids framing and referrers and is not cached, and the endpoint is no-store
#[laravel::test]
async fn the_device_page_carries_security_headers(app: Application) {
    app.get("/device")
        .await
        .assert_ok()
        .assert_header("content-security-policy", "frame-ancestors 'none'")
        .assert_header("x-frame-options", "DENY")
        .assert_header("referrer-policy", "no-referrer")
        .assert_header("cache-control", "no-store");
    app.post("/oauth/device_authorization")
        .form([("client_id", "denrei-cli")])
        .await
        .assert_ok()
        .assert_header("cache-control", "no-store");
}

// GIVEN more device authorizations than the per-minute limit
// WHEN they come from one client
// THEN the next one is 429
#[laravel::test]
async fn device_authorization_is_rate_limited(app: Application) {
    for _ in 0..10 {
        app.post("/oauth/device_authorization")
            .form([("client_id", "denrei-cli")])
            .await
            .assert_ok();
    }
    app.post("/oauth/device_authorization")
        .form([("client_id", "denrei-cli")])
        .await
        .assert_status(429);
}

// GIVEN a device flow run under a log capture
// WHEN the code is created and polled
// THEN no log line holds the device code or the user code
#[laravel::test]
async fn no_secret_reaches_the_logs(_app: Application) {
    let logs = CapturedLogs::default();

    let device = start_device("denrei-cli")
        .with_subscriber(logs.clone())
        .await
        .expect("a start")
        .expect("a device");
    let device_code = text(&device, "device_code");
    exchange_device("denrei-cli", &device_code)
        .with_subscriber(logs.clone())
        .await
        .expect("a poll")
        .expect_err("pending");

    let user_code = text(&device, "user_code").replace('-', "");
    assert!(
        logs.lines()
            .iter()
            .all(|line| !line.contains(&device_code) && !line.contains(&user_code))
    );
}
