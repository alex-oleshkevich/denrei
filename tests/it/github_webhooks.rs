use std::net::Ipv4Addr;

use app::actions::runner_sessions::dispatch;
use app::jobs::sync_pull_request::{SyncPullRequest, rollup_checks};
use app::models::PullRequestChecks::{Failing, Passing, Running};
use app::models::{
    Activity, AgentSession, CodeHost, CodeHostKind, CodeHostState, Repository, SessionEntry, SessionEntryKind,
    SessionStatus, Status, StatusCategory, User, Webhook, WebhookDelivery,
};
use app::runner::{RunnerKey, RunnerRegistry};
use hmac::{Hmac, KeyInit, Mac};
use laravel::db::{self, Json};
use laravel::http::client;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::{TestResponse, prelude::*};
use laravel::time::ToSpan;
use serde_json::{Value, json};
use sha2::Sha256;

use crate::common::agents::an_agent_with_runner;
use crate::common::roster;

use crate::common::http;

use http::{a_project, an_issue, issue_url};
use roster::{a_user, a_workspace};

const HOOK: &str = "/hooks/github";
const FIXTURE_KEY: &str = "github-webhook-test-key";
const GITHUB_BODY_LIMIT: usize = 10 * 1024 * 1024;
const SIGNATURE_FAILURE_LIMIT: usize = 60;
const CLIENT_IP: Ipv4Addr = Ipv4Addr::new(192, 0, 2, 1);
const OTHER_IP: Ipv4Addr = Ipv4Addr::new(192, 0, 2, 2);
const PR_URL: &str = "api.github.com/repos/acme/api/pulls/1";
const SECOND_PR_URL: &str = "api.github.com/repos/acme/api/pulls/2";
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

struct LinkedIssue {
    owner: User,
    project: Value,
    url: String,
    backlog: Value,
    done: Value,
    _github: client::HttpFake,
}

impl LinkedIssue {
    async fn status(&self, app: &Application) -> Value {
        app.get("/api/workspaces/acme/issues/DEN-1")
            .acting_as(&self.owner)
            .await
            .assert_ok()
            .json()["status_id"]
            .clone()
    }
}

// A later sync finds pull 1 still open and pull 2 closed without a merge.
async fn an_issue_with_open_pulls(app: &Application, numbers: &[i32], second_is_draft: bool) -> LinkedIssue {
    let owner = a_user("owner@example.test").await;
    let workspace = a_workspace(&owner, "acme").await;
    let host = code_host(workspace.id).await;
    let project = a_project(app, "acme", &owner, "DEN").await;
    let issue = an_issue(app, "acme", &project, &owner, "Retry webhooks").await;
    app.freeze_time();

    let project_id = project["project_id"].as_str().unwrap().parse::<Uuid>().unwrap();
    let done = Status::first_where(Status::project_id.eq(project_id) & Status::category.eq(StatusCategory::Completed))
        .await
        .unwrap()
        .unwrap();

    let expires_at = laravel::now().plus(1.hour()).timestamp();
    let mut second = github_pull(2, "DEN-1 Retry webhooks");
    second["draft"] = json!(second_is_draft);
    let mut closed = second.clone();
    closed["state"] = json!("closed");
    closed["draft"] = json!(false);
    let github = client::fake()
        .prevent_stray_requests()
        .with(
            INSTALLATION_TOKEN_URL,
            json!({"token": "fixture-token", "expires_at": expires_at}),
        )
        .with(PR_URL, github_pull(1, "DEN-1 Retry webhooks"))
        .with(SECOND_PR_URL, client::sequence().push(second).when_empty(closed))
        .with(
            &format!("api.github.com/repos/acme/api/commits/{HEAD_SHA}/{CHECK_RUNS_QUERY}"),
            json!({"total_count": 0, "check_runs": []}),
        )
        .with(
            &format!("api.github.com/repos/acme/api/commits/{HEAD_SHA}/status"),
            json!({"total_count": 0, "state": "pending"}),
        );
    for &number in numbers {
        app.job(SyncPullRequest {
            workspace_id: workspace.id,
            code_host_id: host.id,
            installation_id: 101,
            repository_id: 201,
            path: "acme/api".into(),
            number,
        })
        .await
        .assert_succeeded();
    }

    LinkedIssue {
        url: issue_url("acme", &project, &issue),
        backlog: issue["status_id"].clone(),
        owner,
        project,
        done: json!(done.id),
        _github: github,
    }
}

async fn deliver_pull(app: &Application, number: i32, action: &str, merged: bool) {
    let delivery = json!({
        "action": action, "number": number, "sender": {"login": "octocat"},
        "installation": {"id": 101}, "repository": {"id": 201, "full_name": "acme/api"},
        "pull_request": {"number": number, "title": "DEN-1 Retry webhooks", "merged": merged,
            "merged_by": {"login": "octocat"}, "merged_at": "2026-12-19T12:00:00Z",
            "closed_at": "2026-12-19T12:00:00Z"},
    });
    signed_delivery(app, "pull_request", delivery.to_string())
        .await
        .assert_status(202);
}

