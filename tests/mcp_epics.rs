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
use laravel::testing::prelude::*;
use mcp::{LEGACY_VERSION, failure_text, rpc, tool, tool_names};
use serde_json::Value;

const WRITE_TOOLS: [&str; 2] = ["epic_create", "epic_update"];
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
