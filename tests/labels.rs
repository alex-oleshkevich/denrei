#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use http::{a_project, a_workspace_with_member, an_issue, issue_url, issues_url, label_url, labels_url};
use laravel::db;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join_disabled, last_sync_id};
use serde_json::{Value, json};

async fn a_label(app: &Application, user: &app::models::User, body: Value) -> Value {
    app.post(labels_url("acme"))
        .json(body)
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

// GIVEN workspace label "Bug"
// WHEN a project label "bug" is created
// THEN the reply is 422 on name and nothing is added
// AND a workspace label "UI" is refused because a project already has "ui"
// AND a workspace label "BUG" is refused because "Bug" exists
#[laravel::test]
async fn a_label_may_not_shadow_another_in_either_direction(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    a_label(&app, &member, json!({ "name": "Bug", "hue": "red" })).await;
    a_label(
        &app,
        &member,
        json!({ "name": "ui", "hue": "blue", "project_id": project["project_id"] }),
    )
    .await;

    app.post(labels_url("acme"))
        .json(json!({ "name": "bug", "hue": "red", "project_id": project["project_id"] }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"]);
    app.post(labels_url("acme"))
        .json(json!({ "name": "UI", "hue": "red" }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"]);
    app.post(labels_url("acme"))
        .json(json!({ "name": "BUG", "hue": "red" }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"]);

    app.assert_database_count("labels", 2).await;
}

// GIVEN two projects
// WHEN each gets a label named "ui"
// THEN both are created
#[laravel::test]
async fn two_projects_may_each_have_a_ui_label(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let first = a_project(&app, "acme", &member, "PAY").await;
    let second = a_project(&app, "acme", &member, "WEB").await;

    for project in [&first, &second] {
        a_label(
            &app,
            &member,
            json!({ "name": "ui", "hue": "blue", "project_id": project["project_id"] }),
        )
        .await;
    }

    app.assert_database_count("labels", 2).await;
}

// GIVEN a member
// WHEN they create a label with hue teal2, a 65-character name or a 1001-character description
// THEN each reply is 422 on the offending field and nothing is written
#[laravel::test]
async fn invalid_label_input_is_refused_and_writes_nothing(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let cases = [
        (json!({ "name": "Bug", "hue": "teal2" }), "hue"),
        (json!({ "name": "x".repeat(65), "hue": "red" }), "name"),
        (json!({ "name": "bug\u{200B}", "hue": "red" }), "name"),
        (
            json!({ "name": "Bug", "hue": "red", "group_name": "Kind\u{202E}" }),
            "group_name",
        ),
        (
            json!({ "name": "Bug", "hue": "red", "description": "x".repeat(1001) }),
            "description",
        ),
    ];

    for (body, field) in cases {
        app.post(labels_url("acme"))
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    app.assert_database_count("labels", 0).await;
}

// GIVEN a project of workspace "globex"
// WHEN a member of "acme" creates a label for that project, or a project that does not exist
// THEN each reply is 422 on project_id and nothing is written
#[laravel::test]
async fn a_label_cannot_point_at_a_foreign_project(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "globex").await;
    let foreign = a_project(&app, "globex", &stranger, "PAY").await;

    for project_id in [
        foreign["project_id"].clone(),
        json!("00000000-0000-0000-0000-000000000000"),
    ] {
        app.post(labels_url("acme"))
            .json(json!({ "name": "ui", "hue": "blue", "project_id": project_id }))
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&["project_id"]);
    }

    app.assert_database_count("labels", 0).await;
}

// GIVEN a label
// WHEN it is archived, archived again, and restored
// THEN archived_at is set, then cleared, and last_sync_id rises on each real change
// AND the repeated archive changes nothing and does not raise last_sync_id
#[laravel::test]
async fn a_label_can_be_archived_and_restored(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let label = a_label(&app, &member, json!({ "name": "Bug", "hue": "red" })).await;
    let url = label_url("acme", &label);
    assert_eq!(label["archived_at"], Value::Null);

    let before = last_sync_id(&workspace).await;
    let archived: Value = app
        .patch(&url)
        .json(json!({ "archived": true }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert!(archived["archived_at"].is_string());
    let after_archive = last_sync_id(&workspace).await;
    assert_eq!(after_archive, before + 1);

    app.patch(&url)
        .json(json!({ "archived": true }))
        .acting_as(&member)
        .await
        .assert_ok();
    assert_eq!(last_sync_id(&workspace).await, after_archive);

    let restored: Value = app
        .patch(&url)
        .json(json!({ "archived": false, "name": "Defect", "group_name": "Kind" }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert_eq!(restored["archived_at"], Value::Null);
    assert_eq!(restored["name"], "Defect");
    assert_eq!(restored["group_name"], "Kind");
    assert_eq!(last_sync_id(&workspace).await, after_archive + 1);

    let listed = app.get(labels_url("acme")).acting_as(&member).await.assert_ok().json();
    assert_eq!(listed.as_array().expect("a list").len(), 1);
}

// GIVEN labels "Bug" and "Defect"
// WHEN "Defect" is renamed to "BUG"
// THEN the reply is 422 on name and the label keeps its name
#[laravel::test]
async fn a_rename_may_not_collide_with_another_label(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    a_label(&app, &member, json!({ "name": "Bug", "hue": "red" })).await;
    let defect = a_label(&app, &member, json!({ "name": "Defect", "hue": "red" })).await;
    let url = label_url("acme", &defect);

    app.patch(&url)
        .json(json!({ "name": "BUG" }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"]);
    app.patch(&url)
        .json(json!({ "name": "Def\u{202E}ect" }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"]);
    app.patch(&url)
        .json(json!({ "name": "DEFECT" }))
        .acting_as(&member)
        .await
        .assert_ok();
}

// GIVEN a label in "acme"
// WHEN a stranger or a disabled member lists, creates or updates
// THEN every reply is 404 and nothing changes
// AND a member of "globex" updating it through "globex" gets 404 and the label keeps its name
#[laravel::test]
async fn strangers_and_disabled_members_get_404(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let label = a_label(&app, &member, json!({ "name": "Bug", "hue": "red" })).await;
    let url = label_url("acme", &label);
    let stranger = a_user("stranger@example.com").await;
    let disabled = a_user("disabled@example.com").await;
    join_disabled(&workspace, &disabled).await;
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;

    for user in [&stranger, &disabled] {
        app.get(labels_url("acme")).acting_as(user).await.assert_not_found();
        app.post(labels_url("acme"))
            .json(json!({ "name": "Other", "hue": "red" }))
            .acting_as(user)
            .await
            .assert_not_found();
        app.patch(&url)
            .json(json!({ "name": "Renamed" }))
            .acting_as(user)
            .await
            .assert_not_found();
    }

    app.patch(label_url("globex", &label))
        .json(json!({ "name": "Renamed" }))
        .acting_as(&outsider)
        .await
        .assert_not_found();

    let listed = app.get(labels_url("acme")).acting_as(&member).await.assert_ok().json();
    assert_eq!(listed[0]["name"], "Bug");
    app.assert_database_count("labels", 1).await;
}

// GIVEN a label with a description
// WHEN a member updates it with an empty description
// THEN the description is cleared
#[laravel::test]
async fn an_empty_description_clears_it(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let label = a_label(
        &app,
        &member,
        json!({ "name": "Bug", "hue": "red", "description": "Broken" }),
    )
    .await;
    assert_eq!(label["description"], "Broken");

    let cleared: Value = app
        .patch(label_url("acme", &label))
        .json(json!({ "description": "" }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();

    assert_eq!(cleared["description"], "");
}

// GIVEN a workspace that already holds 1000 labels
// WHEN a member creates one more
// THEN the reply is 422 on name and nothing is added
#[laravel::test]
async fn a_workspace_cannot_exceed_its_label_limit(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let workspace_id = workspace.id;
    db::query!(
        "INSERT INTO labels (id, workspace_id, name, hue, created_at, updated_at) SELECT gen_random_uuid(), {workspace_id}, 'label ' || n, 'red', now(), now() FROM generate_series(1, 1000) AS n"
    )
    .statement()
    .await
    .expect("seeded labels");

    app.post(labels_url("acme"))
        .json(json!({ "name": "One too many", "hue": "red" }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"]);

    app.assert_database_count("labels", 1000).await;
}

async fn put_labels(
    app: &Application,
    url: &str,
    user: &app::models::User,
    label_ids: Vec<&Value>,
) -> laravel::testing::TestResponse {
    app.put(format!("{url}/labels"))
        .json(json!({ "label_ids": label_ids }))
        .acting_as(user)
        .await
}

async fn activity_kinds(app: &Application, url: &str, user: &app::models::User) -> Vec<(String, Value)> {
    let feed: Value = app
        .get(format!("{url}/activity"))
        .acting_as(user)
        .await
        .assert_ok()
        .json();
    feed.as_array()
        .expect("a feed")
        .iter()
        .filter(|row| row["kind"].as_str().is_some_and(|kind| kind.starts_with("label.")))
        .map(|row| {
            (
                row["kind"].as_str().expect("a kind").to_owned(),
                row["data"]["label_id"].clone(),
            )
        })
        .collect()
}

// GIVEN an issue and labels a and b
// WHEN the set is [a, b] and then [b]
// THEN label_ids is [b]
// AND the feed has added a, added b, removed a
#[laravel::test]
async fn setting_labels_replaces_the_set_and_logs_the_difference(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let url = issue_url("acme", &project, &issue);
    let a = a_label(&app, &member, json!({ "name": "a", "hue": "red" })).await;
    let b = a_label(&app, &member, json!({ "name": "b", "hue": "red" })).await;
    let (a_id, b_id) = (&a["label_id"], &b["label_id"]);

    let both: Value = put_labels(&app, &url, &member, vec![a_id, b_id])
        .await
        .assert_ok()
        .json();
    let mut expected = vec![a_id.clone(), b_id.clone()];
    expected.sort_by_key(|id| id.as_str().map(str::to_owned));
    assert_eq!(both["label_ids"], json!(expected));
    let only_b: Value = put_labels(&app, &url, &member, vec![b_id]).await.assert_ok().json();

    assert_eq!(only_b["label_ids"], json!([b_id]));
    let kinds = activity_kinds(&app, &url, &member).await;
    assert_eq!(kinds.len(), 3);
    assert!(kinds.contains(&("label.added".to_owned(), a_id.clone())));
    assert!(kinds.contains(&("label.added".to_owned(), b_id.clone())));
    assert!(kinds.contains(&("label.removed".to_owned(), a_id.clone())));
}

// GIVEN an issue in project PAY, a label of project WEB, a label of workspace globex and an archived label
// WHEN each is added to the issue
// THEN every reply is 422 on label_ids and the issue keeps no labels or activity
#[laravel::test]
async fn foreign_unknown_and_archived_labels_are_refused(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let other = a_project(&app, "acme", &member, "WEB").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let url = issue_url("acme", &project, &issue);
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "globex").await;
    let foreign = app
        .post(labels_url("globex"))
        .json(json!({ "name": "x", "hue": "red" }))
        .acting_as(&stranger)
        .await
        .assert_created()
        .json();
    let of_other_project = a_label(
        &app,
        &member,
        json!({ "name": "web", "hue": "red", "project_id": other["project_id"] }),
    )
    .await;
    let archived = a_label(&app, &member, json!({ "name": "old", "hue": "red" })).await;
    app.patch(label_url("acme", &archived))
        .json(json!({ "archived": true }))
        .acting_as(&member)
        .await
        .assert_ok();

    for label in [
        &foreign,
        &of_other_project,
        &archived,
        &json!({ "label_id": "00000000-0000-0000-0000-000000000000" }),
    ] {
        put_labels(&app, &url, &member, vec![&label["label_id"]])
            .await
            .assert_unprocessable()
            .assert_invalid(&["label_ids"]);
    }

    assert!(activity_kinds(&app, &url, &member).await.is_empty());
    app.assert_database_count("issue_labels", 0).await;
}

// GIVEN an issue with label a, which is then archived
// WHEN label b is added and a is kept
// THEN both stay on the issue
#[laravel::test]
async fn an_archived_label_already_on_the_issue_stays(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let url = issue_url("acme", &project, &issue);
    let a = a_label(&app, &member, json!({ "name": "a", "hue": "red" })).await;
    let b = a_label(&app, &member, json!({ "name": "b", "hue": "red" })).await;
    put_labels(&app, &url, &member, vec![&a["label_id"]]).await.assert_ok();
    app.patch(label_url("acme", &a))
        .json(json!({ "archived": true }))
        .acting_as(&member)
        .await
        .assert_ok();

    let reply: Value = put_labels(&app, &url, &member, vec![&a["label_id"], &b["label_id"]])
        .await
        .assert_ok()
        .json();

    assert_eq!(reply["label_ids"].as_array().expect("labels").len(), 2);
}

// GIVEN an issue
// WHEN 21 label ids are sent
// THEN the reply is 422 on label_ids
#[laravel::test]
async fn more_than_twenty_labels_are_refused(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let ids: Vec<Value> = (0..21)
        .map(|n| json!(format!("00000000-0000-0000-0000-{n:012}")))
        .collect();

    put_labels(
        &app,
        &issue_url("acme", &project, &issue),
        &member,
        ids.iter().collect(),
    )
    .await
    .assert_unprocessable()
    .assert_invalid(&["label_ids"]);
}

// GIVEN an issue labeled a
// WHEN the same set is sent again
// THEN no activity is added and last_sync_id does not move
// AND updated_at stays, while a real change moves it
#[laravel::test]
async fn setting_the_same_labels_is_a_no_op(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let url = issue_url("acme", &project, &issue);
    let a = a_label(&app, &member, json!({ "name": "a", "hue": "red" })).await;
    let stored_updated_at = async || -> Value {
        let listed: Value = app
            .get(issues_url("acme", &project))
            .acting_as(&member)
            .await
            .assert_ok()
            .json();
        listed[0]["updated_at"].clone()
    };
    app.travel(1.hours());
    put_labels(&app, &url, &member, vec![&a["label_id"]]).await.assert_ok();
    let changed = stored_updated_at().await;
    assert_ne!(changed, issue["updated_at"]);
    let before = last_sync_id(&workspace).await;

    app.travel(1.hours());
    put_labels(&app, &url, &member, vec![&a["label_id"], &a["label_id"]])
        .await
        .assert_ok();

    assert_eq!(stored_updated_at().await, changed);
    assert_eq!(last_sync_id(&workspace).await, before);
    assert_eq!(activity_kinds(&app, &url, &member).await.len(), 1);
}

// GIVEN two labeled issues and one without labels
// WHEN the issue list is read
// THEN each issue shows its own label_ids
#[laravel::test]
async fn the_issue_list_carries_label_ids(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let first = an_issue(&app, "acme", &project, &member, "One").await;
    let second = an_issue(&app, "acme", &project, &member, "Two").await;
    an_issue(&app, "acme", &project, &member, "Three").await;
    let a = a_label(&app, &member, json!({ "name": "a", "hue": "red" })).await;
    let b = a_label(&app, &member, json!({ "name": "b", "hue": "red" })).await;
    put_labels(
        &app,
        &issue_url("acme", &project, &first),
        &member,
        vec![&a["label_id"]],
    )
    .await
    .assert_ok();
    put_labels(
        &app,
        &issue_url("acme", &project, &second),
        &member,
        vec![&b["label_id"]],
    )
    .await
    .assert_ok();

    let listed: Value = app
        .get(issues_url("acme", &project))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();

    let rows = listed.as_array().expect("a list");
    assert_eq!(rows[0]["label_ids"], json!([]));
    assert_eq!(rows[1]["label_ids"], json!([b["label_id"]]));
    assert_eq!(rows[2]["label_ids"], json!([a["label_id"]]));
}

// GIVEN an issue
// WHEN a stranger or a disabled member sets labels, or the issue is in the trash
// THEN every reply is 404 and nothing changes
#[laravel::test]
async fn labels_of_hidden_issues_are_404(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let url = issue_url("acme", &project, &issue);
    let a = a_label(&app, &member, json!({ "name": "a", "hue": "red" })).await;
    let stranger = a_user("stranger@example.com").await;
    let disabled = a_user("disabled@example.com").await;
    join_disabled(&workspace, &disabled).await;

    for user in [&stranger, &disabled] {
        put_labels(&app, &url, user, vec![&a["label_id"]])
            .await
            .assert_not_found();
    }
    app.delete(&url).acting_as(&member).await.assert_ok();
    put_labels(&app, &url, &member, vec![&a["label_id"]])
        .await
        .assert_not_found();

    app.assert_database_count("issue_labels", 0).await;
}

async fn activity_count(kind: &str, label_id: &str) -> i64 {
    db::query!("SELECT count(*) FROM activity WHERE kind = {kind} AND data->>'label_id' = {label_id}")
        .scalar::<i64>()
        .await
        .expect("a count")
        .unwrap_or(0)
}

fn merge_url(source: &Value) -> String {
    format!("{}/merge", label_url("acme", source))
}

async fn merge(
    app: &Application,
    user: &app::models::User,
    source: &Value,
    target: &Value,
) -> laravel::testing::TestResponse {
    app.post(merge_url(source))
        .json(json!({ "into_label_id": target["label_id"] }))
        .acting_as(user)
        .await
}

async fn issue_label_ids(app: &Application, user: &app::models::User, project: &Value) -> Vec<Value> {
    let listed: Value = app
        .get(issues_url("acme", project))
        .acting_as(user)
        .await
        .assert_ok()
        .json();
    let mut rows: Vec<&Value> = listed.as_array().expect("a list").iter().collect();
    rows.sort_by_key(|row| row["number"].as_i64());

    rows.into_iter().map(|row| row["label_ids"].clone()).collect()
}

// GIVEN issues labeled A, B and A+B
// WHEN A is merged into B
// THEN every issue has only B and A is gone
// AND A is logged as removed on two issues and B as added on one more, not on the issue that had both
// AND the merge is one sync change
#[laravel::test]
async fn merging_moves_every_issue_to_the_target(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let a = a_label(&app, &member, json!({ "name": "a", "hue": "red" })).await;
    let b = a_label(&app, &member, json!({ "name": "b", "hue": "red" })).await;
    for (title, labels) in [("One", vec![&a]), ("Two", vec![&b]), ("Three", vec![&a, &b])] {
        let issue = an_issue(&app, "acme", &project, &member, title).await;
        let url = issue_url("acme", &project, &issue);
        let ids: Vec<&Value> = labels.iter().map(|label| &label["label_id"]).collect();
        put_labels(&app, &url, &member, ids).await.assert_ok();
    }
    let before = last_sync_id(&workspace).await;

    let merged: Value = merge(&app, &member, &a, &b).await.assert_ok().json();

    assert_eq!(merged["label_id"], b["label_id"]);
    assert_eq!(
        issue_label_ids(&app, &member, &project).await,
        vec![json!([b["label_id"]]); 3]
    );
    let remaining: Value = app.get(labels_url("acme")).acting_as(&member).await.assert_ok().json();
    assert_eq!(remaining.as_array().expect("labels").len(), 1);
    let (a_id, b_id) = (
        a["label_id"].as_str().expect("an id"),
        b["label_id"].as_str().expect("an id"),
    );
    assert_eq!(activity_count("label.removed", a_id).await, 2);
    assert_eq!(activity_count("label.added", b_id).await, 3);
    assert_eq!(last_sync_id(&workspace).await, before + 1);
}

// GIVEN a label of project PAY, a label of project WEB, a workspace label, an archived label and a label of workspace globex
// WHEN the PAY label is merged into the WEB label, itself, the archived label, the globex label or an unknown id
// THEN every reply is 422 on into_label_id and nothing changes
// AND merging the PAY label into the workspace label is allowed
#[laravel::test]
async fn a_merge_target_must_be_an_active_label_in_reach(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let web = a_project(&app, "acme", &member, "WEB").await;
    let source = a_label(
        &app,
        &member,
        json!({ "name": "pay", "hue": "red", "project_id": pay["project_id"] }),
    )
    .await;
    let other_project = a_label(
        &app,
        &member,
        json!({ "name": "web", "hue": "red", "project_id": web["project_id"] }),
    )
    .await;
    let archived = a_label(&app, &member, json!({ "name": "old", "hue": "red" })).await;
    app.patch(label_url("acme", &archived))
        .json(json!({ "archived": true }))
        .acting_as(&member)
        .await
        .assert_ok();
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "globex").await;
    let foreign = app
        .post(labels_url("globex"))
        .json(json!({ "name": "x", "hue": "red" }))
        .acting_as(&stranger)
        .await
        .assert_created()
        .json();
    let unknown = json!({ "label_id": "00000000-0000-0000-0000-000000000000" });

    for target in [&other_project, &source, &archived, &foreign, &unknown] {
        merge(&app, &member, &source, target)
            .await
            .assert_unprocessable()
            .assert_invalid(&["into_label_id"]);
    }
    app.assert_database_count("labels", 4).await;

    let workspace_label = a_label(&app, &member, json!({ "name": "any", "hue": "red" })).await;
    merge(&app, &member, &source, &workspace_label).await.assert_ok();
    app.assert_database_count("labels", 4).await;
}

// GIVEN a label
// WHEN a stranger or a disabled member merges it, or the merge names an unknown source
// THEN every reply is 404 and nothing changes
#[laravel::test]
async fn strangers_and_disabled_members_cannot_merge(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let a = a_label(&app, &member, json!({ "name": "a", "hue": "red" })).await;
    let b = a_label(&app, &member, json!({ "name": "b", "hue": "red" })).await;
    let stranger = a_user("stranger@example.com").await;
    let disabled = a_user("disabled@example.com").await;
    join_disabled(&workspace, &disabled).await;

    for user in [&stranger, &disabled] {
        merge(&app, user, &a, &b).await.assert_not_found();
    }
    merge(
        &app,
        &member,
        &json!({ "label_id": "00000000-0000-0000-0000-000000000000" }),
        &b,
    )
    .await
    .assert_not_found();

    app.assert_database_count("labels", 2).await;
}

// GIVEN 1500 issues labeled A, 500 of them also labeled B
// WHEN A is merged into B
// THEN all 1500 issues carry only B in one commit and one sync change
// AND 1500 removals and 1000 additions are logged
#[laravel::test]
async fn a_merge_of_fifteen_hundred_issues_is_one_commit(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let a = a_label(&app, &member, json!({ "name": "a", "hue": "red" })).await;
    let b = a_label(&app, &member, json!({ "name": "b", "hue": "red" })).await;
    let (workspace_id, reporter_id) = (workspace.id, member.id);
    let project_id = project["project_id"].as_str().expect("an id");
    let (a_id, b_id) = (
        a["label_id"].as_str().expect("an id"),
        b["label_id"].as_str().expect("an id"),
    );
    db::query!(
        "INSERT INTO issues (id, workspace_id, project_id, number, type, title, status_id, reporter_id, created_at, updated_at) SELECT gen_random_uuid(), {workspace_id}, {project_id}::uuid, n, 'task', 'Issue ' || n, (SELECT id FROM statuses WHERE project_id = {project_id}::uuid LIMIT 1), {reporter_id}, now(), now() FROM generate_series(1, 1500) AS n"
    )
    .statement()
    .await
    .expect("seeded issues");
    db::query!("INSERT INTO issue_labels (issue_id, label_id) SELECT id, {a_id}::uuid FROM issues WHERE project_id = {project_id}::uuid")
        .statement()
        .await
        .expect("seeded labels");
    db::query!("INSERT INTO issue_labels (issue_id, label_id) SELECT id, {b_id}::uuid FROM issues WHERE project_id = {project_id}::uuid AND number <= 500")
        .statement()
        .await
        .expect("seeded labels");
    let before = last_sync_id(&workspace).await;

    merge(&app, &member, &a, &b).await.assert_ok();

    app.assert_database_count("issue_labels", 1500).await;
    assert_eq!(activity_count("label.removed", a_id).await, 1500);
    assert_eq!(activity_count("label.added", b_id).await, 1000);
    assert_eq!(last_sync_id(&workspace).await, before + 1);
}

fn counts_url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/label-counts")
}

// AC-10
// GIVEN label Backend on two live issues and one trashed issue, an unused label, and a label of workspace globex on an issue
// WHEN a member of "acme" reads the label counts
// THEN Backend counts 2, the unused label is absent and the globex label is excluded
#[laravel::test]
async fn label_counts_cover_live_issues_of_the_workspace(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let backend = a_label(&app, &member, json!({ "name": "Backend", "hue": "red" })).await;
    a_label(&app, &member, json!({ "name": "Unused", "hue": "blue" })).await;
    let mut issues = Vec::new();
    for title in ["One", "Two", "Three"] {
        let issue = an_issue(&app, "acme", &project, &member, title).await;
        put_labels(
            &app,
            &issue_url("acme", &project, &issue),
            &member,
            vec![&backend["label_id"]],
        )
        .await
        .assert_ok();
        issues.push(issue);
    }
    app.delete(issue_url("acme", &project, &issues[2]))
        .acting_as(&member)
        .await
        .assert_ok();
    let globex_project = a_project(&app, "globex", &outsider, "API").await;
    let globex_label = app
        .post(labels_url("globex"))
        .json(json!({ "name": "Theirs", "hue": "red" }))
        .acting_as(&outsider)
        .await
        .assert_created()
        .json();
    let globex_issue = an_issue(&app, "globex", &globex_project, &outsider, "Theirs").await;
    put_labels(
        &app,
        &issue_url("globex", &globex_project, &globex_issue),
        &outsider,
        vec![&globex_label["label_id"]],
    )
    .await
    .assert_ok();

    let counts = app.get(counts_url("acme")).acting_as(&member).await.assert_ok().json();

    assert_eq!(counts, json!([{ "label_id": backend["label_id"], "issue_count": 2 }]));
}

// AC-10
// GIVEN a workspace "acme"
// WHEN a stranger or a disabled member reads its label counts
// THEN the reply is 404
#[laravel::test]
async fn strangers_and_disabled_members_cannot_read_label_counts(app: Application) {
    let (workspace, _) = a_workspace_with_member().await;
    let stranger = a_user("stranger@example.com").await;
    let disabled = a_user("disabled@example.com").await;
    join_disabled(&workspace, &disabled).await;

    for user in [&stranger, &disabled] {
        app.get(counts_url("acme")).acting_as(user).await.assert_not_found();
    }
}

// GIVEN the label "Bug"
// WHEN it is deleted, listed with ?trashed=only, restored, deleted again, and "bug" is created
// THEN the live list hides it while trashed, restore answers 200, and the create restores it with 200 and no new row
#[laravel::test]
async fn a_label_is_trashed_restored_and_restored_by_create(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let label = a_label(&app, &member, json!({ "name": "Bug", "hue": "red" })).await;

    app.delete(label_url("acme", &label))
        .acting_as(&member)
        .await
        .assert_ok();
    let live: Value = app.get(labels_url("acme")).acting_as(&member).await.assert_ok().json();
    let trashed: Value = app
        .get(format!("{}?trashed=only", labels_url("acme")))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let restored: Value = app
        .post(format!("{}/restore", label_url("acme", &label)))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    app.delete(label_url("acme", &label))
        .acting_as(&member)
        .await
        .assert_ok();
    let recreated: Value = app
        .post(labels_url("acme"))
        .json(json!({ "name": "bug", "hue": "blue" }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();

    assert_eq!(live, json!([]));
    assert_eq!(trashed[0]["label_id"], label["label_id"]);
    assert_eq!(restored["deleted_at"], json!(null));
    assert_eq!(recreated["label_id"], label["label_id"]);
    assert_eq!(recreated["hue"], "red");
    app.assert_database_count("labels", 1).await;
}
