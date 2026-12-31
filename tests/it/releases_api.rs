use crate::common::{CommittedRow, committing, http, mcp, roster, slug_for};
use crate::sync::{listening, next_payload};

use app::models::User;
use http::{a_project, an_api_key};
use laravel::db;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde_json::Value;

async fn project(app: &Application) -> (User, String) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(app, "acme", &owner, "WEB").await;
    let project_id = project["project_id"].as_str().expect("project id");
    (owner, format!("/api/workspaces/acme/projects/{project_id}"))
}

async fn create(app: &Application, owner: &User, project: &str, input: Value) -> String {
    let detail = app
        .post(format!("{project}/releases"))
        .json(input)
        .acting_as(owner)
        .await
        .assert_created()
        .json();
    let release_id = detail["release"]["release_id"].as_str().expect("release id");
    format!("{project}/releases/{release_id}")
}

async fn status_id(app: &Application, owner: &User, project: &str, name: &str) -> Value {
    let statuses = app
        .get(format!("{project}/release-statuses"))
        .acting_as(owner)
        .await
        .assert_ok()
        .json();
    let status = statuses
        .as_array()
        .expect("release statuses")
        .iter()
        .find(|status| status["name"] == name)
        .expect("a release status");
    status["status_id"].clone()
}

// Release statuses stay inside their project.
// GIVEN a release in project WEB and project OPS in the same workspace
// WHEN a member moves the release to a status of OPS, or an outsider asks for WEB's statuses in their own workspace
// THEN the replies are 422 and 404
#[laravel::test]
async fn release_statuses_are_scoped_to_their_project(app: Application) {
    let (owner, project) = project(&app).await;
    let path = create(&app, &owner, &project, json!({ "version": "2.0" })).await;
    let other = a_project(&app, "acme", &owner, "OPS").await;
    let other = format!(
        "/api/workspaces/acme/projects/{}",
        other["project_id"].as_str().expect("project id")
    );
    let foreign = status_id(&app, &owner, &other, "Staging").await;
    app.patch(&path)
        .json(json!({ "status_id": foreign }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["status_id"]);

    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    app.get(format!("{}/release-statuses", project.replace("/acme/", "/globex/")))
        .acting_as(&outsider)
        .await
        .assert_not_found();
}

// GIVEN a planned release
// WHEN an agent sets "staging", then a member sets "Planned"
// THEN the release is in Staging with the stage stabilizing, and is then in Planned
// AND the timeline holds both moves with the status names
#[laravel::test]
async fn release_status_is_set_by_name_or_category(app: Application) {
    let (owner, project) = project(&app).await;
    let path = create(&app, &owner, &project, json!({ "version": "2.0" })).await;
    let release_id = path.rsplit('/').next().unwrap();
    let token = an_api_key(&app, &owner, "write").await;
    let update = async |status: &str| {
        mcp::tool(
            &app,
            &token,
            "release_update",
            json!({"release_id": release_id, "status": status}),
        )
        .await
    };
    let updated = update("staging").await;
    assert_eq!(
        updated["structuredContent"]["release"]["status"],
        json!({"name": "Staging", "category": "stabilizing"})
    );
    let read = app.get(&path).acting_as(&owner).await.assert_ok().json();
    assert_eq!(read["release"]["stage"], "stabilizing");
    app.patch(&path)
        .json(json!({ "status_id": status_id(&app, &owner, &project, "Planned").await }))
        .acting_as(&owner)
        .await
        .assert_ok();

    let listed = mcp::tool(&app, &token, "release_list", json!({"project": "WEB"})).await;
    assert_eq!(
        listed["structuredContent"]["releases"][0]["status"],
        json!({"name": "Planned", "category": "planning"})
    );
    let activity = app
        .get(format!("{path}/activity"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(
        activity[2]["data"],
        json!({
            "field": "status",
            "from": {"name": "Staging", "category": "stabilizing"},
            "to": {"name": "Planned", "category": "planning"}
        })
    );
}

// GIVEN release v3.2
// WHEN V3.2 is created or the first release is restored after the version has been reused
// THEN both conflicting operations give 409 and the list finds the current release by version
#[laravel::test]
async fn release_versions_conflict_on_create_and_restore(app: Application) {
    let (owner, project) = project(&app).await;
    let original = create(&app, &owner, &project, json!({ "version": "v3.2" })).await;
    let releases = format!("{project}/releases");
    let conflict = app
        .post(&releases)
        .json(json!({ "version": "V3.2" }))
        .acting_as(&owner)
        .await
        .assert_status(409)
        .json();
    assert!(
        conflict
            .to_string()
            .contains("Version V3.2 is already used by another release.")
    );

    app.delete(&original).acting_as(&owner).await.assert_no_content();
    app.get(&original).acting_as(&owner).await.assert_ok();
    create(&app, &owner, &project, json!({ "version": "v3.2", "name": "Second" })).await;
    app.post(format!("{original}/restore"))
        .acting_as(&owner)
        .await
        .assert_status(409);
    let rows = app
        .get(format!("{releases}?version=V3.2&trashed=include"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    let rows = rows.as_array().expect("releases");
    assert_eq!(rows.len(), 1);
    app.get(format!("{releases}?version=3%002"))
        .acting_as(&owner)
        .await
        .assert_unprocessable();
    assert_eq!(rows[0]["name"], "Second");
}

// GIVEN a release with a project app and the inherited release version
// WHEN a member edits its notes, trashes it and restores it
// THEN activity identifies the actor and records the notes field without its text
// AND an edit of the removed `notes` field is refused
#[laravel::test]
async fn release_activity_records_changes_without_notes_text(app: Application) {
    let (owner, project) = project(&app).await;
    let row = app
        .post(format!("{project}/apps"))
        .json(json!({ "name": "Web" }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let path = create(
        &app,
        &owner,
        &project,
        json!({ "version": "2.0", "apps": [{ "app_id": row["app_id"] }] }),
    )
    .await;
    let changed = app
        .patch(&path)
        .json(json!({ "release_notes": "Draft launch" }))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(changed["release"]["apps"][0]["version"], "2.0");
    assert_eq!(changed["release"]["release_notes"], "Draft launch");
    app.patch(&path)
        .json(json!({ "notes": "Team plan" }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["notes"]);
    app.delete(&path).acting_as(&owner).await.assert_no_content();
    app.post(format!("{path}/restore")).acting_as(&owner).await.assert_ok();

    let activity = app
        .get(format!("{path}/activity"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    let activity = activity.as_array().expect("activity");
    assert_eq!(
        activity
            .iter()
            .map(|row| row["kind"].as_str().expect("kind"))
            .collect::<Vec<_>>(),
        [
            "release.created",
            "release.notes_updated",
            "release.deleted",
            "release.restored"
        ]
    );
    assert_eq!(activity[1]["data"], json!({ "field": "release_notes" }));
    assert_eq!(activity[1]["actor_id"], owner.id.to_string());
    assert_eq!(activity[1]["release_id"], changed["release"]["release_id"]);
}

// GIVEN a planned release with an app version
// WHEN the release is shipped twice and then reopened
// THEN one app history row is added, frozen versions are refused, and the reopened release cannot be canceled or deleted
#[laravel::test]
async fn shipping_is_idempotent_and_reopen_retains_the_shipped_date(app: Application) {
    let (owner, project) = project(&app).await;
    let row = app
        .post(format!("{project}/apps"))
        .json(json!({ "name": "Web" }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let app_id = row["app_id"].as_str().expect("app id");
    let path = create(
        &app,
        &owner,
        &project,
        json!({ "version": "2.0", "apps": [{ "app_id": app_id, "version": "web-2" }] }),
    )
    .await;
    let released = status_id(&app, &owner, &project, "Released").await;
    app.patch(&path)
        .json(json!({ "status_id": released }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["status_id"]);
    for day in ["2025-01-02", "2025-01-03"] {
        let detail = app
            .post(format!("{path}/ship"))
            .json(json!({ "released_on": day }))
            .acting_as(&owner)
            .await
            .assert_ok()
            .json();
        assert_eq!(detail["release"]["stage"], "released");
        assert_eq!(detail["release"]["released_on"], "2025-01-02");
    }
    let repeated = app
        .post(format!("{path}/ship"))
        .json(json!({}))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(repeated["release"]["released_on"], "2025-01-02");
    let canceled = status_id(&app, &owner, &project, "Canceled").await;
    app.patch(&path)
        .json(json!({ "status_id": canceled }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["status_id"]);
    let unchanged = app.get(&path).acting_as(&owner).await.assert_ok().json();
    assert_eq!(unchanged["release"], repeated["release"]);

    let history = app
        .get(format!("{project}/apps/{app_id}/versions"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(history.as_array().expect("version history").len(), 1);
    assert_eq!(history[0]["version"], "web-2");
    assert_eq!(history[0]["release"], "2.0");
    app.patch(&path)
        .json(json!({ "version": "3.0" }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["version"]);
    let staging = status_id(&app, &owner, &project, "Staging").await;
    app.patch(&path)
        .json(json!({ "status_id": staging, "release_notes": "Shipped" }))
        .acting_as(&owner)
        .await
        .assert_ok();
    app.patch(&path)
        .json(json!({ "status_id": canceled }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["status_id"]);
    app.delete(&path).acting_as(&owner).await.assert_status(409);
}

// A key or MCP cannot unlock a release, or change what a frozen one ships.
// GIVEN release 2.0 in Code freeze with an app, a released release and a canceled one
// WHEN an API key or MCP moves each to Planned, or changes the frozen version or apps
// THEN the reply is 422 and nothing changes
// AND a person may move it back to Planned
#[laravel::test]
async fn only_a_person_unlocks_a_release(app: Application) {
    let (owner, project) = project(&app).await;
    let row = app
        .post(format!("{project}/apps"))
        .json(json!({ "name": "Web" }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let apps = |version: &str| json!([{ "app_id": row["app_id"], "version": version }]);
    let frozen = create(
        &app,
        &owner,
        &project,
        json!({ "version": "2.0", "apps": apps("web-2") }),
    )
    .await;
    let released = create(&app, &owner, &project, json!({ "version": "1.0" })).await;
    let canceled = create(&app, &owner, &project, json!({ "version": "3.0" })).await;
    let planned = status_id(&app, &owner, &project, "Planned").await;
    let token = an_api_key(&app, &owner, "write").await;
    app.patch(&frozen)
        .json(json!({ "status_id": status_id(&app, &owner, &project, "Code freeze").await }))
        .token(&token)
        .await
        .assert_ok();
    app.post(format!("{released}/ship"))
        .json(json!({}))
        .token(&token)
        .await
        .assert_ok();
    app.patch(&canceled)
        .json(json!({ "status_id": status_id(&app, &owner, &project, "Canceled").await }))
        .token(&token)
        .await
        .assert_ok();
    let before = app.get(&frozen).acting_as(&owner).await.assert_ok().json();

    for (path, field, change) in [
        (&frozen, "status_id", json!({ "status_id": planned })),
        (&released, "status_id", json!({ "status_id": planned })),
        (&canceled, "status_id", json!({ "status_id": planned })),
        (&frozen, "version", json!({ "version": "2.1" })),
        (&frozen, "apps", json!({ "apps": apps("web-3") })),
        (&frozen, "apps", json!({ "apps": [] })),
    ] {
        app.patch(path)
            .json(change.clone())
            .token(&token)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
        let mut arguments = change;
        arguments["release_id"] = json!(path.rsplit('/').next());
        if arguments["status_id"].is_string() {
            arguments = json!({ "release_id": arguments["release_id"], "status": "Planned" });
        }
        let refused = mcp::tool(&app, &token, "release_update", arguments).await;
        assert!(mcp::failure_text(&refused).contains("Only a person can"), "{refused}");
    }
    let after = app.get(&frozen).acting_as(&owner).await.assert_ok().json();
    assert_eq!(after["release"], before["release"]);

    app.patch(&frozen)
        .json(json!({ "status_id": planned, "apps": apps("web-3") }))
        .acting_as(&owner)
        .await
        .assert_ok();
}

// GIVEN a canceled release whose version a different release has taken
// WHEN a member ships it or reopens it
// THEN both operations are refused
#[laravel::test]
async fn a_canceled_release_cannot_reopen_after_its_version_is_reused(app: Application) {
    let (owner, project) = project(&app).await;
    let path = create(&app, &owner, &project, json!({ "version": "2.0" })).await;
    app.patch(&path)
        .json(json!({ "status_id": status_id(&app, &owner, &project, "Canceled").await }))
        .acting_as(&owner)
        .await
        .assert_ok();
    create(&app, &owner, &project, json!({ "version": "2.0" })).await;
    app.delete(&path).acting_as(&owner).await.assert_no_content();
    app.post(format!("{path}/restore")).acting_as(&owner).await.assert_ok();
    app.post(format!("{path}/ship"))
        .json(json!({}))
        .acting_as(&owner)
        .await
        .assert_status(409);
    app.patch(&path)
        .json(json!({ "status_id": status_id(&app, &owner, &project, "Planned").await }))
        .acting_as(&owner)
        .await
        .assert_status(409);
}

// GIVEN an empty release with a past target date
// WHEN its issues are completed, canceled or duplicate, and an open issue is trashed
// THEN it changes from no_issues to ready, with the past date reported as a warning
// AND the release list counts only the completed issue
// AND REST and MCP agree, including after the release leaves the planning stages
#[laravel::test]
async fn empty_release_becomes_ready_when_all_live_issues_are_finished(app: Application) {
    let (owner, project) = project(&app).await;
    let path = create(
        &app,
        &owner,
        &project,
        json!({"version": "2.0", "target_date": "2020-01-01"}),
    )
    .await;
    let release_id = path.rsplit('/').next().unwrap();
    let read = async || -> Value { app.get(&path).acting_as(&owner).await.assert_ok().json() };
    assert_eq!(
        read().await["readiness"],
        json!({"reasons": [{"kind": "no_issues"}], "is_target_date_past": true})
    );
    let statuses = app
        .get(format!("{project}/statuses"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    for category in ["completed", "canceled", "duplicate", "backlog"] {
        let status = statuses
            .as_array()
            .unwrap()
            .iter()
            .find(|status| status["category"] == category)
            .unwrap();
        let issue: Value = app
            .post(format!("{project}/issues"))
            .json(json!({
                "title": category, "type": "task", "release_id": release_id, "status_id": status["status_id"]
            }))
            .acting_as(&owner)
            .await
            .assert_created()
            .json();
        if category == "backlog" {
            let issue_id = issue["issue_id"].as_str().unwrap();
            app.delete(format!("{project}/issues/{issue_id}"))
                .acting_as(&owner)
                .await
                .assert_ok();
        }
    }

    let ready = read().await;
    assert_eq!(ready["readiness"], json!({"reasons": [], "is_target_date_past": true}));
    let rows = app
        .get(format!("{project}/releases"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(rows[0]["completed_issues"], 1);
    assert_eq!(rows[0]["counted_issues"], 1);
    let titles: Vec<_> = ready["issues"]
        .as_array()
        .unwrap()
        .iter()
        .map(|issue| &issue["title"])
        .collect();
    assert_eq!(titles, ["duplicate", "canceled", "completed"]);
    let token = an_api_key(&app, &owner, "write").await;
    let mut via_mcp = mcp::tool(&app, &token, "release_get", json!({"release_id": release_id})).await;
    let status = via_mcp["structuredContent"]["release"]
        .as_object_mut()
        .and_then(|release| release.remove("status"));
    assert_eq!(status, Some(json!({"name": "Planned", "category": "planning"})));
    assert_eq!(via_mcp["structuredContent"], ready);

    let released: Value = app
        .post(format!("{path}/ship"))
        .json(json!({}))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(released["readiness"], Value::Null);
    assert_eq!(released["issues"], ready["issues"]);
}

// GIVEN an open issue in a release
// WHEN the issue is completed and then marked as a duplicate
// THEN each write emits one update for the release
// AND the release counts one completed issue, then no issues
#[laravel::test]
async fn issue_completion_and_duplicate_publish_release_updates(_app: Application) {
    let (_, url) = committing().await;
    let app = app::configure()
        .for_testing(env!("CARGO_MANIFEST_DIR"))
        .with_env("DATABASE_URL", &url)
        .create();

    let exercise = Box::pin(async {
        let owner = a_user("release-sync@example.com").await;
        let _owner = CommittedRow::new(owner.id, "users", &url);
        let slug = slug_for(owner.id);
        let workspace = a_workspace(&owner, &slug).await;
        let _workspace = CommittedRow::new(workspace.id, "workspaces", &url);
        let project = a_project(&app, &slug, &owner, "WEB").await;
        let project_id = project["project_id"].as_str().expect("project id");
        let project = format!("/api/workspaces/{slug}/projects/{project_id}");
        let release = create(&app, &owner, &project, json!({ "version": "2.0" })).await;
        let release_id = release.rsplit('/').next().expect("release id");

        let issue = app
            .post(format!("{project}/issues"))
            .json(json!({ "title": "Fix links", "type": "task", "release_id": release_id }))
            .acting_as(&owner)
            .await
            .assert_created()
            .json();
        let issue_id = issue["issue_id"].as_str().expect("issue id");
        let issue = format!("{project}/issues/{issue_id}");
        let original = app
            .post(format!("{project}/issues"))
            .json(json!({ "title": "Original", "type": "task" }))
            .acting_as(&owner)
            .await
            .assert_created()
            .json();
        let original_id = original["issue_id"].as_str().expect("original issue id");
        let statuses = app
            .get(format!("{project}/statuses"))
            .acting_as(&owner)
            .await
            .assert_ok()
            .json();
        let done = statuses
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["category"] == "completed")
            .unwrap();
        let progress = async || {
            let detail = app.get(&release).acting_as(&owner).await.assert_ok().json();
            [
                detail["release"]["completed_issues"].clone(),
                detail["release"]["counted_issues"].clone(),
            ]
        };

        let (_client, mut listener) = listening(&url).await;
        app.patch(&issue)
            .json(json!({ "status_id": done["status_id"] }))
            .acting_as(&owner)
            .await
            .assert_ok();
        let changed = next_payload(&mut listener).await;
        assert_eq!(progress().await, [json!(1), json!(1)]);
        app.put(format!("{issue}/relations/duplicate_of/{original_id}"))
            .json(json!({}))
            .acting_as(&owner)
            .await
            .assert_ok();
        let duplicated = next_payload(&mut listener).await;
        assert_eq!(progress().await, [json!(0), json!(0)]);
        for payload in [changed, duplicated] {
            let updates: Vec<_> = payload["changes"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|change| change["model"] == "releases")
                .cloned()
                .collect();
            assert_eq!(
                updates,
                [json!({ "model": "releases", "id": release_id, "action": "U" })]
            );
        }
    });
    app.scope(async || exercise.await).await;
}

// GIVEN an epic split between releases and a grandchild planned outside its grandparent's release
// WHEN I read that release
// THEN readiness identifies the open issue inside, the grandchild, and only the epic's open outside issues
// AND epic progress covers only the issues in this release
#[laravel::test]
async fn readiness_reports_open_epic_work_and_deep_sub_issues_outside_the_release(app: Application) {
    let (owner, project) = project(&app).await;
    let path = create(&app, &owner, &project, json!({"version": "2.0"})).await;
    let next = create(&app, &owner, &project, json!({"version": "2.1", "name": "Next"})).await;
    let release_id = path.rsplit('/').next().unwrap();
    let next_id = next.rsplit('/').next().unwrap();
    let epic: Value = app
        .post(format!("{project}/epics"))
        .json(json!({"title": "Launch", "hue": "blue"}))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let epic_id = &epic["epic_id"];
    let statuses = app
        .get(format!("{project}/statuses"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    let done = &statuses
        .as_array()
        .unwrap()
        .iter()
        .find(|status| status["category"] == "completed")
        .unwrap()["status_id"];
    let issue = async |input: Value| -> Value {
        app.post(format!("{project}/issues"))
            .json(input)
            .acting_as(&owner)
            .await
            .assert_created()
            .json()
    };
    let parent = issue(json!({
        "title": "Parent", "type": "task", "release_id": release_id, "epic_id": epic_id, "status_id": done
    }))
    .await;
    let child = issue(json!({
        "title": "Child", "type": "task", "parent_id": parent["issue_id"], "release_id": release_id
    }))
    .await;
    let grandchild = issue(json!({
        "title": "Grandchild", "type": "task", "parent_id": child["issue_id"], "release_id": next_id, "epic_id": epic_id
    }))
    .await;
    issue(json!({
        "title": "Finished outside", "type": "task", "release_id": next_id, "epic_id": epic_id, "status_id": done
    }))
    .await;

    let detail: Value = app.get(&path).acting_as(&owner).await.assert_ok().json();
    let outside = json!([{
        "issue_id": grandchild["issue_id"], "issue_key": "WEB-3", "title": "Grandchild", "release": "2.1 · Next"
    }]);
    assert_eq!(
        detail["epics"],
        json!([{
            "epic_id": epic_id, "title": "Launch", "hue": "blue", "completed_issues": 1,
            "counted_issues": 2, "outside_open_issues": outside
        }])
    );
    let reasons = detail["readiness"]["reasons"].as_array().unwrap();
    assert_eq!(reasons.len(), 4);
    assert_eq!(
        reasons[0],
        json!({
            "kind": "open_issue", "issue": {"issue_id": child["issue_id"], "issue_key": "WEB-2", "title": "Child"}
        })
    );
    for (reason, root) in reasons[1..3].iter().zip([child, parent]) {
        assert_eq!(reason["kind"], "open_sub_issue");
        assert_eq!(reason["issue"]["issue_id"], root["issue_id"]);
        assert_eq!(reason["sub_issue"]["issue_id"], grandchild["issue_id"]);
    }
    assert_eq!(
        reasons[3],
        json!({"kind": "open_epic", "epic_id": epic_id, "title": "Launch", "issues": outside})
    );
}

// GIVEN a SemVer project with no releases
// WHEN two requests create releases without a version concurrently
// THEN both succeed with different versions
#[laravel::test]
async fn parallel_creates_get_distinct_suggested_versions(app: Application) {
    let (owner, project) = project(&app).await;
    app.patch(&project)
        .json(json!({ "version_scheme": "semver" }))
        .acting_as(&owner)
        .await
        .assert_ok();

    let releases = format!("{project}/releases");
    let first = app.post(&releases).json(json!({})).acting_as(&owner);
    let second = app.post(&releases).json(json!({})).acting_as(&owner);
    let (first, second) = tokio::join!(first, second);
    let first = first.assert_created().json();
    let second = second.assert_created().json();
    let mut versions = [
        first["release"]["version"].as_str().expect("version"),
        second["release"]["version"].as_str().expect("version"),
    ];
    versions.sort_unstable();
    assert_eq!(versions, ["0.1.0", "0.2.0"]);
}

// GIVEN a CalVer project with released date-part versions .1 and .8, with .8 canceled
// WHEN a member requests the next version for that date
// THEN the suggestion is .2 and an explicit version outside the scheme gets a hint
#[laravel::test]
async fn calver_skips_canceled_versions_and_hints_on_manual_versions(app: Application) {
    let (owner, project) = project(&app).await;
    app.patch(&project)
        .json(json!({ "calver_format": "YYYY" }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["calver_format"]);
    app.patch(&project)
        .json(json!({ "version_scheme": "calver", "calver_format": "YYYYMMDD.PATCH" }))
        .acting_as(&owner)
        .await
        .assert_ok();
    create(&app, &owner, &project, json!({ "version": "20261220.1" })).await;
    let canceled = create(&app, &owner, &project, json!({ "version": "20261220.8" })).await;
    app.patch(&canceled)
        .json(json!({ "status_id": status_id(&app, &owner, &project, "Canceled").await }))
        .acting_as(&owner)
        .await
        .assert_ok();
    let suggestion = app
        .get(format!("{project}/releases/suggestion?target_date=2026-12-20"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(suggestion["version"], "20261220.2");

    let manual = app
        .post(format!("{project}/releases"))
        .json(json!({ "version": "December" }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    assert!(manual["version_hint"].is_string());
    assert_eq!(manual["release"]["version"], "December");
}

// The issue list of a release stays inside its project.
// GIVEN a release of WEB with one issue, an issue without a release, and a release of OPS with one issue
// WHEN a member lists the issues of WEB with each release id
// THEN the WEB release gives its one issue
// AND the OPS release gives nothing
#[laravel::test]
async fn the_issue_list_filters_by_a_release_of_its_project(app: Application) {
    let (owner, project) = project(&app).await;
    let other = a_project(&app, "acme", &owner, "OPS").await;
    let other = format!(
        "/api/workspaces/acme/projects/{}",
        other["project_id"].as_str().expect("project id")
    );
    let mut release_ids = Vec::new();
    for path in [&project, &other] {
        let release = create(&app, &owner, path, json!({ "version": "1.0" })).await;
        let release_id = release.rsplit('/').next().expect("release id").to_owned();
        app.post(format!("{path}/issues"))
            .json(json!({ "title": "Planned", "type": "task", "release_id": release_id }))
            .acting_as(&owner)
            .await
            .assert_created();
        release_ids.push(release_id);
    }
    app.post(format!("{project}/issues"))
        .json(json!({ "title": "Unplanned", "type": "task" }))
        .acting_as(&owner)
        .await
        .assert_created();

    for (release_id, expected) in release_ids.iter().zip([vec!["Planned"], vec![]]) {
        let issues = app
            .get(format!("{project}/issues?release_id={release_id}"))
            .acting_as(&owner)
            .await
            .assert_ok()
            .json();
        let titles: Vec<_> = issues
            .as_array()
            .expect("issues")
            .iter()
            .map(|issue| issue["title"].as_str().expect("title"))
            .collect();
        assert_eq!(titles, expected);
    }
}

async fn an_app(app: &Application, owner: &User, project: &str, input: Value) -> String {
    let row = app
        .post(format!("{project}/apps"))
        .json(input)
        .acting_as(owner)
        .await
        .assert_created()
        .json();
    row["app_id"].as_str().expect("app id").to_owned()
}

async fn set_delivery(app_id: &str, status: &str) {
    let app_id: Uuid = app_id.parse().expect("an app id");
    db::query!(
        "UPDATE release_apps SET delivery_url = 'https://ci.example.com/1', delivery_status_id =
             (SELECT id FROM delivery_statuses WHERE app_id = {app_id} AND name = {status})
         WHERE app_id = {app_id}"
    )
    .statement()
    .await
    .expect("a delivery");
}

// The status name and link of an app in the release of this reply.
async fn delivery(detail: &Value, app_id: &str) -> (String, Value) {
    let apps = detail["release"]["apps"].as_array().expect("apps");
    let row = apps.iter().find(|row| row["app_id"] == app_id).expect("the app");
    let status_id: Uuid = row["delivery_status_id"]
        .as_str()
        .and_then(|id| id.parse().ok())
        .expect("a status id");
    let name = db::query!("SELECT name FROM delivery_statuses WHERE id = {status_id}")
        .scalar::<String>()
        .await
        .expect("a query")
        .expect("a status");
    (name, row["delivery_url"].clone())
}

// An app edit keeps the delivery of every app whose version did not change.
// GIVEN release 2.0 with Web deployed and iOS in review, each with a link
// WHEN Android is added, and then Web gets version 2.1
// THEN Android starts Pending and the others keep their status and link
// AND the version change returns only Web to Pending
#[laravel::test]
async fn an_app_edit_resets_only_the_apps_whose_version_changed(app: Application) {
    let (owner, project) = project(&app).await;
    let web = an_app(&app, &owner, &project, json!({ "name": "Web" })).await;
    let ios = an_app(
        &app,
        &owner,
        &project,
        json!({ "name": "iOS", "delivery_preset": "store" }),
    )
    .await;
    let android = an_app(&app, &owner, &project, json!({ "name": "Android" })).await;
    let apps = json!([{ "app_id": web }, { "app_id": ios }]);
    let path = create(&app, &owner, &project, json!({ "version": "2.0", "apps": apps })).await;
    set_delivery(&web, "Deployed").await;
    set_delivery(&ios, "In review").await;
    let link = json!("https://ci.example.com/1");

    let added = app
        .patch(&path)
        .json(json!({ "apps": [{ "app_id": web }, { "app_id": ios }, { "app_id": android }] }))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(delivery(&added, &web).await, ("Deployed".into(), link.clone()));
    assert_eq!(delivery(&added, &ios).await, ("In review".into(), link.clone()));
    assert_eq!(delivery(&added, &android).await, ("Pending".into(), Value::Null));

    let apps = json!([{ "app_id": web, "version": "2.1" }, { "app_id": ios }, { "app_id": android }]);
    let changed = app
        .patch(&path)
        .json(json!({ "apps": apps }))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(delivery(&changed, &web).await, ("Pending".into(), Value::Null));
    assert_eq!(delivery(&changed, &ios).await, ("In review".into(), link));
}

// Releasing marks the remaining apps live and gives each app one version row.
// GIVEN a release where Web is already live with its version row, and iOS is pending
// WHEN the CI ship call with {} runs twice
// THEN both apps are live with one version row each
#[laravel::test]
async fn shipping_marks_the_remaining_apps_live_once(app: Application) {
    let (owner, project) = project(&app).await;
    let web = an_app(&app, &owner, &project, json!({ "name": "Web" })).await;
    let ios = an_app(
        &app,
        &owner,
        &project,
        json!({ "name": "iOS", "delivery_preset": "store" }),
    )
    .await;
    let apps = json!([{ "app_id": web }, { "app_id": ios }]);
    let path = create(&app, &owner, &project, json!({ "version": "2.0", "apps": apps })).await;
    set_delivery(&web, "Deployed").await;
    let (web_id, owner_id) = (web.parse::<Uuid>().expect("an app id"), owner.id);
    db::query!(
        "INSERT INTO app_versions (id, project_id, app_id, version, released_on, release_id, actor_id, created_at)
         SELECT gen_random_uuid(), project_id, app_id, version, current_date, release_id, {owner_id}, now()
         FROM release_apps WHERE app_id = {web_id}"
    )
    .statement()
    .await
    .expect("the version of a live app");

    for _ in 0..2 {
        let shipped = app
            .post(format!("{path}/ship"))
            .json(json!({}))
            .acting_as(&owner)
            .await
            .assert_ok()
            .json();
        assert_eq!(delivery(&shipped, &web).await.0, "Deployed");
        assert_eq!(delivery(&shipped, &ios).await.0, "Released");
    }

    for app_id in [web, ios] {
        let history = app
            .get(format!("{project}/apps/{app_id}/versions"))
            .acting_as(&owner)
            .await
            .assert_ok()
            .json();
        assert_eq!(history.as_array().expect("version history").len(), 1);
    }
}
