use std::net::Ipv4Addr;

use app::jobs::sync_pull_request::{SyncPullRequest, rollup_checks};
use app::models::PullRequestChecks::{Failing, Passing, Running};
use app::models::{Activity, CodeHost, CodeHostKind, CodeHostState};
use hmac::{Hmac, KeyInit, Mac};
use laravel::http::client;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::{TestResponse, prelude::*};
use laravel::time::ToSpan;
use serde_json::{Value, json};
use sha2::Sha256;

#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared HTTP helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use http::{a_project, an_issue};
use roster::{a_user, a_workspace};

const HOOK: &str = "/hooks/github";
const FIXTURE_KEY: &str = "github-webhook-test-key";
const GITHUB_BODY_LIMIT: usize = 10 * 1024 * 1024;
const SIGNATURE_FAILURE_LIMIT: usize = 60;
const CLIENT_IP: Ipv4Addr = Ipv4Addr::new(192, 0, 2, 1);
const OTHER_IP: Ipv4Addr = Ipv4Addr::new(192, 0, 2, 2);
const PR_URL: &str = "api.github.com/repos/acme/api/pulls/1";
const INSTALLATION_TOKEN_URL: &str = "api.github.com/app/installations/101/access_tokens";
const HEAD_SHA: &str = "abcdef0123456789abcdef0123456789abcdef01";
const CHECK_RUNS_QUERY: &str = "check-runs?filter=latest&per_page=100";

