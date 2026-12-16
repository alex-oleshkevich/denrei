#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::models::User;
use http::{a_project, a_workspace_with_member};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde_json::Value;

fn epics_url(slug: &str, project: &Value) -> String {
    format!(
        "/api/workspaces/{slug}/projects/{}/epics",
        project["project_id"].as_str().expect("a project id")
    )
}

fn epic_url(slug: &str, project: &Value, epic: &Value) -> String {
    format!(
        "{}/{}",
        epics_url(slug, project),
        epic["epic_id"].as_str().expect("an epic id")
    )
}

async fn an_epic(app: &Application, slug: &str, project: &Value, user: &User, title: &str) -> Value {
    app.post(epics_url(slug, project))
        .json(json!({ "title": title, "target_date": "2026-12-05", "hue": "blue" }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn feed(app: &Application, slug: &str, project: &Value, epic: &Value, user: &User) -> Vec<Value> {
    app.get(format!("{}/activity", epic_url(slug, project, epic)))
        .acting_as(user)
        .await
        .assert_ok()
        .json()
        .as_array()
        .expect("a feed")
        .clone()
}

// AC-2
// GIVEN a member who creates an epic with target Dec 5 and hue blue
// WHEN the member changes the lead, the target date and the color in one PATCH
// THEN the feed holds epic.created, then three epic.changed rows with field, from and to, all by the member
#[laravel::test]
async fn each_changed_epic_field_is_logged_with_from_and_to(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(&app, "acme", &project, &member, "Offline sync").await;

    app.patch(epic_url("acme", &project, &epic))
        .json(json!({ "lead_id": member.id, "target_date": "2026-12-20", "hue": "teal" }))
        .acting_as(&member)
        .await
        .assert_ok();

    let rows = feed(&app, "acme", &project, &epic, &member).await;
    let kinds: Vec<&Value> = rows.iter().map(|row| &row["kind"]).collect();
    assert_eq!(kinds, ["epic.created", "epic.changed", "epic.changed", "epic.changed"]);
    assert_eq!(rows[0]["data"], json!({}));
    assert_eq!(
        rows[1]["data"],
        json!({ "field": "lead_id", "from": null, "to": member.id })
    );
    assert_eq!(
        rows[2]["data"],
        json!({ "field": "target_date", "from": "2026-12-05", "to": "2026-12-20" })
    );
    assert_eq!(rows[3]["data"], json!({ "field": "hue", "from": "blue", "to": "teal" }));
    assert!(rows.iter().all(|row| row["actor_id"] == member.id.to_string()));
    assert!(rows.iter().all(|row| row["issue_id"].is_null()));
    assert!(rows.iter().all(|row| row["epic_id"] == epic["epic_id"]));
}

// AC-3
// GIVEN an epic in workspace "beta" and an epic of another project in "acme"
// WHEN a member of "acme" reads their feeds, and a stranger reads the "acme" epic feed
// THEN each reply is 404
#[laravel::test]
async fn the_feed_is_invisible_outside_its_workspace_and_project(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let stranger = a_user("stranger@example.com").await;
    let beta_owner = a_user("beta-owner@example.com").await;
    a_workspace(&beta_owner, "beta").await;
    let beta_project = a_project(&app, "beta", &beta_owner, "API").await;
    let beta_epic = an_epic(&app, "beta", &beta_project, &beta_owner, "Theirs").await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let other_project = a_project(&app, "acme", &member, "WEB").await;
    let epic = an_epic(&app, "acme", &project, &member, "Ours").await;

    app.get(format!("{}/activity", epic_url("beta", &beta_project, &beta_epic)))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.get(format!("{}/activity", epic_url("acme", &beta_project, &beta_epic)))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.get(format!("{}/activity", epic_url("acme", &other_project, &epic)))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.get(format!("{}/activity", epic_url("acme", &project, &epic)))
        .acting_as(&stranger)
        .await
        .assert_not_found();
}

// AC-5
// GIVEN an epic with activity
// WHEN the epic is deleted
// THEN its activity rows stay and the delete adds one
#[laravel::test]
async fn deleting_the_epic_keeps_its_activity_and_records_the_delete(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(&app, "acme", &project, &member, "Offline sync").await;
    app.assert_database_count("activity", 1).await;

    app.delete(epic_url("acme", &project, &epic))
        .acting_as(&member)
        .await
        .assert_no_content();

    app.assert_database_count("activity", 2).await;
}
