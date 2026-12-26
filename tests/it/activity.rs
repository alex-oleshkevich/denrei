use crate::common::roster;

use crate::common::http;

use app::models::User;
use http::{a_comment, a_project, a_workspace_with_member, an_issue, comments_url, issue_url, statuses_url};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join, logged};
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

// GIVEN an issue titled A
// WHEN its author renames it to B, five minutes later to C, and eleven minutes later to D
// AND a colleague renames it to E and the author to F, a minute apart
// THEN the feed has one change from A to C, and then one for each step
#[laravel::test]
async fn quick_edits_of_one_text_are_one_row(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let colleague = a_user("colleague@example.com").await;
    join(&workspace, &colleague, "member").await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "A").await;

    for (title, minutes, author) in [
        ("B", 0, &member),
        ("C", 5, &member),
        ("D", 11, &member),
        ("E", 1, &colleague),
        ("F", 1, &member),
    ] {
        app.travel(minutes.minutes());
        app.patch(issue_url("acme", &project, &issue))
            .json(json!({ "title": title }))
            .acting_as(author)
            .await
            .assert_ok();
    }

    let changes: Vec<Value> = feed(&app, feed_url("acme", &project, &issue), &member)
        .await
        .into_iter()
        .filter(|row| row["kind"] == "issue.changed")
        .map(|row| row["data"].clone())
        .collect();
    assert_eq!(
        changes,
        [
            json!({ "field": "title", "from": "A", "to": "C" }),
            json!({ "field": "title", "from": "C", "to": "D" }),
            json!({ "field": "title", "from": "D", "to": "E" }),
            json!({ "field": "title", "from": "E", "to": "F" }),
        ]
    );
}

// GIVEN a member's comment on an issue
// WHEN the member edits it, and an admin deletes and restores it
// THEN the log has one row for each step with the person who did it, and the feed shows none of them
#[laravel::test]
async fn comment_steps_are_logged_but_not_shown_in_the_feed(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let admin = a_user("admin@example.com").await;
    join(&workspace, &admin, "admin").await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let comment = a_comment(&app, "acme", &project, &issue, &member, json!({ "body": "First" })).await;
    let comment_id = comment["comment_id"].as_str().expect("a comment id");
    let url = format!("{}/{comment_id}", comments_url("acme", &project, &issue));

    app.patch(url.clone())
        .json(json!({ "body": "Second" }))
        .acting_as(&member)
        .await
        .assert_ok();
    app.delete(url.clone()).acting_as(&admin).await.assert_no_content();
    app.post(format!("{url}/restore"))
        .acting_as(&admin)
        .await
        .assert_no_content();

    let rows = logged(&workspace, "comment.").await;
    let steps: Vec<_> = rows.iter().map(|row| (row.kind.as_str(), row.actor_id)).collect();
    assert_eq!(
        steps,
        [
            ("comment.created", member.id),
            ("comment.edited", member.id),
            ("comment.deleted", admin.id),
            ("comment.restored", admin.id),
        ]
    );
    assert!(rows.iter().all(|row| row.data["comment_id"] == comment_id));
    let shown = feed(&app, feed_url("acme", &project, &issue), &member).await;
    assert_eq!(shown.len(), 1);
}
