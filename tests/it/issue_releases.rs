use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use app::models::{App, Release, ReleaseStage, ReleaseStatus, Status, StatusCategory, User};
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
        .json(json!({"release_id": new.id, "late_fix": {}}))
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

async fn release_rows_of(app: &Application, user: &User, project: &Value, release: &Release) -> Vec<Value> {
    let url = format!(
        "/api/workspaces/acme/projects/{}/releases/{}/activity",
        project_id(project),
        release.id
    );
    let rows: Value = app.get(url).acting_as(user).await.assert_ok().json();
    rows.as_array().expect("activity rows").clone()
}

// Sub-issues that move with their parent share one row on each release.
// GIVEN a parent with four open sub-issues and no release
// AND a parent in 3.2 with one sub-issue in 3.2 and one in no release
// WHEN each parent moves to 3.3
// THEN 3.3 shows one row of five issues and one row of three
// AND 3.2 shows two issues removed
#[laravel::test]
async fn a_parent_move_writes_one_grouped_row_on_each_release(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "DEN").await;
    let old = release(workspace.id, project_id(&project), "3.2", ReleaseStage::Planning).await;
    let new = release(workspace.id, project_id(&project), "3.3", ReleaseStage::Planning).await;
    let create = async |body: Value| -> Value {
        app.post(issues_url("acme", &project))
            .json(body)
            .acting_as(&member)
            .await
            .assert_created()
            .json()
    };
    let wide = create(json!({ "title": "Wide", "type": "task" })).await;
    for title in ["One", "Two", "Three", "Four"] {
        create(json!({ "title": title, "type": "task", "parent_id": wide["issue_id"] })).await;
    }
    let mixed = create(json!({ "title": "Mixed", "type": "task", "release_id": old.id })).await;
    create(json!({ "title": "Inside", "type": "task", "parent_id": mixed["issue_id"] })).await;
    create(json!({ "title": "Loose", "type": "task", "parent_id": mixed["issue_id"], "release_id": null })).await;
    let before = release_rows_of(&app, &member, &project, &old).await.len();

    for parent in [&wide, &mixed] {
        app.patch(issue_url("acme", &project, parent))
            .json(json!({ "release_id": new.id }))
            .acting_as(&member)
            .await
            .assert_ok();
    }

    let joined = release_rows_of(&app, &member, &project, &new).await;
    let counts: Vec<_> = joined.iter().map(|row| row["data"]["count"].clone()).collect();
    assert_eq!(counts, [json!(5), json!(3)]);
    assert_eq!(joined[1]["data"]["from"], json!(old.id));
    assert_eq!(joined[1]["issues"].as_array().unwrap().len(), 3);
    assert_eq!(joined[1]["issues"][0]["title"], "Mixed");

    let left = release_rows_of(&app, &member, &project, &old).await;
    assert_eq!(left.len(), before + 1);
    let removed = &left[before];
    assert_eq!(removed["kind"], "release.issues_removed");
    assert_eq!(removed["data"]["count"], 2);
    assert_eq!(removed["data"]["to"], json!(new.id));
}

// A refused change leaves no release row.
// GIVEN an issue in 3.2
// WHEN one request moves it to 3.3 and names an unknown app
// THEN the reply is 422
// AND neither release gains a row
#[laravel::test]
async fn a_refused_change_leaves_no_release_row(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "DEN").await;
    let old = release(workspace.id, project_id(&project), "3.2", ReleaseStage::Planning).await;
    let new = release(workspace.id, project_id(&project), "3.3", ReleaseStage::Planning).await;
    let issue: Value = app
        .post(issues_url("acme", &project))
        .json(json!({ "title": "Open issue", "type": "task", "release_id": old.id }))
        .acting_as(&member)
        .await
        .assert_created()
        .json();

    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "release_id": new.id, "app_ids": [Uuid::nil()] }))
        .acting_as(&member)
        .await
        .assert_unprocessable();

    assert_eq!(release_rows_of(&app, &member, &project, &old).await.len(), 1);
    assert!(release_rows_of(&app, &member, &project, &new).await.is_empty());
}