async fn merge_pull(app: &Application, number: i32) {
    deliver_pull(app, number, "closed", true).await;
    work_queue(app).await;
    app.travel(30.seconds());
    work_queue(app).await;
}

// GIVEN DEN-1 with one linked pull request
// WHEN GitHub reports its merge before the stored state changes
// THEN DEN-1 is Done and its activity names GitHub
// AND a redelivery leaves DEN-1 reopened after a person moves it back.
#[laravel::test(app = configured_app)]
async fn a_merge_closes_the_issue_once(app: Application) {
    let linked = an_issue_with_open_pulls(&app, &[1], false).await;

    merge_pull(&app, 1).await;
    assert_eq!(linked.status(&app).await, linked.done);
    let activity = app
        .get(format!("{}/activity", linked.url))
        .acting_as(&linked.owner)
        .await
        .assert_ok()
        .json();
    let moved = activity
        .as_array()
        .unwrap()
        .iter()
        .find(|entry| entry["data"]["field"] == "status_id")
        .unwrap();
    assert_eq!(moved["actor_name"], "GitHub");

    app.patch(&linked.url)
        .json(json!({ "status_id": linked.backlog }))
        .acting_as(&linked.owner)
        .await
        .assert_ok();
    merge_pull(&app, 1).await;
    assert_eq!(linked.status(&app).await, linked.backlog);
}

// GIVEN one pull request linked to four issues with open, failed, passed or unenforced criteria
// WHEN GitHub delivers the same merge twice
// THEN only the issues with passed or unenforced criteria move to Done
// AND each issue records one merge with the reason attached only when closure is blocked
// AND a person can still move a blocked issue to Done.
#[laravel::test(app = configured_app)]
async fn a_merge_checks_required_criteria_for_each_linked_issue(app: Application) {
    let linked = an_issue_with_open_pulls(&app, &[1], false).await;
    let other = a_project(&app, "acme", &linked.owner, "OPT").await;
    let other_id = other["project_id"].as_str().unwrap();
    app.patch(format!("/api/workspaces/acme/projects/{other_id}"))
        .json(json!({ "require_passed_criteria": false }))
        .acting_as(&linked.owner)
        .await
        .assert_ok();

    let failed = an_issue(&app, "acme", &linked.project, &linked.owner, "Failed check").await;
    let passed = an_issue(&app, "acme", &linked.project, &linked.owner, "Passed check").await;
    let unenforced = an_issue(&app, "acme", &other, &linked.owner, "Optional check").await;
    let cases = [
        ("DEN-1", linked.url.clone(), "open", true),
        ("DEN-2", issue_url("acme", &linked.project, &failed), "failed", true),
        ("DEN-3", issue_url("acme", &linked.project, &passed), "passed", false),
        ("OPT-1", issue_url("acme", &other, &unenforced), "open", false),
    ];
    for (_, url, status, _) in &cases {
        app.post(format!("{url}/criteria"))
            .json(json!({ "text": "Retries stop after 3 attempts", "status": status }))
            .acting_as(&linked.owner)
            .await
            .assert_created();
    }

    let delivery = json!({
        "action": "closed", "number": 1,
        "installation": {"id": 101}, "repository": {"id": 201, "full_name": "acme/api"},
        "pull_request": {"number": 1, "title": "DEN-1 DEN-2 DEN-3 OPT-1 Retry webhooks", "merged": true,
            "merged_by": {"login": "octocat"}, "merged_at": "2026-12-19T12:00:00Z"},
    });
    for _ in 0..2 {
        signed_delivery(&app, "pull_request", delivery.to_string())
            .await
            .assert_status(202);
    }
    work_queue(&app).await;
    app.travel(30.seconds());
    work_queue(&app).await;

    let other_id = other_id.parse::<Uuid>().unwrap();
    let other_done =
        Status::first_where(Status::project_id.eq(other_id) & Status::category.eq(StatusCategory::Completed))
            .await
            .unwrap()
            .unwrap();
    let expected_statuses = [
        linked.backlog.clone(),
        linked.backlog.clone(),
        linked.done.clone(),
        json!(other_done.id),
    ];
    for ((key, url, _, blocked), expected_status) in cases.into_iter().zip(expected_statuses) {
        let activity = app
            .get(format!("{url}/activity"))
            .acting_as(&linked.owner)
            .await
            .assert_ok()
            .json();
        let mut merges = activity
            .as_array()
            .unwrap()
            .iter()
            .filter(|entry| entry["kind"] == "pull_request.merged");
        let merge = merges.next().unwrap();
        assert!(merges.next().is_none());
        assert_eq!(merge["actor_name"], "GitHub");
        assert_eq!(merge["data"]["blocked_by_criteria"].as_bool().unwrap_or(false), blocked);
        let issue = app
            .get(format!("/api/workspaces/acme/issues/{key}"))
            .acting_as(&linked.owner)
            .await
            .assert_ok()
            .json();
        assert_eq!(issue["status_id"], expected_status, "{key}");
    }

    app.patch(&linked.url)
        .json(json!({ "status_id": linked.done }))
        .acting_as(&linked.owner)
        .await
        .assert_ok();
    assert_eq!(linked.status(&app).await, linked.done);
}

