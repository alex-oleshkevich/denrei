#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::models::User;
use http::{a_project, a_workspace_with_member};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join, join_disabled};
use serde_json::{Value, json};

const MAX_BODY_CHARS: usize = 100_000;

fn epic_url(slug: &str, project: &Value, epic: &Value) -> String {
    format!(
        "/api/workspaces/{slug}/projects/{}/epics/{}",
        project["project_id"].as_str().expect("a project id"),
        epic["epic_id"].as_str().expect("an epic id")
    )
}

fn comments_url(slug: &str, project: &Value, epic: &Value) -> String {
    format!("{}/comments", epic_url(slug, project, epic))
}

fn comment_url(comments: &str, comment: &Value) -> String {
    format!("{comments}/{}", comment["comment_id"].as_str().expect("a comment id"))
}

async fn an_epic(app: &Application, slug: &str, project: &Value, user: &User) -> Value {
    app.post(format!(
        "/api/workspaces/{slug}/projects/{}/epics",
        project["project_id"].as_str().expect("a project id")
    ))
    .json(json!({ "title": "Offline sync", "hue": "blue" }))
    .acting_as(user)
    .await
    .assert_created()
    .json()
}

async fn list(app: &Application, url: &str, user: &User) -> Vec<Value> {
    app.get(url)
        .acting_as(user)
        .await
        .assert_ok()
        .json()
        .as_array()
        .expect("a list")
        .clone()
}

