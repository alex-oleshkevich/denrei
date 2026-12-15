#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared mcp helpers are used by other test files")]
#[path = "common/mcp.rs"]
mod mcp;

use app::models::{Issue, Runner, User, UserKind};
use http::{a_project, an_api_key, issue_url};
use laravel::db;
use laravel::model::create;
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

// AC-2
// GIVEN an epic of the project
// WHEN project_get is called
// THEN it lists the epic
#[laravel::test]
async fn project_get_lists_epics(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let epic = an_epic(&app, &owner, &project, "Plan").await;
    let token = an_api_key(&app, &owner, "read").await;

    let detail = tool(&app, &token, "project_get", json!({ "project": "DEN" })).await;

    assert_eq!(detail["structuredContent"]["epics"][0]["epic_id"], epic);
    assert_eq!(detail["structuredContent"]["epics"][0]["title"], "Plan");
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

// AC-8
// GIVEN a member
// WHEN issue_update {assignee: "me"} and then {assignee: "none"}
// THEN the issue is assigned to the caller and then unassigned; issue_list {assignee: "none"} lists the unassigned
#[laravel::test]
async fn me_and_none_set_and_clear_the_assignee(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    issue(&app, &token, json!({ "title": "One" })).await;
    issue(&app, &token, json!({ "title": "Two" })).await;

    let claimed = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "assignee": "me" }),
    )
    .await;
    let unassigned = tool(&app, &token, "issue_list", json!({ "assignee": "none" })).await;
    let mine = tool(&app, &token, "issue_list", json!({ "assignee": "me" })).await;
    let released = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "assignee": "none" }),
    )
    .await;

    assert_eq!(
        claimed["structuredContent"]["issue"]["assignee"]["user_id"],
        owner.id.to_string()
    );
    assert_eq!(keys(&unassigned), ["DEN-2"]);
    assert_eq!(keys(&mine), ["DEN-1"]);
    assert_eq!(released["structuredContent"]["issue"]["assignee"], Value::Null);
}

const PAGE_SIZE: usize = 50;
const BAD_CURSOR: &str = "cursor is not valid. Start again without it.";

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

// GIVEN 25 issues and a first page of 10
// WHEN an issue from the second page is updated before that page is read
// THEN the two pages and the rest hold all 25 issues
#[laravel::test]
async fn an_issue_updated_before_its_page_is_still_listed(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    for number in 0..25 {
        issue(&app, &token, json!({ "title": format!("Issue {number}") })).await;
    }
    let first = tool(&app, &token, "issue_list", json!({ "limit": 10 })).await;
    let mut all: Vec<String> = keys(&first).into_iter().map(str::to_owned).collect();

    tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-3", "title": "Touched" }),
    )
    .await;
    let mut cursor = first["structuredContent"]["next_cursor"].clone();
    while !cursor.is_null() {
        let next = tool(&app, &token, "issue_list", json!({ "limit": 10, "cursor": cursor })).await;
        all.extend(keys(&next).into_iter().map(str::to_owned));
        cursor = next["structuredContent"]["next_cursor"].clone();
    }

    all.sort();
    all.dedup();
    assert_eq!(all.len(), 25);
}

// GIVEN five unblocked issues with priorities urgent, low, none, high and high
// WHEN I page through issue_list {filter: "ready"} two at a time
// THEN the pages run by priority across the cursors, with none last, and equal priorities newest update first
#[laravel::test]
async fn ready_pages_in_priority_order_across_cursors(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    for (title, priority) in [
        ("One", "urgent"),
        ("Two", "low"),
        ("Three", "none"),
        ("Four", "high"),
        ("Five", "high"),
    ] {
        issue(&app, &token, json!({ "title": title, "priority": priority })).await;
    }

    let pages = pages_of(&app, &token, json!({ "filter": "ready", "limit": 2 })).await;

    assert_eq!(
        pages,
        vec![vec!["DEN-1", "DEN-5"], vec!["DEN-4", "DEN-2"], vec!["DEN-3"]]
    );
}

