#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared mcp helpers are used by other test files")]
#[path = "common/mcp.rs"]
mod mcp;

use http::{a_project, an_api_key, an_issue};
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

fn label_names(result: &serde_json::Value) -> Vec<String> {
    result["structuredContent"]["labels"]
        .as_array()
        .expect("labels")
        .iter()
        .map(|label| label["name"].as_str().expect("a name").to_owned())
        .collect()
}

// GIVEN 120 workspace labels, a DEN label, an archived label and a trashed label
// WHEN I call label_list with and without project, query, archived and trashed
// THEN the 120 page as 50, 50, 20 and each argument narrows the list
#[laravel::test]
async fn labels_are_listed_in_pages_of_fifty(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let workspace_id = workspace.id;
    db::query!(
        "INSERT INTO labels (id, workspace_id, name, hue, created_at, updated_at) SELECT gen_random_uuid(), {workspace_id}, 'label ' || lpad(n::text, 3, '0'), 'blue', now(), now() FROM generate_series(1, 120) AS n"
    )
    .statement()
    .await
    .expect("seeded labels");

    let mut sizes = Vec::new();
    let mut cursor = json!(null);
    loop {
        let page = tool(&app, &token, "label_list", json!({ "cursor": cursor })).await;
        sizes.push(page["structuredContent"]["labels"].as_array().expect("labels").len());
        cursor = page["structuredContent"]["next_cursor"].clone();
        if cursor.is_null() {
            break;
        }
    }
    assert_eq!(sizes, [50, 50, 20]);
}

#[laravel::test]
async fn label_list_narrows_by_project_and_query(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(&app, &token, "label_create", json!({ "name": "label 001" })).await;
    tool(
        &app,
        &token,
        "label_create",
        json!({ "name": "Backend", "project": "DEN" }),
    )
    .await;

    let workspace_only = tool(&app, &token, "label_list", json!({ "query": "a", "limit": 100 })).await;
    let in_project = tool(&app, &token, "label_list", json!({ "project": "DEN", "query": "back" })).await;

    assert!(!label_names(&workspace_only).contains(&"Backend".to_owned()));
    assert!(label_names(&workspace_only).contains(&"label 001".to_owned()));
    assert_eq!(label_names(&in_project), ["Backend"]);
}

#[laravel::test]
async fn label_list_hides_archived_labels_unless_asked(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let old = tool(&app, &token, "label_create", json!({ "name": "Gone" })).await;
    tool(
        &app,
        &token,
        "label_update",
        json!({ "label_id": old["structuredContent"]["label"]["label_id"], "archived": true }),
    )
    .await;

    let archived = tool(&app, &token, "label_list", json!({ "query": "gone" })).await;
    let with_archived = tool(&app, &token, "label_list", json!({ "query": "gone", "archived": true })).await;

    assert!(label_names(&archived).is_empty());
    assert_eq!(label_names(&with_archived), ["Gone"]);
}

#[laravel::test]
async fn label_list_shows_trashed_labels_only_when_asked(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let trashed = tool(&app, &token, "label_create", json!({ "name": "Trashed" })).await;
    tool(
        &app,
        &token,
        "label_delete",
        json!({ "label_id": trashed["structuredContent"]["label"]["label_id"] }),
    )
    .await;

    let only_trashed = tool(&app, &token, "label_list", json!({ "trashed": "only" })).await;
    let all_trashed = tool(
        &app,
        &token,
        "label_list",
        json!({ "query": "trashed", "trashed": "include" }),
    )
    .await;

    assert_eq!(label_names(&only_trashed), ["Trashed"]);
    assert_eq!(label_names(&all_trashed), ["Trashed"]);
}

// GIVEN the label "Bug" and the trashed label "Old"
// WHEN I call label_update to rename, recolor, archive and clear the group, and with a taken, a trashed and a 65-character name
// THEN the first changes the label and the others are tool errors
#[laravel::test]
async fn a_label_is_updated(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let bug = tool(&app, &token, "label_create", json!({ "name": "Bug", "group": "Area" })).await;
    let bug_id = bug["structuredContent"]["label"]["label_id"].clone();
    tool(&app, &token, "label_create", json!({ "name": "Other" })).await;
    let old = tool(&app, &token, "label_create", json!({ "name": "Old" })).await;
    tool(
        &app,
        &token,
        "label_delete",
        json!({ "label_id": old["structuredContent"]["label"]["label_id"] }),
    )
    .await;

    let updated = tool(
        &app,
        &token,
        "label_update",
        json!({ "label_id": bug_id, "name": "Defect", "hue": "red", "group": "none", "archived": true }),
    )
    .await;
    let taken = tool(
        &app,
        &token,
        "label_update",
        json!({ "label_id": bug_id, "name": "other" }),
    )
    .await;
    let in_trash = tool(
        &app,
        &token,
        "label_update",
        json!({ "label_id": bug_id, "name": "old" }),
    )
    .await;
    let long = tool(
        &app,
        &token,
        "label_update",
        json!({ "label_id": bug_id, "name": "x".repeat(65) }),
    )
    .await;

    let label = &updated["structuredContent"]["label"];
    assert_eq!(label["name"], "Defect");
    assert_eq!(label["hue"], "red");
    assert_eq!(label["group_name"], json!(null));
    assert!(label["archived_at"].is_string());
    assert_eq!(
        failure_text(&taken),
        "name: A label with this name already exists here or in the workspace."
    );
    assert_eq!(
        failure_text(&in_trash),
        "name: A label in the trash has this name. Restore it or pick another name."
    );
    failure_text(&long);
}

