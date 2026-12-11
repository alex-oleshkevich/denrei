#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[path = "common/mcp.rs"]
mod mcp;

use http::{a_project, an_api_key, an_issue, issue_url};
use laravel::testing::prelude::*;
use mcp::{LEGACY_VERSION, failure_text, rpc, tool, tool_names};
use roster::{a_user, a_workspace};
use serde_json::Value;

const CRITERIA_PER_ISSUE: usize = 50;

async fn criteria_of(app: &Application, token: &str, key: &str) -> Vec<Value> {
    let issue = tool(app, token, "issue_get", json!({ "key": key })).await;

    issue["structuredContent"]["criteria"]["criteria"]
        .as_array()
        .expect("a list")
        .clone()
}

fn texts(criteria: &[Value]) -> Vec<&str> {
    criteria
        .iter()
        .map(|criterion| criterion["text"].as_str().expect("a text"))
        .collect()
}

fn id_of(criterion: &Value) -> &str {
    criterion["criterion_id"].as_str().expect("an id")
}

// AC-20
// GIVEN a write key
// WHEN I call issue_create {project: "DEN", title: "T", type: "task", criteria: ["A", " B "]}, then issue_get
// THEN criteria.criteria = [{text: "A", status: "open"}, {text: "B", status: "open"}] in order
#[laravel::test]
async fn issue_create_takes_criteria(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;

    tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "DEN", "title": "T", "type": "task", "criteria": ["A", " B "] }),
    )
    .await;

    let criteria = criteria_of(&app, &token, "DEN-1").await;
    assert_eq!(texts(&criteria), ["A", "B"]);
    assert!(criteria.iter().all(|criterion| criterion["status"] == "open"));
}

#[laravel::test]
async fn issue_create_over_the_cap_creates_nothing(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    let texts: Vec<String> = (0..51).map(|number| format!("C{number}")).collect();

    let created = tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "DEN", "title": "T", "type": "task", "criteria": texts }),
    )
    .await;

    let listed = tool(&app, &token, "issue_list", json!({ "project": "DEN" })).await;
    assert_eq!(
        failure_text(&created),
        "text: This issue has too many acceptance criteria."
    );
    assert_eq!(
        listed["structuredContent"]["issues"].as_array().expect("issues").len(),
        0
    );
}

// AC-21
// GIVEN an issue with no criteria
// WHEN I call issue_get
// THEN criteria = {"issue_id": <id>, "criteria": []}
#[laravel::test]
async fn issue_get_shows_empty_criteria(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let issue = an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;

    let detail = tool(&app, &token, "issue_get", json!({ "key": "DEN-1" })).await;

    assert_eq!(
        detail["structuredContent"]["criteria"],
        json!({ "issue_id": issue["issue_id"], "criteria": [] })
    );
}

// AC-22
// GIVEN criteria A and B
// WHEN I call criteria_update {key, mark: [{criterion_id: A, status: "passed"}, {criterion_id: B, status: "failed"}]}
// THEN the reply has A passed and B failed, and the issue activity has two criterion.marked
#[laravel::test]
async fn criteria_are_marked(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let issue = an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "add": ["A", "B"] }),
    )
    .await;
    let before = criteria_of(&app, &token, "DEN-1").await;

    let marked = tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "mark": [
            { "criterion_id": id_of(&before[0]), "status": "passed" },
            { "criterion_id": id_of(&before[1]), "status": "failed" },
        ] }),
    )
    .await;

    let criteria = &marked["structuredContent"]["criteria"]["criteria"];
    assert_eq!(criteria[0]["status"], "passed");
    assert_eq!(criteria[1]["status"], "failed");
    let feed: Value = app
        .get(format!("{}/activity", issue_url("acme", &project, &issue)))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    let marks = feed
        .as_array()
        .expect("a feed")
        .iter()
        .filter(|row| row["kind"] == "criterion.marked")
        .count();
    assert_eq!(marks, 2);
}

// AC-23
// GIVEN criteria A and B
// WHEN I call criteria_update {key, add: ["C"], remove: [A]}
// THEN the reply order is [B, C]
#[laravel::test]
async fn criteria_are_added_and_removed_in_one_call(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "add": ["A", "B"] }),
    )
    .await;
    let before = criteria_of(&app, &token, "DEN-1").await;

    let updated = tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "add": ["C"], "remove": [id_of(&before[0])] }),
    )
    .await;

    let criteria = updated["structuredContent"]["criteria"]["criteria"]
        .as_array()
        .expect("a list");
    assert_eq!(texts(criteria), ["B", "C"]);
}

// AC-24
// GIVEN an issue
// WHEN I call criteria_update with mark status "done", and with criterion_id "x"
// THEN "status must be open, passed or failed." and "criterion_id must be an id."
#[laravel::test]
async fn bad_marks_are_refused(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    let id = "00000000-0000-0000-0000-000000000001";

    let status = tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "mark": [{ "criterion_id": id, "status": "done" }] }),
    )
    .await;
    let bad_id = tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "mark": [{ "criterion_id": "x", "status": "passed" }] }),
    )
    .await;

    assert_eq!(failure_text(&status), "status must be open, passed or failed.");
    assert_eq!(failure_text(&bad_id), "criterion_id must be an id.");
}

// AC-25
// GIVEN an issue with criteria A
// WHEN I call criteria_update {add: ["D"], mark: [{criterion_id: <random uuid>, status: "passed"}]}
// THEN "Not found." and issue_get shows no "D"
#[laravel::test]
async fn an_unknown_criterion_rolls_back_the_whole_call(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(&app, &token, "criteria_update", json!({ "key": "DEN-1", "add": ["A"] })).await;

    let refused = tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "add": ["D"], "mark": [
            { "criterion_id": "00000000-0000-0000-0000-000000000001", "status": "passed" },
        ] }),
    )
    .await;

    assert_eq!(failure_text(&refused), "Not found.");
    assert_eq!(texts(&criteria_of(&app, &token, "DEN-1").await), ["A"]);
}

// AC-26
// GIVEN an issue with 50 criteria, and a read key
// WHEN a write key calls criteria_update {add: ["E"]}, and the read key lists tools and calls criteria_update
// THEN "text: This issue has too many acceptance criteria."; the read key's list lacks criteria_update and the call is "This key is read-only."
#[laravel::test]
async fn criteria_are_capped_and_a_read_key_cannot_write(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    let read_token = an_api_key(&app, &owner, "read").await;
    let full: Vec<String> = (0..CRITERIA_PER_ISSUE).map(|number| format!("C{number}")).collect();
    tool(&app, &token, "criteria_update", json!({ "key": "DEN-1", "add": full })).await;

    let capped = tool(&app, &token, "criteria_update", json!({ "key": "DEN-1", "add": ["E"] })).await;
    let listed = rpc(&app, &read_token, LEGACY_VERSION, "tools/list", json!({})).await;
    let refused = tool(
        &app,
        &read_token,
        "criteria_update",
        json!({ "key": "DEN-1", "add": ["E"] }),
    )
    .await;

    assert_eq!(
        failure_text(&capped),
        "text: This issue has too many acceptance criteria."
    );
    assert_eq!(criteria_of(&app, &token, "DEN-1").await.len(), CRITERIA_PER_ISSUE);
    assert!(!tool_names(&listed).contains(&"criteria_update"));
    assert_eq!(failure_text(&refused), "This key is read-only.");
}