async fn an_epic_comment(app: &Application, url: impl AsRef<str>, user: &User, body: &str) -> Value {
    app.post(url)
        .json(json!({ "body": body }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

// AC-4
// GIVEN an epic
// WHEN a member posts "  Blocked  " and then "Next"
// THEN the first reply is 201 with the trimmed body and the author
// AND the list returns both comments oldest first
#[laravel::test]
async fn a_member_comments_on_an_epic(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(&app, "acme", &project, &member).await;
    let url = comments_url("acme", &project, &epic);

    let first = an_epic_comment(&app, &url, &member, "  Blocked  ").await;
    an_epic_comment(&app, &url, &member, "Next").await;

    assert_eq!(first["body"], "Blocked");
    assert_eq!(first["author_id"], member.id.to_string());
    assert_eq!(first["epic_id"], epic["epic_id"]);
    let list = app.get(url).acting_as(&member).await.assert_ok().json();
    let bodies: Vec<&Value> = list
        .as_array()
        .expect("a list")
        .iter()
        .map(|row| &row["body"])
        .collect();
    assert_eq!(bodies, ["Blocked", "Next"]);
}

// AC-4
// GIVEN an epic
// WHEN a member posts an empty, a blank, an oversized and a missing body
// THEN each is 422 on body and no comment is stored
// AND a body of exactly 100000 characters is accepted
#[laravel::test]
async fn a_comment_body_is_one_to_100000_characters(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(&app, "acme", &project, &member).await;
    let url = comments_url("acme", &project, &epic);

    for body in [
        json!({ "body": "" }),
        json!({ "body": "   " }),
        json!({ "body": "x".repeat(MAX_BODY_CHARS + 1) }),
        json!({}),
    ] {
        app.post(url.clone())
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&["body"]);
    }
    app.assert_database_count("epic_comments", 0).await;

    an_epic_comment(&app, &url, &member, &"x".repeat(MAX_BODY_CHARS)).await;
    app.assert_database_count("epic_comments", 1).await;
}

// AC-5
// GIVEN Ana's comment on an epic, a member who is not Ana, and an admin
// WHEN the other member deletes it
// THEN the reply is 403 and the comment stays
// AND WHEN Ana deletes it the reply is 204, and WHEN the admin deletes another of Ana's comments it is 204
#[laravel::test]
async fn only_the_author_or_a_manager_can_delete(app: Application) {
    let (workspace, ana) = a_workspace_with_member().await;
    let jonas = a_user("jonas@example.com").await;
    join(&workspace, &jonas, "member").await;
    let admin = a_user("admin@example.com").await;
    join(&workspace, &admin, "admin").await;
    let project = a_project(&app, "acme", &ana, "MOB").await;
    let epic = an_epic(&app, "acme", &project, &ana).await;
    let url = comments_url("acme", &project, &epic);
    let first = an_epic_comment(&app, &url, &ana, "First").await;
    let second = an_epic_comment(&app, &url, &ana, "Second").await;

    app.delete(comment_url(&url, &first))
        .acting_as(&jonas)
        .await
        .assert_forbidden();
    app.assert_database_count("epic_comments", 2).await;

    app.delete(comment_url(&url, &first))
        .acting_as(&ana)
        .await
        .assert_no_content();
    app.delete(comment_url(&url, &second))
        .acting_as(&admin)
        .await
        .assert_no_content();

    app.assert_database_count("epic_comments", 2).await;
    assert!(list(&app, &url, &admin).await.is_empty());
}

// GIVEN Ana's epic comment trashed by an admin
// WHEN Ana tries to restore it, and then the admin does
// THEN Ana is 403 and the comment stays trashed, and the admin's restore clears deleted_by
#[laravel::test]
async fn only_an_admin_restores_what_an_admin_trashed(app: Application) {
    let (workspace, ana) = a_workspace_with_member().await;
    let admin = a_user("admin@example.com").await;
    join(&workspace, &admin, "admin").await;
    let project = a_project(&app, "acme", &ana, "MOB").await;
    let epic = an_epic(&app, "acme", &project, &ana).await;
    let url = comments_url("acme", &project, &epic);
    let comment = an_epic_comment(&app, &url, &ana, "First").await;
    app.delete(comment_url(&url, &comment))
        .acting_as(&admin)
        .await
        .assert_no_content();

    app.post(format!("{}/restore", comment_url(&url, &comment)))
        .acting_as(&ana)
        .await
        .assert_forbidden();
    assert!(list(&app, &url, &ana).await.is_empty());
    app.assert_database_has("epic_comments", json!({ "deleted_by": admin.id }))
        .await;

    app.post(format!("{}/restore", comment_url(&url, &comment)))
        .acting_as(&admin)
        .await
        .assert_no_content();
    assert_eq!(list(&app, &url, &ana).await.len(), 1);
    app.assert_database_missing("epic_comments", json!({ "deleted_by": admin.id }))
        .await;
}

// AC-4
// GIVEN an epic comment on "acme"
// WHEN a disabled member or a stranger lists, posts or deletes
// THEN every reply is 404 and nothing changes
#[laravel::test]
async fn strangers_and_disabled_members_get_404(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let disabled = a_user("disabled@example.com").await;
    join_disabled(&workspace, &disabled).await;
    let stranger = a_user("stranger@example.com").await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(&app, "acme", &project, &member).await;
    let url = comments_url("acme", &project, &epic);
    let comment = an_epic_comment(&app, &url, &member, "Mine").await;

    for user in [&disabled, &stranger] {
        app.get(url.clone()).acting_as(user).await.assert_not_found();
        app.post(url.clone())
            .json(json!({ "body": "Hi" }))
            .acting_as(user)
            .await
            .assert_not_found();
        app.delete(comment_url(&url, &comment))
            .acting_as(user)
            .await
            .assert_not_found();
    }

    app.assert_database_count("epic_comments", 1).await;
}

// AC-4
// GIVEN an epic with a comment, a second epic, an epic of another project, and an epic with a comment in "beta"
// WHEN a member of "acme" reads, posts or deletes through the wrong epic, project or workspace
// THEN every reply is 404 and nothing changes
#[laravel::test]
async fn ids_from_another_epic_project_or_workspace_get_404(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let beta_owner = a_user("beta-owner@example.com").await;
    a_workspace(&beta_owner, "beta").await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let other_project = a_project(&app, "acme", &member, "WEB").await;
    let epic = an_epic(&app, "acme", &project, &member).await;
    let other_epic = an_epic(&app, "acme", &project, &member).await;
    let url = comments_url("acme", &project, &epic);
    let comment = an_epic_comment(&app, &url, &member, "Mine").await;
    let beta_project = a_project(&app, "beta", &beta_owner, "API").await;
    let beta_epic = an_epic(&app, "beta", &beta_project, &beta_owner).await;
    let beta_url = comments_url("beta", &beta_project, &beta_epic);
    let foreign = an_epic_comment(&app, &beta_url, &beta_owner, "Theirs").await;

    app.delete(comment_url(&comments_url("acme", &project, &other_epic), &comment))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.delete(comment_url(&comments_url("acme", &other_project, &epic), &comment))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.delete(comment_url(&url, &foreign))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.get(beta_url.clone()).acting_as(&member).await.assert_not_found();
    app.post(beta_url)
        .json(json!({ "body": "Hi" }))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.get(comments_url("acme", &other_project, &epic))
        .acting_as(&member)
        .await
        .assert_not_found();

    app.assert_database_count("epic_comments", 2).await;
}

// AC-5
// GIVEN an epic with comments
// WHEN the epic is deleted
// THEN its comments stay
#[laravel::test]
async fn deleting_the_epic_keeps_its_comments(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(&app, "acme", &project, &member).await;
    an_epic_comment(&app, &comments_url("acme", &project, &epic), &member, "Mine").await;

    app.delete(epic_url("acme", &project, &epic))
        .acting_as(&member)
        .await
        .assert_no_content();

    app.assert_database_count("epic_comments", 1).await;
}
