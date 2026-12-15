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

// GIVEN a page saved with a body at version 2
// WHEN I call page_update with base_version 2 and an empty body
// THEN the page is at version 3 and page_get returns an empty body
#[laravel::test]
async fn a_page_body_is_cleared(app: Application) {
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

    let cleared = tool(
        &app,
        &token,
        "page_update",
        json!({ "page": page_id, "base_version": 2, "body": "" }),
    )
    .await;

    assert_eq!(cleared["structuredContent"]["page"]["version"], 3);
    let fetched = tool(&app, &token, "page_get", json!({ "page": page_id })).await;
    assert_eq!(fetched["structuredContent"]["body"], "");
}

// AC-18
// GIVEN a page made through the tools
// WHEN I call page_update {full_width: true}, without base_version
// THEN the reply says full_width is true and the version is still 1
#[laravel::test]
async fn a_page_is_set_to_full_width(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let page_id = a_page(&app, &token, json!({ "home": "wiki", "title": "Runbook" })).await;

    let saved = tool(
        &app,
        &token,
        "page_update",
        json!({ "page": page_id, "full_width": true }),
    )
    .await;

    assert_eq!(saved["structuredContent"]["full_width"], true);
    assert_eq!(saved["structuredContent"]["page"]["version"], 1);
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

// N-AC-12
// GIVEN a page "Handbook" with subpages "X", "Y" and "Z" in that order
// WHEN I call page_move {page: Z, after: "none"}, then {page: Y, after: Z}
// THEN page_get on "Handbook" lists Z, Y, X
// AND page_search shows each subpage's parent_id
#[laravel::test]
async fn an_agent_orders_siblings_with_after(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let handbook = a_page(&app, &token, json!({ "home": "wiki", "title": "Handbook" })).await;
    let x = a_page(&app, &token, json!({ "parent": handbook, "title": "X" })).await;
    let y = a_page(&app, &token, json!({ "parent": handbook, "title": "Y" })).await;
    let z = a_page(&app, &token, json!({ "parent": handbook, "title": "Z" })).await;
    let before = tool(&app, &token, "page_get", json!({ "page": handbook })).await;

    tool(&app, &token, "page_move", json!({ "page": z, "after": "none" })).await;
    let moved = tool(&app, &token, "page_move", json!({ "page": y, "after": z })).await;

    let after = tool(&app, &token, "page_get", json!({ "page": handbook })).await;
    assert_eq!(child_titles(&before), ["X", "Y", "Z"]);
    assert_eq!(child_titles(&after), ["Z", "Y", "X"]);
    assert_eq!(moved["structuredContent"]["page"]["parent_id"], handbook.as_str());
    let found = tool(&app, &token, "page_search", json!({ "query": "" })).await;
    let listed = found["structuredContent"]["pages"].as_array().expect("pages");
    let child = listed
        .iter()
        .find(|page| page["page_id"] == x.as_str())
        .expect("a result");
    assert_eq!(child["parent_id"], handbook.as_str());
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

// N-AC-8
// GIVEN a page "Handbook" in project MOB
// WHEN I call page_create with parent Handbook and home "wiki", page_create with neither home nor parent, and page_move with nothing to change
// THEN each is an error and no page is written
#[laravel::test]
async fn a_new_page_needs_a_home_or_a_parent_in_that_home(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "MOB").await;
    let token = an_api_key(&app, &owner, "write").await;
    let handbook = a_page(&app, &token, json!({ "home": "MOB", "title": "Handbook" })).await;

    let mismatched = tool(
        &app,
        &token,
        "page_create",
        json!({ "home": "wiki", "parent": handbook, "title": "Stray" }),
    )
    .await;
    let homeless = tool(&app, &token, "page_create", json!({ "title": "Stray" })).await;
    let idle = tool(&app, &token, "page_move", json!({ "page": handbook })).await;

    assert_eq!(
        failure_text(&mismatched),
        "parent_id: A subpage stays in its parent's home."
    );
    assert_eq!(failure_text(&homeless), "Give a home or a parent.");
    assert_eq!(failure_text(&idle), "Give a home, a parent or after.");
    app.assert_database_count("pages", 1).await;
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

// GIVEN three pages whose titles say "deploy", and one that does not
// WHEN I call page_search {query: "deploy", limit: 2} and then with its next_cursor, and with a cursor that is not one
// THEN the first call finds two pages and a next_cursor, the second the third page and a null next_cursor
// AND the bad cursor fails with "cursor is not valid. Start again without it."
// AND an empty query pages the same way
#[laravel::test]
async fn page_search_pages_with_a_cursor(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "MOB").await;
    let token = an_api_key(&app, &owner, "write").await;
    for title in ["Deploy one", "Deploy two", "Deploy three", "Other"] {
        a_page(&app, &token, json!({ "home": "MOB", "title": title })).await;
    }

    let first = tool(&app, &token, "page_search", json!({ "query": "deploy", "limit": 2 })).await;
    let cursor = first["structuredContent"]["next_cursor"].clone();
    let second = tool(
        &app,
        &token,
        "page_search",
        json!({ "query": "deploy", "limit": 2, "cursor": cursor }),
    )
    .await;
    let refused = tool(
        &app,
        &token,
        "page_search",
        json!({ "query": "deploy", "cursor": "not-a-cursor" }),
    )
    .await;
    let recent = tool(&app, &token, "page_search", json!({ "query": "", "limit": 3 })).await;
    let recent_rest = tool(
        &app,
        &token,
        "page_search",
        json!({ "query": "", "limit": 3, "cursor": recent["structuredContent"]["next_cursor"] }),
    )
    .await;

    assert_eq!(first["structuredContent"]["pages"].as_array().expect("pages").len(), 2);
    assert!(cursor.is_string());
    assert_eq!(second["structuredContent"]["pages"].as_array().expect("pages").len(), 1);
    assert_eq!(second["structuredContent"]["next_cursor"], Value::Null);
    assert_eq!(failure_text(&refused), "cursor is not valid. Start again without it.");
    assert_eq!(recent["structuredContent"]["pages"].as_array().expect("pages").len(), 3);
    assert_eq!(
        recent_rest["structuredContent"]["pages"]
            .as_array()
            .expect("pages")
            .len(),
        1
    );
    assert_eq!(recent_rest["structuredContent"]["next_cursor"], Value::Null);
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

// GIVEN a page of one workspace and a key of another
// WHEN the other key calls page_delete and page_restore on it
// THEN both are "Not found." and the page stays live
#[laravel::test]
async fn another_workspaces_page_cannot_be_trashed(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let page_id = a_page(&app, &token, json!({ "home": "wiki", "title": "Ours" })).await;
    let other_token = a_stranger_key(&app).await;

    for name in ["page_delete", "page_restore"] {
        let result = tool(&app, &other_token, name, json!({ "page": page_id })).await;

        assert_eq!(failure_text(&result), "Not found.", "{name}");
    }
    let kept = tool(&app, &token, "page_get", json!({ "page": page_id })).await;
    assert_eq!(kept["structuredContent"]["page"]["deleted_at"], Value::Null);
}
