use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use app::models::Issue;
use http::{a_project, an_api_key, issue_url};
use laravel::db;
use laravel::testing::prelude::*;
use mcp::{failure_text, tool};
use roster::{a_user, a_workspace};
use serde_json::Value;

async fn issue(app: &Application, token: &str, arguments: Value) -> Value {
    let mut arguments = arguments;
    arguments["project"] = json!("DEN");
    arguments["type"] = json!("task");

    tool(app, token, "issue_create", arguments).await["structuredContent"]["issue"].clone()
}

async fn an_epic(app: &Application, owner: &app::models::User, project: &Value, title: &str) -> String {
    app.post(format!(
        "/api/workspaces/acme/projects/{}/epics",
        project["project_id"].as_str().expect("a project id")
    ))
    .json(json!({ "title": title, "hue": "blue" }))
    .acting_as(owner)
    .await
    .assert_created()
    .json()["epic_id"]
        .as_str()
        .expect("an epic id")
        .to_owned()
}

async fn block(app: &Application, owner: &app::models::User, project: &Value, blocked: i32, blocker: i32) {
    let blocked = Issue::first_where(Issue::number.eq(blocked))
        .await
        .expect("a query")
        .expect("an issue");
    let blocker = Issue::first_where(Issue::number.eq(blocker))
        .await
        .expect("a query")
        .expect("an issue");
    let url = issue_url("acme", project, &json!({ "issue_id": blocked.id }));

    app.put(format!("{url}/relations/blocked_by/{}", blocker.id))
        .json(json!({}))
        .acting_as(owner)
        .await
        .assert_ok();
}

fn keys(result: &Value) -> Vec<&str> {
    result["structuredContent"]["issues"]
        .as_array()
        .expect("issues")
        .iter()
        .map(|issue| issue["key"].as_str().expect("a key"))
        .collect()
}

// AC-1
// GIVEN DEN-1 (Todo, low), DEN-2 (Backlog, urgent), DEN-3 (Todo) blocked by DEN-1, DEN-4 (Done),
// DEN-5 (Todo) blocked by DEN-4 (Done)
// WHEN I call issue_list {project: "DEN", filter: "ready"}
// THEN I get DEN-2, DEN-1, DEN-5 in that order; filter "blocked" gives DEN-3; "open" gives 1, 2, 3, 5
// AND filter "soon" is a tool error "filter must be open, ready or blocked."
#[laravel::test]
async fn ready_lists_unblocked_open_issues_by_priority(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    issue(
        &app,
        &token,
        json!({ "title": "One", "status": "Todo", "priority": "low" }),
    )
    .await;
    issue(
        &app,
        &token,
        json!({ "title": "Two", "status": "Backlog", "priority": "urgent" }),
    )
    .await;
    issue(&app, &token, json!({ "title": "Three", "status": "Todo" })).await;
    issue(&app, &token, json!({ "title": "Four", "status": "Done" })).await;
    issue(&app, &token, json!({ "title": "Five", "status": "Todo" })).await;
    block(&app, &owner, &project, 3, 1).await;
    block(&app, &owner, &project, 5, 4).await;

    let list = |filter: &'static str| {
        tool(
            &app,
            &token,
            "issue_list",
            json!({ "project": "DEN", "filter": filter }),
        )
    };
    let ready = list("ready").await;
    let blocked = list("blocked").await;
    let open = list("open").await;
    let refused = list("soon").await;

    assert_eq!(keys(&ready), ["DEN-2", "DEN-1", "DEN-5"]);
    assert_eq!(keys(&blocked), ["DEN-3"]);
    let mut open = keys(&open);
    open.sort_unstable();
    assert_eq!(open, ["DEN-1", "DEN-2", "DEN-3", "DEN-5"]);
    assert_eq!(failure_text(&refused), "filter must be open, ready or blocked.");
}

