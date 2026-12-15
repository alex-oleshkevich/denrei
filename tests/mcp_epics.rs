#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[path = "common/mcp.rs"]
mod mcp;

use app::models::Activity;
use http::{a_project, an_api_key};
use laravel::str::uuid;
use laravel::testing::prelude::*;
use mcp::{LEGACY_VERSION, failure_text, rpc, tool, tool_names};
use serde_json::Value;

const WRITE_TOOLS: [&str; 6] = [
    "epic_create",
    "epic_update",
    "epic_delete",
    "epic_restore",
    "epic_page_add",
    "epic_page_remove",
];
use roster::{a_user, a_workspace};

// AC-4
// GIVEN project DEN
// WHEN I call epic_create {project: "DEN", title: "MCP add-ons", target_date: "2027-01-15"}, then epic_get, then epic_update {lead: "me", start_date: "2027-02-01"}
// THEN create replies with hue "indigo" and state "planned"; epic_get lists its issues; project_get lists the epic
// AND the update is "target_date: The target date cannot be before the start date."
// AND start_date "15/01/2027" is "start_date must be YYYY-MM-DD."
#[laravel::test]
async fn epics_are_created_read_and_changed(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;

    let created = tool(
        &app,
        &token,
        "epic_create",
        json!({ "project": "DEN", "title": "MCP add-ons", "target_date": "2027-01-15" }),
    )
    .await;
    let epic = &created["structuredContent"]["epic"];
    assert_eq!(epic["hue"], "indigo");
    assert_eq!(epic["state"], "planned");
    let epic_id = epic["epic_id"].as_str().expect("an id").to_owned();

    tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "DEN", "title": "In the epic", "type": "task" }),
    )
    .await;
    let fetched = tool(&app, &token, "epic_get", json!({ "epic_id": epic_id })).await;
    assert_eq!(fetched["structuredContent"]["epic"]["title"], "MCP add-ons");
    assert!(fetched["structuredContent"]["issues"].is_array());

    let detail = tool(&app, &token, "project_get", json!({ "project": "DEN" })).await;
    assert_eq!(detail["structuredContent"]["epics"][0]["epic_id"], epic_id.as_str());

    let rejected = tool(
        &app,
        &token,
        "epic_update",
        json!({ "epic_id": epic_id, "lead": "me", "start_date": "2027-02-01" }),
    )
    .await;
    assert_eq!(
        failure_text(&rejected),
        "target_date: The target date cannot be before the start date."
    );

    let malformed = tool(
        &app,
        &token,
        "epic_update",
        json!({ "epic_id": epic_id, "start_date": "15/01/2027" }),
    )
    .await;
    assert_eq!(failure_text(&malformed), "start_date must be YYYY-MM-DD.");

    let changed = tool(
        &app,
        &token,
        "epic_update",
        json!({ "epic_id": epic_id, "lead": "me", "target_date": "none", "hue": "teal" }),
    )
    .await;
    let epic = &changed["structuredContent"]["epic"];
    assert_eq!(epic["lead_id"], owner.id.to_string());
    assert_eq!(epic["target_date"], json!(null));
    assert_eq!(epic["hue"], "teal");
}

// AC-6
// GIVEN an epic in "acme" and a write key of "other"
// WHEN that key calls epic_get and epic_update on the acme epic
// THEN each is a tool error "Not found." and the epic is unchanged
#[laravel::test]
async fn another_workspaces_epic_is_not_found(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let acme_token = an_api_key(&app, &owner, "write").await;
    let created = tool(
        &app,
        &acme_token,
        "epic_create",
        json!({ "project": "DEN", "title": "Ours" }),
    )
    .await;
    let epic_id = created["structuredContent"]["epic"]["epic_id"].as_str().expect("an id");

    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;
    let created: Value = app
        .post("/api/workspaces/other/connections")
        .json(json!({ "name": "CI", "scope": "write" }))
        .acting_as(&stranger)
        .await
        .assert_created()
        .json();
    let other_token = created["token"].as_str().expect("a token");

    let fetched = tool(&app, other_token, "epic_get", json!({ "epic_id": epic_id })).await;
    let changed = tool(
        &app,
        other_token,
        "epic_update",
        json!({ "epic_id": epic_id, "title": "Theirs" }),
    )
    .await;

    assert_eq!(failure_text(&fetched), "Not found.");
    assert_eq!(failure_text(&changed), "Not found.");
    let kept = tool(&app, &acme_token, "epic_get", json!({ "epic_id": epic_id })).await;
    assert_eq!(kept["structuredContent"]["epic"]["title"], "Ours");
}

