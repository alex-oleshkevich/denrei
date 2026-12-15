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
use laravel::testing::prelude::*;
use mcp::{failure_text, tool};
use roster::{a_user, a_workspace, join};
use serde_json::Value;

async fn project_names(app: &Application, token: &str) -> Vec<String> {
    tool(app, token, "project_list", json!({})).await["structuredContent"]["projects"]
        .as_array()
        .expect("projects")
        .iter()
        .map(|project| format!("{} {}", project["key"], project["name"]))
        .collect()
}

// GIVEN an owner key, a member key and a key of another workspace
// WHEN each calls project_update on DEN
// THEN the owner renames the project and changes its key and color
// AND the member renames it too, the other workspace is "Unknown project 'DEN'.", and an invalid key is refused
#[laravel::test]
async fn a_member_edits_a_project(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let member = a_user("member@example.com").await;
    join(&workspace, &member, "member").await;
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;
    let owner_key = an_api_key(&app, &owner, "write").await;
    let member_key = an_api_key(&app, &member, "write").await;
    let stranger_key: Value = app
        .post("/api/workspaces/other/connections")
        .json(json!({ "name": "CI", "scope": "write" }))
        .acting_as(&stranger)
        .await
        .assert_created()
        .json();
    let stranger_key = stranger_key["token"].as_str().expect("a token");

    let by_member = tool(
        &app,
        &member_key,
        "project_update",
        json!({ "project": "DEN", "name": "Mine" }),
    )
    .await;
    let foreign = tool(
        &app,
        stranger_key,
        "project_update",
        json!({ "project": "DEN", "name": "Mine" }),
    )
    .await;
    let invalid = tool(
        &app,
        &owner_key,
        "project_update",
        json!({ "project": "DEN", "key": "x" }),
    )
    .await;
    let updated = tool(
        &app,
        &owner_key,
        "project_update",
        json!({ "project": "DEN", "name": " Denrei ", "key": "DNR", "hue": "teal" }),
    )
    .await;

    assert_eq!(by_member["structuredContent"]["project"]["name"], "Mine");
    assert_eq!(failure_text(&foreign), "Unknown project 'DEN'.");
    assert!(failure_text(&invalid).starts_with("key:"));
    assert_eq!(updated["structuredContent"]["project"]["hue"], "teal");
    assert_eq!(project_names(&app, &owner_key).await, ["\"DNR\" \"Denrei\""]);
}