// GIVEN DEN-1 with two open linked pull requests
// WHEN the first one merges
// THEN DEN-1 keeps its status
// AND it is Done after the second merges, though the first is still stored as open.
#[laravel::test(app = configured_app)]
async fn the_last_merge_closes_the_issue(app: Application) {
    let linked = an_issue_with_open_pulls(&app, &[1, 2], false).await;

    merge_pull(&app, 1).await;
    assert_eq!(linked.status(&app).await, linked.backlog);

    merge_pull(&app, 2).await;
    assert_eq!(linked.status(&app).await, linked.done);
}

// GIVEN DEN-1 with one open and one draft pull request
// WHEN the first pull request merges
// THEN DEN-1 keeps its status while the draft is outstanding
// AND it still keeps its status when the draft closes without a merge.
#[laravel::test(app = configured_app)]
async fn a_draft_blocks_auto_close_and_a_close_without_merge_keeps_the_issue_open(app: Application) {
    let linked = an_issue_with_open_pulls(&app, &[1, 2], true).await;

    merge_pull(&app, 1).await;
    assert_eq!(linked.status(&app).await, linked.backlog);

    // Let sync observe the closed state before GitHub delivers the close event.
    deliver_pull(&app, 2, "synchronize", false).await;
    app.travel(30.seconds());
    work_queue(&app).await;
    let pulls = app
        .get("/api/workspaces/acme/issues/DEN-1/pull-requests")
        .acting_as(&linked.owner)
        .await
        .assert_ok()
        .json();
    assert!(
        pulls["pull_requests"]
            .as_array()
            .unwrap()
            .iter()
            .any(|pull| { pull["number"] == 2 && pull["state"] == "closed" })
    );

    deliver_pull(&app, 2, "closed", false).await;
    work_queue(&app).await;
    assert_eq!(linked.status(&app).await, linked.backlog);

    let activity = app
        .get(format!("{}/activity", linked.url))
        .acting_as(&linked.owner)
        .await
        .assert_ok()
        .json();
    assert!(
        activity
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| { entry["kind"] == "pull_request.closed" && entry["data"]["number"] == 2 })
    );
}

// GIVEN project DEN with "Close on PR merge" off
// WHEN the only linked pull request of DEN-1 merges
// THEN DEN-1 keeps its status.
#[laravel::test(app = configured_app)]
async fn a_project_can_keep_issues_open_on_merge(app: Application) {
    let linked = an_issue_with_open_pulls(&app, &[1], false).await;
    let project_id = linked.project["project_id"].as_str().unwrap();
    app.patch(format!("/api/workspaces/acme/projects/{project_id}"))
        .json(json!({ "close_on_merge": false }))
        .acting_as(&linked.owner)
        .await
        .assert_ok()
        .assert_json(json!({ "close_on_merge": false }));

    merge_pull(&app, 1).await;
    assert_eq!(linked.status(&app).await, linked.backlog);
}

// Links follow GitHub: lost access ends them, and a rename changes the path.
// GIVEN repositories 201 and 202 of one GitHub account, both linked to the project PAY
// WHEN GitHub reports that its app lost 201, then sends an outdated name for 202, then renames the account
// THEN the project lists only 202, under the name GitHub gives at that moment
#[laravel::test(app = configured_app)]
async fn linked_repositories_follow_access_and_renames(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let host = code_host(workspace.id).await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    let project_id: Uuid = project["project_id"].as_str().unwrap().parse().unwrap();
    for (host_repository_id, path) in [(201, "acme/api"), (202, "acme/web")] {
        create!(Repository {
            workspace_id: workspace.id,
            code_host_id: host.id,
            host_repository_id,
            path,
            project_id,
        })
        .await
        .unwrap();
    }

    let expires_at = laravel::now().plus(1.hour()).timestamp();
    let listed = |path: &str| json!({ "total_count": 1, "repositories": [{ "id": 202, "full_name": path }] });
    let _github = client::fake()
        .prevent_stray_requests()
        .with(
            INSTALLATION_TOKEN_URL,
            json!({ "token": "fixture-token", "expires_at": expires_at }),
        )
        .with(
            "api.github.com/installation/repositories?*",
            client::sequence()
                .push(listed("acme/site"))
                .push(listed("acme-labs/site")),
        );

    let body = json!({
        "action": "removed", "installation": { "id": 101 },
        "repositories_removed": [{ "id": 201, "full_name": "acme/api" }],
    });
    signed_delivery(&app, "installation_repositories", body.to_string())
        .await
        .assert_status(202);
    let outdated = json!({
        "action": "edited", "installation": { "id": 101 },
        "repository": { "id": 202, "full_name": "acme/old" },
    });
    let renamed_account = json!({ "action": "renamed", "installation": { "id": 101 } });
    for (event, body, path) in [
        ("repository", outdated, "acme/site"),
        ("installation_target", renamed_account, "acme-labs/site"),
    ] {
        signed_delivery(&app, event, body.to_string()).await.assert_status(202);
        app.travel(2.seconds());
        work_queue(&app).await;

        let projects = app
            .get("/api/workspaces/acme/projects")
            .acting_as(&owner)
            .await
            .assert_ok()
            .json();
        let paths: Vec<&Value> = projects[0]["repositories"]
            .as_array()
            .unwrap()
            .iter()
            .map(|repository| &repository["path"])
            .collect();
        assert_eq!(paths, [path], "{event}");
    }
}

