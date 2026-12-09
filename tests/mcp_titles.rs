#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared mcp helpers are used by other test files")]
#[path = "common/mcp.rs"]
mod mcp;

use app::models::User;
use http::{a_project, an_api_key};
use laravel::testing::prelude::*;
use mcp::{failure_text, tool};
use roster::{a_user, a_workspace};
use serde_json::{Value, json};

async fn a_page(app: &Application, user: &User, project_id: Option<&str>, title: &str) -> String {
    app.post("/api/workspaces/acme/pages")
        .json(json!({ "title": title, "project_id": project_id }))
        .acting_as(user)
        .await
        .assert_created()
        .json()["page_id"]
        .as_str()
        .expect("a page id")
        .to_owned()
}

async fn description_of(app: &Application, token: &str, key: &str) -> String {
    let issue = tool(app, token, "issue_get", json!({ "key": key })).await;

    issue["structuredContent"]["description"]
        .as_str()
        .expect("a description")
        .to_owned()
}

// AC-19
// GIVEN one live page "Runbook"
// WHEN an agent writes [[page:Runbook]] through issue_create, issue_update, comment_create, epic_create and epic_update
// THEN each stored text holds the page id in place of the title
// AND the match ignores case
#[laravel::test]
async fn a_page_title_becomes_its_id_in_every_write_tool(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    let page_id = a_page(&app, &owner, None, "Runbook").await;
    let link = format!("See [[page:{page_id}]]");

    let created = tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "DEN", "title": "Linked", "type": "task", "description": "See [[page:Runbook]]" }),
    )
    .await;
    assert_eq!(created["structuredContent"]["description"], link.as_str());

    tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "description": "See [[page:runbook]]" }),
    )
    .await;
    assert_eq!(description_of(&app, &token, "DEN-1").await, link);

    let comment = tool(
        &app,
        &token,
        "comment_create",
        json!({ "key": "DEN-1", "body": "See [[page:Runbook]]" }),
    )
    .await;
    assert_eq!(comment["structuredContent"]["comment"]["body"], link.as_str());

    let epic = tool(
        &app,
        &token,
        "epic_create",
        json!({ "project": "DEN", "title": "Ops", "description": "See [[page:Runbook]]" }),
    )
    .await["structuredContent"]["epic"]
        .clone();
    assert_eq!(epic["description"], link.as_str());

    let updated = tool(
        &app,
        &token,
        "epic_update",
        json!({ "epic_id": epic["epic_id"], "description": "Again [[page:Runbook]]" }),
    )
    .await;
    assert_eq!(
        updated["structuredContent"]["epic"]["description"],
        format!("Again [[page:{page_id}]]").as_str()
    );
}

// AC-19
// GIVEN two pages titled "Runbook" in Wiki and in DEN, and no page titled "Missing"
// WHEN an agent writes [[page:Runbook]] or [[page:Missing]] in an issue description
// THEN the call fails with "No single page is titled" and the candidates with their homes
// AND the issue description is not written
#[laravel::test]
async fn a_title_that_names_no_single_page_is_refused(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    a_page(&app, &owner, None, "Runbook").await;
    a_page(&app, &owner, project["project_id"].as_str(), "Runbook").await;
    tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "DEN", "title": "Linked", "type": "task", "description": "Before" }),
    )
    .await;

    let two = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "description": "See [[page:Runbook]]" }),
    )
    .await;
    let message = failure_text(&two);
    assert!(message.starts_with("description: No single page is titled 'Runbook'. Candidates: "));
    assert!(
        message.contains("Runbook (wiki)") && message.contains("Runbook (DEN)"),
        "{message}"
    );

    let none = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "description": "See [[page:Missing]]" }),
    )
    .await;
    assert!(failure_text(&none).starts_with("description: No single page is titled 'Missing'."));

    assert_eq!(description_of(&app, &token, "DEN-1").await, "Before");
}

// AC-19
// GIVEN a trashed page "Runbook" and a page "Runbook" in another workspace
// WHEN an agent writes [[page:Runbook]] in an issue description
// THEN the call fails because no live page of this workspace is titled "Runbook"
#[laravel::test]
async fn a_trashed_or_foreign_page_does_not_match(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    let trashed = a_page(&app, &owner, None, "Runbook").await;
    app.delete(format!("/api/workspaces/acme/pages/{trashed}"))
        .acting_as(&owner)
        .await
        .assert_no_content();
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "globex").await;
    app.post("/api/workspaces/globex/pages")
        .json(json!({ "title": "Runbook" }))
        .acting_as(&stranger)
        .await
        .assert_created();

    let result = tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "DEN", "title": "Linked", "type": "task", "description": "See [[page:Runbook]]" }),
    )
    .await;

    assert!(failure_text(&result).starts_with("description: No single page is titled 'Runbook'."));
}

// AC-19
// GIVEN one live page "Runbook"
// WHEN an agent writes [[page:Runbook]] inside an inline code span and inside a fenced block, next to the id and an odd token
// THEN the code spans, the id token and the odd tokens are stored as written
#[laravel::test]
async fn titles_in_code_and_unfit_tokens_are_left_alone(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    let page_id = a_page(&app, &owner, None, "Runbook").await;
    let long_title = "x".repeat(256);
    let text = format!(
        "`[[page:Runbook]]`\n```\n[[page:Runbook]]\n```\n[[page:{page_id}]] [[page:a[b]]] [[page:{long_title}]] [[page:]]"
    );

    let created = tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "DEN", "title": "Linked", "type": "task", "description": text }),
    )
    .await;

    let stored: &Value = &created["structuredContent"]["description"];
    assert_eq!(stored, text.as_str());
}