async fn a_frozen_release(app: &Application) -> (User, Value, Release) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(app, "acme", &member, "DEN").await;
    let mut frozen = release(workspace.id, project_id(&project), "3.2", ReleaseStage::Stabilizing).await;
    let status = ReleaseStatus::first_where(
        ReleaseStatus::project_id.eq(frozen.project_id) & ReleaseStatus::name.eq("Code freeze"),
    )
    .await
    .expect("a query")
    .expect("a seeded release status");
    let status_id = status.id;
    update!(frozen { status_id }).await.expect("a frozen release");
    (member, project, frozen)
}

async fn logged_rows_of(app: &Application, user: &User, project: &Value, release: &Release) -> Vec<Value> {
    release_rows_of(app, user, project, release)
        .await
        .iter()
        .map(|row| {
            json!([
                row["kind"],
                row["data"]["late"],
                row["data"]["reason"],
                row["data"]["cause"]
            ])
        })
        .collect()
}

// Only a person can put an issue into a locked release.
// GIVEN release 3.2 in Code freeze
// WHEN a session, an API key and MCP each create an issue in it and move an issue into it
// THEN only the session with late_fix succeeds, and the release logs a late fix with its reason
// AND the key and MCP are told that only a person can add one
#[laravel::test]
async fn only_a_person_adds_a_late_fix(app: Application) {
    let (member, project, frozen) = a_frozen_release(&app).await;
    let token = an_api_key(&app, &member, "write").await;
    let refusal = "Release 3.2 is in Code freeze. Only a person can add a late fix.";
    let open = an_issue(&app, "acme", &project, &member, "Open issue").await;
    let open_url = issue_url("acme", &project, &open);

    for late_fix in [Value::Null, json!({ "reason": "Please" })] {
        let create = json!({ "title": "Sneaky", "type": "task", "release_id": frozen.id, "late_fix": late_fix });
        let change = json!({ "release_id": frozen.id, "late_fix": late_fix });
        for refused in [
            app.post(issues_url("acme", &project)).json(create).token(&token).await,
            app.patch(&open_url).json(change).token(&token).await,
        ] {
            refused
                .assert_unprocessable()
                .assert_json_path("errors.release_id.0", refusal);
        }
    }
    let create = json!({ "project": "DEN", "title": "Sneaky", "type": "task", "release": frozen.id, "late_fix": {} });
    let change = json!({ "key": "DEN-1", "release": frozen.id, "late_fix": {} });
    for (name, arguments) in [("issue_create", create), ("issue_update", change)] {
        let refused = tool(&app, &token, name, arguments).await;
        assert!(mcp::failure_text(&refused).contains(refusal), "{refused}");
    }
    app.patch(&open_url)
        .json(json!({ "release_id": frozen.id }))
        .acting_as(&member)
        .await
        .assert_unprocessable();
    assert!(release_rows_of(&app, &member, &project, &frozen).await.is_empty());

    app.patch(&open_url)
        .json(json!({ "release_id": frozen.id, "late_fix": { "reason": "Crash\non start" } }))
        .acting_as(&member)
        .await
        .assert_ok();
    app.post(issues_url("acme", &project))
        .json(json!({ "title": "Second", "type": "task", "release_id": frozen.id, "late_fix": {} }))
        .acting_as(&member)
        .await
        .assert_created();

    assert_eq!(
        logged_rows_of(&app, &member, &project, &frozen).await,
        [
            json!(["release.issues_added", true, "Crash on start", null]),
            json!(["release.issues_added", true, null, null]),
        ]
    );
}