fn configured_app() -> Application {
    app::testing::configure()
        .with_envs([
            ("AUTH_MODE", "password"),
            ("CACHE_STORE", "database"),
            ("QUEUE_CONNECTION", "database"),
            ("GITHUB_APP_WEBHOOK_SECRET", FIXTURE_KEY),
            ("GITHUB_APP_ID", "42"),
            // This public fixture signs JWTs for the fake GitHub server only.
            (
                "GITHUB_APP_PRIVATE_KEY",
                include_str!("fixtures/github_app_signing_key.txt").trim(),
            ),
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

async fn code_host(workspace_id: Uuid) -> CodeHost {
    create!(CodeHost {
        workspace_id,
        kind: CodeHostKind::Github,
        state: CodeHostState::Active,
        account_id: "101",
        account_name: "acme",
        installation_id: "101",
    })
    .await
    .unwrap()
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
    for _ in 0..SIGNATURE_FAILURE_LIMIT {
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

// The webhook rejects oversized bodies.
// GIVEN an incoming delivery one byte over 10 MiB
// WHEN GitHub posts it
// THEN the endpoint returns 413.
#[laravel::test(app = configured_app)]
async fn the_body_limit_is_ten_mib(app: Application) {
    app.post(HOOK)
        .body(vec![b'x'; GITHUB_BODY_LIMIT + 1])
        .await
        .assert_status(413);
}

fn github_pull(number: i32, title: &str) -> Value {
    json!({
        "number": number, "title": title, "state": "open", "draft": false, "merged": false,
        "head": { "sha": HEAD_SHA }, "base": { "repo": { "id": 201, "full_name": "acme/api" } }
    })
}

async fn work_queue(app: &Application) {
    app.command_args(["queue:work", "--stop-when-empty", "--sleep=0"])
        .await
        .assert_successful();
}

// Duplicate deliveries add one activity entry.
// GIVEN issue DEN-1 and an active GitHub installation
// WHEN GitHub sends the same opened event twice
// THEN the issue shows one opened entry with the GitHub author.
#[laravel::test(app = configured_app)]
async fn signed_deliveries_record_issue_activity_once(app: Application) {
    let owner = a_user("owner@example.test").await;
    let workspace = a_workspace(&owner, "acme").await;
    code_host(workspace.id).await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let issue = an_issue(&app, "acme", &project, &owner, "Retry webhooks").await;
    let issue_id = issue["issue_id"].as_str().unwrap().parse::<Uuid>().unwrap();
    app.freeze_time();

    let delivery = json!({
        "action": "opened", "number": 88,
        "installation": {"id": 101}, "repository": {"id": 201, "full_name": "acme/api"},
        "pull_request": {"number": 88, "title": "DEN-1 Retry webhooks",
            "user": {"login": "octocat"}, "created_at": "2026-12-19T12:00:00Z"},
    });
    for _ in 0..2 {
        signed_delivery(&app, "pull_request", delivery.to_string())
            .await
            .assert_status(202);
    }
    work_queue(&app).await;

    let activity = Activity::query()
        .filter(Activity::issue_id.eq(Some(issue_id)))
        .get()
        .await
        .unwrap();
    let opened: Vec<_> = activity
        .iter()
        .filter(|row| row.kind == "pull_request.opened")
        .collect();
    assert_eq!(opened.len(), 1);
    assert_eq!(opened[0].data["login"], "octocat");
}

// Pull request links follow issue keys in the current GitHub title.
// GIVEN DEN-1 and DEN-2 in the installation workspace and OUT-1 in another workspace
// WHEN GitHub reports a new title
// THEN only current local issue references are linked.
#[laravel::test(app = configured_app)]
async fn pull_requests_link_to_issues_named_in_the_current_title(app: Application) {
    let owner = a_user("owner@example.test").await;
    let workspace = a_workspace(&owner, "acme").await;
    a_workspace(&owner, "other").await;
    code_host(workspace.id).await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First link").await;
    an_issue(&app, "acme", &project, &owner, "Second link").await;
    let other = a_project(&app, "other", &owner, "OUT").await;
    an_issue(&app, "other", &other, &owner, "Foreign issue").await;
    app.freeze_time();

    let cases = [
        ("Fix den-1 and DEN-2", [1, 1, 0]),
        ("Keep DEN-2 and OUT-1", [0, 1, 0]),
        ("No local key: OUT-1 and SHA-256", [0, 0, 0]),
    ];
    let mut pulls = client::sequence();
    for (title, _) in cases {
        pulls = pulls.push(github_pull(1, title));
    }
    let expires_at = laravel::now().plus(1.hour()).timestamp();
    let _fake = client::fake()
        .prevent_stray_requests()
        .with(
            INSTALLATION_TOKEN_URL,
            json!({"token": "fixture-token", "expires_at": expires_at}),
        )
        .with(PR_URL, pulls)
        .with(
            &format!("api.github.com/repos/acme/api/commits/{HEAD_SHA}/{CHECK_RUNS_QUERY}"),
            json!({"total_count": 0, "check_runs": []}),
        )
        .with(
            &format!("api.github.com/repos/acme/api/commits/{HEAD_SHA}/status"),
            json!({"total_count": 0, "state": "pending"}),
        );

    for (action, (title, counts)) in ["opened", "edited", "edited"].into_iter().zip(cases) {
        let delivery = json!({
            "action": action, "number": 1, "installation": {"id": 101},
            "repository": {"id": 201, "full_name": "acme/api"},
        });
        signed_delivery(&app, "pull_request", delivery.to_string())
            .await
            .assert_status(202);
        app.travel(5.seconds());
        work_queue(&app).await;

        for ((slug, key), count) in [("acme", "DEN-1"), ("acme", "DEN-2"), ("other", "OUT-1")]
            .into_iter()
            .zip(counts)
        {
            let response = app
                .get(format!("/api/workspaces/{slug}/issues/{key}/pull-requests"))
                .acting_as(&owner)
                .await;
            response.assert_ok().assert_json_count_at("pull_requests", count);
            if count == 1 {
                response.assert_json_path("pull_requests.0.title", title);
            }
        }
    }
}

// GIVEN the latest check runs and the combined commit status for a commit
// WHEN Denrei rolls up the results
// THEN failing takes precedence over running and passing
// AND stale check runs and empty commit statuses have no effect.
#[test]
fn rolls_up_check_runs_and_commit_statuses() {
    let success = ("completed", Some("success"));
    let queued = ("queued", None);
    let failure = ("completed", Some("failure"));
    let stale = ("completed", Some("stale"));
    for (runs, total, status, expected) in [
        (&[failure, queued][..], 1, "success", Some(Failing)),
        (&[queued], 1, "failure", Some(Failing)),
        (&[success, queued], 0, "pending", Some(Running)),
        (&[success], 1, "pending", Some(Running)),
        (&[success, stale], 0, "pending", Some(Passing)),
        (&[], 1, "success", Some(Passing)),
        (&[stale], 0, "pending", None),
    ] {
        assert_eq!(rollup_checks(runs.iter().copied(), total, status), expected);
    }
}

// GIVEN an empty installation-token cache
// WHEN GitHub rejects the first token
// THEN the worker exchanges a new app JWT and retries the pull request once.
#[laravel::test(app = configured_app)]
async fn installation_token_is_exchanged_and_refreshed_once_after_unauthorized(app: Application) {
    let owner = a_user("owner@example.test").await;
    let workspace = a_workspace(&owner, "acme").await;
    let host = code_host(workspace.id).await;
    let expires_at = laravel::now().plus(1.hour()).timestamp();
    let fake = client::fake()
        .prevent_stray_requests()
        .with(
            INSTALLATION_TOKEN_URL,
            client::sequence()
                .push(json!({"token": "first-fixture", "expires_at": expires_at}))
                .push(json!({"token": "second-fixture", "expires_at": expires_at})),
        )
        .with(PR_URL, client::sequence().push(401).push(github_pull(1, "Unlinked")));

    app.job(SyncPullRequest {
        workspace_id: workspace.id,
        code_host_id: host.id,
        installation_id: 101,
        repository_id: 201,
        path: "acme/api".into(),
        number: 1,
    })
    .await
    .assert_succeeded();

    let requests = fake.recorded();
    assert_eq!(requests.len(), 4);
    for (exchange, fetch, token) in [(0, 1, "first-fixture"), (2, 3, "second-fixture")] {
        let request = &requests[exchange].0;
        assert_eq!(request.method().as_str(), "POST");
        assert!(request.url().ends_with(INSTALLATION_TOKEN_URL));
        let jwt = request
            .header("authorization")
            .unwrap()
            .strip_prefix("Bearer ")
            .unwrap();
        assert_eq!(
            jsonwebtoken::decode_header(jwt).unwrap().alg,
            jsonwebtoken::Algorithm::RS256
        );
        assert!(requests[fetch].0.url().ends_with(PR_URL));
        assert!(
            requests[fetch]
                .0
                .has_header("authorization", &format!("Bearer {token}"))
        );
    }
}