// AC-2
// GIVEN project DEN with epic E and issue DEN-1
// WHEN I call issue_create {…, epic: E, parent: "DEN-1", priority: "high"}
// THEN the reply's issue has epic {epic_id: E, title}, parent "DEN-1", priority "high"
// AND issue_update {epic: "none", parent: "none"} clears both; issue_list {epic: E} no longer lists it
// AND an epic of another project is "epic_id: This epic does not belong to the project."
// AND a parent that is its own sub-issue is "parent_id: An issue cannot be under itself or one of its sub-issues."
#[laravel::test]
async fn issues_join_epics_and_parents_over_mcp(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let epic = an_epic(&app, &owner, &project, "Plan").await;
    let token = an_api_key(&app, &owner, "write").await;
    issue(&app, &token, json!({ "title": "Top" })).await;

    let child = issue(
        &app,
        &token,
        json!({ "title": "Child", "epic": epic, "parent": "DEN-1", "priority": "high" }),
    )
    .await;
    let in_epic = tool(&app, &token, "issue_list", json!({ "epic": epic })).await;
    let under_parent = tool(&app, &token, "issue_list", json!({ "parent": "DEN-1" })).await;
    let cleared = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-2", "epic": "none", "parent": "none", "priority": "none", "type": "bug" }),
    )
    .await;
    let after = tool(&app, &token, "issue_list", json!({ "epic": epic })).await;

    assert_eq!(child["epic"], json!({ "epic_id": epic, "title": "Plan" }));
    assert_eq!(child["parent"], "DEN-1");
    assert_eq!(child["priority"], "high");
    assert_eq!(keys(&in_epic), ["DEN-2"]);
    assert_eq!(keys(&under_parent), ["DEN-2"]);
    let cleared = &cleared["structuredContent"]["issue"];
    assert_eq!(cleared["epic"], Value::Null);
    assert_eq!(cleared["parent"], Value::Null);
    assert_eq!(cleared["priority"], "none");
    assert_eq!(cleared["type"], "bug");
    assert!(keys(&after).is_empty());
}

// AC-2
// GIVEN project DEN with issues DEN-1 and DEN-2, and an epic of project OTH
// WHEN I move DEN-2 into the OTH epic, put DEN-2 under DEN-1, then put DEN-1 under DEN-2
// THEN the epic is "epic_id: This epic does not belong to the project."
// AND the cycle is "parent_id: An issue cannot be under itself or one of its sub-issues."
#[laravel::test]
async fn bad_epics_and_parent_cycles_are_refused(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let other_project = a_project(&app, "acme", &owner, "OTH").await;
    let foreign_epic = an_epic(&app, &owner, &other_project, "Elsewhere").await;
    let token = an_api_key(&app, &owner, "write").await;
    issue(&app, &token, json!({ "title": "Top" })).await;
    issue(&app, &token, json!({ "title": "Child" })).await;

    let wrong_epic = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-2", "epic": foreign_epic }),
    )
    .await;
    tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-2", "parent": "DEN-1" }),
    )
    .await;
    let cycle = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "parent": "DEN-2" }),
    )
    .await;

    assert_eq!(
        failure_text(&wrong_epic),
        "epic_id: This epic does not belong to the project."
    );
    assert_eq!(
        failure_text(&cycle),
        "parent_id: An issue cannot be under itself or one of its sub-issues."
    );
}

// AC-3
// GIVEN DEN-1 "Fix login 100%" and DEN-2 "Signup"
// WHEN I call issue_list {query: "100%"} and {query: "x" × 500}
// THEN the first lists only DEN-1 (the % is literal); the second is a normal empty list (capped at 100 chars)
#[laravel::test]
async fn search_is_literal_and_capped(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    issue(&app, &token, json!({ "title": "Fix login 100%" })).await;
    issue(&app, &token, json!({ "title": "Signup" })).await;

    let literal = tool(&app, &token, "issue_list", json!({ "query": "100%" })).await;
    let by_key = tool(&app, &token, "issue_list", json!({ "query": "den-2" })).await;
    let long = tool(&app, &token, "issue_list", json!({ "query": "x".repeat(500) })).await;

    assert_eq!(keys(&literal), ["DEN-1"]);
    assert_eq!(keys(&by_key), ["DEN-2"]);
    assert!(keys(&long).is_empty());
}

// AC-6
// GIVEN an epic and an issue in "acme", and a write key of "other"
// WHEN that key calls issue_create {epic: acme epic} and issue_list {parent: "DEN-1"}
// THEN each is a tool error and nothing in "acme" changed
#[laravel::test]
async fn another_workspaces_epic_and_parent_are_not_found(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let acme = a_project(&app, "acme", &owner, "DEN").await;
    let epic = an_epic(&app, &owner, &acme, "Plan").await;
    let acme_token = an_api_key(&app, &owner, "write").await;
    issue(&app, &acme_token, json!({ "title": "Top" })).await;

    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;
    a_project(&app, "other", &stranger, "WEB").await;
    let other_token = app
        .post("/api/workspaces/other/connections")
        .json(json!({ "name": "CI", "scope": "write" }))
        .acting_as(&stranger)
        .await
        .assert_created()
        .json()["token"]
        .as_str()
        .expect("a token")
        .to_owned();

    let created = tool(
        &app,
        &other_token,
        "issue_create",
        json!({ "project": "WEB", "title": "Mine", "type": "task", "epic": epic }),
    )
    .await;
    let listed = tool(&app, &other_token, "issue_list", json!({ "parent": "DEN-1" })).await;

    assert!(failure_text(&created).starts_with("epic_id:"));
    assert_eq!(failure_text(&listed), "Not found.");
    app.assert_database_count("issues", 1).await;
}