struct FailedCi {
    workspace_id: Uuid,
    code_host_id: Uuid,
    newest_session_id: Uuid,
    _github: client::HttpFake,
}

impl FailedCi {
    async fn sync(&self, app: &Application) {
        app.job(SyncPullRequest {
            workspace_id: self.workspace_id,
            code_host_id: self.code_host_id,
            installation_id: 101,
            repository_id: 201,
            path: "acme/api".into(),
            number: 1,
        })
        .await
        .assert_succeeded();
    }
}

async fn wake_on_ci_errors(is_on: bool) {
    db::query!("UPDATE projects SET wake_on_ci_errors = {is_on}")
        .statement()
        .await
        .unwrap();
}

// The first fetch puts the head in `head_repository_id`, later ones in the base repository.
async fn a_pull_with_failed_ci(
    app: &Application,
    head_repository_id: i64,
    head_branch: &str,
    annotation: &str,
) -> FailedCi {
    a_pull_with_ci(app, head_repository_id, head_branch, annotation, "failure").await
}

async fn a_pull_with_ci(
    app: &Application,
    head_repository_id: i64,
    head_branch: &str,
    annotation: &str,
    conclusion: &str,
) -> FailedCi {
    let owner = a_user("owner@example.test").await;
    let workspace = a_workspace(&owner, "acme").await;
    let host = code_host(workspace.id).await;
    let project = a_project(app, "acme", &owner, "DEN").await;
    let issue = an_issue(app, "acme", &project, &owner, "Retry webhooks").await;
    let agent = an_agent_with_runner(&workspace, "Builder", "online").await;
    wake_on_ci_errors(true).await;

    let mut newest_session_id = Uuid::nil();
    for closed_at in [None, Some(laravel::now().timestamp())] {
        newest_session_id = create!(AgentSession {
            workspace_id: workspace.id,
            agent_id: agent.id,
            issue_id: issue["issue_id"].as_str().unwrap().parse::<Uuid>().unwrap(),
            started_by_id: owner.id,
            title: "DEN-1",
            status: closed_at.map_or(SessionStatus::Idle, |_| SessionStatus::Closed),
            closed_at,
            last_activity_at: laravel::now(),
            started_at: laravel::now(),
        })
        .await
        .unwrap()
        .id;
    }
    create!(SessionEntry {
        workspace_id: workspace.id,
        session_id: newest_session_id,
        kind: SessionEntryKind::Prompt,
        author_id: owner.id,
        body: json!({ "text": "Start on this" }),
        sent_at: Some(laravel::now().timestamp()),
        queue_position: 0,
    })
    .await
    .unwrap();

    let mut same_repository = github_pull(1, "DEN-1 Retry webhooks");
    same_repository["head"]["repo"] = json!({"id": 201, "full_name": "acme/api"});
    same_repository["head"]["ref"] = json!(head_branch);
    same_repository["base"]["ref"] = json!("release");
    same_repository["base"]["repo"]["default_branch"] = json!("main");
    let mut first = same_repository.clone();
    first["head"]["repo"]["id"] = json!(head_repository_id);
    let expires_at = laravel::now().plus(1.hour()).timestamp();
    let commit = format!("api.github.com/repos/acme/api/commits/{HEAD_SHA}");
    let github = client::fake()
        .prevent_stray_requests()
        .with(
            INSTALLATION_TOKEN_URL,
            json!({"token": "fixture-token", "expires_at": expires_at}),
        )
        .with(PR_URL, client::sequence().push(first).when_empty(same_repository))
        .with(
            &format!("{commit}/{CHECK_RUNS_QUERY}"),
            json!({"total_count": 1, "check_runs": [{"id": 7, "status": "completed", "conclusion": conclusion}]}),
        )
        .with(
            &format!("{commit}/status"),
            json!({"total_count": 0, "state": "pending"}),
        )
        .with(
            "api.github.com/repos/acme/api/check-runs/7/annotations?per_page=10",
            json!([{"message": annotation}]),
        );

    FailedCi {
        workspace_id: workspace.id,
        code_host_id: host.id,
        newest_session_id,
        _github: github,
    }
}

async fn a_webhook_for_everything(workspace_id: Uuid) {
    let owner = User::first_where(User::email.eq("owner@example.test"))
        .await
        .unwrap()
        .unwrap();
    create!(Webhook {
        workspace_id,
        name: "Previews",
        url: "https://example.com",
        secret: "whsec_test".to_owned(),
        events: Json(vec!["*".to_owned()]),
        created_by: owner.id,
    })
    .await
    .unwrap();
}