// GIVEN issues DEN-1 labeled a and b, DEN-2 labeled a, DEN-3 labeled b
// WHEN I call issue_list {labels: ["a", "b"]}, {labels: ["a"]} and {labels: ["zzz"]}
// THEN the first lists DEN-1 only, the second DEN-2 and DEN-1, and the third fails with the valid label names
#[laravel::test]
async fn labels_filter_to_issues_with_all_of_them(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    a_label(&app, &token, "a").await;
    a_label(&app, &token, "b").await;
    issue(&app, &token, json!({ "title": "One", "labels": ["a", "b"] })).await;
    issue(&app, &token, json!({ "title": "Two", "labels": ["a"] })).await;
    issue(&app, &token, json!({ "title": "Three", "labels": ["b"] })).await;

    let both = tool(&app, &token, "issue_list", json!({ "labels": ["a", "b"] })).await;
    let only_a = tool(&app, &token, "issue_list", json!({ "labels": ["a"] })).await;
    let unknown = tool(&app, &token, "issue_list", json!({ "labels": ["zzz"] })).await;

    assert_eq!(keys(&both), ["DEN-1"]);
    assert_eq!(keys(&only_a), ["DEN-2", "DEN-1"]);
    assert_eq!(failure_text(&unknown), "Unknown label 'zzz'. Valid: a, b.");
}

// GIVEN a high bug DEN-1, a low task DEN-2 and a task DEN-3 updated a week ago
// WHEN I filter by priority, type and updated_since, as a date and as a time
// THEN each narrows the list, and a bad value fails with a plain message
#[laravel::test]
async fn priority_type_and_update_time_narrow_the_list(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "DEN", "type": "bug", "title": "One", "priority": "high" }),
    )
    .await;
    issue(&app, &token, json!({ "title": "Two", "priority": "low" })).await;
    issue(&app, &token, json!({ "title": "Three" })).await;
    db::query!("UPDATE issues SET updated_at = now() - interval '7 days' WHERE title = 'Three'")
        .statement()
        .await
        .expect("an old issue");
    let yesterday = (laravel::now().timestamp() - laravel::time::SignedDuration::from_hours(24)).to_string();

    let high = tool(&app, &token, "issue_list", json!({ "priority": "high" })).await;
    let bugs = tool(&app, &token, "issue_list", json!({ "type": "bug" })).await;
    let by_time = tool(&app, &token, "issue_list", json!({ "updated_since": yesterday })).await;
    let by_date = tool(&app, &token, "issue_list", json!({ "updated_since": "2999-01-01" })).await;
    let bad_priority = tool(&app, &token, "issue_list", json!({ "priority": "huge" })).await;
    let bad_type = tool(&app, &token, "issue_list", json!({ "type": "epic" })).await;
    let bad_date = tool(&app, &token, "issue_list", json!({ "updated_since": "last week" })).await;

    assert_eq!(keys(&high), ["DEN-1"]);
    assert_eq!(keys(&bugs), ["DEN-1"]);
    assert_eq!(keys(&by_time), ["DEN-2", "DEN-1"]);
    assert!(keys(&by_date).is_empty());
    assert_eq!(
        failure_text(&bad_priority),
        "priority must be urgent, high, medium, low or none."
    );
    assert_eq!(failure_text(&bad_type), "type must be bug or task.");
    assert_eq!(
        failure_text(&bad_date),
        "updated_since must be an RFC 3339 time or a YYYY-MM-DD date."
    );
}

