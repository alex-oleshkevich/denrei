use std::net::Ipv4Addr;

use app::jobs::sync_pull_request::{SyncPullRequest, rollup_checks};
use app::models::PullRequestChecks::{Failing, Passing, Running};
use app::models::{
    Activity, CodeHost, CodeHostKind, CodeHostState, Issue, PullRequest, PullRequestChecks, PullRequestState, User,
    UserKind, WorkspaceMember,
};
use hmac::{Hmac, KeyInit, Mac};
use laravel::http::client;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::{TestResponse, prelude::*};
use laravel::time::{Timestamp, ToSpan};
use laravel::{cache, db, queue};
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

async fn accept_delivery(app: &Application, event: &str, body: &Value) {
    signed_delivery(app, event, body.to_string()).await.assert_status(202);
}

// GIVEN a named issue and signed deliveries from a GitHub installation
// WHEN GitHub sends lifecycle events and reviews, with replays, a title edit and a suspension
// THEN only the eligible events appear once, with the original login and time.
#[laravel::test(app = configured_app)]
async fn signed_deliveries_record_issue_activity_once(app: Application) {
    let owner = a_user("owner@example.test").await;
    let workspace = a_workspace(&owner, "acme").await;
    code_host(workspace.id, "101", CodeHostState::Active).await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let issue = an_issue(&app, "acme", &project, &owner, "Retry webhooks").await;
    let issue_id = issue["issue_id"].as_str().unwrap().parse::<Uuid>().unwrap();
    Issue::query()
        .filter(Issue::id.eq(issue_id))
        .update()
        .number(142)
        .await
        .unwrap();
    app.freeze_time();

    let mut delivery = json!({
        "installation": {"id": 101}, "repository": {"id": 201, "full_name": "acme/api"},
        "number": 88, "sender": {"login": "closer"},
        "pull_request": {"number": 88, "title": "DEN-142 Retry webhooks", "user": {"login": "octocat"},
            "created_at": "2026-12-19T12:00:00Z", "closed_at": "2026-12-19T12:02:00Z", "merged": false,
            "merged_by": null, "merged_at": "2026-12-19T12:04:00Z"},
        "review": {"id": 765, "user": {"login": "reviewer"}, "submitted_at": "2026-12-19T12:01:00Z"},
    });
    for action in ["opened", "closed", "closed", "reopened"] {
        delivery["action"] = json!(action);
        accept_delivery(&app, "pull_request", &delivery).await;
    }
    delivery["action"] = json!("closed");
    delivery["pull_request"]["closed_at"] = json!("2026-12-19T12:03:00Z");
    accept_delivery(&app, "pull_request", &delivery).await;
    delivery["pull_request"]["merged"] = json!(true);
    accept_delivery(&app, "pull_request", &delivery).await;

    delivery["action"] = json!("submitted");
    delivery.as_object_mut().unwrap().remove("number");
    for state in ["commented", "changes_requested", "approved", "approved"] {
        delivery["review"]["state"] = json!(state);
        accept_delivery(&app, "pull_request_review", &delivery).await;
    }

    delivery["number"] = json!(89);
    delivery["pull_request"]["number"] = json!(89);
    for (action, title) in [("opened", "Retry webhooks"), ("edited", "DEN-142 Retry webhooks")] {
        delivery["action"] = json!(action);
        delivery["pull_request"]["title"] = json!(title);
        accept_delivery(&app, "pull_request", &delivery).await;
    }
    work_queue(&app).await;

    delivery["action"] = json!("opened");
    accept_delivery(&app, "pull_request", &delivery).await;
    for action in ["suspend", "deleted"] {
        let state = json!({"installation": {"id": 101}, "action": action});
        accept_delivery(&app, "installation", &state).await;
        accept_delivery(&app, "pull_request", &delivery).await;
        work_queue(&app).await;
    }

    assert_pull_request_activity(issue_id).await;
}