// AC-7
// GIVEN a read key
// WHEN it lists tools and calls epic_create
// THEN epic_get is listed, the epic write tools are not, and the call is "This key is read-only."
#[laravel::test]
async fn a_read_key_gets_no_epic_writes(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "read").await;

    let listed = rpc(&app, &token, LEGACY_VERSION, "tools/list", json!({})).await;
    let refused = tool(
        &app,
        &token,
        "epic_create",
        json!({ "project": "DEN", "title": "Nope" }),
    )
    .await;

    let names = tool_names(&listed);
    assert!(names.contains(&"epic_get"));
    assert!(names.iter().all(|name| !WRITE_TOOLS.contains(name)));
    assert_eq!(failure_text(&refused), "This key is read-only.");
    app.assert_database_count("epics", 0).await;
}

// AC-2
// GIVEN an epic created over MCP with a write key
// WHEN the key calls epic_update with a new target date
// THEN the feed row is epic.changed by the key's user
#[laravel::test]
async fn an_mcp_epic_update_is_logged_with_the_callers_user(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    let created = tool(
        &app,
        &token,
        "epic_create",
        json!({ "project": "DEN", "title": "Sync" }),
    )
    .await;
    let epic_id = created["structuredContent"]["epic"]["epic_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    tool(
        &app,
        &token,
        "epic_update",
        json!({ "epic_id": epic_id, "target_date": "2027-01-15" }),
    )
    .await;

    let rows = Activity::query()
        .order_by(Activity::created_at.asc())
        .order_by(Activity::id.asc())
        .get()
        .await
        .expect("activity rows");
    let kinds: Vec<&str> = rows.iter().map(|row| row.kind.as_str()).collect();
    assert_eq!(kinds, ["epic.created", "epic.changed"]);
    assert!(rows.iter().all(|row| row.actor_id == owner.id));
}

