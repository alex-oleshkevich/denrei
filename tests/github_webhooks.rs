use std::net::Ipv4Addr;

use app::models::{CodeHost, CodeHostKind, CodeHostState};
use hmac::{Hmac, KeyInit, Mac};
use laravel::model::create;
use laravel::queue;
use laravel::str::Uuid;
use laravel::testing::{TestResponse, prelude::*};
use serde_json::json;
use sha2::Sha256;

#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use roster::{a_user, a_workspace};

const HOOK: &str = "/hooks/github";
const FIXTURE_KEY: &str = "github-webhook-test-key";
const GITHUB_BODY_LIMIT: usize = 10 * 1024 * 1024;
const CLIENT_IP: Ipv4Addr = Ipv4Addr::new(192, 0, 2, 1);
const OTHER_IP: Ipv4Addr = Ipv4Addr::new(192, 0, 2, 2);

fn configured_app() -> Application {
    app::testing::configure()
        .with_envs([
            ("AUTH_MODE", "password"),
            ("CACHE_STORE", "database"),
            ("GITHUB_APP_WEBHOOK_SECRET", FIXTURE_KEY),
        ])
        .create()
}

fn signature(body: &[u8]) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(FIXTURE_KEY.as_bytes()).expect("test MAC");
    mac.update(body);
    format!("sha256={}", hex::encode(mac.finalize().into_bytes()))
}

async fn signed_delivery(app: &Application, event: &str, body: String) -> TestResponse {
    app.post(HOOK)
        .with_ip(CLIENT_IP)
        .header("content-type", "application/json")
        .header("x-github-event", event)
        .header("x-hub-signature-256", signature(body.as_bytes()))
        .body(body)
        .await
}

async fn code_host(workspace_id: Uuid, installation_id: &str, state: CodeHostState) -> CodeHost {
    create!(CodeHost {
        workspace_id,
        kind: CodeHostKind::Github,
        state,
        account_id: installation_id,
        account_name: "acme",
        installation_id,
        ..
    })
    .await
    .expect("GitHub code host")
}

// The signature is checked against the exact body before JSON is parsed.
// GIVEN a JSON delivery with no signature or a signature for a different body
// WHEN either body is invalid JSON
// THEN the route answers 401 for both.
#[laravel::test(app = configured_app)]
async fn bad_or_missing_signature_is_rejected_before_json(app: Application) {
    app.post(HOOK)
        .header("content-type", "application/json")
        .body("{")
        .await
        .assert_status(401);

    app.post(HOOK)
        .header("content-type", "application/json")
        .header("x-hub-signature-256", signature(b"{}"))
        .body("{")
        .await
        .assert_status(401);
}

// Only failed signature checks use the per-IP quota.
// GIVEN an IP that sent 60 unsigned deliveries in one minute
// WHEN it sends another unsigned delivery and then a signed one
// THEN only the unsigned delivery gets 429
// AND another IP can still make its first failed attempt.
#[laravel::test(app = configured_app)]
async fn failed_checks_are_limited_per_ip(app: Application) {
    for _ in 0..60 {
        app.post(HOOK).with_ip(CLIENT_IP).await.assert_status(401);
    }

    app.post(HOOK)
        .with_ip(CLIENT_IP)
        .header("x-forwarded-for", OTHER_IP.to_string())
        .await
        .assert_status(429);
    signed_delivery(&app, "ping", "{}".into()).await.assert_status(202);
    app.post(HOOK).with_ip(OTHER_IP).await.assert_status(401);
}

// The route rejects bodies larger than 10 MiB.
// GIVEN unsigned deliveries at and above the limit, including an oversized multipart body
// WHEN it reaches the webhook route
// THEN the response is 413, while a body of exactly 10 MiB reaches the signature check.
#[laravel::test(app = configured_app)]
async fn the_body_limit_is_ten_mib(app: Application) {
    for (content_type, size, status) in [
        ("application/json", GITHUB_BODY_LIMIT, 401),
        ("application/json", GITHUB_BODY_LIMIT + 1, 413),
        ("multipart/form-data; boundary=fixture", GITHUB_BODY_LIMIT + 1, 413),
    ] {
        app.post(HOOK)
            .header("content-type", content_type)
            .body(vec![b'x'; size])
            .await
            .assert_status(status);
    }
}

// Only active installations receive ordinary events.
// GIVEN a signed pull request delivery to an unknown, suspended, or disconnected installation
// WHEN GitHub delivers the event
// THEN the route returns 202 without queuing a job.
#[laravel::test(app = configured_app)]
async fn deliveries_for_inactive_installations_are_dropped(app: Application) {
    let workspace = a_workspace(&a_user("owner@example.test").await, "acme").await;
    code_host(workspace.id, "101", CodeHostState::Suspended).await;
    code_host(workspace.id, "102", CodeHostState::Disconnected).await;
    let queue = queue::fake();

    for installation_id in [101, 102, 103] {
        let body = json!({ "action": "opened", "installation": { "id": installation_id } }).to_string();
        signed_delivery(&app, "pull_request", body).await.assert_status(202);
    }

    queue.assert_nothing_pushed();
}

// Installation events apply only the prescribed transitions.
// GIVEN an active installation
// WHEN GitHub suspends, unsuspends, deletes, then tries to unsuspend it again
// THEN its state becomes suspended, active, disconnected, and stays disconnected.
#[laravel::test(app = configured_app)]
async fn installation_events_update_the_host_state(app: Application) {
    let workspace = a_workspace(&a_user("owner@example.test").await, "acme").await;
    let host = code_host(workspace.id, "101", CodeHostState::Active).await;

    for (action, state) in [
        ("suspend", CodeHostState::Suspended),
        ("unsuspend", CodeHostState::Active),
        ("deleted", CodeHostState::Disconnected),
        ("unsuspend", CodeHostState::Disconnected),
        ("suspend", CodeHostState::Disconnected),
    ] {
        let body = json!({ "action": action, "installation": { "id": 101 } }).to_string();
        signed_delivery(&app, "installation", body).await.assert_status(202);
        let updated = CodeHost::query()
            .filter(CodeHost::id.eq(host.id))
            .first()
            .await
            .unwrap()
            .unwrap();
        assert_eq!(updated.state, state);
    }
}

// Signed events for an active installation are accepted without a browser session.
// GIVEN an active installation
// WHEN GitHub sends the supported pull request and CI events
// THEN each response is 202 and sets no session cookie.
#[laravel::test(app = configured_app)]
async fn active_installation_events_are_accepted(app: Application) {
    let workspace = a_workspace(&a_user("owner@example.test").await, "acme").await;
    code_host(workspace.id, "101", CodeHostState::Active).await;

    for event in [
        "pull_request",
        "pull_request_review",
        "check_run",
        "check_suite",
        "status",
    ] {
        signed_delivery(&app, event, "{ \"installation\": { \"id\": 101 } }\n".into())
            .await
            .assert_status(202)
            .assert_header_missing("set-cookie");
    }
}