// GIVEN a live issue DEN-1 and a deleted issue DEN-2
// WHEN I call issue_list with trashed "only", "include" and omitted
// THEN only lists DEN-2 with deleted_at set, include lists both, omitted lists DEN-1
#[laravel::test]
async fn trashed_issues_are_listed_only_on_request(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    issue(&app, &token, json!({ "title": "One" })).await;
    issue(&app, &token, json!({ "title": "Two" })).await;
    db::query!("UPDATE issues SET deleted_at = now() WHERE title = 'Two'")
        .statement()
        .await
        .expect("a deleted issue");

    let only = tool(&app, &token, "issue_list", json!({ "trashed": "only" })).await;
    let include = tool(&app, &token, "issue_list", json!({ "trashed": "include" })).await;
    let live = tool(&app, &token, "issue_list", json!({})).await;
    let bad = tool(&app, &token, "issue_list", json!({ "trashed": "all" })).await;

    assert_eq!(keys(&only), ["DEN-2"]);
    assert!(only["structuredContent"]["issues"][0]["deleted_at"].is_string());
    assert_eq!(keys(&include).len(), 2);
    assert_eq!(keys(&live), ["DEN-1"]);
    assert_eq!(live["structuredContent"]["issues"][0]["deleted_at"], Value::Null);
    assert_eq!(failure_text(&bad), "trashed must be include or only.");
}

// GIVEN an issue
// WHEN I call issue_list with a cursor that is not one
// THEN the call fails with "cursor is not valid. Start again without it."
#[laravel::test]
async fn a_garbage_cursor_is_refused(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    issue(&app, &token, json!({ "title": "One" })).await;

    let refused = tool(&app, &token, "issue_list", json!({ "cursor": "not-a-cursor" })).await;

    assert_eq!(failure_text(&refused), BAD_CURSOR);
}

// GIVEN an epic of project DEN that is in the trash, and an issue DEN-1
// WHEN I call issue_update {epic: <that epic>} on DEN-1
// THEN the call fails as for an epic of another project
#[laravel::test]
async fn a_trashed_epic_cannot_be_attached(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let epic = an_epic(&app, &owner, &project, "Gone").await;
    let token = an_api_key(&app, &owner, "write").await;
    issue(&app, &token, json!({ "title": "One" })).await;
    db::query!("UPDATE epics SET deleted_at = now()")
        .statement()
        .await
        .expect("a trashed epic");

    let refused = tool(&app, &token, "issue_update", json!({ "key": "DEN-1", "epic": epic })).await;

    assert_eq!(
        failure_text(&refused),
        "epic_id: This epic does not belong to the project."
    );
}

#[laravel::test]
async fn titles_and_label_names_are_trimmed(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    a_label(&app, &token, "Bug").await;

    let created = issue(&app, &token, json!({ "title": "  Padded  ", "labels": [" Bug "] })).await;
    let updated = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "title": "  Renamed " }),
    )
    .await;

    assert_eq!(created["title"], "Padded");
    assert_eq!(created["labels"], json!(["Bug"]));
    assert_eq!(updated["structuredContent"]["issue"]["title"], "Renamed");
}

#[laravel::test]
async fn repeated_labels_count_once_toward_the_cap(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    a_label(&app, &token, "Bug").await;
    let repeated: Vec<&str> = vec!["Bug"; 21];

    let created = issue(&app, &token, json!({ "title": "One", "labels": repeated })).await;

    assert_eq!(created["labels"], json!(["Bug"]));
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

#[laravel::test]
async fn delegate_me_is_refused_for_a_human(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "read").await;

    let refused = tool(&app, &token, "issue_list", json!({ "delegate": "me" })).await;

    assert_eq!(
        failure_text(&refused),
        "delegate must be an agent id or none. Only an agent can be me."
    );
}

#[laravel::test]
async fn mentioning_an_offline_agent_says_so(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    issue(&app, &token, json!({ "title": "One" })).await;
    let agent = create!(User {
        name: "Builder",
        email: "builder@agents.invalid",
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    roster::join(&workspace, &agent, "member").await;
    create!(Runner {
        workspace_id: workspace.id,
        user_id: agent.id,
        name: "laptop",
        status: "disconnected",
        status_changed_at: laravel::now(),
    })
    .await
    .expect("a runner");

    let refused = tool(
        &app,
        &token,
        "comment_create",
        json!({ "key": "DEN-1", "body": format!("[[user:{}]] hi", agent.id) }),
    )
    .await;

    assert_eq!(failure_text(&refused), "Builder is offline.");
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
