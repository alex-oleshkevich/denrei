#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared mcp helpers are used by other test files")]
#[path = "common/mcp.rs"]
mod mcp;

use app::models::{App, Release, ReleaseStage};
use http::{a_project, an_api_key, an_issue, issue_url, issues_url};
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
    create!(Release {
        workspace_id,
        project_id,
        version,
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
    let mut planned = release(workspace.id, project_id(&project), "3.2", ReleaseStage::Planned).await;
    let foreign_project_id = project_id(&foreign);
    let foreign_release = release(workspace.id, foreign_project_id, "1.0", ReleaseStage::Planned).await;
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

    update!(planned {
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

// GIVEN DEN-1 in release 3.2 with app Web and DEN-2 with neither
// WHEN I filter by release, app, or none and then trash and restore 3.2
// THEN only matching issues are returned, and a title edit while trashed preserves the release
#[laravel::test]
async fn mcp_filters_release_and_apps_and_hides_trashed_releases(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let project_id = project_id(&project);
    let mut planned = release(workspace.id, project_id, "3.2", ReleaseStage::Planned).await;
    let web = create!(App {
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
    assert_eq!(created["structuredContent"]["issue"]["app_ids"], json!([web.id]));
    an_issue(&app, "acme", &project, &owner, "Unscheduled").await;

    let list = async |filter| tool(&app, &token, "issue_list", filter).await["structuredContent"]["issues"].clone();
    for filter in [json!({"release": planned.id}), json!({"app": ["WEB"]})] {
        let rows = list(filter).await;
        assert_eq!(rows.as_array().unwrap().len(), 1);
        assert_eq!(rows[0]["key"], "DEN-1");
    }
    assert_eq!(list(json!({"release": "none", "app": "none"})).await[0]["key"], "DEN-2");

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
    assert_eq!(edited["structuredContent"]["issue"]["release_id"], Value::Null);
    assert_eq!(list(json!({"release": "none"})).await.as_array().unwrap().len(), 2);
    assert_eq!(list(json!({"release": planned.id})).await, json!([]));

    let deleted_at: Option<Timestamp> = None;
    update!(planned { deleted_at }).await.expect("a restored release");
    let fetched = tool(&app, &token, "issue_get", json!({ "key": "DEN-1" })).await;
    assert_eq!(fetched["structuredContent"]["issue"]["release_id"], json!(planned.id));
    assert_eq!(fetched["structuredContent"]["issue"]["app_ids"], json!([web.id]));
}
