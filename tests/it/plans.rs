use crate::common::roster;

use crate::common::http;

use app::models::User;
use http::{a_project, issues_url};
use laravel::str::{Uuid, uuid};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde_json::{Value, json};

const PLANS: &str = "/api/workspaces/acme/plans";

struct Plan {
    owner: User,
    project: Value,
    url: String,
}

fn text(value: &Value, field: &str) -> String {
    value[field].as_str().expect("a string field").to_owned()
}

async fn a_plan(app: &Application) -> Plan {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(app, "acme", &owner, "PAY").await;
    let plan: Value = app
        .post(PLANS)
        .json(json!({ "project_id": project["project_id"] }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let url = format!("{PLANS}/{}", text(&plan, "plan_id"));

    Plan { owner, project, url }
}

async fn send(app: &Application, plan: &Plan, path: &str, body: Value) -> Value {
    app.post(format!("{}{path}", plan.url))
        .json(body)
        .acting_as(&plan.owner)
        .await
        .assert_ok()
        .json()
}

async fn add(app: &Application, plan: &Plan, kind: &str, title: &str, epic: Option<Uuid>) -> Uuid {
    let id = uuid();
    send(
        app,
        plan,
        "/items",
        json!({ "kind": kind, "plan_item_id": id, "title": title, "epic_item_id": epic }),
    )
    .await;

    id
}

async fn change(app: &Application, plan: &Plan, item: Uuid, body: Value) -> Value {
    app.patch(format!("{}/items/{item}", plan.url))
        .json(body)
        .acting_as(&plan.owner)
        .await
        .assert_ok()
        .json()
}

async fn read(app: &Application, plan: &Plan, url: String) -> Value {
    app.get(url).acting_as(&plan.owner).await.assert_ok().json()
}

async fn epics(app: &Application, plan: &Plan) -> Vec<Value> {
    let url = format!(
        "/api/workspaces/acme/projects/{}/epics",
        text(&plan.project, "project_id")
    );

    let list = read(app, plan, url).await;

    list.as_array().expect("a list").clone()
}

async fn issues(app: &Application, plan: &Plan) -> Vec<Value> {
    let list = read(app, plan, issues_url("acme", &plan.project)).await;

    list.as_array().expect("a list").clone()
}

/// How many epics and issues the project really has.
async fn assert_real(app: &Application, plan: &Plan, epic_count: usize, issue_count: usize) {
    assert_eq!(epics(app, plan).await.len(), epic_count);
    assert_eq!(issues(app, plan).await.len(), issue_count);
}

async fn assert_blocked_with_criterion(app: &Application, plan: &Plan, issue: &Value) {
    let url = format!("{}/{}", issues_url("acme", &plan.project), text(issue, "issue_id"));
    let relations = read(app, plan, format!("{url}/relations")).await;
    let criteria = read(app, plan, format!("{url}/criteria")).await;

    assert_eq!(relations["relations"][0]["kind"], "blocked_by");
    assert_eq!(criteria["criteria"][0]["text"], "Shows a map");
}

// Someone outside the workspace, and a key of another project, do not find a plan.
// GIVEN a plan of project PAY, a stranger and a key limited to project WEB
// WHEN each asks to read or change it
// THEN the reply is 404
// AND the key does not see it in the list
#[laravel::test]
async fn a_plan_is_invisible_without_access(app: Application) {
    let plan = a_plan(&app).await;
    let web = a_project(&app, "acme", &plan.owner, "WEB").await;
    let stranger = a_user("stranger@example.com").await;
    let key: Value = app
        .post("/api/workspaces/acme/connections")
        .json(json!({ "name": "CI", "scope": "write", "project_ids": [web["project_id"]] }))
        .acting_as(&plan.owner)
        .await
        .assert_created()
        .json();
    let bearer = format!("Bearer {}", text(&key, "token"));

    app.get(&plan.url).acting_as(&stranger).await.assert_not_found();
    app.get(PLANS).acting_as(&stranger).await.assert_not_found();
    app.get(&plan.url)
        .header("Authorization", &bearer)
        .await
        .assert_not_found();
    app.patch(&plan.url)
        .header("Authorization", &bearer)
        .json(json!({ "title": "Mine" }))
        .await
        .assert_not_found();
    app.post(format!("{}/create", plan.url))
        .header("Authorization", &bearer)
        .json(json!({ "project_id": web["project_id"] }))
        .await
        .assert_not_found();
    let seen: Value = app.get(PLANS).header("Authorization", &bearer).await.assert_ok().json();
    assert_eq!(seen, json!([]));
}

// Create makes each thing once, and Undo takes back exactly that.
// GIVEN a draft epic with issue "Map" blocked by issue "Export"
// WHEN I press Create twice, then Undo, then Create
// THEN there is one epic and two issues, with the blocker and the criterion
// AND after Undo there are none
#[laravel::test]
async fn create_is_made_once_and_undone_whole(app: Application) {
    let plan = a_plan(&app).await;
    let epic = add(&app, &plan, "epic", "Offline", None).await;
    let export = add(&app, &plan, "issue", "Export", Some(epic)).await;
    let map = add(&app, &plan, "issue", "Map", Some(epic)).await;
    change(
        &app,
        &plan,
        map,
        json!({ "blocked_by": [export], "criteria": ["Shows a map"] }),
    )
    .await;
    let body = json!({ "project_id": plan.project["project_id"] });

    send(&app, &plan, "/create", body.clone()).await;
    let made = send(&app, &plan, "/create", body.clone()).await;

    assert_eq!(made["is_created"], true);
    assert_real(&app, &plan, 1, 2).await;
    assert_blocked_with_criterion(&app, &plan, &made["issues"][1]["issue"]).await;

    let undone = send(&app, &plan, "/create/undo", json!({})).await;

    assert_eq!(undone["is_created"], false);
    assert_eq!(undone["epics"][0]["epic"], Value::Null);
    assert_real(&app, &plan, 0, 0).await;

    send(&app, &plan, "/create", body).await;

    assert_real(&app, &plan, 1, 2).await;
}

// An epic that a person picked is not changed by Create and survives Undo.
// GIVEN an epic "Planned work" picked for a draft epic "Offline"
// WHEN I press Create and then Undo
// THEN the epic is still there under its own title
// AND the issue Create made is gone
#[laravel::test]
async fn a_picked_epic_survives_undo(app: Application) {
    let plan = a_plan(&app).await;
    let epics_url = format!(
        "/api/workspaces/acme/projects/{}/epics",
        text(&plan.project, "project_id")
    );
    let real: Value = app
        .post(&epics_url)
        .json(json!({ "title": "Planned work", "hue": "red" }))
        .acting_as(&plan.owner)
        .await
        .assert_created()
        .json();
    let epic = add(&app, &plan, "epic", "Offline", None).await;
    add(&app, &plan, "issue", "Export", Some(epic)).await;
    change(&app, &plan, epic, json!({ "epic_id": real["epic_id"] })).await;

    send(
        &app,
        &plan,
        "/create",
        json!({ "project_id": plan.project["project_id"] }),
    )
    .await;
    let undone = send(&app, &plan, "/create/undo", json!({})).await;

    assert_eq!(undone["epics"][0]["epic"]["epic_id"], real["epic_id"]);
    assert_eq!(undone["epics"][0]["title"], "Planned work");
    let kept = epics(&app, &plan).await;
    assert_eq!(kept.len(), 1);
    assert_eq!(kept[0]["title"], "Planned work");
    assert!(issues(&app, &plan).await.is_empty());
}

async fn picked(app: &Application, plan: &Plan) -> (Uuid, Value) {
    let url = format!(
        "/api/workspaces/acme/projects/{}/epics",
        text(&plan.project, "project_id")
    );
    let real: Value = app
        .post(&url)
        .json(json!({ "title": "Planned work", "hue": "red" }))
        .acting_as(&plan.owner)
        .await
        .assert_created()
        .json();
    let epic = add(app, plan, "epic", "Offline", None).await;
    change(app, plan, epic, json!({ "epic_id": real["epic_id"] })).await;

    (epic, real)
}

// One plan uses an epic once.
// GIVEN the epic "Planned work" picked for a draft epic "Offline"
// WHEN I pick it for the draft epic "Sync"
// THEN the reply is 422 and says that the plan already uses it
// AND once "Offline" is removed, "Sync" can pick it
#[laravel::test]
async fn an_epic_is_picked_once_in_a_plan(app: Application) {
    let plan = a_plan(&app).await;
    let (offline, real) = picked(&app, &plan).await;
    let sync = add(&app, &plan, "epic", "Sync", None).await;
    let pick = json!({ "epic_id": real["epic_id"] });

    let refused: Value = app
        .patch(format!("{}/items/{sync}", plan.url))
        .json(pick.clone())
        .acting_as(&plan.owner)
        .await
        .assert_unprocessable()
        .json();
    assert_eq!(refused["errors"]["epic_id"][0], "This plan already uses that epic.");

    app.delete(format!("{}/items/{offline}", plan.url))
        .acting_as(&plan.owner)
        .await
        .assert_ok();
    let moved = change(&app, &plan, sync, pick).await;

    assert_eq!(moved["epics"][0]["epic"]["epic_id"], real["epic_id"]);
}

// A plan with a picked epic stays in that epic's project.
// GIVEN a picked epic of project "PAY" and a draft epic with an issue
// WHEN I press Create for project "API"
// THEN the reply is 422
// AND "API" has no issues
#[laravel::test]
async fn a_picked_epic_keeps_the_plan_in_its_project(app: Application) {
    let plan = a_plan(&app).await;
    picked(&app, &plan).await;
    let other = a_project(&app, "acme", &plan.owner, "API").await;
    let epic = add(&app, &plan, "epic", "Sync", None).await;
    add(&app, &plan, "issue", "Export", Some(epic)).await;

    app.post(format!("{}/create", plan.url))
        .json(json!({ "project_id": other["project_id"] }))
        .acting_as(&plan.owner)
        .await
        .assert_unprocessable();

    let made = read(&app, &plan, issues_url("acme", &other)).await;
    assert_eq!(made, json!([]));
}

// A removed section does not bring an epic of another project back.
// GIVEN a picked epic of project "PAY" whose section "Offline" is removed
// WHEN the plan is created in project "API" and I restore the section
// THEN it comes back as the draft epic "Offline" with no link
#[laravel::test]
async fn a_restored_section_does_not_link_another_project(app: Application) {
    let plan = a_plan(&app).await;
    let (offline, _) = picked(&app, &plan).await;
    let other = a_project(&app, "acme", &plan.owner, "API").await;
    let sync = add(&app, &plan, "epic", "Sync", None).await;
    add(&app, &plan, "issue", "Export", Some(sync)).await;
    app.delete(format!("{}/items/{offline}", plan.url))
        .acting_as(&plan.owner)
        .await
        .assert_ok();
    send(&app, &plan, "/create", json!({ "project_id": other["project_id"] })).await;

    let restored = send(&app, &plan, &format!("/items/{offline}/restore"), json!({})).await;

    assert_eq!(restored["epics"][0]["title"], "Offline");
    assert_eq!(restored["epics"][0]["epic"], Value::Null);
}

// Drafts cannot wait for each other in a circle.
// GIVEN "B" waits for "A" and "C" waits for "B"
// WHEN I make "A" wait for "C"
// THEN the reply is 422 and says that "C" already waits for "A"
#[laravel::test]
async fn a_cycle_of_blockers_is_refused(app: Application) {
    let plan = a_plan(&app).await;
    let epic = add(&app, &plan, "epic", "Offline", None).await;
    let a = add(&app, &plan, "issue", "A", Some(epic)).await;
    let b = add(&app, &plan, "issue", "B", Some(epic)).await;
    let c = add(&app, &plan, "issue", "C", Some(epic)).await;
    change(&app, &plan, b, json!({ "blocked_by": [a] })).await;
    change(&app, &plan, c, json!({ "blocked_by": [b] })).await;

    let refused: Value = app
        .patch(format!("{}/items/{a}", plan.url))
        .json(json!({ "blocked_by": [c] }))
        .acting_as(&plan.owner)
        .await
        .assert_unprocessable()
        .json();

    assert_eq!(refused["errors"]["blocked_by"][0], "“C” already waits for “A”");
}

// Deleting a draft epic takes its issues, and restore brings back the same ones in order.
// GIVEN an epic with issues "First", "Gone" (deleted earlier) and "Last" that waits for "First"
// WHEN I delete the epic and restore it
// THEN "First" and "Last" are back in order with the blocker
// AND "Gone" stays deleted
#[laravel::test]
async fn a_restored_epic_brings_back_its_issues(app: Application) {
    let plan = a_plan(&app).await;
    let epic = add(&app, &plan, "epic", "Offline", None).await;
    let last = add(&app, &plan, "issue", "Last", Some(epic)).await;
    let gone = add(&app, &plan, "issue", "Gone", Some(epic)).await;
    let first = add(&app, &plan, "issue", "First", Some(epic)).await;
    change(&app, &plan, first, json!({ "position": 0 })).await;
    change(&app, &plan, last, json!({ "blocked_by": [first] })).await;
    let remove = |id: Uuid| app.delete(format!("{}/items/{id}", plan.url)).acting_as(&plan.owner);
    remove(gone).await.assert_ok();

    let removed: Value = remove(epic).await.assert_ok().json();
    assert_eq!(removed["epics"], json!([]));
    assert_eq!(removed["issues"], json!([]));
    let restored = send(&app, &plan, &format!("/items/{epic}/restore"), json!({})).await;

    let titles: Vec<&str> = restored["issues"]
        .as_array()
        .expect("issues")
        .iter()
        .filter_map(|issue| issue["title"].as_str())
        .collect();
    assert_eq!(titles, ["First", "Last"]);
    assert_eq!(restored["issues"][1]["blocked_by"], json!([first]));
}
