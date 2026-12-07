#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::models::User;
use http::{a_project, a_workspace_with_member, an_issue, issue_url, issues_url};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde_json::{Value, json};

async fn a_child(app: &Application, project: &Value, user: &User, title: &str, parent: &Value) -> Value {
    app.post(issues_url("acme", project))
        .json(json!({ "title": title, "type": "task", "parent_id": parent["issue_id"] }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn set_parent(
    app: &Application,
    project: &Value,
    user: &User,
    issue: &Value,
    parent_id: Value,
) -> laravel::testing::TestResponse {
    app.patch(issue_url("acme", project, issue))
        .json(json!({ "parent_id": parent_id }))
        .acting_as(user)
        .await
}

// GIVEN a parent issue P in project PAY
// WHEN an issue is created with parent_id P
// THEN it is created in PAY and the reply carries parent_id P, while P has none
#[laravel::test]
async fn a_sub_issue_is_created_under_its_parent(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let parent = an_issue(&app, "acme", &project, &member, "Parent").await;

    let child = a_child(&app, &project, &member, "Child", &parent).await;

    assert_eq!(child["parent_id"], parent["issue_id"]);
    assert_eq!(child["project_id"], parent["project_id"]);
    assert_eq!(parent["parent_id"], Value::Null);
}

// GIVEN issues A, B under A and C under B
// WHEN A's parent is set to C, and to A itself
// THEN both replies are 422 on parent_id and A keeps no parent
#[laravel::test]
async fn a_cycle_or_self_parent_is_refused(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let a = an_issue(&app, "acme", &project, &member, "A").await;
    let b = a_child(&app, &project, &member, "B", &a).await;
    let c = a_child(&app, &project, &member, "C", &b).await;

    for parent in [&c, &a] {
        set_parent(&app, &project, &member, &a, parent["issue_id"].clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["parent_id"]);
    }

    let listed: Value = app
        .get(issues_url("acme", &project))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let a_row = listed
        .as_array()
        .expect("a list")
        .iter()
        .find(|row| row["issue_id"] == a["issue_id"]);
    assert_eq!(a_row.expect("issue A")["parent_id"], Value::Null);
}

// GIVEN a parent in project WEB, a parent in workspace globex and a deleted parent in PAY
// WHEN an issue is created or updated with each as its parent
// THEN every reply is 422 on parent_id and no issue is added
// AND the updated issue keeps parent_id null and logs no parent_id change
#[laravel::test]
async fn a_parent_must_be_a_live_issue_of_the_same_project(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let other_project = a_project(&app, "acme", &member, "WEB").await;
    let issue = an_issue(&app, "acme", &project, &member, "Issue").await;
    let in_other_project = an_issue(&app, "acme", &other_project, &member, "Elsewhere").await;
    let trashed = an_issue(&app, "acme", &project, &member, "Trashed").await;
    app.delete(issue_url("acme", &project, &trashed))
        .acting_as(&member)
        .await
        .assert_ok();
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "globex").await;
    let globex_project = a_project(&app, "globex", &stranger, "PAY").await;
    let in_other_workspace = an_issue(&app, "globex", &globex_project, &stranger, "Foreign").await;

    for parent in [&in_other_project, &trashed, &in_other_workspace] {
        app.post(issues_url("acme", &project))
            .json(json!({ "title": "Child", "type": "task", "parent_id": parent["issue_id"] }))
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&["parent_id"]);
        set_parent(&app, &project, &member, &issue, parent["issue_id"].clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["parent_id"]);
    }

    app.assert_database_count("issues", 4).await;
    let listed: Value = app
        .get(issues_url("acme", &project))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let row = listed
        .as_array()
        .expect("a list")
        .iter()
        .find(|row| row["issue_id"] == issue["issue_id"]);
    assert_eq!(row.expect("the issue")["parent_id"], Value::Null);
    let feed: Value = app
        .get(format!("{}/activity", issue_url("acme", &project, &issue)))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert!(
        feed.as_array()
            .expect("a feed")
            .iter()
            .all(|row| row["data"]["field"] != "parent_id")
    );
}

// GIVEN a child under P
// WHEN its parent_id is set to null
// THEN the reply has parent_id null and the feed has issue.changed {field parent_id, from P, to null}
#[laravel::test]
async fn unlinking_a_sub_issue_is_logged(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let parent = an_issue(&app, "acme", &project, &member, "Parent").await;
    let child = a_child(&app, &project, &member, "Child", &parent).await;

    let unlinked: Value = set_parent(&app, &project, &member, &child, Value::Null)
        .await
        .assert_ok()
        .json();

    assert_eq!(unlinked["parent_id"], Value::Null);
    let feed: Value = app
        .get(format!("{}/activity", issue_url("acme", &project, &child)))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert!(
        feed.as_array()
            .expect("a feed")
            .iter()
            .any(|row| row["kind"] == "issue.changed"
                && row["data"] == json!({ "field": "parent_id", "from": parent["issue_id"], "to": null }))
    );
}

// GIVEN a child under P
// WHEN the issue is updated without parent_id, and then with the same parent_id
// THEN the parent stays P and no parent_id activity is added
#[laravel::test]
async fn an_update_that_skips_parent_id_keeps_the_parent(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let parent = an_issue(&app, "acme", &project, &member, "Parent").await;
    let child = a_child(&app, &project, &member, "Child", &parent).await;

    let renamed: Value = app
        .patch(issue_url("acme", &project, &child))
        .json(json!({ "title": "Renamed" }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let same: Value = set_parent(&app, &project, &member, &child, parent["issue_id"].clone())
        .await
        .assert_ok()
        .json();

    assert_eq!(renamed["parent_id"], parent["issue_id"]);
    assert_eq!(same["parent_id"], parent["issue_id"]);
    let feed: Value = app
        .get(format!("{}/activity", issue_url("acme", &project, &child)))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert!(
        feed.as_array()
            .expect("a feed")
            .iter()
            .all(|row| row["data"]["field"] != "parent_id")
    );
}