const PAGE_SIZE: usize = 50;

async fn a_label(app: &Application, token: &str, name: &str) {
    tool(app, token, "label_create", json!({ "name": name })).await;
}

async fn pages_of(app: &Application, token: &str, arguments: Value) -> Vec<Vec<String>> {
    let mut pages = Vec::new();
    let mut cursor = Value::Null;
    loop {
        let mut arguments = arguments.clone();
        arguments["cursor"] = cursor;
        let reply = tool(app, token, "issue_list", arguments).await;
        pages.push(keys(&reply).into_iter().map(str::to_owned).collect());
        cursor = reply["structuredContent"]["next_cursor"].clone();
        if cursor.is_null() {
            return pages;
        }
    }
}

// GIVEN 120 issues
// WHEN I page through issue_list with the default limit
// THEN the pages hold 50, 50 and 20 issues, no key repeats, none is missing, and the last next_cursor is null
#[laravel::test]
async fn issue_list_pages_without_repeats_or_gaps(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    for number in 0..120 {
        issue(&app, &token, json!({ "title": format!("Issue {number}") })).await;
    }

    let pages = pages_of(&app, &token, json!({})).await;

    assert_eq!(
        pages.iter().map(Vec::len).collect::<Vec<_>>(),
        [PAGE_SIZE, PAGE_SIZE, 20]
    );
    let mut all: Vec<String> = pages.concat();
    all.sort();
    all.dedup();
    assert_eq!(all.len(), 120);
}

// GIVEN 25 issues and a first page of 10
// WHEN the newest issue of that page is updated, and the other pages are read
// THEN the 25 issues appear once each across the pages
#[laravel::test]
async fn an_issue_updated_between_pages_does_not_repeat(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    for number in 0..25 {
        issue(&app, &token, json!({ "title": format!("Issue {number}") })).await;
    }
    let first = tool(&app, &token, "issue_list", json!({ "limit": 10 })).await;
    let seen: Vec<String> = keys(&first).into_iter().map(str::to_owned).collect();

    tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": seen[9], "title": "Touched" }),
    )
    .await;
    let mut cursor = first["structuredContent"]["next_cursor"].clone();
    let mut all = seen;
    while !cursor.is_null() {
        let next = tool(&app, &token, "issue_list", json!({ "limit": 10, "cursor": cursor })).await;
        all.extend(keys(&next).into_iter().map(str::to_owned));
        cursor = next["structuredContent"]["next_cursor"].clone();
    }

    let mut unique = all.clone();
    unique.sort();
    unique.dedup();
    assert_eq!((all.len(), unique.len()), (25, 25));
}

#[laravel::test]
async fn a_failed_label_change_leaves_the_issue_untouched(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    issue(&app, &token, json!({ "title": "One" })).await;

    let refused = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "title": "Two", "labels": ["Missing"] }),
    )
    .await;
    let listed = tool(&app, &token, "issue_list", json!({})).await;

    assert!(failure_text(&refused).starts_with("Unknown label 'Missing'."));
    assert_eq!(listed["structuredContent"]["issues"][0]["title"], "One");
}

// GIVEN a labeled issue DEN-1
// WHEN I call issue_delete twice, then issue_restore
// THEN the issue leaves issue_get and issue_list and shows under trashed "only" with the first deleted_at
// AND the second delete records no activity, and the restore brings the issue and its label back
#[laravel::test]
async fn issues_are_trashed_and_restored(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    a_label(&app, &token, "ops").await;
    issue(&app, &token, json!({ "title": "One", "labels": ["ops"] })).await;

    let first = tool(&app, &token, "issue_delete", json!({ "key": "DEN-1" })).await;
    let second = tool(&app, &token, "issue_delete", json!({ "key": "DEN-1" })).await;

    assert!(first["structuredContent"]["issue"]["deleted_at"].is_string());
    assert_eq!(
        first["structuredContent"]["issue"]["deleted_at"],
        second["structuredContent"]["issue"]["deleted_at"]
    );
    assert!(keys(&tool(&app, &token, "issue_list", json!({})).await).is_empty());
    assert_eq!(
        keys(&tool(&app, &token, "issue_list", json!({ "trashed": "only" })).await),
        ["DEN-1"]
    );
    let deletions = db::query!("SELECT count(*) FROM activity WHERE kind = 'issue.deleted'")
        .scalar::<i64>()
        .await
        .expect("a count");
    assert_eq!(deletions, Some(1));

    let restored = tool(&app, &token, "issue_restore", json!({ "key": "DEN-1" })).await;
    let again = tool(&app, &token, "issue_restore", json!({ "key": "DEN-1" })).await;

    assert_eq!(restored["structuredContent"]["issue"]["labels"], json!(["ops"]));
    assert_eq!(again["structuredContent"]["issue"]["deleted_at"], Value::Null);
    assert_eq!(keys(&tool(&app, &token, "issue_list", json!({})).await), ["DEN-1"]);
}

