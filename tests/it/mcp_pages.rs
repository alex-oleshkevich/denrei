use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use http::{a_project, an_api_key};
use laravel::testing::prelude::*;
use mcp::{LEGACY_VERSION, failure_text, rpc, tool, tool_names};
use roster::{a_user, a_workspace};
use serde_json::{Value, json};

const WRITE_TOOLS: [&str; 6] = [
    "page_create",
    "page_update",
    "page_move",
    "page_duplicate",
    "page_delete",
    "page_restore",
];

async fn a_stranger_key(app: &Application) -> String {
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;
    let created: Value = app
        .post("/api/workspaces/other/connections")
        .json(json!({ "name": "CI", "scope": "write" }))
        .acting_as(&stranger)
        .await
        .assert_created()
        .json();

    created["token"].as_str().expect("a token").to_owned()
}

async fn a_page(app: &Application, token: &str, arguments: Value) -> String {
    tool(app, token, "page_create", arguments).await["structuredContent"]["page"]["page_id"]
        .as_str()
        .expect("an id")
        .to_owned()
}

// AC-18
// GIVEN a write key
// WHEN I call page_create {home: "wiki", title: "Runbook"}, page_get, page_update with base_version 1, then
//      page_get with an offset and a limit
// THEN page_get returns version 1 in the wiki, the update saves and returns 2, and the last call returns only
//      those characters of the body, its length and the next offset
#[laravel::test]
async fn a_page_is_created_read_and_saved(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let page_id = a_page(
        &app,
        &token,
        json!({ "home": "wiki", "title": "Runbook", "icon": "📦" }),
    )
    .await;

    let fetched = tool(&app, &token, "page_get", json!({ "page": page_id })).await;
    assert_eq!(fetched["structuredContent"]["page"]["version"], 1);
    assert_eq!(fetched["structuredContent"]["page"]["home"], "wiki");
    assert_eq!(fetched["structuredContent"]["body"], "");

    let saved = tool(
        &app,
        &token,
        "page_update",
        json!({ "page": page_id, "base_version": 1, "body": "Перезапустите воркер." }),
    )
    .await;
    assert_eq!(saved["structuredContent"]["page"]["version"], 2);

    let part = tool(
        &app,
        &token,
        "page_get",
        json!({ "page": page_id, "offset": 14, "limit": 6 }),
    )
    .await;
    assert_eq!(part["structuredContent"]["body"], "воркер");
    assert_eq!(part["structuredContent"]["body_length"], 21);
    assert_eq!(part["structuredContent"]["next_offset"], 20);
}

// AC-18
// GIVEN a page saved at version 2
// WHEN I call page_update with base_version 1 again, and with a body and no base_version
// THEN the first is an error with version 2 and the body, the second is an error, and the body is unchanged
#[laravel::test]
async fn a_stale_or_unversioned_body_is_refused(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let page_id = a_page(&app, &token, json!({ "home": "wiki", "title": "Runbook" })).await;
    tool(
        &app,
        &token,
        "page_update",
        json!({ "page": page_id, "base_version": 1, "body": "Restart the worker." }),
    )
    .await;

    let stale = tool(
        &app,
        &token,
        "page_update",
        json!({ "page": page_id, "base_version": 1, "body": "Lost." }),
    )
    .await;
    assert_eq!(stale["isError"], true);
    assert_eq!(
        stale["structuredContent"]["message"],
        "This page changed since version 1."
    );
    assert_eq!(stale["structuredContent"]["version"], 2);
    assert_eq!(stale["structuredContent"]["body"], "Restart the worker.");

    let unversioned = tool(&app, &token, "page_update", json!({ "page": page_id, "body": "Lost." })).await;
    assert_eq!(
        failure_text(&unversioned),
        "base_version: Send the version this change is based on."
    );
    let kept = tool(&app, &token, "page_get", json!({ "page": page_id })).await;
    assert_eq!(kept["structuredContent"]["body"], "Restart the worker.");
}

