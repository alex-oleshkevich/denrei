#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::trash::purge_trash;
use app::models::{User, Workspace};
use http::{a_comment, a_project, a_workspace_with_member, an_issue, labels_url};
use laravel::db::{self, col, values};
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, last_sync_id};
use serde_json::Value;

const EXPIRED_DAYS: i64 = 31;
const RECENT_DAYS: i64 = 29;

fn id_of(row: &Value, key: &str) -> Uuid {
    row[key].as_str().expect("an id").parse().expect("a uuid")
}

async fn an_epic(app: &Application, project: &Value, user: &User, title: &str) -> Value {
    app.post(format!(
        "/api/workspaces/acme/projects/{}/epics",
        project["project_id"].as_str().expect("a project id")
    ))
    .json(json!({ "title": title, "hue": "blue" }))
    .acting_as(user)
    .await
    .assert_created()
    .json()
}

async fn an_epic_comment(app: &Application, project: &Value, epic: &Value, user: &User, body: &str) -> Value {
    app.post(format!(
        "/api/workspaces/acme/projects/{}/epics/{}/comments",
        project["project_id"].as_str().expect("a project id"),
        epic["epic_id"].as_str().expect("an epic id")
    ))
    .json(json!({ "body": body }))
    .acting_as(user)
    .await
    .assert_created()
    .json()
}

async fn a_label(app: &Application, user: &User, name: &str) -> Value {
    app.post(labels_url("acme"))
        .json(json!({ "name": name, "hue": "red" }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn put_epic_on_issue(issue: &Value, epic: &Value) {
    let (issue_id, epic_id) = (id_of(issue, "issue_id"), id_of(epic, "epic_id"));
    db::query!("UPDATE issues SET epic_id = {epic_id} WHERE id = {issue_id}")
        .statement()
        .await
        .expect("an epic on the issue");
}

async fn epic_of(issue: &Value) -> Option<Uuid> {
    let issue_id = id_of(issue, "issue_id");

    db::query!("SELECT epic_id FROM issues WHERE id = {issue_id}")
        .scalar::<Option<Uuid>>()
        .await
        .expect("an issue")
        .expect("a row")
}

async fn put_label_on_issue(issue: &Value, label: &Value) {
    let (issue_id, label_id) = (id_of(issue, "issue_id"), id_of(label, "label_id"));
    db::query!("INSERT INTO issue_labels (issue_id, label_id) VALUES ({issue_id}, {label_id})")
        .statement()
        .await
        .expect("a label on the issue");
}

async fn trash(table: &str, row: &Value, key: &str, days_ago: i64) {
    let deleted_at = laravel::now().minus(days_ago.days()).timestamp();

    db::table(table)
        .filter(col("id").eq(id_of(row, key)))
        .update(values! { deleted_at: deleted_at })
        .await
        .expect("a trashed row");
}

async fn trash_all(rows: &[(&str, &Value, &str, i64)]) {
    for (table, row, key, days_ago) in rows {
        trash(table, row, key, *days_ago).await;
    }
}

// Rows trashed over 30 days ago are purged, and what hangs on them goes too.
// GIVEN an epic, a comment with a reply, an epic comment and a label, each trashed 31 days ago
// AND the same four trashed 29 days ago
// AND an issue in the old epic with the old label
// WHEN the daily purge runs
// THEN only the 29-day-old rows stay
// AND the issue has no epic and no label link, and the reply is gone with its comment
#[laravel::test]
async fn the_purge_removes_only_rows_trashed_over_thirty_days_ago(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Fix it").await;
    let old_epic = an_epic(&app, &project, &member, "Old").await;
    let recent_epic = an_epic(&app, &project, &member, "Recent").await;
    let old_label = a_label(&app, &member, "old").await;
    let recent_label = a_label(&app, &member, "recent").await;
    let old_comment = a_comment(&app, "acme", &project, &issue, &member, json!({ "body": "Old" })).await;
    let recent_comment = a_comment(&app, "acme", &project, &issue, &member, json!({ "body": "Recent" })).await;
    let reply = json!({ "body": "Reply", "parent_id": old_comment["comment_id"] });
    a_comment(&app, "acme", &project, &issue, &member, reply).await;
    let old_epic_comment = an_epic_comment(&app, &project, &recent_epic, &member, "Old").await;
    let recent_epic_comment = an_epic_comment(&app, &project, &recent_epic, &member, "Recent").await;
    put_epic_on_issue(&issue, &old_epic).await;
    put_label_on_issue(&issue, &old_label).await;

    trash_all(&[
        ("epics", &old_epic, "epic_id", EXPIRED_DAYS),
        ("epics", &recent_epic, "epic_id", RECENT_DAYS),
        ("labels", &old_label, "label_id", EXPIRED_DAYS),
        ("labels", &recent_label, "label_id", RECENT_DAYS),
        ("comments", &old_comment, "comment_id", EXPIRED_DAYS),
        ("comments", &recent_comment, "comment_id", RECENT_DAYS),
        ("epic_comments", &old_epic_comment, "comment_id", EXPIRED_DAYS),
        ("epic_comments", &recent_epic_comment, "comment_id", RECENT_DAYS),
    ])
    .await;

    purge_trash().await.expect("a purge");

    for (table, count) in [
        ("epics", 1),
        ("labels", 1),
        ("comments", 1),
        ("epic_comments", 1),
        ("issue_labels", 0),
    ] {
        app.assert_database_count(table, count).await;
    }
    assert_eq!(epic_of(&issue).await, None);
}

// The purge tells each workspace's clients about its own rows only.
// GIVEN workspace "acme" with a label and an epic trashed 31 days ago
// AND workspace "globex" with a label trashed 29 days ago
// AND workspace "initech" with a label trashed 31 days ago
// WHEN the daily purge runs
// THEN "acme" records two changes, one for the epics and one for the labels
// AND "initech" records one, and "globex" none
#[laravel::test]
async fn the_purge_records_deletions_in_the_workspace_of_each_row(app: Application) {
    let (acme, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let epic = an_epic(&app, &project, &member, "Old").await;
    let label = a_label(&app, &member, "old").await;
    trash("epics", &epic, "epic_id", EXPIRED_DAYS).await;
    trash("labels", &label, "label_id", EXPIRED_DAYS).await;

    let globex = other_workspace_with_label(&app, "globex", "ada@globex.test", RECENT_DAYS).await;
    let initech = other_workspace_with_label(&app, "initech", "ada@initech.test", EXPIRED_DAYS).await;
    let before = [
        last_sync_id(&acme).await,
        last_sync_id(&globex).await,
        last_sync_id(&initech).await,
    ];

    purge_trash().await.expect("a purge");

    assert_eq!(last_sync_id(&acme).await, before[0] + 2);
    assert_eq!(last_sync_id(&globex).await, before[1]);
    assert_eq!(last_sync_id(&initech).await, before[2] + 1);
}

async fn other_workspace_with_label(app: &Application, slug: &str, email: &str, days_ago: i64) -> Workspace {
    let owner = a_user(email).await;
    let workspace = a_workspace(&owner, slug).await;
    let label = app
        .post(format!("/api/workspaces/{slug}/labels"))
        .json(json!({ "name": "old", "hue": "red" }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    trash("labels", &label, "label_id", days_ago).await;

    workspace
}
