#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[path = "common/mcp.rs"]
mod mcp;

use http::{a_project, an_api_key};
use laravel::testing::prelude::*;
use mcp::{LEGACY_VERSION, failure_text, rpc, tool, tool_names};
use roster::{a_user, a_workspace};
use serde_json::{Value, json};

const WRITE_TOOLS: [&str; 3] = ["page_create", "page_update", "page_move"];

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
// WHEN I call page_create {home: "wiki", title: "Runbook"}, page_get, then page_update with base_version 1
// THEN page_get returns version 1 in the wiki and the update saves and returns 2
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
        json!({ "page": page_id, "base_version": 1, "body": "Restart the worker." }),
    )
    .await;
    assert_eq!(saved["structuredContent"]["page"]["version"], 2);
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
// GIVEN a page with an icon and projects DEN and MOB
// WHEN I call page_update {icon: "none"}, page_move to "MOB", and page_move to "NOPE"
// THEN the icon is cleared, the page is in MOB with its body, and the unknown project is an error
#[laravel::test]
async fn a_page_loses_its_icon_and_moves_home(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "MOB").await;
    let token = an_api_key(&app, &owner, "write").await;
    let page_id = a_page(
        &app,
        &token,
        json!({ "home": "wiki", "title": "Runbook", "body": "Restart the worker.", "icon": "📦" }),
    )
    .await;

    let cleared = tool(&app, &token, "page_update", json!({ "page": page_id, "icon": "none" })).await;
    assert_eq!(cleared["structuredContent"]["page"]["icon"], json!(null));

    let moved = tool(&app, &token, "page_move", json!({ "page": page_id, "home": "MOB" })).await;
    assert_eq!(moved["structuredContent"]["page"]["home"], "MOB");
    assert_eq!(moved["structuredContent"]["body"], "Restart the worker.");

    let unknown = tool(&app, &token, "page_move", json!({ "page": page_id, "home": "NOPE" })).await;
    assert_eq!(failure_text(&unknown), "Unknown project 'NOPE'.");
}

// AC-18
// GIVEN a page in project MOB whose body says "worker"
// WHEN I call page_search with and without home "wiki"
// THEN the page is found without a home and not found in the wiki
#[laravel::test]
async fn pages_are_searched_by_home(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "MOB").await;
    let token = an_api_key(&app, &owner, "write").await;
    let page_id = a_page(
        &app,
        &token,
        json!({ "home": "MOB", "title": "Runbook", "body": "Restart the worker." }),
    )
    .await;

    let found = tool(&app, &token, "page_search", json!({ "query": "worker" })).await;
    assert_eq!(found["structuredContent"]["pages"][0]["page_id"], page_id.as_str());
    assert_eq!(found["structuredContent"]["pages"][0]["home"], "MOB");

    let in_wiki = tool(
        &app,
        &token,
        "page_search",
        json!({ "query": "worker", "home": "wiki" }),
    )
    .await;
    assert_eq!(in_wiki["structuredContent"]["pages"], json!([]));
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

// AC-18
// GIVEN a page with an icon
// WHEN page_create or page_update gets an icon that is not one emoji
// THEN the call is "icon: Pick one emoji." and nothing is stored or changed
#[laravel::test]
async fn an_icon_that_is_not_one_emoji_is_refused(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let created = tool(
        &app,
        &token,
        "page_create",
        json!({ "home": "wiki", "title": "Runbook", "icon": "📦" }),
    )
    .await;
    let page_id = created["structuredContent"]["page"]["page_id"].as_str().expect("an id");

    let refused_create = tool(
        &app,
        &token,
        "page_create",
        json!({ "home": "wiki", "title": "Second", "icon": "ab" }),
    )
    .await;
    let refused_update = tool(&app, &token, "page_update", json!({ "page": page_id, "icon": "🚀🚀" })).await;

    assert_eq!(failure_text(&refused_create), "icon: Pick one emoji.");
    assert_eq!(failure_text(&refused_update), "icon: Pick one emoji.");
    app.assert_database_count("pages", 1).await;
    let kept = tool(&app, &token, "page_get", json!({ "page": page_id })).await;
    assert_eq!(kept["structuredContent"]["page"]["icon"], "📦");
}

// AC-19
// GIVEN a page "Runbook" and a page "Twin" in Wiki and DEN
// WHEN page_create and page_update write [[page:Runbook]] or [[page:Twin]] in a body
// THEN a single title is stored as the page id
// AND an ambiguous title fails naming its candidates and the body is not written
#[laravel::test]
async fn page_bodies_link_pages_by_title(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    let runbook = tool(
        &app,
        &token,
        "page_create",
        json!({ "home": "wiki", "title": "Runbook" }),
    )
    .await;
    let runbook_id = runbook["structuredContent"]["page"]["page_id"].as_str().expect("an id");
    tool(&app, &token, "page_create", json!({ "home": "wiki", "title": "Twin" })).await;
    tool(&app, &token, "page_create", json!({ "home": "DEN", "title": "Twin" })).await;

    let created = tool(
        &app,
        &token,
        "page_create",
        json!({ "home": "wiki", "title": "Notes", "body": "See [[page:Runbook]]" }),
    )
    .await;
    assert_eq!(
        created["structuredContent"]["body"],
        format!("See [[page:{runbook_id}]]").as_str()
    );
    let notes_id = created["structuredContent"]["page"]["page_id"].as_str().expect("an id");

    let refused = tool(
        &app,
        &token,
        "page_update",
        json!({ "page": notes_id, "base_version": 1, "body": "See [[page:Twin]]" }),
    )
    .await;
    let message = failure_text(&refused);
    assert!(
        message.starts_with("body: No single page is titled 'Twin'. Candidates: "),
        "{message}"
    );
    assert!(
        message.contains("Twin (wiki)") && message.contains("Twin (DEN)"),
        "{message}"
    );
    let kept = tool(&app, &token, "page_get", json!({ "page": notes_id })).await;
    assert_eq!(kept["structuredContent"]["page"]["version"], 1);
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
    assert_eq!(found["structuredContent"]["pages"], json!([]));
    assert_eq!(failure_text(&intruded), "Unknown project 'DEN'.");
    let kept = tool(&app, &acme_token, "page_get", json!({ "page": page_id })).await;
    assert_eq!(kept["structuredContent"]["page"]["title"], "Ours");
    app.assert_database_count("pages", 1).await;
}