async fn sent_checks() -> Vec<(String, Value)> {
    WebhookDelivery::query()
        .get()
        .await
        .unwrap()
        .into_iter()
        .filter(|delivery| delivery.event.starts_with("pull_request.ci_"))
        .map(|delivery| {
            let body = delivery.body.expect("a body");
            (delivery.event, serde_json::from_str(&body).unwrap())
        })
        .collect()
}

// GIVEN a webhook for every event and a pull request from a fork whose checks passed
// WHEN it syncs twice
// THEN one message names the commit, the branch and the issue, and says that the code is from a fork
// AND a close and a reopen before the next sync send it again
#[laravel::test(app = configured_app)]
async fn passed_checks_are_sent_once(app: Application) {
    let ci = a_pull_with_ci(&app, 999, "fix", "", "success").await;
    a_webhook_for_everything(ci.workspace_id).await;

    ci.sync(&app).await;
    ci.sync(&app).await;

    let sent = sent_checks().await;
    assert_eq!(sent.len(), 1);
    let (event, body) = &sent[0];
    assert_eq!(event, "pull_request.ci_passed");
    assert_eq!(body["issue"]["key"], "DEN-1");
    assert_eq!(body["change"]["url"], "https://github.com/acme/api/pull/1");
    assert_eq!(body["change"]["sha"], HEAD_SHA);
    assert_eq!(body["change"]["branch"], "fix");
    assert_eq!(body["change"]["is_fork"], true);

    for action in ["closed", "reopened"] {
        let delivery = json!({
            "action": action, "number": 1, "installation": {"id": 101},
            "repository": {"id": 201, "full_name": "acme/api"}, "pull_request": {},
        });
        signed_delivery(&app, "pull_request", delivery.to_string())
            .await
            .assert_status(202);
    }
    ci.sync(&app).await;
    assert_eq!(sent_checks().await.len(), 2);
}

async fn unsent_prompts() -> Vec<SessionEntry> {
    SessionEntry::query()
        .filter(SessionEntry::sent_at.is_null())
        .get()
        .await
        .unwrap()
}

async fn ci_activity() -> u64 {
    Activity::query()
        .filter(Activity::kind.eq("pull_request.ci_failed"))
        .count()
        .await
        .unwrap()
}

// GIVEN a closed newest session on DEN-1 and a pull request with a failed check run
// AND that session holds a GitHub prompt that was never sent
// WHEN the pull request syncs twice
// THEN only the new prompt can run, and it names the branch to push
// AND the older session gets none
// AND a webhook gets one message.
#[laravel::test(app = configured_app)]
async fn a_ci_failure_prompts_the_newest_session_once(app: Application) {
    let ci = a_pull_with_failed_ci(&app, 201, "fix", "Process completed with exit code 1.").await;

    let github = User::first_where(User::email.eq("github@service.invalid"))
        .await
        .unwrap()
        .unwrap();
    create!(SessionEntry {
        workspace_id: ci.workspace_id,
        session_id: ci.newest_session_id,
        kind: SessionEntryKind::Prompt,
        author_id: github.id,
        body: json!({ "text": "Left unsent at the close", "attachments": [] }),
        queue_position: 1,
    })
    .await
    .unwrap();

    a_webhook_for_everything(ci.workspace_id).await;
    ci.sync(&app).await;
    let session = AgentSession::find_or_fail(ci.newest_session_id).await.unwrap();
    let key = RunnerKey {
        workspace_id: ci.workspace_id,
        user_id: session.agent_id,
    };
    let registry = laravel::resolve::<RunnerRegistry>().await.unwrap();
    let (sender, _closed) = tokio::sync::mpsc::channel(1);
    let generation = registry.register(key.clone(), sender);
    let sent = dispatch(&key, generation, 1).await.unwrap();
    assert_eq!(sent.prompts.len(), 1);
    assert!(sent.prompts[0].text.contains("acme/api#1"));
    db::query!("UPDATE session_entries SET sent_at = now() WHERE dispatched_at IS NOT NULL")
        .statement()
        .await
        .unwrap();
    assert!(dispatch(&key, generation, 1).await.unwrap().prompts.is_empty());
    ci.sync(&app).await;

    let prompts = SessionEntry::query()
        .filter(SessionEntry::kind.eq(SessionEntryKind::Prompt))
        .get()
        .await
        .unwrap();
    assert_eq!(prompts.len(), 3);
    assert!(prompts.iter().all(|prompt| prompt.session_id == ci.newest_session_id));
    assert!(prompts.iter().any(|prompt| {
        prompt.body["pull_request"] == json!({ "host_repository_id": 201, "number": 1, "branch": "fix" })
    }));
    assert_eq!(session.status, SessionStatus::Idle);
    assert_eq!(ci_activity().await, 1);
    let sent = sent_checks().await;
    assert_eq!(sent.len(), 1);
    assert_eq!(sent[0].0, "pull_request.ci_failed");
}