async fn assert_pull_request_activity(issue_id: Uuid) {
    let actor = User::first_where(User::email.eq("github@service.invalid"))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(actor.kind, UserKind::Service);
    assert_eq!(actor.name, "GitHub");
    assert!(actor.password.is_none() && actor.external_id.is_none() && actor.remember_token.is_none());
    assert!(
        !WorkspaceMember::query()
            .filter(WorkspaceMember::user_id.eq(actor.id))
            .exists()
            .await
            .unwrap()
    );

    let activity = Activity::query()
        .filter(Activity::actor_id.eq(actor.id))
        .order_by(Activity::created_at.asc())
        .get()
        .await
        .unwrap();
    let expected = [
        ("pull_request.opened", "octocat", "2026-12-19T12:00:00Z"),
        ("pull_request.approved", "reviewer", "2026-12-19T12:01:00Z"),
        ("pull_request.closed", "closer", "2026-12-19T12:02:00Z"),
        ("pull_request.closed", "closer", "2026-12-19T12:03:00Z"),
        ("pull_request.merged", "closer", "2026-12-19T12:04:00Z"),
    ];
    assert_eq!(activity.len(), expected.len());
    for (row, (kind, login, timestamp)) in activity.iter().zip(expected) {
        assert_eq!(row.issue_id, Some(issue_id));
        assert_eq!(row.kind, kind);
        assert_eq!(row.created_at, timestamp.parse::<Timestamp>().unwrap());
        assert_eq!(row.data["login"], login);
        assert_eq!(row.data["path"], "acme/api");
        assert_eq!(row.data["title"], "DEN-142 Retry webhooks");
        assert_eq!(row.data["number"], 88);
    }
    assert_eq!(activity[1].data["event_key"], "765");
}

fn github_pull(number: i32, title: &str) -> Value {
    json!({
        "number": number, "title": title, "state": "open", "draft": false, "merged": false,
        "head": { "sha": HEAD_SHA }, "base": { "repo": { "id": 201, "full_name": "acme/api" } }
    })
}

async fn opened(app: &Application, number: i32, repository_id: i64, path: &str) {
    let delivery = json!({
        "installation": { "id": 101 }, "action": "opened", "number": number,
        "repository": { "id": repository_id, "full_name": path }
    });
    signed_delivery(app, "pull_request", delivery.to_string())
        .await
        .assert_status(202);
}

async fn work_queue(app: &Application) {
    app.command_args(["queue:work", "--stop-when-empty", "--sleep=0"])
        .await
        .assert_successful();
}

async fn linked_issues(number: i32) -> Vec<String> {
    db::query!(
        "SELECT l.issue_id::text FROM pull_request_issues l JOIN pull_requests p ON p.id = l.pull_request_id
         JOIN issues i ON i.id = l.issue_id WHERE p.number = {number} ORDER BY i.number"
    )
    .select()
    .await
    .unwrap()
    .into_iter()
    .map(|row| row.try_get::<String>(0).unwrap())
    .collect()
}

async fn issue_fixtures(app: &Application) -> (String, String) {
    let owner = a_user("owner@example.test").await;
    let workspace = a_workspace(&owner, "acme").await;
    a_workspace(&owner, "other").await;
    code_host(workspace.id, "101", CodeHostState::Active).await;
    let project = a_project(app, "acme", &owner, "DEN").await;
    let first = an_issue(app, "acme", &project, &owner, "First link").await;
    let second = an_issue(app, "acme", &project, &owner, "Second link").await;
    let trashed = an_issue(app, "acme", &project, &owner, "Trashed").await;
    let trashed_id = trashed["issue_id"].as_str().unwrap().parse::<Uuid>().unwrap();
    Issue::query()
        .filter(Issue::id.eq(trashed_id))
        .update()
        .deleted_at(Some(laravel::now().timestamp()))
        .await
        .unwrap();
    let outside = a_project(app, "other", &owner, "OUT").await;
    an_issue(app, "other", &outside, &owner, "Outside this workspace").await;
    cache::store("memory")
        .unwrap()
        .put("github-installation-token:101", "fake-token", 1.hours())
        .await
        .unwrap();

    (
        first["issue_id"].as_str().unwrap().into(),
        second["issue_id"].as_str().unwrap().into(),
    )
}