// A locked release keeps its finished work.
// GIVEN a finished issue in release 3.2 in Code freeze
// WHEN an API key adds a sub-issue to it, moves it out, trashes it, restores it, reopens it and moves it out
// THEN the sub-issue has no release, and the finished issue cannot leave
// AND trash and restore keep it in the release and are logged with their cause
// AND once open it can leave
#[laravel::test]
async fn a_locked_release_keeps_finished_work(app: Application) {
    let (member, project, frozen) = a_frozen_release(&app).await;
    let token = an_api_key(&app, &member, "write").await;
    let statuses = Status::query()
        .filter(Status::project_id.eq(frozen.project_id))
        .get()
        .await
        .expect("the statuses");
    let status_in = |category| {
        let status = statuses.iter().find(|status| status.category == category);
        status.expect("a seeded status").id
    };
    let issue: Value = app
        .post(issues_url("acme", &project))
        .json(json!({
            "title": "Finished", "type": "task", "release_id": frozen.id, "late_fix": {},
            "status_id": status_in(StatusCategory::Completed)
        }))
        .acting_as(&member)
        .await
        .assert_created()
        .json();
    let url = issue_url("acme", &project, &issue);

    app.post(issues_url("acme", &project))
        .json(json!({ "title": "Child", "type": "task", "parent_id": issue["issue_id"] }))
        .token(&token)
        .await
        .assert_created()
        .assert_json_path("release_id", Value::Null);
    app.patch(&url)
        .json(json!({ "release_id": null }))
        .token(&token)
        .await
        .assert_unprocessable()
        .assert_invalid(&["release_id"]);
    app.delete(&url).token(&token).await.assert_ok();
    app.post(format!("{url}/restore"))
        .token(&token)
        .await
        .assert_ok()
        .assert_json_path("release_id", frozen.id);
    app.patch(&url)
        .json(json!({ "status_id": status_in(StatusCategory::Unstarted) }))
        .token(&token)
        .await
        .assert_ok();
    app.patch(&url)
        .json(json!({ "release_id": null }))
        .token(&token)
        .await
        .assert_ok();

    assert_eq!(
        logged_rows_of(&app, &member, &project, &frozen).await[1..],
        [
            json!(["release.issues_removed", null, null, "trash"]),
            json!(["release.issues_added", false, null, "restore"]),
            json!(["release.issues_removed", null, null, null]),
        ]
    );
}

// Trash is no way into a locked release for a token.
// GIVEN an issue in a planned release that is trashed before the release is frozen
// WHEN an API key restores it, also after trashing the release and after releasing it
// THEN the key gets 422 each time
// AND a person restores it
// AND the key can undo its own trash in the released version
#[laravel::test]
async fn a_key_cannot_restore_an_issue_trashed_before_the_lock(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "DEN").await;
    let mut planned = release(workspace.id, project_id(&project), "3.2", ReleaseStage::Planning).await;
    let token = an_api_key(&app, &member, "write").await;
    let issue: Value = app
        .post(issues_url("acme", &project))
        .json(json!({ "title": "Parked", "type": "task", "release_id": planned.id }))
        .token(&token)
        .await
        .assert_created()
        .json();
    let url = issue_url("acme", &project, &issue);
    app.delete(&url).token(&token).await.assert_ok();
    let status_id = ReleaseStatus::first_where(
        ReleaseStatus::project_id.eq(planned.project_id) & ReleaseStatus::category.eq(ReleaseStage::Stabilizing),
    )
    .await
    .expect("a query")
    .expect("a seeded release status")
    .id;
    update!(planned {
        status_id,
        stage: ReleaseStage::Stabilizing
    })
    .await
    .expect("a frozen release");

    let restore_url = format!("{url}/restore");
    let assert_key_is_refused = async || {
        app.post(&restore_url)
            .token(&token)
            .await
            .assert_unprocessable()
            .assert_invalid(&["release_id"]);
    };
    assert_key_is_refused().await;
    let release_url = format!(
        "/api/workspaces/acme/projects/{}/releases/{}",
        planned.project_id, planned.id
    );
    app.delete(&release_url).token(&token).await.assert_successful();
    assert_key_is_refused().await;
    app.post(format!("{release_url}/restore"))
        .token(&token)
        .await
        .assert_ok();
    app.post(format!("{release_url}/ship"))
        .json(json!({}))
        .token(&token)
        .await
        .assert_ok();
    assert_key_is_refused().await;

    app.post(&restore_url)
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_path("release_id", planned.id);
    app.delete(&url).token(&token).await.assert_ok();
    app.post(&restore_url).token(&token).await.assert_ok();
}