// GIVEN a closed session on DEN-1 that holds a member's answer and an older message, neither ever sent
// WHEN a pull request with a failed check run syncs
// THEN the answer goes to the runner first, and the older message stays on hold
#[laravel::test(app = configured_app)]
async fn a_ci_failure_sends_a_waiting_answer_first(app: Application) {
    let ci = a_pull_with_failed_ci(&app, 201, "fix", "Process completed with exit code 1.").await;
    let session = AgentSession::find_or_fail(ci.newest_session_id).await.unwrap();
    let question = json!({ "entry_id": session.id, "text": "Which currency?" });
    for (position, body) in [
        json!({ "text": "EUR", "attachments": [], "question": question }),
        json!({ "text": "Left unsent at the close", "attachments": [] }),
    ]
    .into_iter()
    .enumerate()
    {
        create!(SessionEntry {
            workspace_id: ci.workspace_id,
            session_id: session.id,
            kind: SessionEntryKind::Prompt,
            author_id: session.started_by_id,
            body,
            queue_position: position as i32 + 1,
        })
        .await
        .unwrap();
    }

    ci.sync(&app).await;
    let key = RunnerKey {
        workspace_id: ci.workspace_id,
        user_id: session.agent_id,
    };
    let registry = laravel::resolve::<RunnerRegistry>().await.unwrap();
    let (sender, _closed) = tokio::sync::mpsc::channel(1);
    let generation = registry.register(key.clone(), sender);
    let mut sent = Vec::new();
    for _ in 0..3 {
        let prompts = dispatch(&key, generation, 1).await.unwrap().prompts;
        sent.extend(prompts.into_iter().map(|prompt| prompt.text));
        db::query!("UPDATE session_entries SET sent_at = now() WHERE dispatched_at IS NOT NULL")
            .statement()
            .await
            .unwrap();
    }

    assert_eq!(sent.len(), 2);
    assert!(sent[0].ends_with("EUR"), "{sent:?}");
    assert!(sent[1].contains("acme/api#1"), "{sent:?}");
}

// GIVEN a session of Builder on DEN-1 and a newer one of "Scout" whose only prompt was never sent
// WHEN a pull request with a failed check run syncs
// THEN Builder's session gets the CI prompt
#[laravel::test(app = configured_app)]
async fn a_ci_failure_skips_a_session_that_never_started(app: Application) {
    let ci = a_pull_with_failed_ci(&app, 201, "fix", "Process completed with exit code 1.").await;
    let builders = AgentSession::find_or_fail(ci.newest_session_id).await.unwrap();
    let scout = a_user("scout@example.test").await;
    let unstarted = create!(AgentSession {
        workspace_id: ci.workspace_id,
        agent_id: scout.id,
        issue_id: builders.issue_id,
        started_by_id: builders.started_by_id,
        title: "DEN-1",
        status: SessionStatus::Idle,
        last_activity_at: laravel::now(),
        started_at: laravel::now(),
    })
    .await
    .unwrap();
    create!(SessionEntry {
        workspace_id: ci.workspace_id,
        session_id: unstarted.id,
        kind: SessionEntryKind::Prompt,
        author_id: scout.id,
        body: json!({ "text": "Not sent yet" }),
        queue_position: 0,
    })
    .await
    .unwrap();

    ci.sync(&app).await;

    let prompts = unsent_prompts().await;
    assert!(prompts.iter().any(|prompt| prompt.session_id == ci.newest_session_id));
}

// The prompt's branch is what the runner lets the agent push.
// GIVEN a pull request from the default branch "main" into "release" with a failed check run
// WHEN it syncs
// THEN the prompt names no branch
#[laravel::test(app = configured_app)]
async fn a_ci_prompt_never_names_the_default_branch(app: Application) {
    let ci = a_pull_with_failed_ci(&app, 201, "main", "Process completed with exit code 1.").await;

    ci.sync(&app).await;

    let prompts = unsent_prompts().await;
    assert_eq!(prompts.len(), 1);
    assert!(prompts[0].body.get("pull_request").is_none());
}

// GIVEN a failed check run that GitHub did not start because of billing
// WHEN the pull request syncs
// THEN no session gets a prompt
// AND the issue records nothing.
#[laravel::test(app = configured_app)]
async fn a_billing_failure_wakes_nobody(app: Application) {
    let annotation = "The job was not started because recent account payments have failed.";
    let ci = a_pull_with_failed_ci(&app, 201, "fix", annotation).await;

    ci.sync(&app).await;

    assert!(unsent_prompts().await.is_empty());
    assert_eq!(ci_activity().await, 0);
}

// GIVEN a pull request from a fork with a failed check run
// WHEN it syncs, and again from the same repository with "wake_on_ci_errors" off
// THEN no session gets a prompt.
#[laravel::test(app = configured_app)]
async fn a_fork_or_a_switched_off_project_wakes_nobody(app: Application) {
    let ci = a_pull_with_failed_ci(&app, 999, "fix", "Process completed with exit code 1.").await;

    ci.sync(&app).await;
    wake_on_ci_errors(false).await;
    ci.sync(&app).await;

    assert!(unsent_prompts().await.is_empty());
}