async fn an_epic_and_a_page(app: &Application, token: &str) -> (String, String) {
    let created = tool(app, token, "epic_create", json!({ "project": "DEN", "title": "Sync" })).await;
    let epic_id = created["structuredContent"]["epic"]["epic_id"]
        .as_str()
        .expect("an id")
        .to_owned();
    let page = tool(app, token, "page_create", json!({ "home": "wiki", "title": "Runbook" })).await;
    let page_id = page["structuredContent"]["page"]["page_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    (epic_id, page_id)
}

fn titles(reply: &Value) -> Vec<&str> {
    reply["structuredContent"]["pages"]
        .as_array()
        .expect("pages")
        .iter()
        .map(|page| page["title"].as_str().expect("a title"))
        .collect()
}

// GIVEN an epic and a Wiki page
// WHEN a write key calls epic_page_add twice, then epic_page_remove
// THEN each reply lists the epic's pages: once after both adds, none after the remove
// AND epic_get lists the attached page while it is attached
// AND the page itself survives
#[laravel::test]
async fn a_page_is_attached_to_and_detached_from_an_epic(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    let (epic_id, page_id) = an_epic_and_a_page(&app, &token).await;
    let arguments = json!({ "epic_id": epic_id, "page": page_id });

    let first = tool(&app, &token, "epic_page_add", arguments.clone()).await;
    let second = tool(&app, &token, "epic_page_add", arguments.clone()).await;
    let fetched = tool(&app, &token, "epic_get", json!({ "epic_id": epic_id })).await;
    let removed = tool(&app, &token, "epic_page_remove", arguments).await;

    assert_eq!(titles(&first), ["Runbook"]);
    assert_eq!(titles(&second), ["Runbook"]);
    assert_eq!(titles(&fetched), ["Runbook"]);
    assert!(titles(&removed).is_empty());
    app.assert_database_count("epic_pages", 0).await;
    app.assert_database_count("pages", 1).await;
}

// GIVEN an epic of project DEN and a page of project PAY
// WHEN a write key calls epic_page_add with the PAY page
// THEN the page is attached: an epic links pages of any home in its workspace
#[laravel::test]
async fn an_epic_links_a_page_of_another_project(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    a_project(&app, "acme", &owner, "PAY").await;
    let token = an_api_key(&app, &owner, "write").await;
    let (epic_id, _) = an_epic_and_a_page(&app, &token).await;
    let page = tool(&app, &token, "page_create", json!({ "home": "PAY", "title": "Ledger" })).await;
    let page_id = page["structuredContent"]["page"]["page_id"].as_str().expect("an id");

    let reply = tool(
        &app,
        &token,
        "epic_page_add",
        json!({ "epic_id": epic_id, "page": page_id }),
    )
    .await;

    assert_eq!(titles(&reply), ["Ledger"]);
}

// GIVEN an epic in acme with a page, and a write key of workspace other
// WHEN the acme key attaches an unknown epic and an unknown page, and the other key attaches acme's page and detaches from acme's epic
// THEN every call is "Not found." and nothing is attached
#[laravel::test]
async fn unknown_and_foreign_epics_and_pages_are_not_found(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    let (epic_id, page_id) = an_epic_and_a_page(&app, &token).await;
    let missing = uuid().to_string();

    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;
    let created: Value = app
        .post("/api/workspaces/other/connections")
        .json(json!({ "name": "CI", "scope": "write" }))
        .acting_as(&stranger)
        .await
        .assert_created()
        .json();
    let other_token = created["token"].as_str().expect("a token");
    let other_page = tool(
        &app,
        other_token,
        "page_create",
        json!({ "home": "wiki", "title": "Theirs" }),
    )
    .await["structuredContent"]["page"]["page_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    let refused = [
        tool(
            &app,
            &token,
            "epic_page_add",
            json!({ "epic_id": missing, "page": page_id }),
        )
        .await,
        tool(
            &app,
            &token,
            "epic_page_add",
            json!({ "epic_id": epic_id, "page": missing }),
        )
        .await,
        tool(
            &app,
            &token,
            "epic_page_add",
            json!({ "epic_id": epic_id, "page": other_page }),
        )
        .await,
        tool(
            &app,
            other_token,
            "epic_page_add",
            json!({ "epic_id": epic_id, "page": other_page }),
        )
        .await,
        tool(
            &app,
            other_token,
            "epic_page_remove",
            json!({ "epic_id": epic_id, "page": other_page }),
        )
        .await,
    ];

    assert!(refused.iter().all(|reply| failure_text(reply) == "Not found."));
    app.assert_database_count("epic_pages", 0).await;
}

// GIVEN a read key
// WHEN it lists tools and calls epic_page_add
// THEN neither page tool is listed and the call is "This key is read-only."
#[laravel::test]
async fn a_read_key_cannot_attach_pages(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let write_token = an_api_key(&app, &owner, "write").await;
    let (epic_id, page_id) = an_epic_and_a_page(&app, &write_token).await;
    let token = an_api_key(&app, &owner, "read").await;

    let listed = rpc(&app, &token, LEGACY_VERSION, "tools/list", json!({})).await;
    let refused = tool(
        &app,
        &token,
        "epic_page_add",
        json!({ "epic_id": epic_id, "page": page_id }),
    )
    .await;

    let names = tool_names(&listed);
    assert!(!names.contains(&"epic_page_add") && !names.contains(&"epic_page_remove"));
    assert_eq!(failure_text(&refused), "This key is read-only.");
    app.assert_database_count("epic_pages", 0).await;
}

async fn listed_epics(app: &Application, token: &str, arguments: Value) -> usize {
    let listed = tool(app, token, "epic_list", arguments).await;

    listed["structuredContent"]["epics"].as_array().expect("epics").len()
}

// GIVEN 120 epics in DEN, one led by me and one titled "Needle"
// WHEN epic_list pages with the default limit, then filters by query, lead and trashed
// THEN pages hold 50, 50 and 20 epics without repeats, and each filter narrows the list
#[laravel::test]
async fn epic_list_pages_and_filters(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    for number in 0..120 {
        let lead = (number == 0).then_some("me");
        let title = if number == 1 {
            "Needle".to_owned()
        } else {
            format!("Epic {number}")
        };
        tool(
            &app,
            &token,
            "epic_create",
            json!({ "project": "DEN", "title": title, "lead": lead }),
        )
        .await;
    }

    let mut ids = Vec::new();
    let mut sizes = Vec::new();
    let mut cursor = Value::Null;
    loop {
        let page = tool(&app, &token, "epic_list", json!({ "project": "DEN", "cursor": cursor })).await;
        let page = &page["structuredContent"];
        let epics = page["epics"].as_array().expect("epics");
        sizes.push(epics.len());
        ids.extend(
            epics
                .iter()
                .map(|epic| epic["epic_id"].as_str().expect("an id").to_owned()),
        );
        cursor = page["next_cursor"].clone();
        if cursor.is_null() {
            break;
        }
    }
    ids.sort();
    ids.dedup();

    assert_eq!(sizes, [50, 50, 20]);
    assert_eq!(ids.len(), 120);
    assert_eq!(
        listed_epics(&app, &token, json!({ "project": "DEN", "query": "needle" })).await,
        1
    );
    assert_eq!(
        listed_epics(&app, &token, json!({ "project": "DEN", "lead": "me" })).await,
        1
    );
    assert_eq!(
        listed_epics(&app, &token, json!({ "project": "DEN", "lead": "none" })).await,
        50
    );
    assert_eq!(
        listed_epics(&app, &token, json!({ "project": "DEN", "trashed": "only" })).await,
        0
    );
}

async fn an_epic_with_an_issue(app: &Application, token: &str) -> String {
    let created = tool(
        app,
        token,
        "epic_create",
        json!({ "project": "DEN", "title": "Launch" }),
    )
    .await;
    let epic_id = created["structuredContent"]["epic"]["epic_id"]
        .as_str()
        .expect("an id")
        .to_owned();
    tool(
        app,
        token,
        "issue_create",
        json!({ "project": "DEN", "title": "In it", "type": "task", "epic": epic_id }),
    )
    .await;

    epic_id
}

// GIVEN an epic with an issue
// WHEN epic_delete trashes it, twice
// THEN epic_list, project_get, epic_get and the issue summary hide it, the row and issues.epic_id stay, and the first deleted_at is kept
#[laravel::test]
async fn epic_delete_hides_the_epic_and_keeps_its_issues(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    let epic_id = an_epic_with_an_issue(&app, &token).await;

    let deleted = tool(&app, &token, "epic_delete", json!({ "epic_id": epic_id })).await;
    let again = tool(&app, &token, "epic_delete", json!({ "epic_id": epic_id })).await;

    assert!(deleted["structuredContent"]["epic"]["deleted_at"].is_string());
    assert_eq!(
        again["structuredContent"]["epic"]["deleted_at"],
        deleted["structuredContent"]["epic"]["deleted_at"]
    );
    assert_eq!(listed_epics(&app, &token, json!({ "project": "DEN" })).await, 0);
    assert_eq!(
        listed_epics(&app, &token, json!({ "project": "DEN", "trashed": "only" })).await,
        1
    );
    let detail = tool(&app, &token, "project_get", json!({ "project": "DEN" })).await;
    assert_eq!(detail["structuredContent"]["epics"], json!([]));
    let issues = tool(&app, &token, "issue_list", json!({ "project": "DEN" })).await;
    assert_eq!(issues["structuredContent"]["issues"][0]["epic"], Value::Null);
    let fetched = tool(&app, &token, "epic_get", json!({ "epic_id": epic_id })).await;
    assert_eq!(failure_text(&fetched), "Not found.");
    app.assert_database_count("epics", 1).await;
}

// GIVEN a trashed epic with an issue
// WHEN epic_restore runs
// THEN the epic is listed again and the issue shows it
#[laravel::test]
async fn epic_restore_brings_the_epic_back_on_the_same_issues(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    let epic_id = an_epic_with_an_issue(&app, &token).await;
    tool(&app, &token, "epic_delete", json!({ "epic_id": epic_id })).await;

    let restored = tool(&app, &token, "epic_restore", json!({ "epic_id": epic_id })).await;

    assert!(restored["structuredContent"]["epic"]["deleted_at"].is_null());
    assert_eq!(listed_epics(&app, &token, json!({ "project": "DEN" })).await, 1);
    let issues = tool(&app, &token, "issue_list", json!({ "project": "DEN" })).await;
    assert_eq!(issues["structuredContent"]["issues"][0]["epic"]["title"], "Launch");
    let fetched = tool(&app, &token, "epic_get", json!({ "epic_id": epic_id })).await;
    assert_eq!(fetched["structuredContent"]["issues"][0]["key"], "DEN-1");
}
