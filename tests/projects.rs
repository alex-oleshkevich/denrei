#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use app::models::{User, Workspace};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join, join_disabled, last_sync_id};
use serde_json::Value;

fn projects_url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/projects")
}

fn project_url(slug: &str, project_id: &Value) -> String {
    format!(
        "/api/workspaces/{slug}/projects/{}",
        project_id.as_str().expect("a project id")
    )
}

async fn a_project(app: &Application, slug: &str, user: &User, name: &str, key: &str) -> Value {
    app.post(projects_url(slug))
        .json(json!({ "name": name, "key": key, "hue": "blue" }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn a_workspace_with_member() -> (Workspace, User) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let member = a_user("member@example.com").await;
    join(&workspace, &member, "member").await;

    (workspace, member)
}

// GIVEN workspace "acme" with a member
// WHEN the member creates the project "Payments" with key PAY and hue teal
// THEN the reply is 201 with the ProjectView, one row exists, and the sync id grew by one
#[laravel::test]
async fn a_member_creates_a_project(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let sync_before = last_sync_id(&workspace).await;

    let reply = app
        .post(projects_url("acme"))
        .json(json!({ "name": " Payments ", "key": "PAY", "hue": "teal" }))
        .acting_as(&member)
        .await
        .assert_created()
        .assert_json(json!({ "key": "PAY", "name": "Payments", "hue": "teal" }))
        .json();

    assert!(reply["project_id"].is_string());

    app.assert_database_count("projects", 1).await;
    assert_eq!(last_sync_id(&workspace).await, sync_before + 1);
}

// GIVEN workspace "acme" with a member
// WHEN the member creates a project
// THEN the project has the six seeded statuses, each in its category
#[laravel::test]
async fn a_new_project_gets_the_seeded_statuses(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    a_project(&app, "acme", &member, "Payments", "PAY").await;

    app.assert_database_count("statuses", 6).await;
    for (name, category) in [
        ("Backlog", "backlog"),
        ("Todo", "unstarted"),
        ("In Progress", "started"),
        ("Done", "completed"),
        ("Canceled", "canceled"),
        ("Duplicate", "duplicate"),
    ] {
        app.assert_database_has("statuses", json!({ "name": name, "category": category }))
            .await;
    }
}

// GIVEN projects "Zeta", "Alpha" and "Beta" in "acme"
// WHEN a member lists the projects
// THEN they come back ordered by name
#[laravel::test]
async fn projects_are_listed_by_name(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    for (name, key) in [("Zeta", "ZET"), ("Alpha", "ALP"), ("Beta", "BET")] {
        a_project(&app, "acme", &member, name, key).await;
    }

    app.get(projects_url("acme"))
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_count(3)
        .assert_json_path("0.name", "Alpha")
        .assert_json_path("1.name", "Beta")
        .assert_json_path("2.name", "Zeta");
}

// GIVEN workspace "acme" with a member
// WHEN they create a project with a bad key, a bad hue, an empty name or a name over 64 characters
// THEN each reply is 422 on that field and no row is written
#[laravel::test]
async fn bad_input_is_unprocessable_and_writes_nothing(app: Application) {
    let (_, member) = a_workspace_with_member().await;

    for (body, field) in [
        (json!({ "name": "A", "key": "p", "hue": "blue" }), "key"),
        (json!({ "name": "A", "key": "pay", "hue": "blue" }), "key"),
        (json!({ "name": "A", "key": "1AB", "hue": "blue" }), "key"),
        (json!({ "name": "A", "key": "TOOLONG", "hue": "blue" }), "key"),
        (json!({ "name": "A", "key": "PAY", "hue": "chartreuse" }), "hue"),
        (json!({ "name": "   ", "key": "PAY", "hue": "blue" }), "name"),
        (json!({ "name": "x".repeat(65), "key": "PAY", "hue": "blue" }), "name"),
    ] {
        app.post(projects_url("acme"))
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    app.assert_database_count("projects", 0).await;
}

// GIVEN project PAY in "acme" and project API in "beta"
// WHEN a member creates another PAY in "acme", and creates API in "acme"
// THEN the first is 422 on key with "This key is already in use." and the second is 201
#[laravel::test]
async fn a_key_is_unique_within_its_workspace(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    a_workspace(&member, "beta").await;
    a_project(&app, "acme", &member, "Payments", "PAY").await;
    a_project(&app, "beta", &member, "Api", "API").await;
    let duplicate = json!({ "name": "Other", "key": "PAY", "hue": "red" });

    app.post(projects_url("acme"))
        .json(duplicate)
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid_messages(&[("key", "This key is already in use.")]);
    app.post(projects_url("acme"))
        .json(json!({ "name": "Api", "key": "API", "hue": "red" }))
        .acting_as(&member)
        .await
        .assert_created();
}

// GIVEN project PAY in "acme"
// WHEN a member renames it, recolors it and changes its key, each in its own PATCH
// THEN each reply is 200 with the new view, only that field changed, and the sync id grew by one each time
#[laravel::test]
async fn a_member_renames_recolors_and_rekeys_a_project(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "Payments", "PAY").await;
    let url = project_url("acme", &project["project_id"]);
    let mut sync_id = last_sync_id(&workspace).await;

    for (body, expected) in [
        (
            json!({ "name": "Billing" }),
            json!({ "name": "Billing", "key": "PAY", "hue": "blue" }),
        ),
        (
            json!({ "hue": "pink" }),
            json!({ "name": "Billing", "key": "PAY", "hue": "pink" }),
        ),
        (
            json!({ "key": "BIL" }),
            json!({ "name": "Billing", "key": "BIL", "hue": "pink" }),
        ),
        (json!({ "key": "BIL" }), json!({ "key": "BIL" })),
    ] {
        app.patch(&url)
            .json(body)
            .acting_as(&member)
            .await
            .assert_ok()
            .assert_json(expected);

        sync_id += 1;
        assert_eq!(last_sync_id(&workspace).await, sync_id);
    }
}

// GIVEN projects PAY and API in "acme"
// WHEN a member changes PAY to the key API, or sends a bad key, hue or name
// THEN each reply is 422 and PAY is unchanged
#[laravel::test]
async fn a_patch_cannot_take_another_projects_key(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "Payments", "PAY").await;
    a_project(&app, "acme", &member, "Api", "API").await;
    let url = project_url("acme", &project["project_id"]);

    for (body, field) in [
        (json!({ "key": "API" }), "key"),
        (json!({ "key": "api" }), "key"),
        (json!({ "hue": "chartreuse" }), "hue"),
        (json!({ "name": "" }), "name"),
    ] {
        app.patch(&url)
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    app.assert_database_has("projects", json!({ "key": "PAY", "name": "Payments" }))
        .await;
}

// GIVEN project PAY in "acme"
// WHEN a user outside "acme", a disabled member, or anyone on an unknown slug lists, creates or patches
// THEN every reply is 404 and nothing changes
#[laravel::test]
async fn non_members_and_disabled_members_get_404(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "Payments", "PAY").await;
    let (outsider, gone) = (a_user("out@example.com").await, a_user("gone@example.com").await);
    a_workspace(&outsider, "beta").await;
    join_disabled(&workspace, &gone).await;
    let sync_before = last_sync_id(&workspace).await;
    let body = json!({ "name": "Hack", "key": "HAK", "hue": "red" });

    for (actor, slug) in [(&outsider, "acme"), (&gone, "acme"), (&member, "missing")] {
        app.get(projects_url(slug)).acting_as(actor).await.assert_not_found();
        app.post(projects_url(slug))
            .json(&body)
            .acting_as(actor)
            .await
            .assert_not_found();
        app.patch(project_url(slug, &project["project_id"]))
            .json(&body)
            .acting_as(actor)
            .await
            .assert_not_found();
    }

    app.assert_database_count("projects", 1).await;
    assert_eq!(last_sync_id(&workspace).await, sync_before);
}

// GIVEN project API in workspace "beta" and project PAY in "acme"
// WHEN an "acme" member lists "acme" and patches the beta project through "acme"
// THEN only PAY is listed and the patch is 404 and leaves the beta project unchanged
#[laravel::test]
async fn a_project_of_another_workspace_is_invisible(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    a_workspace(&member, "beta").await;
    a_project(&app, "acme", &member, "Payments", "PAY").await;
    let foreign = a_project(&app, "beta", &member, "Api", "API").await;

    app.get(projects_url("acme"))
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_count(1)
        .assert_json_path("0.key", "PAY");
    app.patch(project_url("acme", &foreign["project_id"]))
        .json(json!({ "name": "Taken" }))
        .acting_as(&member)
        .await
        .assert_not_found();

    app.assert_database_has("projects", json!({ "key": "API", "name": "Api" }))
        .await;
}