// AC-18
// GIVEN a read key
// WHEN it lists tools and calls page_create
// THEN page_search and page_get are listed, the page write tools are not, and the call is "This key is read-only."
#[laravel::test]
async fn a_read_key_gets_no_page_writes(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "read").await;

    let listed = rpc(&app, &token, LEGACY_VERSION, "tools/list", json!({})).await;
    let refused = tool(&app, &token, "page_create", json!({ "home": "wiki", "title": "Nope" })).await;

    let names = tool_names(&listed);
    assert!(names.contains(&"page_search") && names.contains(&"page_get"));
    assert!(names.iter().all(|name| !WRITE_TOOLS.contains(name)));
    assert_eq!(failure_text(&refused), "This key is read-only.");
    app.assert_database_count("pages", 0).await;
}

// AC-20
// GIVEN a page in "acme" and a write key of "other"
// WHEN that key calls page_get, page_update and page_move on it, page_search, and page_create in an acme project
// THEN the calls are "Not found." or an unknown project, the search is empty and the page is unchanged
#[laravel::test]
async fn another_workspaces_page_is_not_found(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let acme_token = an_api_key(&app, &owner, "write").await;
    let created = tool(
        &app,
        &acme_token,
        "page_create",
        json!({ "home": "wiki", "title": "Ours", "body": "Secret" }),
    )
    .await;
    let page_id = created["structuredContent"]["page"]["page_id"].as_str().expect("an id");
    let other_token = a_stranger_key(&app).await;

    let fetched = tool(&app, &other_token, "page_get", json!({ "page": page_id })).await;
    let changed = tool(
        &app,
        &other_token,
        "page_update",
        json!({ "page": page_id, "title": "Theirs" }),
    )
    .await;
    let moved = tool(
        &app,
        &other_token,
        "page_move",
        json!({ "page": page_id, "home": "wiki" }),
    )
    .await;
    let duplicated = tool(&app, &other_token, "page_duplicate", json!({ "page": page_id })).await;
    let found = tool(&app, &other_token, "page_search", json!({ "query": "Secret" })).await;
    let intruded = tool(
        &app,
        &other_token,
        "page_create",
        json!({ "home": "DEN", "title": "Theirs" }),
    )
    .await;

    assert_eq!(failure_text(&fetched), "Not found.");
    assert_eq!(failure_text(&changed), "Not found.");
    assert_eq!(failure_text(&moved), "Not found.");
    assert_eq!(failure_text(&duplicated), "Not found.");
    assert_eq!(found["structuredContent"]["pages"], json!([]));
    assert_eq!(failure_text(&intruded), "Unknown project 'DEN'.");
    let kept = tool(&app, &acme_token, "page_get", json!({ "page": page_id })).await;
    assert_eq!(kept["structuredContent"]["page"]["title"], "Ours");
    app.assert_database_count("pages", 1).await;
}

fn child_titles(reply: &Value) -> Vec<&str> {
    reply["structuredContent"]["children"]
        .as_array()
        .expect("children")
        .iter()
        .map(|child| child["title"].as_str().expect("a title"))
        .collect()
}

// N-AC-8
// GIVEN a write key and a page "Handbook" in the wiki
// WHEN I call page_create {parent: Handbook, title: "On-call"}, then page_create {parent: On-call, title: "Pager"}
// THEN each page is in the wiki under its parent, and page_get on "On-call" names its parent and lists "Pager"
// AND page_move {page: On-call, parent: "none"} makes it top-level again
#[laravel::test]
async fn an_agent_builds_a_hierarchy_and_flattens_it(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let handbook = a_page(&app, &token, json!({ "home": "wiki", "title": "Handbook" })).await;
    let on_call = tool(
        &app,
        &token,
        "page_create",
        json!({ "parent": handbook, "title": "On-call" }),
    )
    .await;
    let on_call_id = on_call["structuredContent"]["page"]["page_id"].as_str().expect("an id");
    a_page(&app, &token, json!({ "parent": on_call_id, "title": "Pager" })).await;

    let fetched = tool(&app, &token, "page_get", json!({ "page": on_call_id })).await;
    assert_eq!(on_call["structuredContent"]["page"]["home"], "wiki");
    assert_eq!(fetched["structuredContent"]["page"]["parent_id"], handbook.as_str());
    assert_eq!(child_titles(&fetched), ["Pager"]);

    let flat = tool(
        &app,
        &token,
        "page_move",
        json!({ "page": on_call_id, "parent": "none" }),
    )
    .await;
    assert_eq!(flat["structuredContent"]["page"]["parent_id"], json!(null));
    assert_eq!(child_titles(&flat), ["Pager"]);
}