async fn assert_synced_pull(first_id: &str, second_id: &str) -> Uuid {
    assert_eq!(linked_issues(1).await, [first_id, second_id]);
    assert_eq!(linked_issues(2).await, [first_id]);

    let pull = PullRequest::first_where(PullRequest::number.eq(1))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(pull.head_sha, HEAD_SHA);
    assert_eq!(pull.state, PullRequestState::Open);
    assert_eq!(pull.title.chars().count(), 1000);
    assert!(pull.title.starts_with("<script> Fix UTF-8"));
    assert!(!pull.title.contains('\u{202e}'));
    pull.id
}

async fn send_ci_burst(app: &Application, fake: &client::HttpFake) {
    for step in 0..=8 {
        let event = ["check_run", "check_suite", "status"][step % 3];
        let mut delivery = json!({ "installation": { "id": 101 }, "sha": HEAD_SHA, "repository": { "id": 201 } });
        delivery[event] = json!({ "head_sha": HEAD_SHA });
        signed_delivery(app, event, delivery.to_string())
            .await
            .assert_status(202);
        work_queue(app).await;
        if step < 8 {
            fake.assert_sent_count(6);
            app.travel(2.seconds());
        }
    }
}

// Signed events coalesce per pull request and the newest GitHub title replaces the links.
// GIVEN two opened pull requests, live and trashed issues, and an issue from another workspace
// WHEN the worker processes deliveries, a continuous CI burst and a title edit
// THEN both pull requests sync within their deadline and links follow the current title
// AND invalid references are ignored, titles are plain text and removing the last link deletes the pull request.
#[laravel::test(app = configured_app)]
async fn signed_deliveries_sync_current_titles_with_bounded_debounce(app: Application) {
    let (first_id, second_id) = issue_fixtures(&app).await;
    let title = format!(
        "<script>\u{202e} Fix UTF-8 and SHA-256 in den-1 and DEN-2 {}",
        "a".repeat(5000)
    );
    let fake = client::fake()
        .prevent_stray_requests()
        .with(
            PR_URL,
            client::sequence()
                .push(github_pull(1, &title))
                .push(github_pull(1, "Keep DEN-2, DEN-3 and OUT-1"))
                .push(github_pull(1, "No live issue: OUT-1 and DEN-3")),
        )
        .with("api.github.com/repos/acme/api/pulls/2", github_pull(2, "Fix DEN-1"))
        .with(
            &format!("api.github.com/repos/acme/api/commits/{HEAD_SHA}/{CHECK_RUNS_QUERY}"),
            json!({"total_count": 1, "check_runs": [{"status": "completed", "conclusion": "success"}]}),
        )
        .with(
            &format!("api.github.com/repos/acme/api/commits/{HEAD_SHA}/status"),
            json!({"total_count": 0, "state": "pending"}),
        );

    app.freeze_time();
    opened(&app, 1, 201, "acme/api").await;
    opened(&app, 2, 201, "acme/api").await;
    work_queue(&app).await;
    fake.assert_sent_count(0);
    app.travel(5.seconds());
    work_queue(&app).await;
    let pull_request_id = assert_synced_pull(&first_id, &second_id).await;

    send_ci_burst(&app, &fake).await;
    assert_eq!(linked_issues(1).await, [second_id]);
    assert_eq!(
        PullRequest::first_where(PullRequest::id.eq(pull_request_id))
            .await
            .unwrap()
            .unwrap()
            .checks,
        Some(PullRequestChecks::Passing)
    );
    fake.assert_sent_count(12);

    opened(&app, 1, 201, "acme/api").await;
    app.travel(5.seconds());
    work_queue(&app).await;
    assert!(
        !PullRequest::query()
            .filter(PullRequest::id.eq(pull_request_id))
            .exists()
            .await
            .unwrap()
    );
    assert_eq!(linked_issues(2).await, [first_id]);
    fake.assert_sent_count(13);
}

