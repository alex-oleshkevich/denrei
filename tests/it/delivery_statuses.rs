use crate::common::{http, roster};

use app::models::User;
use http::{a_project, an_api_key};
use laravel::db;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde_json::Value;

async fn a_web_project(app: &Application) -> (User, String) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(app, "acme", &owner, "WEB").await;
    let project_id = project["project_id"].as_str().expect("project id");
    let path = format!("/api/workspaces/acme/projects/{project_id}");
    (owner, path)
}

async fn an_app(app: &Application, owner: &User, project: &str, name: &str) -> (String, String) {
    let row = app
        .post(format!("{project}/apps"))
        .json(json!({ "name": name }))
        .acting_as(owner)
        .await
        .assert_created()
        .json();
    let app_id = row["app_id"].as_str().expect("app id").to_owned();
    let statuses_path = format!("{project}/apps/{app_id}/delivery-statuses");
    (app_id, statuses_path)
}

async fn statuses(app: &Application, owner: &User, path: &str) -> Vec<Value> {
    app.get(path)
        .acting_as(owner)
        .await
        .assert_ok()
        .json()
        .as_array()
        .expect("delivery statuses")
        .clone()
}

fn id_of(statuses: &[Value], name: &str) -> String {
    let status = statuses.iter().find(|status| status["name"] == name);
    status.expect("a delivery status")["delivery_status_id"]
        .as_str()
        .expect("a status id")
        .to_owned()
}

async fn add(app: &Application, owner: &User, path: &str, name: &str, category: &str) -> String {
    let status = app
        .post(path)
        .json(json!({ "name": name, "category": category }))
        .acting_as(owner)
        .await
        .assert_created()
        .json();
    status["delivery_status_id"].as_str().expect("a status id").to_owned()
}

// Deleting a status in use moves every release of that app and releases nothing.
// GIVEN a live release and a trashed release whose app is Pending
// WHEN a member deletes Pending without move_to, with another category, then with a second pending status
// THEN the first two replies are 422 and the third is 204
// AND both releases hold the replacement, stay planned and no live version is recorded
#[laravel::test]
async fn deleting_a_delivery_status_moves_every_release_of_the_app(app: Application) {
    let (owner, project) = a_web_project(&app).await;
    let (app_id, path) = an_app(&app, &owner, &project, "web").await;
    let rows = statuses(&app, &owner, &path).await;
    let (pending, deploying) = (id_of(&rows, "Pending"), id_of(&rows, "Deploying"));
    let queued = add(&app, &owner, &path, "Queued", "pending").await;
    let mut releases = Vec::new();
    for version in ["1.0", "2.0"] {
        let detail = app
            .post(format!("{project}/releases"))
            .json(json!({ "version": version, "apps": [{ "app_id": app_id, "version": version }] }))
            .acting_as(&owner)
            .await
            .assert_created()
            .json();
        releases.push(detail["release"]["release_id"].as_str().expect("release id").to_owned());
    }
    app.delete(format!("{project}/releases/{}", releases[1]))
        .acting_as(&owner)
        .await
        .assert_no_content();

    let status_path = format!("{path}/{pending}");
    app.delete(&status_path)
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["move_to"]);
    app.delete(&status_path)
        .json(json!({ "move_to": deploying }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["move_to"]);
    app.delete(&status_path)
        .json(json!({ "move_to": queued }))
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
    for release in listed {
        assert_eq!(release["apps"][0]["delivery_status_id"], queued.as_str());
        assert_eq!(release["stage"], "planning");
    }
    let versions: i64 = db::query!("SELECT count(*) FROM app_versions")
        .scalar()
        .await
        .unwrap()
        .unwrap();
    assert_eq!(versions, 0);
}

// Each category keeps one status.
// GIVEN the four statuses of a new app
// WHEN a member deletes each of them
// THEN each reply is 422
#[laravel::test]
async fn the_last_delivery_status_of_a_category_is_kept(app: Application) {
    let (owner, project) = a_web_project(&app).await;
    let (_, path) = an_app(&app, &owner, &project, "web").await;
    for status in statuses(&app, &owner, &path).await {
        app.delete(format!(
            "{path}/{}",
            status["delivery_status_id"].as_str().expect("a status id")
        ))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["status_id"]);
    }
}

// A status belongs to one app.
// GIVEN the apps web and api of one project
// WHEN a member changes, deletes or moves to a status of api through web
// THEN the replies are 404, 404 and 422
#[laravel::test]
async fn a_delivery_status_of_another_app_is_refused(app: Application) {
    let (owner, project) = a_web_project(&app).await;
    let (_, web) = an_app(&app, &owner, &project, "web").await;
    let (_, api) = an_app(&app, &owner, &project, "api").await;
    let other = add(&app, &owner, &api, "Queued", "pending").await;
    let own = add(&app, &owner, &web, "Waiting", "pending").await;

    let foreign = format!("{web}/{other}");
    app.patch(&foreign)
        .json(json!({ "name": "Taken over" }))
        .acting_as(&owner)
        .await
        .assert_not_found();
    app.delete(&foreign).acting_as(&owner).await.assert_not_found();
    app.delete(format!("{web}/{own}"))
        .json(json!({ "move_to": other }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["move_to"]);
}

// Only the project's writers change delivery statuses.
// GIVEN a member of another workspace, a key limited to project OPS, a read-only key and a write key
// WHEN each adds, renames and deletes a delivery status of an app of project WEB
// THEN the replies are 404, 404 and 403, and the write key succeeds
// AND the app is 404 through project OPS
#[laravel::test]
async fn delivery_status_writes_need_write_access_to_the_project(app: Application) {
    let (owner, project) = a_web_project(&app).await;
    let (app_id, path) = an_app(&app, &owner, &project, "web").await;
    let other = a_project(&app, "acme", &owner, "OPS").await;
    let pending = id_of(&statuses(&app, &owner, &path).await, "Pending");
    let status_path = format!("{path}/{pending}");
    let input = json!({ "name": "Queued", "category": "pending" });

    let other_id = other["project_id"].as_str().expect("project id");
    app.get(format!(
        "/api/workspaces/acme/projects/{other_id}/apps/{app_id}/delivery-statuses"
    ))
    .acting_as(&owner)
    .await
    .assert_not_found();

    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    app.get(&path).acting_as(&outsider).await.assert_not_found();
    app.post(&path)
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
        app.post(&path)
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
    let added = app.post(&path).json(input).token(&writer).await.assert_created().json();
    let added = format!("{path}/{}", added["delivery_status_id"].as_str().expect("a status id"));
    app.patch(&added)
        .json(json!({ "name": "Waiting", "position": 0 }))
        .token(&writer)
        .await
        .assert_ok();
    app.delete(&added).token(&writer).await.assert_no_content();
}
