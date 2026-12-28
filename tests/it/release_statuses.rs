use crate::common::{CommittedRow, committing, http, roster, slug_for};

use app::actions::release_statuses::delete_release_status;
use app::models::User;
use http::{a_project, an_api_key};
use laravel::db;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde_json::Value;
use std::time::Duration;

const LOCK_TIMEOUT: Duration = Duration::from_secs(10);

async fn a_web_project(app: &Application) -> (User, String) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(app, "acme", &owner, "WEB").await;
    let project_id = project["project_id"].as_str().expect("project id");
    (owner, format!("/api/workspaces/acme/projects/{project_id}"))
}

async fn statuses(app: &Application, owner: &User, project: &str) -> Vec<Value> {
    app.get(format!("{project}/release-statuses"))
        .acting_as(owner)
        .await
        .assert_ok()
        .json()
        .as_array()
        .expect("release statuses")
        .clone()
}

fn id_of(statuses: &[Value], name: &str) -> String {
    let status = statuses.iter().find(|status| status["name"] == name);
    status.expect("a release status")["status_id"]
        .as_str()
        .expect("a status id")
        .to_owned()
}

// Deleting a status in use moves its releases and never loses one.
// GIVEN a live release and a trashed release in Staging
// WHEN a member deletes Staging without move_to, then with a planning status, then with Code freeze
// THEN the first two replies are 422 and the third is 204
// AND both releases are in Code freeze
#[laravel::test]
async fn deleting_a_status_moves_every_release_within_the_category(app: Application) {
    let (owner, project) = a_web_project(&app).await;
    let rows = statuses(&app, &owner, &project).await;
    let (planned, staging, freeze) = (
        id_of(&rows, "Planned"),
        id_of(&rows, "Staging"),
        id_of(&rows, "Code freeze"),
    );
    let mut releases = Vec::new();
    for version in ["1.0", "2.0"] {
        let detail = app
            .post(format!("{project}/releases"))
            .json(json!({ "version": version }))
            .acting_as(&owner)
            .await
            .assert_created()
            .json();
        let release_id = detail["release"]["release_id"].as_str().expect("release id").to_owned();
        app.patch(format!("{project}/releases/{release_id}"))
            .json(json!({ "status_id": staging }))
            .acting_as(&owner)
            .await
            .assert_ok();
        releases.push(release_id);
    }
    app.delete(format!("{project}/releases/{}", releases[1]))
        .acting_as(&owner)
        .await
        .assert_no_content();

    let path = format!("{project}/release-statuses/{staging}");
    app.delete(&path)
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["move_to"]);
    app.delete(&path)
        .json(json!({ "move_to": planned }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["move_to"]);
    app.delete(&path)
        .json(json!({ "move_to": freeze }))
        .acting_as(&owner)
        .await
        .assert_no_content();

    let listed = app
        .get(format!("{project}/releases?trashed=include"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    let listed = listed.as_array().expect("releases");
    assert_eq!(listed.len(), 2);
    assert!(listed.iter().all(|release| release["status_id"] == freeze.as_str()));
}

// The statuses a release flow depends on stay.
// GIVEN the five default statuses
// WHEN a member deletes Released, Canceled or Planned, or adds a status to released or canceled
// THEN each reply is 422
// AND the project still has five statuses
#[laravel::test]
async fn fixed_and_last_statuses_are_kept(app: Application) {
    let (owner, project) = a_web_project(&app).await;
    let rows = statuses(&app, &owner, &project).await;
    for name in ["Released", "Canceled", "Planned"] {
        app.delete(format!("{project}/release-statuses/{}", id_of(&rows, name)))
            .acting_as(&owner)
            .await
            .assert_unprocessable()
            .assert_invalid(&["status_id"]);
    }
    for category in ["released", "canceled"] {
        app.post(format!("{project}/release-statuses"))
            .json(json!({ "name": "Extra", "category": category }))
            .acting_as(&owner)
            .await
            .assert_unprocessable()
            .assert_invalid(&["category"]);
    }

    assert_eq!(statuses(&app, &owner, &project).await.len(), 5);
}

// Only the project's writers change its statuses.
// GIVEN a member of another workspace, a key limited to project OPS, a read-only key and a write key
// WHEN each adds, renames and deletes a status of project WEB
// THEN the replies are 404, 404 and 403, and the write key succeeds
#[laravel::test]
async fn release_status_writes_need_write_access_to_the_project(app: Application) {
    let (owner, project) = a_web_project(&app).await;
    let other = a_project(&app, "acme", &owner, "OPS").await;
    let statuses_path = format!("{project}/release-statuses");
    let staging = id_of(&statuses(&app, &owner, &project).await, "Staging");
    let status_path = format!("{statuses_path}/{staging}");
    let input = json!({ "name": "QA", "category": "stabilizing" });

    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    app.post(&statuses_path)
        .json(input.clone())
        .acting_as(&outsider)
        .await
        .assert_not_found();
    app.patch(&status_path)
        .json(json!({ "name": "Taken over" }))
        .acting_as(&outsider)
        .await
        .assert_not_found();
    app.delete(&status_path).acting_as(&outsider).await.assert_not_found();

    let limited = app
        .post("/api/workspaces/acme/connections")
        .json(json!({ "name": "OPS", "scope": "write", "project_ids": [other["project_id"]] }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let limited = limited["token"].as_str().expect("a token");
    let read_only = an_api_key(&app, &owner, "read").await;
    for (token, status) in [(limited, 404), (read_only.as_str(), 403)] {
        app.post(&statuses_path)
            .json(input.clone())
            .token(token)
            .await
            .assert_status(status);
        app.patch(&status_path)
            .json(json!({ "name": "Taken over" }))
            .token(token)
            .await
            .assert_status(status);
        app.delete(&status_path).token(token).await.assert_status(status);
    }

    let writer = an_api_key(&app, &owner, "write").await;
    let added = app
        .post(&statuses_path)
        .json(input)
        .token(&writer)
        .await
        .assert_created()
        .json();
    let added = format!("{statuses_path}/{}", added["status_id"].as_str().expect("a status id"));
    app.patch(&added)
        .json(json!({ "name": "Testing", "position": 0 }))
        .token(&writer)
        .await
        .assert_ok();
    app.delete(&added).token(&writer).await.assert_no_content();
}

// Two deletes at once cannot empty a category.
// GIVEN the two stabilizing statuses Code freeze and Staging, and a held workspace lock
// WHEN both are deleted at the same moment and the lock is released
// THEN one delete succeeds and the other gets 422
// AND one stabilizing status remains
#[laravel::test]
async fn concurrent_deletes_keep_one_status_in_the_category(_app: Application) {
    let (observer, url) = committing().await;
    let app = app::configure()
        .for_testing(env!("CARGO_MANIFEST_DIR"))
        .with_env("DATABASE_URL", &url)
        .create();

    let exercise = Box::pin(async {
        let owner = a_user("racer@example.com").await;
        let _owner = CommittedRow::new(owner.id, "users", &url);
        let slug = slug_for(owner.id);
        let workspace = a_workspace(&owner, &slug).await;
        let workspace_id = workspace.id;
        let _workspace = CommittedRow::new(workspace_id, "workspaces", &url);
        let project = a_project(&app, &slug, &owner, "WEB").await;
        let project_id: Uuid = project["project_id"]
            .as_str()
            .and_then(|id| id.parse().ok())
            .expect("project id");
        let path = format!("/api/workspaces/{slug}/projects/{project_id}");
        let rows = statuses(&app, &owner, &path).await;
        let delete = |name: &str| {
            let status_id: Uuid = id_of(&rows, name).parse().expect("a status id");
            Box::pin(delete_release_status(
                workspace_id,
                project_id,
                status_id,
                owner.id,
                None,
            ))
        };

        let mut lock = observer.begin().await.expect("a lock transaction");
        db::query!(lock, "SELECT id FROM workspaces WHERE id = {workspace_id} FOR UPDATE")
            .scalar::<Uuid>()
            .await
            .expect("the workspace lock");
        let release = async {
            tokio::time::timeout(LOCK_TIMEOUT, async {
                loop {
                    let blocked = db::query!(
                        observer,
                        "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"
                    )
                    .scalar::<i64>()
                    .await
                    .expect("the number of waiting deletes");
                    if blocked == Some(2) {
                        break;
                    }
                }
            })
            .await
            .expect("both deletes reach the workspace lock");
            lock.commit().await.expect("the lock was released");
        };
        let (first, second, ()) = tokio::join!(delete("Code freeze"), delete("Staging"), release);

        let refused = [first, second]
            .into_iter()
            .filter_map(Result::err)
            .map(|error| error.status().as_u16())
            .collect::<Vec<_>>();
        assert_eq!(refused, [422]);
        let remaining = statuses(&app, &owner, &path).await;
        let stabilizing = remaining.iter().filter(|status| status["category"] == "stabilizing");
        assert_eq!(stabilizing.count(), 1);
    });
    app.scope(async || exercise.await).await;
}