// A GitHub rate limit releases the job and untrusted responses never create rows.
// GIVEN a configured installation and fake GitHub responses
// WHEN GitHub rate limits the sync, sends an oversized body or returns an invalid repository path
// THEN the releases use GitHub's delays and no repository or pull request is stored.
#[laravel::test(app = configured_app)]
async fn sync_releases_on_rate_limit_and_discards_untrusted_input(app: Application) {
    let owner = a_user("owner@example.test").await;
    let workspace = a_workspace(&owner, "acme").await;
    let host = code_host(workspace.id, "101", CodeHostState::Active).await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "An issue").await;
    cache::store("memory")
        .unwrap()
        .put("github-installation-token:101", "fake-token", 1.hours())
        .await
        .unwrap();
    app.freeze_time();
    let reset = (laravel::now().timestamp().as_second() + 60).to_string();
    let mut invalid_path = github_pull(1, "DEN-1");
    invalid_path["base"]["repo"]["full_name"] = "acme/../api".into();
    let fake = client::fake().prevent_stray_requests().with(
        PR_URL,
        client::sequence()
            .push(client::response().status(403).header("retry-after", "30"))
            .push(
                client::response()
                    .status(429)
                    .header("x-ratelimit-remaining", "0")
                    .header("x-ratelimit-reset", &reset),
            )
            .push(github_pull(1, &format!("DEN-1 {}", "x".repeat(1024 * 1024))))
            .push(invalid_path)
            .push(github_pull(1, "X_DEN-1, DEN-1x, DEN-1\u{301}, DEN-0 and OUT-1")),
    );
    let job = || SyncPullRequest {
        workspace_id: workspace.id,
        code_host_id: host.id,
        installation_id: 101,
        repository_id: 201,
        path: "acme/api".into(),
        number: 1,
    };

    opened(&app, 1, 201, "acme/../api").await;
    app.travel(5.seconds());
    work_queue(&app).await;
    fake.assert_sent_count(0);
    app.job(job()).await.assert_released_after(30.seconds());
    app.job(job()).await.assert_released_after(55.seconds());
    app.job(job()).await.assert_failed();
    app.job(job()).await.assert_failed();
    app.job(job()).await.assert_succeeded();
    fake.assert_sent_count(5);
    assert!(!app::models::Repository::query().exists().await.unwrap());
    assert!(!PullRequest::query().exists().await.unwrap());
}

// GIVEN the latest check runs and the combined commit status for a commit
// WHEN Denrei rolls up the results
// THEN failing takes precedence over running and passing
// AND stale check runs and empty commit statuses have no effect.
#[test]
fn rolls_up_check_runs_and_commit_statuses() {
    let success = ("completed", Some("success"));
    let queued = ("queued", None);
    let stale = ("completed", Some("stale"));
    for status in ["queued", "in_progress", "waiting", "requested", "pending"] {
        assert_eq!(rollup_checks([success, (status, None)], 0, "pending"), Some(Running));
    }
    for conclusion in [
        "failure",
        "timed_out",
        "cancelled",
        "action_required",
        "startup_failure",
    ] {
        assert_eq!(
            rollup_checks([queued, ("completed", Some(conclusion))], 1, "success"),
            Some(Failing)
        );
    }
    for conclusion in ["success", "neutral", "skipped"] {
        assert_eq!(
            rollup_checks([stale, ("completed", Some(conclusion))], 0, "pending"),
            Some(Passing)
        );
    }
    assert_eq!(rollup_checks([queued], 1, "error"), Some(Failing));
    assert_eq!(rollup_checks([success], 1, "failure"), Some(Failing));
    assert_eq!(rollup_checks([success], 1, "pending"), Some(Running));
    assert_eq!(rollup_checks([], 1, "success"), Some(Passing));
    assert_eq!(rollup_checks([], 0, "pending"), None);
    assert_eq!(rollup_checks([stale], 0, "pending"), None);
}