async fn a_bug_label_on_den_1(app: &Application) -> (String, serde_json::Value) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(app, "acme", &owner, "DEN").await;
    an_issue(app, "acme", &project, &owner, "First").await;
    let token = an_api_key(app, &owner, "write").await;
    let created = tool(app, &token, "label_create", json!({ "name": "Bug", "hue": "red" })).await;
    let label_id = created["structuredContent"]["label"]["label_id"].clone();
    tool(
        app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "labels": ["Bug"] }),
    )
    .await;
    (token, label_id)
}

// GIVEN DEN-1 with the label "Bug"
// WHEN I delete the label, restore it, delete it again, and create "bug" by name
// THEN the label is hidden from label_list, project_get, issue_get, issue_list and issue_update while trashed
// AND restore and create bring back the same label on the same issue, and the label count stays at one
#[laravel::test]
async fn a_deleted_label_is_hidden_from_lists_and_issues(app: Application) {
    let (token, label_id) = a_bug_label_on_den_1(&app).await;

    tool(&app, &token, "label_delete", json!({ "label_id": label_id })).await;
    let listed = tool(&app, &token, "label_list", json!({})).await;
    let project_labels = tool(&app, &token, "project_get", json!({ "project": "DEN" })).await;
    let issue = tool(&app, &token, "issue_get", json!({ "key": "DEN-1" })).await;
    let filtered = tool(&app, &token, "issue_list", json!({ "labels": ["Bug"] })).await;
    let relabeled = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "labels": ["Bug"] }),
    )
    .await;

    assert_eq!(listed["structuredContent"]["labels"], json!([]));
    assert_eq!(project_labels["structuredContent"]["labels"], json!([]));
    assert_eq!(issue["structuredContent"]["issue"]["labels"], json!([]));
    failure_text(&filtered);
    assert_eq!(failure_text(&relabeled), "Unknown label 'Bug'. Valid: .");
}

#[laravel::test]
async fn a_label_deleted_twice_keeps_its_first_deleted_at(app: Application) {
    let (token, label_id) = a_bug_label_on_den_1(&app).await;

    let deleted = tool(&app, &token, "label_delete", json!({ "label_id": label_id })).await;
    let deleted_again = tool(&app, &token, "label_delete", json!({ "label_id": label_id })).await;

    assert!(deleted["structuredContent"]["label"]["deleted_at"].is_string());
    assert_eq!(
        deleted["structuredContent"]["label"]["deleted_at"],
        deleted_again["structuredContent"]["label"]["deleted_at"]
    );
}

#[laravel::test]
async fn a_restored_label_is_back_on_its_issue(app: Application) {
    let (token, label_id) = a_bug_label_on_den_1(&app).await;

    tool(&app, &token, "label_delete", json!({ "label_id": label_id })).await;
    let restored = tool(&app, &token, "label_restore", json!({ "label_id": label_id })).await;
    let after_restore = tool(&app, &token, "issue_get", json!({ "key": "DEN-1" })).await;

    assert_eq!(restored["structuredContent"]["label"]["deleted_at"], json!(null));
    assert_eq!(after_restore["structuredContent"]["issue"]["labels"], json!(["Bug"]));
}

#[laravel::test]
async fn a_recreated_name_brings_back_a_trashed_label(app: Application) {
    let (token, label_id) = a_bug_label_on_den_1(&app).await;

    tool(&app, &token, "label_delete", json!({ "label_id": label_id })).await;
    let recreated = tool(&app, &token, "label_create", json!({ "name": "bug", "hue": "blue" })).await;
    let after_create = tool(&app, &token, "issue_get", json!({ "key": "DEN-1" })).await;

    let recreated = &recreated["structuredContent"]["label"];
    assert_eq!(recreated["label_id"], label_id);
    assert_eq!(recreated["name"], "Bug");
    assert_eq!(recreated["deleted_at"], json!(null));
    assert_eq!(recreated["hue"], "red");
    assert_eq!(after_create["structuredContent"]["issue"]["labels"], json!(["Bug"]));
    app.assert_database_count("labels", 1).await;
}

// GIVEN a trashed DEN label "Bug"
// WHEN I create the workspace label "Bug"
// THEN a new label is created
#[laravel::test]
async fn a_trashed_label_of_another_scope_is_not_restored(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    let scoped = tool(&app, &token, "label_create", json!({ "name": "Bug", "project": "DEN" })).await;
    tool(
        &app,
        &token,
        "label_delete",
        json!({ "label_id": scoped["structuredContent"]["label"]["label_id"] }),
    )
    .await;

    let created = tool(&app, &token, "label_create", json!({ "name": "Bug" })).await;

    assert_ne!(
        created["structuredContent"]["label"]["label_id"],
        scoped["structuredContent"]["label"]["label_id"]
    );
    app.assert_database_count("labels", 2).await;
}