// GIVEN a DEN issue in one workspace and a key of another workspace
// WHEN the other key calls issue_delete and issue_restore on it
// THEN both are "Not found." and the issue stays live
#[laravel::test]
async fn another_workspaces_issue_cannot_be_trashed(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    issue(&app, &token, json!({ "title": "One" })).await;
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;
    let foreign = app
        .post("/api/workspaces/other/connections")
        .json(json!({ "name": "CI", "scope": "write" }))
        .acting_as(&stranger)
        .await
        .assert_created()
        .json()["token"]
        .as_str()
        .expect("a token")
        .to_owned();

    for name in ["issue_delete", "issue_restore"] {
        let result = tool(&app, &foreign, name, json!({ "key": "DEN-1" })).await;

        assert_eq!(failure_text(&result), "Not found.", "{name}");
    }
    assert_eq!(keys(&tool(&app, &token, "issue_list", json!({})).await), ["DEN-1"]);
}

async fn a_key_limited_to_text_in_den(app: &Application) -> (String, Value) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let den = a_project(app, "acme", &owner, "DEN").await;
    a_project(app, "acme", &owner, "WEB").await;
    let token = an_api_key(app, &owner, "write").await;
    issue(
        app,
        &token,
        json!({ "title": "One", "description": "The refund fails" }),
    )
    .await;
    for title in ["Two", "Three"] {
        issue(app, &token, json!({ "title": title })).await;
    }
    issue(app, &token, json!({ "title": "Four", "description": "Refund trashed" })).await;
    tool(app, &token, "issue_delete", json!({ "key": "DEN-4" })).await;
    let comment = tool(
        app,
        &token,
        "comment_create",
        json!({ "key": "DEN-2", "body": "Ask about the refund" }),
    )
    .await;
    let trashed = tool(
        app,
        &token,
        "comment_create",
        json!({ "key": "DEN-3", "body": "Refund" }),
    )
    .await;
    let trashed_id = &trashed["structuredContent"]["comment"]["comment_id"];
    tool(app, &token, "comment_delete", json!({ "comment_id": trashed_id })).await;
    tool(
        app,
        &token,
        "issue_create",
        json!({ "project": "WEB", "type": "task", "title": "Outside", "description": "Refund" }),
    )
    .await;
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    let other = a_project(app, "globex", &outsider, "OTH").await;
    app.post(crate::common::http::issues_url("globex", &other))
        .json(json!({ "title": "Refund foreign", "type": "task" }))
        .acting_as(&outsider)
        .await
        .assert_created();
    let limited = app
        .post("/api/workspaces/acme/connections")
        .json(json!({ "name": "DEN only", "scope": "write", "project_ids": [den["project_id"]] }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let token = limited["token"].as_str().expect("a token").to_owned();

    (token, comment["structuredContent"]["comment"]["comment_id"].clone())
}

// GIVEN DEN-1 with "refund" in its description, DEN-2 in a comment, DEN-3 in a trashed comment, DEN-4 trashed,
// a WEB issue and another workspace's issue with "refund", and a key limited to DEN
// WHEN I call issue_list {query: "refund"} with that key, then with trashed "only"
// THEN I get DEN-2 with its comment id and DEN-1 with a description snippet, and nothing else
// AND trashed "only" gives DEN-4
#[laravel::test]
async fn issue_list_searches_text_inside_the_keys_projects(app: Application) {
    let (limited, comment_id) = a_key_limited_to_text_in_den(&app).await;
    let limited = limited.as_str();

    let found = tool(&app, limited, "issue_list", json!({ "query": "refund" })).await;
    let in_trash = tool(
        &app,
        limited,
        "issue_list",
        json!({ "query": "refund", "trashed": "only" }),
    )
    .await;

    assert_eq!(keys(&found), ["DEN-2", "DEN-1"]);
    let issues = &found["structuredContent"]["issues"];
    assert_eq!(issues[0]["text_match"]["comment_id"], comment_id);
    assert!(issues[1]["text_match"]["comment_id"].is_null());
    assert_eq!(issues[1]["text_match"]["snippet"], "The refund fails");
    assert_eq!(keys(&in_trash), ["DEN-4"]);
}
