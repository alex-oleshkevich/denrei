#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared MCP helpers are used by other test files")]
#[path = "common/mcp.rs"]
mod mcp;

use app::actions::issues::purge_deleted_issues;
use app::models::User;
use http::{a_project, a_workspace_with_member, an_api_key, an_issue, issue_url, statuses_url};
use laravel::db::{self};
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use mcp::tool;
use roster::a_user;
use serde_json::{Value, json};

const TEXT_LIMIT: usize = 500;
const CRITERIA_LIMIT: usize = 50;

fn criteria_url(project: &Value, issue: &Value) -> String {
    format!("{}/criteria", issue_url("acme", project, issue))
}

fn criterion_url(project: &Value, issue: &Value, criterion: &Value) -> String {
    format!(
        "{}/{}",
        criteria_url(project, issue),
        criterion["criterion_id"].as_str().expect("a criterion id")
    )
}

async fn add(app: &Application, project: &Value, issue: &Value, user: &User, body: Value) -> TestResponse {
    app.post(criteria_url(project, issue)).json(body).acting_as(user).await
}

async fn criteria_of(app: &Application, project: &Value, issue: &Value, user: &User) -> Vec<Value> {
    let view: Value = app
        .get(criteria_url(project, issue))
        .acting_as(user)
        .await
        .assert_ok()
        .json();
    view["criteria"].as_array().expect("a list").clone()
}

fn texts(criteria: &[Value]) -> Vec<&str> {
    criteria
        .iter()
        .map(|criterion| criterion["text"].as_str().expect("a text"))
        .collect()
}

async fn criterion_rows() -> i64 {
    db::query!("SELECT count(*) FROM acceptance_criteria")
        .scalar::<i64>()
        .await
        .expect("a count")
        .unwrap_or(0)
}

async fn activity_count(kind: &str) -> i64 {
    db::query!("SELECT count(*) FROM activity WHERE kind = {kind}")
        .scalar::<i64>()
        .await
        .expect("a count")
        .unwrap_or(0)
}

async fn three_criteria(app: &Application, project: &Value, issue: &Value, user: &User) -> Vec<Value> {
    for text in ["One", "Two", "Three"] {
        add(app, project, issue, user, json!({ "text": text }))
            .await
            .assert_created();
    }

    criteria_of(app, project, issue, user).await
}

// AC 2
// GIVEN an issue
// WHEN two criteria are posted, the first with spaces around its text
// THEN both replies are 201 and the list holds them open, trimmed, in order
#[laravel::test]
async fn criteria_are_added_trimmed_open_and_in_order(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;

    add(
        &app,
        &project,
        &issue,
        &member,
        json!({ "text": "  Shows the receipt  " }),
    )
    .await
    .assert_created();
    add(&app, &project, &issue, &member, json!({ "text": "Totals match" }))
        .await
        .assert_created();

    let listed = criteria_of(&app, &project, &issue, &member).await;
    assert_eq!(texts(&listed), ["Shows the receipt", "Totals match"]);
    assert!(listed.iter().all(|criterion| criterion["status"] == "open"));
    assert_eq!(activity_count("criterion.added").await, 2);
}

// AC 3
// GIVEN an issue
// WHEN a criterion has an empty text, 501 characters, or a newline
// THEN each reply is 422 on text and no row exists
#[laravel::test]
async fn a_criterion_text_is_one_line_of_one_to_500_characters(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;

    for text in [String::new(), "a".repeat(TEXT_LIMIT + 1), "a\nb".to_owned()] {
        add(&app, &project, &issue, &member, json!({ "text": text }))
            .await
            .assert_unprocessable()
            .assert_invalid(&["text"]);
    }
    add(
        &app,
        &project,
        &issue,
        &member,
        json!({ "text": "a".repeat(TEXT_LIMIT) }),
    )
    .await
    .assert_created();

    assert_eq!(criterion_rows().await, 1);
}

// AC 5
// GIVEN an issue with 50 criteria
// WHEN one more is posted
// THEN the reply is 422 with the cap message and 50 rows remain
#[laravel::test]
async fn an_issue_holds_at_most_fifty_criteria(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    for number in 0..CRITERIA_LIMIT {
        add(&app, &project, &issue, &member, json!({ "text": format!("C{number}") }))
            .await
            .assert_created();
    }

    let refused: Value = add(&app, &project, &issue, &member, json!({ "text": "One more" }))
        .await
        .assert_unprocessable()
        .json();

    assert_eq!(
        refused["errors"]["text"][0],
        "This issue has too many acceptance criteria."
    );
    assert_eq!(criterion_rows().await, CRITERIA_LIMIT as i64);
}

// AC 7
// GIVEN an open criterion
// WHEN it is marked passed, then marked passed again
// THEN both replies are 200, it is passed, and one criterion.marked activity exists
#[laravel::test]
async fn marking_a_criterion_records_one_activity_for_a_real_change(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let criteria = three_criteria(&app, &project, &issue, &member).await;
    let first = &criteria[0];

    for _ in 0..2 {
        app.patch(criterion_url(&project, &issue, first))
            .json(json!({ "status": "passed" }))
            .acting_as(&member)
            .await
            .assert_ok();
    }

    assert_eq!(
        criteria_of(&app, &project, &issue, &member).await[0]["status"],
        "passed"
    );
    assert_eq!(activity_count("criterion.marked").await, 1);
    let criterion_id = first["criterion_id"].as_str().expect("an id");
    let data = db::query!("SELECT data FROM activity WHERE kind = 'criterion.marked'")
        .scalar::<Value>()
        .await
        .expect("an activity")
        .expect("a row");
    assert_eq!(
        data,
        json!({ "criterion_id": criterion_id, "text": "One", "from": "open", "to": "passed" })
    );
}