// N-AC-8, N-AC-12
// GIVEN a page "Ours" and a page "Mine" in "acme", and a write key of "other"
// WHEN that key calls page_create {parent: Ours}, and page_move {page: Theirs, parent: Ours} and {page: Theirs, after: Ours} on its own page
// THEN each is an error with the API message, and nothing is written in "acme"
#[laravel::test]
async fn a_parent_or_neighbor_from_another_workspace_is_refused(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let acme_token = an_api_key(&app, &owner, "write").await;
    let ours = a_page(&app, &acme_token, json!({ "home": "wiki", "title": "Ours" })).await;
    let other_token = a_stranger_key(&app).await;
    let theirs = a_page(&app, &other_token, json!({ "home": "wiki", "title": "Theirs" })).await;

    let created = tool(
        &app,
        &other_token,
        "page_create",
        json!({ "parent": ours, "title": "Intruder" }),
    )
    .await;
    let parented = tool(
        &app,
        &other_token,
        "page_move",
        json!({ "page": theirs, "parent": ours }),
    )
    .await;
    let ordered = tool(
        &app,
        &other_token,
        "page_move",
        json!({ "page": theirs, "after": ours }),
    )
    .await;

    assert_eq!(failure_text(&created), "parent_id: Pick a page in this workspace.");
    assert_eq!(failure_text(&parented), "parent_id: Pick a page in this workspace.");
    assert_eq!(failure_text(&ordered), "after_page_id: Pick a page beside this one.");
    let kept = tool(&app, &acme_token, "page_get", json!({ "page": ours })).await;
    assert_eq!(child_titles(&kept), Vec::<&str>::new());
    app.assert_database_count("pages", 2).await;
}

// GIVEN a page "Runbook" with a body
// WHEN I call page_duplicate {page: Runbook}
// THEN the reply is the new page "Runbook (copy)" with the same body, version 1 and no children
#[laravel::test]
async fn an_agent_duplicates_a_page(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let runbook = a_page(
        &app,
        &token,
        json!({ "home": "wiki", "title": "Runbook", "body": "Steps" }),
    )
    .await;

    let copy = tool(&app, &token, "page_duplicate", json!({ "page": runbook })).await;

    let page = &copy["structuredContent"];
    assert_eq!(page["page"]["title"], "Runbook (copy)");
    assert_eq!(page["page"]["version"], 1);
    assert_eq!(page["body"], "Steps");
    assert_eq!(page["children"], json!([]));
    assert_ne!(page["page"]["page_id"], runbook.as_str());
    app.assert_database_count("pages", 2).await;
}

// GIVEN a page with a subpage
// WHEN I call page_delete, twice, then page_restore
// THEN both pages leave page_search and show under trashed "only" with deleted_at, and page_get still reads them
// AND the restore brings both back
#[laravel::test]
async fn a_page_is_trashed_and_restored_with_its_subpages(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let parent = a_page(&app, &token, json!({ "home": "wiki", "title": "Parent" })).await;
    a_page(&app, &token, json!({ "parent": parent, "title": "Child" })).await;
    let titles = async |arguments: Value| -> Vec<String> {
        tool(&app, &token, "page_search", arguments).await["structuredContent"]["pages"]
            .as_array()
            .expect("pages")
            .iter()
            .map(|page| page["title"].as_str().expect("a title").to_owned())
            .collect()
    };

    let deleted = tool(&app, &token, "page_delete", json!({ "page": parent })).await;
    tool(&app, &token, "page_delete", json!({ "page": parent })).await;

    assert!(deleted["structuredContent"]["page"]["deleted_at"].is_string());
    assert!(titles(json!({ "query": "" })).await.is_empty());
    assert_eq!(titles(json!({ "query": "", "trashed": "only" })).await.len(), 2);
    let fetched = tool(&app, &token, "page_get", json!({ "page": parent })).await;
    assert!(fetched["structuredContent"]["page"]["deleted_at"].is_string());

    tool(&app, &token, "page_restore", json!({ "page": parent })).await;

    assert_eq!(titles(json!({ "query": "" })).await.len(), 2);
    assert!(titles(json!({ "query": "", "trashed": "only" })).await.is_empty());
}
