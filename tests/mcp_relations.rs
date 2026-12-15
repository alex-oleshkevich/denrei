#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[path = "common/mcp.rs"]
mod mcp;

use app::models::User;
use http::{a_project, an_api_key, an_issue, issue_url};
use laravel::testing::prelude::*;
use mcp::{LEGACY_VERSION, failure_text, rpc, tool, tool_names};
use roster::{a_user, a_workspace};
use serde_json::Value;

const WRITE_TOOLS: [&str; 10] = [
    "relation_add",
    "relation_remove",
    "issue_delete",
    "issue_restore",
    "label_update",
    "label_delete",
    "label_restore",
    "comment_update",
    "comment_delete",
    "comment_restore",
];

async fn activity_kinds(app: &Application, user: &User, project: &Value, issue: &Value) -> Vec<String> {
    let feed: Value = app
        .get(format!("{}/activity", issue_url("acme", project, issue)))
        .acting_as(user)
        .await
        .assert_ok()
        .json();

    feed.as_array()
        .expect("a feed")
        .iter()
        .map(|row| row["kind"].as_str().expect("a kind").to_owned())
        .collect()
}

// AC-5
// GIVEN DEN-1 and DEN-2
// WHEN I call relation_add {key: "DEN-2", kind: "blocked_by", other: "DEN-1"}, then the same with kind "blocks", then relation_remove {key: "DEN-2", kind: "blocked_by", other: "DEN-1"}, then remove again
// THEN the add replies with DEN-1 as blocked_by; the reverse add is "other_issue_id: This relation conflicts with one that already exists."
// AND after the remove issue_get shows no relation; the second remove is "Not found."
// AND both issues' activity has relation.added and relation.removed (the SPA tests in tests/relations.rs stay green)
#[laravel::test]
async fn relations_are_added_and_removed(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let first = an_issue(&app, "acme", &project, &owner, "First").await;
    let second = an_issue(&app, "acme", &project, &owner, "Second").await;
    let token = an_api_key(&app, &owner, "write").await;
    let blocked_by = json!({ "key": "DEN-2", "kind": "blocked_by", "other": "DEN-1" });

    let added = tool(&app, &token, "relation_add", blocked_by.clone()).await;
    let relations = &added["structuredContent"]["relations"]["relations"];
    assert_eq!(relations[0]["kind"], "blocked_by");
    assert_eq!(relations[0]["issue"]["key"], "DEN-1");

    for (key, kind, other, message) in [
        (
            "DEN-2",
            "blocks",
            "DEN-1",
            "other_issue_id: This relation conflicts with one that already exists.",
        ),
        (
            "DEN-2",
            "related",
            "DEN-2",
            "other_issue_id: Choose another issue of this workspace that is not deleted.",
        ),
        (
            "DEN-2",
            "parent",
            "DEN-1",
            "kind must be blocks, blocked_by, related or duplicate_of.",
        ),
    ] {
        let refused = tool(
            &app,
            &token,
            "relation_add",
            json!({ "key": key, "kind": kind, "other": other }),
        )
        .await;
        assert_eq!(failure_text(&refused), message);
    }

    let removed = tool(&app, &token, "relation_remove", blocked_by.clone()).await;
    assert!(
        removed["structuredContent"]["relations"]["relations"]
            .as_array()
            .expect("a list")
            .is_empty()
    );
    let detail = tool(&app, &token, "issue_get", json!({ "key": "DEN-2" })).await;
    assert!(
        detail["structuredContent"]["relations"]["relations"]
            .as_array()
            .expect("a list")
            .is_empty()
    );
    let again = tool(&app, &token, "relation_remove", blocked_by).await;
    assert_eq!(failure_text(&again), "Not found.");

    for issue in [&first, &second] {
        let kinds = activity_kinds(&app, &owner, &project, issue).await;
        assert!(kinds.contains(&"relation.added".to_owned()), "{kinds:?}");
        assert!(kinds.contains(&"relation.removed".to_owned()), "{kinds:?}");
    }
}

// AC-6
// GIVEN an issue and a relation in "acme", and a write key of "other"
// WHEN that key calls relation_add with an acme key, or with its own issue and an acme key, and relation_remove on the acme relation
// THEN each is a tool error "Not found." and nothing in "acme" changed
#[laravel::test]
async fn another_workspaces_relation_is_not_found(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let acme = a_project(&app, "acme", &owner, "PAY").await;
    an_issue(&app, "acme", &acme, &owner, "First").await;
    an_issue(&app, "acme", &acme, &owner, "Second").await;
    let acme_token = an_api_key(&app, &owner, "write").await;
    tool(
        &app,
        &acme_token,
        "relation_add",
        json!({ "key": "PAY-2", "kind": "blocked_by", "other": "PAY-1" }),
    )
    .await;

    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;
    let other = a_project(&app, "other", &stranger, "WEB").await;
    an_issue(&app, "other", &other, &stranger, "Mine").await;
    let created: Value = app
        .post("/api/workspaces/other/connections")
        .json(json!({ "name": "CI", "scope": "write" }))
        .acting_as(&stranger)
        .await
        .assert_created()
        .json();
    let other_token = created["token"].as_str().expect("a token");

    for (name, arguments) in [
        (
            "relation_add",
            json!({ "key": "PAY-1", "kind": "related", "other": "PAY-2" }),
        ),
        (
            "relation_add",
            json!({ "key": "WEB-1", "kind": "related", "other": "PAY-2" }),
        ),
        (
            "relation_remove",
            json!({ "key": "PAY-2", "kind": "blocked_by", "other": "PAY-1" }),
        ),
    ] {
        let refused = tool(&app, other_token, name, arguments).await;
        assert_eq!(failure_text(&refused), "Not found.");
    }
    app.assert_database_count("issue_relations", 1).await;
}

// AC-7
// GIVEN a read key
// WHEN it lists tools and calls relation_add
// THEN the relation tools are not listed and the call is "This key is read-only."
#[laravel::test]
async fn a_read_key_gets_no_relation_writes(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    an_issue(&app, "acme", &project, &owner, "Second").await;
    let token = an_api_key(&app, &owner, "read").await;

    let listed = rpc(&app, &token, LEGACY_VERSION, "tools/list", json!({})).await;
    let refused = tool(
        &app,
        &token,
        "relation_add",
        json!({ "key": "DEN-2", "kind": "related", "other": "DEN-1" }),
    )
    .await;

    assert!(tool_names(&listed).iter().all(|name| !WRITE_TOOLS.contains(name)));
    assert_eq!(failure_text(&refused), "This key is read-only.");
    app.assert_database_count("issue_relations", 0).await;
}

// GIVEN DEN-2 blocked by DEN-1, and DEN-1 in the trash
// WHEN I call relation_remove {key: "DEN-2", kind: "blocked_by", other: "DEN-1"}
// THEN the relation is gone
#[laravel::test]
async fn a_relation_to_a_trashed_issue_can_be_removed(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let first = an_issue(&app, "acme", &project, &owner, "First").await;
    an_issue(&app, "acme", &project, &owner, "Second").await;
    let token = an_api_key(&app, &owner, "write").await;
    let blocked_by = json!({ "key": "DEN-2", "kind": "blocked_by", "other": "DEN-1" });
    tool(&app, &token, "relation_add", blocked_by.clone()).await;
    app.delete(issue_url("acme", &project, &first))
        .acting_as(&owner)
        .await
        .assert_ok();

    let removed = tool(&app, &token, "relation_remove", blocked_by).await;

    assert_eq!(removed["structuredContent"]["relations"]["relations"], json!([]));
}