// Releasing can move the unfinished issues to a planned release.
// GIVEN release 3.2 with an open issue and a finished one, and planned release 3.3
// WHEN MCP ships 3.2 with move_unfinished_to 3.3
// THEN the open issue is in 3.3 and the finished one stays in 3.2
// AND both releases and the moved issue log the move
#[laravel::test]
async fn shipping_moves_only_unfinished_issues(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "DEN").await;
    let old = release(workspace.id, project_id(&project), "3.2", ReleaseStage::Planning).await;
    let new = release(workspace.id, project_id(&project), "3.3", ReleaseStage::Planning).await;
    let done =
        Status::first_where(Status::project_id.eq(old.project_id) & Status::category.eq(StatusCategory::Completed))
            .await
            .expect("a query")
            .expect("a seeded status");
    let create = async |body: Value| -> Value {
        app.post(issues_url("acme", &project))
            .json(body)
            .acting_as(&member)
            .await
            .assert_created()
            .json()
    };
    let open = create(json!({ "title": "Open", "type": "task", "release_id": old.id })).await;
    let finished =
        create(json!({ "title": "Finished", "type": "task", "release_id": old.id, "status_id": done.id })).await;

    let token = an_api_key(&app, &member, "write").await;
    let arguments = json!({ "release_id": old.id, "move_unfinished_to": new.id });
    let shipped = tool(&app, &token, "release_ship", arguments).await;

    let kept = &shipped["structuredContent"]["issues"];
    assert_eq!(kept.as_array().expect("issues").len(), 1);
    assert_eq!(kept[0]["issue_id"], finished["issue_id"]);
    let target = format!(
        "/api/workspaces/acme/projects/{}/releases/{}",
        project_id(&project),
        new.id
    );
    let target: Value = app.get(target).acting_as(&member).await.assert_ok().json();
    assert_eq!(target["issues"][0]["issue_id"], open["issue_id"]);
    for (release, expected) in [
        (&old, json!({ "to": new.id, "cause": "release" })),
        (
            &new,
            json!({ "late": false, "reason": null, "from": old.id, "cause": "release" }),
        ),
    ] {
        let rows = release_rows_of(&app, &member, &project, release).await;
        let row = rows.last().expect("a scope row");
        let mut data = expected;
        data["issue_ids"] = json!([open["issue_id"]]);
        data["count"] = json!(1);
        assert_eq!(row["data"], data);
    }
    let activity: Value = app
        .get(format!("{}/activity", issue_url("acme", &project, &open)))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let moved = activity.as_array().expect("activity").last().expect("a row");
    assert_eq!(
        moved["data"],
        json!({ "field": "release_id", "from": old.id, "to": new.id })
    );
}

// A refused target releases nothing.
// GIVEN planned release 3.2 with an open issue
// WHEN it ships to itself, to a release in Code freeze, to a trashed one or to one of another project
// THEN each reply is 422 on move_unfinished_to and 3.2 is still planned
// AND a ship without a target releases 3.2 and leaves the issue in it
#[laravel::test]
async fn a_refused_target_releases_nothing(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "DEN").await;
    let foreign = a_project(&app, "acme", &member, "WEB").await;
    let old = release(workspace.id, project_id(&project), "3.2", ReleaseStage::Planning).await;
    let frozen = release(workspace.id, project_id(&project), "3.3", ReleaseStage::Stabilizing).await;
    let mut trashed = release(workspace.id, project_id(&project), "3.4", ReleaseStage::Planning).await;
    let deleted_at: Option<Timestamp> = Some(laravel::now().into());
    update!(trashed { deleted_at }).await.expect("a trashed release");
    let elsewhere = release(workspace.id, project_id(&foreign), "1.0", ReleaseStage::Planning).await;
    let issue: Value = app
        .post(issues_url("acme", &project))
        .json(json!({ "title": "Open", "type": "task", "release_id": old.id }))
        .acting_as(&member)
        .await
        .assert_created()
        .json();
    let path = format!(
        "/api/workspaces/acme/projects/{}/releases/{}",
        project_id(&project),
        old.id
    );

    for target_id in [old.id, frozen.id, trashed.id, elsewhere.id] {
        app.post(format!("{path}/ship"))
            .json(json!({ "move_unfinished_to": target_id }))
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&["move_unfinished_to"]);
    }
    let refused: Value = app.get(&path).acting_as(&member).await.assert_ok().json();
    assert_eq!(refused["release"]["stage"], "planning");

    let shipped: Value = app
        .post(format!("{path}/ship"))
        .json(json!({}))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert_eq!(shipped["release"]["stage"], "released");
    assert_eq!(shipped["issues"][0]["issue_id"], issue["issue_id"]);
}