// GIVEN a deleted workspace with a GitHub installation
// WHEN GitHub reports a pull request, and again after a restore
// THEN only the second report records activity
// AND an installation event still applies while the workspace is deleted
#[laravel::test(app = configured_app)]
async fn a_deleted_workspace_records_no_pull_requests(app: Application) {
    let owner = a_user("owner@example.test").await;
    let workspace = a_workspace(&owner, "acme").await;
    let host = code_host(workspace.id).await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "Retry webhooks").await;
    let delivery = json!({
        "action": "opened", "number": 88,
        "installation": {"id": 101}, "repository": {"id": 201, "full_name": "acme/api"},
        "pull_request": {"number": 88, "title": "DEN-1 Retry webhooks",
            "user": {"login": "octocat"}, "created_at": "2026-12-19T12:00:00Z"},
    })
    .to_string();
    let opened = || {
        Activity::query()
            .filter(Activity::kind.eq("pull_request.opened"))
            .count()
    };
    app.delete("/api/workspaces/acme")
        .acting_as(&owner)
        .await
        .assert_no_content();

    signed_delivery(&app, "pull_request", delivery.clone())
        .await
        .assert_status(202);
    work_queue(&app).await;
    assert_eq!(opened().await.expect("a count"), 0);
    for action in ["suspend", "unsuspend"] {
        let installation = json!({ "action": action, "installation": {"id": 101} });
        signed_delivery(&app, "installation", installation.to_string())
            .await
            .assert_status(202);
        let state = CodeHost::find_or_fail(host.id).await.expect("a host").state;
        assert_eq!(state == CodeHostState::Active, action == "unsuspend");
    }

    app.post("/api/workspaces/acme/restore")
        .acting_as(&owner)
        .await
        .assert_no_content();
    signed_delivery(&app, "pull_request", delivery).await.assert_status(202);
    work_queue(&app).await;

    assert_eq!(opened().await.expect("a count"), 1);
}

const PERMISSION_URL: &str = "api.github.com/repos/acme/api/collaborators/octocat/permission";
const REVIEW_COMMENTS_URL: &str =
    "api.github.com/repos/acme/api/pulls/1/comments?sort=created&direction=desc&per_page=50";

// DEN-1 with an agent's idle session, reviews switched on, and acme/api linked to its project.
async fn a_reviewable_issue(app: &Application) -> (Uuid, Uuid) {
    let owner = a_user("owner@example.test").await;
    let workspace = a_workspace(&owner, "acme").await;
    let host = code_host(workspace.id).await;
    let project = a_project(app, "acme", &owner, "DEN").await;
    let issue = an_issue(app, "acme", &project, &owner, "Retry webhooks").await;
    let agent = an_agent_with_runner(&workspace, "Builder", "online").await;
    db::query!("UPDATE projects SET wake_on_reviews = true")
        .statement()
        .await
        .unwrap();
    create!(Repository {
        workspace_id: workspace.id,
        code_host_id: host.id,
        host_repository_id: 201,
        path: "acme/api",
        project_id: project["project_id"].as_str().unwrap().parse::<Uuid>().unwrap(),
    })
    .await
    .unwrap();
    let session = create!(AgentSession {
        workspace_id: workspace.id,
        agent_id: agent.id,
        issue_id: issue["issue_id"].as_str().unwrap().parse::<Uuid>().unwrap(),
        started_by_id: owner.id,
        title: "DEN-1",
        status: SessionStatus::Idle,
        last_activity_at: laravel::now(),
        started_at: laravel::now(),
    })
    .await
    .unwrap();
    create!(SessionEntry {
        workspace_id: workspace.id,
        session_id: session.id,
        kind: SessionEntryKind::Prompt,
        author_id: owner.id,
        body: json!({ "text": "Start on this" }),
        sent_at: Some(laravel::now().timestamp()),
        queue_position: 0,
    })
    .await
    .unwrap();

    (workspace.id, session.id)
}

fn reviewed_pull() -> Value {
    let mut pull = github_pull(1, "DEN-1 Retry webhooks");
    pull["head"]["repo"] = json!({"id": 201, "full_name": "acme/api"});
    pull["head"]["ref"] = json!("fix");
    pull["base"]["repo"]["default_branch"] = json!("main");
    pull
}

