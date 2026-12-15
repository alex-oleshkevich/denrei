#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared mcp helpers are used by other test files")]
#[path = "common/mcp.rs"]
mod mcp;

use http::{a_project, an_api_key};
use laravel::db;
use laravel::testing::prelude::*;
use mcp::{failure_text, tool};
use roster::{a_user, a_workspace, last_sync_id};
use serde_json::json;

// A label made over MCP is workspace-wide unless a project is named.
// GIVEN a write key
// WHEN I call label_create {name: "Bug", description: "Broken things"}
// THEN the label has hue "indigo", no project, and the description
// AND the workspace's sync id rises by one
// AND hue "pink" and a group are kept when given
#[laravel::test]
async fn a_label_is_created_workspace_wide(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let before = last_sync_id(&workspace).await;

    let plain = tool(
        &app,
        &token,
        "label_create",
        json!({ "name": "Bug", "description": "Broken things" }),
    )
    .await;
    let styled = tool(
        &app,
        &token,
        "label_create",
        json!({ "name": "Design", "hue": "pink", "group": "Area" }),
    )
    .await;

    let plain = &plain["structuredContent"]["label"];
    assert_eq!(plain["name"], "Bug");
    assert_eq!(plain["hue"], "indigo");
    assert_eq!(plain["project_id"], json!(null));
    assert_eq!(plain["description"], "Broken things");
    let styled = &styled["structuredContent"]["label"];
    assert_eq!(styled["hue"], "pink");
    assert_eq!(styled["group_name"], "Area");
    assert_eq!(last_sync_id(&workspace).await, before + 2);
}

// GIVEN project DEN
// WHEN I call label_create {name: "Backend", project: "DEN"}
// THEN the label belongs to DEN
#[laravel::test]
async fn a_label_is_created_in_a_project(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;

    let created = tool(
        &app,
        &token,
        "label_create",
        json!({ "name": "Backend", "project": "DEN" }),
    )
    .await;

    assert_eq!(
        created["structuredContent"]["label"]["project_id"],
        project["project_id"]
    );
}

// GIVEN the workspace label "Bug"
// WHEN I call label_create {name: "bug"}
// THEN it is a tool error "name: A label with this name already exists here or in the workspace."
#[laravel::test]
async fn a_duplicate_label_name_is_refused(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(&app, &token, "label_create", json!({ "name": "Bug" })).await;

    let refused = tool(&app, &token, "label_create", json!({ "name": "bug" })).await;

    assert_eq!(
        failure_text(&refused),
        "name: A label with this name already exists here or in the workspace."
    );
}

// GIVEN a workspace with 1000 labels
// WHEN I call label_create {name: "One too many"}
// THEN it is a tool error "name: This workspace has reached its label limit."
#[laravel::test]
async fn the_label_limit_is_enforced(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let workspace_id = workspace.id;
    db::query!(
        "INSERT INTO labels (id, workspace_id, name, hue, created_at, updated_at) SELECT gen_random_uuid(), {workspace_id}, 'label ' || n, 'blue', now(), now() FROM generate_series(1, 1000) AS n"
    )
    .statement()
    .await
    .expect("seeded labels");

    let refused = tool(&app, &token, "label_create", json!({ "name": "One too many" })).await;

    assert_eq!(
        failure_text(&refused),
        "name: This workspace has reached its label limit."
    );
}

// GIVEN project PAY in workspace "globex"
// WHEN a key of workspace "acme" calls label_create {name: "Backend", project: "PAY"}
// THEN it is a tool error "Unknown project 'PAY'."
// AND no label is written
#[laravel::test]
async fn another_workspaces_project_is_not_found(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "globex").await;
    a_project(&app, "globex", &stranger, "PAY").await;
    let token = an_api_key(&app, &owner, "write").await;

    let refused = tool(
        &app,
        &token,
        "label_create",
        json!({ "name": "Backend", "project": "PAY" }),
    )
    .await;

    assert_eq!(failure_text(&refused), "Unknown project 'PAY'.");
    app.assert_database_count("labels", 0).await;
}

// GIVEN a read-only key
// WHEN I call label_create {name: "Bug"}
// THEN it is a tool error "This key is read-only."
#[laravel::test]
async fn a_read_key_cannot_create_labels(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "read").await;

    let refused = tool(&app, &token, "label_create", json!({ "name": "Bug" })).await;

    assert_eq!(failure_text(&refused), "This key is read-only.");
}

// GIVEN project DEN
// WHEN I create the label "Bug" and then issue_create {labels: ["Bug"]}
// THEN the issue carries that label
#[laravel::test]
async fn a_created_label_can_be_put_on_an_issue(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(&app, &token, "label_create", json!({ "name": "Bug" })).await;

    let created = tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "DEN", "type": "bug", "title": "Crash", "labels": ["Bug"] }),
    )
    .await;

    assert_eq!(created["structuredContent"]["issue"]["labels"], json!(["Bug"]));
}

#[laravel::test]
async fn a_blank_group_is_stored_as_none_and_names_are_trimmed(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;

    let created = tool(
        &app,
        &token,
        "label_create",
        json!({ "name": " Bug ", "group": "  ", "description": "" }),
    )
    .await;
    let duplicate = tool(&app, &token, "label_create", json!({ "name": "bug" })).await;

    let label = &created["structuredContent"]["label"];
    assert_eq!(label["name"], "Bug");
    assert_eq!(label["group_name"], json!(null));
    assert_eq!(
        failure_text(&duplicate),
        "name: A label with this name already exists here or in the workspace."
    );
}