// GIVEN a check delivery for an untracked pull request
// WHEN a failure appears on page two and a later head has more checks than the page cap
// THEN the same pull request goes from failing to unknown.
#[laravel::test(app = configured_app)]
async fn sync_replaces_checks_when_a_push_changes_the_head(app: Application) {
    const NEW_HEAD_SHA: &str = "0123456789012345678901234567890123456789";

    issue_fixtures(&app).await;
    let current_pull = github_pull(1, "Fix DEN-1");
    let mut pushed_pull = current_pull.clone();
    pushed_pull["head"]["sha"] = json!(NEW_HEAD_SHA);
    let _fake = client::fake()
        .prevent_stray_requests()
        .with(PR_URL, client::sequence().push(current_pull).push(pushed_pull))
        .with(
            &format!("api.github.com/repos/acme/api/commits/{HEAD_SHA}/{CHECK_RUNS_QUERY}"),
            json!({"total_count": 101, "check_runs": vec![json!({"status": "completed", "conclusion": "success"}); 100]}),
        )
        .with(
            &format!("api.github.com/repos/acme/api/commits/{HEAD_SHA}/{CHECK_RUNS_QUERY}&page=2"),
            json!({"total_count": 101, "check_runs": [{"status": "completed", "conclusion": "failure"}]}),
        )
        .with(
            &format!("api.github.com/repos/acme/api/commits/{NEW_HEAD_SHA}/{CHECK_RUNS_QUERY}"),
            json!({"total_count": 1001, "check_runs": []}),
        )
        .with(
            &format!("api.github.com/repos/acme/api/commits/{HEAD_SHA}/status"),
            json!({"total_count": 0, "state": "pending"}),
        )
        .with(
            &format!("api.github.com/repos/acme/api/commits/{NEW_HEAD_SHA}/status"),
            json!({"total_count": 1, "state": "failure"}),
        );

    app.freeze_time();
    let delivery = json!({
        "installation": { "id": 101 }, "repository": { "id": 201, "full_name": "acme/api" },
        "check_run": { "head_sha": HEAD_SHA, "pull_requests": [{ "number": 1 }] }
    });
    accept_delivery(&app, "check_run", &delivery).await;
    app.travel(5.seconds());
    work_queue(&app).await;
    let pull = PullRequest::first_where(PullRequest::number.eq(1))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(pull.head_sha, HEAD_SHA);
    assert_eq!(pull.checks, Some(PullRequestChecks::Failing));

    let delivery = json!({
        "installation": { "id": 101 }, "action": "synchronize", "number": 1,
        "repository": { "id": 201, "full_name": "acme/api" }
    });
    signed_delivery(&app, "pull_request", delivery.to_string())
        .await
        .assert_status(202);
    app.travel(5.seconds());
    work_queue(&app).await;
    let updated = PullRequest::first_where(PullRequest::id.eq(pull.id))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(updated.head_sha, NEW_HEAD_SHA);
    assert_eq!(updated.checks, None);
}

// GIVEN an empty installation-token cache
// WHEN GitHub rejects the first token
// THEN the worker exchanges a new app JWT and retries the pull request once.
#[laravel::test(app = configured_app)]
async fn installation_token_is_exchanged_and_refreshed_once_after_unauthorized(app: Application) {
    let owner = a_user("owner@example.test").await;
    let workspace = a_workspace(&owner, "acme").await;
    let host = code_host(workspace.id, "101", CodeHostState::Active).await;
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
