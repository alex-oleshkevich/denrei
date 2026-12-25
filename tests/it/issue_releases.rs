use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use app::models::{App, Release, ReleaseStage, ReleaseStatus};
use http::{a_project, a_workspace_with_member, an_api_key, an_issue, issue_url, issues_url};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use laravel::time::Timestamp;
use mcp::tool;
use roster::{a_user, a_workspace};
use serde_json::{Value, json};

fn project_id(project: &Value) -> Uuid {
    serde_json::from_value(project["project_id"].clone()).expect("a project id")
}

async fn release(workspace_id: Uuid, project_id: Uuid, version: &str, stage: ReleaseStage) -> Release {
    let status =
        ReleaseStatus::first_where(ReleaseStatus::project_id.eq(project_id) & ReleaseStatus::category.eq(stage))
            .await
            .expect("a query")
            .expect("a seeded release status");
    create!(Release {
        workspace_id,
        project_id,
        version,
        status_id: status.id,
        stage
    })
    .await
    .expect("a release")
}

// GIVEN an open issue in a release and a separate issue
// WHEN the release ships
// THEN the first issue can be edited and can leave, while the other cannot join
// AND a release and app from another project are both refused
#[laravel::test]
async fn release_writes_enforce_stage_and_project(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let foreign = a_project(&app, "acme", &owner, "WEB").await;
    let mut planned = release(workspace.id, project_id(&project), "3.2", ReleaseStage::Planning).await;
    let foreign_project_id = project_id(&foreign);
    let foreign_release = release(workspace.id, foreign_project_id, "1.0", ReleaseStage::Planning).await;
    let foreign_app = create!(App {
        workspace_id: workspace.id,
        project_id: foreign_project_id,
        name: "Web"
    })
    .await
    .expect("an app");
    let issue: Value = app
        .post(issues_url("acme", &project))
        .json(json!({ "title": "Open issue", "type": "task", "release_id": planned.id }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let url = issue_url("acme", &project, &issue);
    assert_eq!(issue["release_id"], json!(planned.id));

    let shipped = ReleaseStatus::first_where(
        ReleaseStatus::project_id.eq(planned.project_id) & ReleaseStatus::category.eq(ReleaseStage::Released),
    )
    .await
    .expect("a query")
    .expect("a seeded release status");
    update!(planned {
        status_id: shipped.id,
        stage: ReleaseStage::Released
    })
    .await
    .expect("a shipped release");
    let other = an_issue(&app, "acme", &project, &owner, "Separate issue").await;
    let other_url = issue_url("acme", &project, &other);
    let refused: Value = app
        .patch(&other_url)
        .json(json!({ "release_id": planned.id }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["release_id"])
        .json();
    assert!(refused.to_string().contains("3.2 is released"));
    app.patch(&url)
        .json(json!({ "title": "Renamed" }))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("release_id", planned.id);
    app.patch(&url)
        .json(json!({ "release_id": null }))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("release_id", Value::Null);

    for (field, value) in [
        ("release_id", json!(foreign_release.id)),
        ("app_ids", json!([foreign_app.id])),
    ] {
        app.patch(&url)
            .json(json!({ (field): value }))
            .acting_as(&owner)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    let activity: Value = app
        .get(format!("{url}/activity"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert!(
        activity
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["data"] == json!({ "field": "release_id", "from": planned.id, "to": null }))
    );
}

async fn assert_listed_keys(app: &Application, token: &str, filter: Value, expected: &[&str]) {
    let response = tool(app, token, "issue_list", filter).await;
    let mut keys: Vec<&str> = response["structuredContent"]["issues"]
        .as_array()
        .unwrap()
        .iter()
        .map(|issue| issue["key"].as_str().unwrap())
        .collect();
    keys.sort_unstable();
    assert_eq!(keys, expected);
}

// GIVEN DEN-1 in release 3.2 with app Web and DEN-2 with neither
// WHEN I filter by release, app, or none and then trash and restore 3.2
// THEN only matching issues are returned, and a title edit while trashed preserves the release
#[laravel::test]
async fn mcp_filters_release_and_apps_and_hides_trashed_releases(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let project_id = project_id(&project);
    let mut planned = release(workspace.id, project_id, "3.2", ReleaseStage::Planning).await;
    let _web = create!(App {
        workspace_id: workspace.id,
        project_id,
        name: "Web"
    })
    .await
    .expect("an app");
    let token = an_api_key(&app, &owner, "write").await;
    let created = tool(
        &app,
        &token,
        "issue_create",
        json!({
            "project": "DEN", "title": "Scheduled", "type": "task", "release": planned.id, "apps": ["web"]
        }),
    )
    .await;
    assert_eq!(created["structuredContent"]["issue"]["apps"], json!(["Web"]));
    an_issue(&app, "acme", &project, &owner, "Unscheduled").await;

    assert_listed_keys(&app, &token, json!({"release": planned.id}), &["DEN-1"]).await;
    assert_listed_keys(&app, &token, json!({"app": ["WEB"]}), &["DEN-1"]).await;
    assert_listed_keys(&app, &token, json!({"release": "none", "app": "none"}), &["DEN-2"]).await;

    let deleted_at: Option<Timestamp> = Some(laravel::now().into());
    update!(planned { deleted_at }).await.expect("a trashed release");
    let edited = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "title": "Edited" }),
    )
    .await;
    assert_eq!(edited["structuredContent"]["issue"]["title"], "Edited");
    assert_eq!(edited["structuredContent"]["issue"]["release"], Value::Null);
    assert_listed_keys(&app, &token, json!({"release": "none"}), &["DEN-1", "DEN-2"]).await;
    assert_listed_keys(&app, &token, json!({"release": planned.id}), &[]).await;

    let deleted_at: Option<Timestamp> = None;
    update!(planned { deleted_at }).await.expect("a restored release");
    let fetched = tool(&app, &token, "issue_get", json!({ "key": "DEN-1" })).await;
    assert_eq!(
        fetched["structuredContent"]["issue"]["release"],
        json!({ "release_id": planned.id, "version": "3.2", "name": null })
    );
    assert_eq!(fetched["structuredContent"]["issue"]["apps"], json!(["Web"]));
}

// GIVEN a parent in 3.1, a child with the release omitted and a grandchild with explicit null
// WHEN the parent moves to 3.2
// THEN the child initially inherits 3.1 and the grandchild initially has no release
// AND both move to 3.2 and get activity while separately planned and trashed children stay put
#[laravel::test]
async fn moving_a_parent_carries_open_sub_issues_at_every_depth(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "DEN").await;
    let project_id = project_id(&project);
    let old = release(workspace.id, project_id, "3.1", ReleaseStage::Planning).await;
    let new = release(workspace.id, project_id, "3.2", ReleaseStage::Stabilizing).await;
    let separate = release(workspace.id, project_id, "3.3", ReleaseStage::Planning).await;
    let create = async |body: Value| -> Value {
        app.post(issues_url("acme", &project))
            .json(body)
            .acting_as(&member)
            .await
            .assert_created()
            .json()
    };
    let parent = create(json!({"title": "Parent", "type": "task", "release_id": old.id})).await;
    let child = create(json!({"title": "Child", "type": "task", "parent_id": parent["issue_id"]})).await;
    let grandchild = create(json!({
        "title": "Grandchild", "type": "task", "parent_id": child["issue_id"], "release_id": null
    }))
    .await;
    let elsewhere = create(json!({
        "title": "Elsewhere", "type": "task", "parent_id": parent["issue_id"], "release_id": separate.id
    }))
    .await;
    let trashed = create(json!({"title": "Trashed", "type": "task", "parent_id": parent["issue_id"]})).await;
    let trashed_url = issue_url("acme", &project, &trashed);
    app.delete(&trashed_url).acting_as(&member).await.assert_ok();

    assert_eq!(child["release_id"], json!(old.id));
    assert_eq!(grandchild["release_id"], Value::Null);

    app.patch(issue_url("acme", &project, &parent))
        .json(json!({"release_id": new.id}))
        .acting_as(&member)
        .await
        .assert_ok();

    for (issue, previous) in [(&child, json!(old.id)), (&grandchild, Value::Null)] {
        let activity: Value = app
            .get(format!("{}/activity", issue_url("acme", &project, issue)))
            .acting_as(&member)
            .await
            .assert_ok()
            .json();
        assert!(
            activity
                .as_array()
                .unwrap()
                .iter()
                .any(|row| row["data"] == json!({"field": "release_id", "from": previous, "to": new.id}))
        );
    }

    let rows: Value = app
        .get(issues_url("acme", &project))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    for (issue, expected) in [
        (&parent, new.id),
        (&child, new.id),
        (&grandchild, new.id),
        (&elsewhere, separate.id),
    ] {
        let row = rows
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["issue_id"] == issue["issue_id"])
            .unwrap();
        assert_eq!(row["release_id"], json!(expected));
    }
    let trashed_id: Uuid = serde_json::from_value(trashed["issue_id"].clone()).unwrap();
    let trashed = app::models::Issue::find(trashed_id).await.unwrap().unwrap();
    assert_eq!(trashed.release_id, Some(old.id));
}
