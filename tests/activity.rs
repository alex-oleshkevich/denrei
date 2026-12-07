#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::models::User;
use http::{a_project, a_workspace_with_member, an_issue, issue_url, statuses_url};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde_json::Value;

fn feed_url(slug: &str, project: &Value, issue: &Value) -> String {
    format!("{}/activity", issue_url(slug, project, issue))
}

async fn feed(app: &Application, url: String, user: &User) -> Vec<Value> {
    app.get(url)
        .acting_as(user)
        .await
        .assert_ok()
        .json()
        .as_array()
        .expect("a feed")
        .clone()
}

// GIVEN an issue in Backlog with priority 0
// WHEN a member sets its status to the second status and priority to 3 in one PATCH
// THEN the feed has issue.created, then two issue.changed rows with from and to, both by the member
#[laravel::test]
async fn each_changed_field_is_logged_with_from_and_to(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let statuses = app.get(statuses_url("acme", &project)).acting_as(&member).await.json();
    let next_status = statuses[1]["status_id"].clone();

    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "status_id": next_status, "priority": 3 }))
        .acting_as(&member)
        .await
        .assert_ok();

    let rows = feed(&app, feed_url("acme", &project, &issue), &member).await;
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[0]["kind"], "issue.created");
    let mut changed: Vec<&Value> = rows[1..].iter().collect();
    changed.sort_by_key(|row| row["data"]["field"].as_str().map(str::to_owned));
    assert_eq!(changed[0]["kind"], "issue.changed");
    assert_eq!(changed[0]["data"], json!({ "field": "priority", "from": 0, "to": 3 }));
    assert_eq!(
        changed[1]["data"],
        json!({ "field": "status_id", "from": issue["status_id"], "to": next_status })
    );
    assert!(rows.iter().all(|row| row["actor_id"] == member.id.to_string()));
}

// GIVEN a new issue
// WHEN a member deletes it and then restores it
// THEN the feed lists issue.created, issue.deleted, issue.restored in that order
#[laravel::test]
async fn create_delete_and_restore_are_logged_in_order(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let path = issue_url("acme", &project, &issue);

    app.delete(path.clone()).acting_as(&member).await.assert_ok();
    app.post(format!("{path}/restore")).acting_as(&member).await.assert_ok();

    let kinds: Vec<Value> = feed(&app, feed_url("acme", &project, &issue), &member)
        .await
        .into_iter()
        .map(|row| row["kind"].clone())
        .collect();
    assert_eq!(kinds, ["issue.created", "issue.deleted", "issue.restored"]);
}

// GIVEN a new issue
// WHEN a member sends a PATCH with the same title and priority, and a new description
// THEN the feed still holds only issue.created
#[laravel::test]
async fn an_edit_that_changes_nothing_is_not_logged(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;

    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "title": "Pay", "priority": 0, "description": "More detail" }))
        .acting_as(&member)
        .await
        .assert_ok();

    let rows = feed(&app, feed_url("acme", &project, &issue), &member).await;
    assert_eq!(rows.len(), 1);
}

// GIVEN an issue in workspace "beta"
// WHEN a member of "acme" asks for its feed under "acme", or a stranger asks under "beta"
// THEN both replies are 404
#[laravel::test]
async fn the_feed_is_invisible_outside_its_workspace(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let stranger = a_user("stranger@example.com").await;
    let owner = a_user("beta-owner@example.com").await;
    a_workspace(&owner, "beta").await;
    let foreign_project = a_project(&app, "beta", &owner, "API").await;
    let foreign_issue = an_issue(&app, "beta", &foreign_project, &owner, "Theirs").await;
    let own_project = a_project(&app, "acme", &member, "PAY").await;

    app.get(feed_url("acme", &foreign_project, &foreign_issue))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.get(feed_url("acme", &own_project, &foreign_issue))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.get(feed_url("beta", &foreign_project, &foreign_issue))
        .acting_as(&stranger)
        .await
        .assert_not_found();
}