async fn submit_review(app: &Application, pull: Value, access: (u16, &str), user_type: &str) {
    let expires_at = laravel::now().plus(1.hour()).timestamp();
    let comment = |review_id: u64, line: Option<u32>, body: &str| {
        json!({ "path": "src/retry.rs", "line": line, "original_line": 7, "body": body,
            "pull_request_review_id": review_id })
    };
    let _github = client::fake()
        .prevent_stray_requests()
        .with(
            INSTALLATION_TOKEN_URL,
            json!({"token": "fixture-token", "expires_at": expires_at}),
        )
        .with(PR_URL, pull)
        .with(
            PERMISSION_URL,
            client::response()
                .status(access.0)
                .json(json!({ "permission": access.1 })),
        )
        .with(
            REVIEW_COMMENTS_URL,
            json!([
                comment(99, Some(3), "From another review"),
                comment(5, None, "Outdated line"),
                comment(5, Some(12), "One\r\nTwo\u{2028}Thr\u{200b}ee"),
            ]),
        );
    let delivery = json!({
        "action": "submitted",
        "installation": {"id": 101}, "repository": {"id": 201, "full_name": "acme/api"},
        "pull_request": {"number": 1, "title": "DEN-1 Retry webhooks"},
        "review": {"id": 5, "state": "changes_requested", "body": "Stop after 3 attempts.",
            "user": {"login": "octocat", "type": user_type}},
    });

    signed_delivery(app, "pull_request_review", delivery.to_string())
        .await
        .assert_status(202);
    work_queue(app).await;
}

async fn review_activity() -> Vec<Activity> {
    Activity::query()
        .filter(Activity::kind.eq("pull_request.reviewed"))
        .get()
        .await
        .unwrap()
}

// GIVEN DEN-1 with reviews switched on and a CI prompt that waits, and a draft pull request
// WHEN a writer requests changes with two comments, and GitHub delivers the review twice
// THEN the session gets one new prompt with each file, line and text, every line quoted
// AND the prompt names the branch to push
// AND the issue records one review by "octocat".
#[laravel::test(app = configured_app)]
async fn a_review_by_a_writer_prompts_the_agent_once(app: Application) {
    let (workspace_id, session_id) = a_reviewable_issue(&app).await;
    let github = User::first_where(User::email.eq("github@service.invalid"))
        .await
        .unwrap()
        .unwrap();
    create!(SessionEntry {
        workspace_id,
        session_id,
        kind: SessionEntryKind::Prompt,
        author_id: github.id,
        body: json!({ "text": "CI failed" }),
        queue_position: 1,
    })
    .await
    .unwrap();
    let mut draft = reviewed_pull();
    draft["draft"] = json!(true);

    for _ in 0..2 {
        submit_review(&app, draft.clone(), (200, "write"), "User").await;
    }

    let prompts = SessionEntry::query()
        .order_by(SessionEntry::queue_position.asc())
        .get()
        .await
        .unwrap();
    assert_eq!(prompts.len(), 3);
    let text = prompts[2].body["text"].as_str().unwrap();
    let quoted =
        "> Stop after 3 attempts.\n\n> src/retry.rs:12\n> One\n> Two\n> Three\n\n> src/retry.rs:7\n> Outdated line\n\n";
    assert!(text.contains(quoted), "{text}");
    assert!(!text.contains("From another review"));
    assert_eq!(
        prompts[2].body["pull_request"],
        json!({ "host_repository_id": 201, "number": 1, "branch": "fix" })
    );
    let activity = review_activity().await;
    assert_eq!(activity.len(), 1);
    assert_eq!(activity[0].data["login"], "octocat");
}

// A review is an instruction from a stranger until each of these is checked.
// GIVEN DEN-1 with reviews switched on and acme/api linked to its project
// WHEN the reviewer has "read", "none" or no access or is a bot, the pull request is from a fork,
//   closed or merged, the switch is off, or the repository is not linked
// THEN no session gets a prompt
// AND the issue records nothing.
#[laravel::test(app = configured_app)]
async fn an_unchecked_review_wakes_nobody(app: Application) {
    a_reviewable_issue(&app).await;
    let changed = |field: &str, value: Value| {
        let mut pull = reviewed_pull();
        *pull.pointer_mut(field).unwrap() = value;
        pull
    };
    let mut merged = changed("/state", json!("closed"));
    merged["merged"] = json!(true);
    let assert_asleep = async |case: &str| {
        assert!(unsent_prompts().await.is_empty(), "{case}");
        assert!(review_activity().await.is_empty(), "{case}");
    };

    for (case, pull, access, user_type) in [
        ("read access", reviewed_pull(), (200, "read"), "User"),
        ("no access", reviewed_pull(), (200, "none"), "User"),
        ("unknown collaborator", reviewed_pull(), (404, "none"), "User"),
        ("a bot", reviewed_pull(), (200, "write"), "Bot"),
        ("a fork", changed("/head/repo/id", json!(999)), (200, "write"), "User"),
        ("closed", changed("/state", json!("closed")), (200, "write"), "User"),
        ("merged", merged, (200, "write"), "User"),
    ] {
        submit_review(&app, pull, access, user_type).await;
        assert_asleep(case).await;
    }

    db::query!("UPDATE projects SET wake_on_reviews = false")
        .statement()
        .await
        .unwrap();
    submit_review(&app, reviewed_pull(), (200, "write"), "User").await;
    assert_asleep("switched off").await;

    db::query!("UPDATE projects SET wake_on_reviews = true")
        .statement()
        .await
        .unwrap();
    db::query!("UPDATE repositories SET project_id = NULL")
        .statement()
        .await
        .unwrap();
    submit_review(&app, reviewed_pull(), (200, "write"), "User").await;
    assert_asleep("not linked").await;
}
