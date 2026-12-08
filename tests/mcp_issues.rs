#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared mcp helpers are used by other test files")]
#[path = "common/mcp.rs"]
mod mcp;

use app::models::Issue;
use http::{a_project, an_api_key, issue_url};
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