// AC 11
// GIVEN a criterion of DEN-2
// WHEN it is patched or deleted through DEN-1's URL
// THEN both replies are 404 and it does not change
#[laravel::test]
async fn a_criterion_of_another_issue_is_not_found(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let first = an_issue(&app, "acme", &project, &member, "First").await;
    let second = an_issue(&app, "acme", &project, &member, "Second").await;
    let foreign = three_criteria(&app, &project, &second, &member).await;
    let through_first = criterion_url(&project, &first, &foreign[0]);

    app.patch(&through_first)
        .json(json!({ "status": "passed" }))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.delete(&through_first).acting_as(&member).await.assert_not_found();

    let listed = criteria_of(&app, &project, &second, &member).await;
    assert_eq!(texts(&listed), ["One", "Two", "Three"]);
    assert_eq!(listed[0]["status"], "open");
}

// AC 12
// GIVEN a user who is not a member, and the slug of another workspace
// WHEN they read, add, patch and delete
// THEN every reply is 404
#[laravel::test]
async fn outsiders_get_not_found(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let criteria = three_criteria(&app, &project, &issue, &member).await;
    let outsider = a_user("outsider@example.com").await;
    let url = criteria_url(&project, &issue);
    let one = criterion_url(&project, &issue, &criteria[0]);
    let other_workspace = url.replace("/acme/", "/elsewhere/");

    app.get(&url).acting_as(&outsider).await.assert_not_found();
    app.post(&url)
        .json(json!({ "text": "X" }))
        .acting_as(&outsider)
        .await
        .assert_not_found();
    app.patch(&one)
        .json(json!({ "status": "passed" }))
        .acting_as(&outsider)
        .await
        .assert_not_found();
    app.delete(&one).acting_as(&outsider).await.assert_not_found();
    app.get(&other_workspace).acting_as(&member).await.assert_not_found();

    assert_eq!(criterion_rows().await, 3);
}

// AC 14
// GIVEN a key limited to PAY and a read-only key
// WHEN the limited key reads and adds on a PAY and a WEB issue, and the read key reads and adds
// THEN PAY gives 200 and 201, WEB gives 404, the read key reads 200 and adds 403
#[laravel::test]
async fn keys_are_limited_by_project_and_by_scope(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let web = a_project(&app, "acme", &member, "WEB").await;
    let pay_issue = an_issue(&app, "acme", &pay, &member, "Pay").await;
    let web_issue = an_issue(&app, "acme", &web, &member, "Web").await;
    let limited: Value = app
        .post("/api/workspaces/acme/connections")
        .json(json!({ "name": "CI", "scope": "write", "project_ids": [pay["project_id"]] }))
        .acting_as(&member)
        .await
        .assert_created()
        .json();
    let limited = limited["token"].as_str().expect("a token").to_owned();
    let reader = an_api_key(&app, &member, "read").await;

    app.get(criteria_url(&pay, &pay_issue))
        .token(&limited)
        .await
        .assert_ok();
    app.post(criteria_url(&pay, &pay_issue))
        .token(&limited)
        .json(json!({ "text": "A" }))
        .await
        .assert_created();
    app.get(criteria_url(&web, &web_issue))
        .token(&limited)
        .await
        .assert_not_found();
    app.post(criteria_url(&web, &web_issue))
        .token(&limited)
        .json(json!({ "text": "A" }))
        .await
        .assert_not_found();
    app.get(criteria_url(&web, &web_issue)).token(&reader).await.assert_ok();
    app.post(criteria_url(&web, &web_issue))
        .token(&reader)
        .json(json!({ "text": "A" }))
        .await
        .assert_forbidden();
    assert_eq!(criterion_rows().await, 1);
}

// AC 18
// GIVEN an issue with criteria, trashed over 30 days ago
// WHEN the purge runs
// THEN its criteria rows are gone
#[laravel::test]
async fn purging_an_issue_removes_its_criteria(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    three_criteria(&app, &project, &issue, &member).await;
    app.delete(issue_url("acme", &project, &issue))
        .acting_as(&member)
        .await
        .assert_ok();
    db::query!("UPDATE issues SET deleted_at = now() - interval '31 days'")
        .statement()
        .await
        .expect("an old deletion");

    purge_deleted_issues().await.expect("a purge");

    app.assert_database_empty("acceptance_criteria").await;
}

// AC 19
// GIVEN an issue with a failed criterion
// WHEN the issue moves to Done over REST and over MCP
// THEN both succeed
#[laravel::test]
async fn failed_criteria_do_not_block_done(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    add(
        &app,
        &project,
        &issue,
        &member,
        json!({ "text": "A", "status": "failed" }),
    )
    .await
    .assert_created();
    let statuses: Value = app
        .get(statuses_url("acme", &project))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let done = statuses
        .as_array()
        .expect("statuses")
        .iter()
        .find(|status| status["name"] == "Done")
        .expect("a Done status")["status_id"]
        .clone();

    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "status_id": done }))
        .acting_as(&member)
        .await
        .assert_ok();

    let token = an_api_key(&app, &member, "write").await;
    let second = an_issue(&app, "acme", &project, &member, "Again").await;
    add(
        &app,
        &project,
        &second,
        &member,
        json!({ "text": "B", "status": "failed" }),
    )
    .await
    .assert_created();
    let key = format!("PAY-{}", second["number"]);
    let reply = tool(&app, &token, "issue_update", json!({ "key": key, "status": "Done" })).await;
    assert_ne!(reply["isError"], true, "{reply}");
}
