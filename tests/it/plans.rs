use crate::common::roster;

use crate::common::http;

use app::actions::trash::purge_trash;
use app::models::{File, SessionEntry, SessionEntryKind, User};
use http::{a_project, an_issue, an_uploaded_file, fake_default_disk, file_with_id, issue_url, issues_url};
use laravel::db;
use laravel::model::create;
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

// The project of a plan is chosen from the projects the caller reaches.
// GIVEN a plan of project PAY and a key limited to PAY
// WHEN the key asks to move the plan to project WEB, and then the owner asks
// THEN the key gets 422 and the plan stays in PAY
// AND the owner moves it
#[laravel::test]
async fn a_plan_moves_only_to_a_project_the_caller_reaches(app: Application) {
    let plan = a_plan(&app).await;
    let web = a_project(&app, "acme", &plan.owner, "WEB").await;
    let key: Value = app
        .post("/api/workspaces/acme/connections")
        .json(json!({ "name": "CI", "scope": "write", "project_ids": [plan.project["project_id"]] }))
        .acting_as(&plan.owner)
        .await
        .assert_created()
        .json();
    let body = json!({ "project_id": web["project_id"] });

    app.patch(&plan.url)
        .header("Authorization", format!("Bearer {}", text(&key, "token")))
        .json(body.clone())
        .await
        .assert_unprocessable();

    let moved: Value = app
        .patch(&plan.url)
        .json(body)
        .acting_as(&plan.owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(moved["project"]["project_id"], web["project_id"]);
}

async fn undo(app: &Application, plan: &Plan, batch: &Value) -> Value {
    send(app, plan, "/create/undo", json!({ "batch": batch })).await
}

// Create makes each thing once, and Undo takes back exactly that.
// GIVEN a draft epic with issue "Map" blocked by issue "Export"
// WHEN I press Create twice, then Undo, then Create
// THEN there is one epic and two issues, with the blocker and the criterion
// AND after Undo there are none
// AND a draft "Sign in" added after that can block the created "Export", with the relation at the next Create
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

    let first = send(&app, &plan, "/create", body.clone()).await;
    let made = send(&app, &plan, "/create", body.clone()).await;

    assert_eq!(made["batch"], Value::Null);
    assert_eq!(made["is_created"], true);
    assert_real(&app, &plan, 1, 2).await;
    assert_blocked_with_criterion(&app, &plan, &made["issues"][1]["issue"]).await;

    let undone = undo(&app, &plan, &first["batch"]).await;

    assert_eq!(undone["is_created"], false);
    assert_eq!(undone["epics"][0]["epic"], Value::Null);
    assert_real(&app, &plan, 0, 0).await;

    send(&app, &plan, "/create", body.clone()).await;

    assert_real(&app, &plan, 1, 2).await;

    let sign_in = add(&app, &plan, "issue", "Sign in", Some(epic)).await;
    change(&app, &plan, export, json!({ "blocked_by": [sign_in] })).await;
    let last = send(&app, &plan, "/create", body).await;

    // Both are created now, so only their real relation can say this.
    assert_eq!(last["issues"][0]["blocked_by"], json!([sign_in]));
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

    let made = send(
        &app,
        &plan,
        "/create",
        json!({ "project_id": plan.project["project_id"] }),
    )
    .await;
    let undone = undo(&app, &plan, &made["batch"]).await;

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

// Two people who set blockers of one issue do not overwrite each other.
// GIVEN the issue "C", which one person makes wait for "A"
// WHEN another person, who has not seen that, makes it wait for "B"
// THEN it waits for both
// AND removing "A" leaves "B"
#[laravel::test]
async fn blockers_that_two_people_add_both_stay(app: Application) {
    let plan = a_plan(&app).await;
    let epic = add(&app, &plan, "epic", "Offline", None).await;
    let a = add(&app, &plan, "issue", "A", Some(epic)).await;
    let b = add(&app, &plan, "issue", "B", Some(epic)).await;
    let c = add(&app, &plan, "issue", "C", Some(epic)).await;

    change(&app, &plan, c, json!({ "blockers": { "add": [a], "remove": [] } })).await;
    let both = change(&app, &plan, c, json!({ "blockers": { "add": [b], "remove": [] } })).await;
    let left = change(&app, &plan, c, json!({ "blockers": { "add": [], "remove": [a] } })).await;

    assert_eq!(both["issues"][2]["blocked_by"], json!([a, b]));
    assert_eq!(left["issues"][2]["blocked_by"], json!([b]));
}

// GIVEN an epic that one person added, and an issue that another person put in it and then described
// WHEN Undo takes the epic away, and the issue as it was before the description
// THEN both stay
// AND the issue goes when Undo knows its text, and the epic goes after it
#[laravel::test]
async fn undo_keeps_what_someone_added_to_an_item(app: Application) {
    let plan = a_plan(&app).await;
    let epic = add(&app, &plan, "epic", "Offline", None).await;
    let issue = add(&app, &plan, "issue", "Map", Some(epic)).await;
    change(&app, &plan, issue, json!({ "description": "Theirs" })).await;
    let undo = async |id: Uuid, title: &str, description: &str| -> [usize; 2] {
        let known = json!({ "title": title, "description": description, "criteria": [] });
        let left: Value = app
            .delete(format!("{}/items/{id}", plan.url))
            .json(json!({ "known": known }))
            .acting_as(&plan.owner)
            .await
            .assert_ok()
            .json();
        ["epics", "issues"].map(|list| left[list].as_array().map_or(0, Vec::len))
    };

    assert_eq!(undo(epic, "Offline", "").await, [1, 1]);
    assert_eq!(undo(issue, "Map", "").await, [1, 1]);
    assert_eq!(undo(issue, "Map", "Theirs").await, [1, 0]);
    assert_eq!(undo(epic, "Offline", "").await, [0, 0]);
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

/// A plan with the draft epic "Offline", created with its one issue "Map" and that issue's criterion.
async fn a_created_plan(app: &Application) -> (Plan, Uuid, Value) {
    let plan = a_plan(app).await;
    let epic = add(app, &plan, "epic", "Offline", None).await;
    let map = add(app, &plan, "issue", "Map", Some(epic)).await;
    change(app, &plan, map, json!({ "criteria": ["Shows a map"] })).await;
    let made = send(
        app,
        &plan,
        "/create",
        json!({ "project_id": plan.project["project_id"] }),
    )
    .await;

    (plan, map, made)
}

// Undo never takes away what somebody worked on since Create.
// GIVEN a created issue "Map" that I renamed to "Route map", and a later created "Export" whose criteria I reordered
// WHEN I press Undo for each Create, and the first again
// THEN each reply names what it kept
// AND all stay
#[laravel::test]
async fn undo_keeps_what_somebody_changed(app: Application) {
    let (plan, _, made) = a_created_plan(&app).await;
    let issue = &made["issues"][0]["issue"];
    let epic = made["epics"][0]["plan_item_id"].as_str().and_then(|id| id.parse().ok());
    let export = add(&app, &plan, "issue", "Export", epic).await;
    change(
        &app,
        &plan,
        export,
        json!({ "criteria": ["Writes a file", "Names it"] }),
    )
    .await;
    let body = json!({ "project_id": plan.project["project_id"] });
    let second = send(&app, &plan, "/create", body).await;
    let reordered = &second["issues"][1]["issue"];
    let criteria_url = format!(
        "{}/{}/criteria",
        issues_url("acme", &plan.project),
        text(reordered, "issue_id")
    );
    let criteria = read(&app, &plan, criteria_url.clone()).await;
    app.patch(format!(
        "{criteria_url}/{}",
        text(&criteria["criteria"][1], "criterion_id")
    ))
    .json(json!({ "position": 0 }))
    .acting_as(&plan.owner)
    .await
    .assert_ok();
    app.patch(issue_url("acme", &plan.project, issue))
        .json(json!({ "title": "Route map" }))
        .acting_as(&plan.owner)
        .await
        .assert_ok();

    let undone_second = undo(&app, &plan, &second["batch"]).await;
    let undone = undo(&app, &plan, &made["batch"]).await;
    undo(&app, &plan, &made["batch"]).await;

    assert_eq!(undone_second["kept"], json!([reordered["key"]]));
    assert_eq!(undone["kept"], json!([issue["key"], "the epic “Offline”"]));
    assert_eq!(undone["issues"][0]["title"], "Route map");
    assert_real(&app, &plan, 1, 2).await;
}

// A created row is edited in the tracker only, and a stale criterion edit changes nothing.
// GIVEN a created issue "Map" and a draft issue "Export" with the criterion "Writes a file"
// WHEN I rename the created row, and edit a criterion of "Export" that it no longer has
// THEN both replies are 422
// AND the criterion is unchanged
#[laravel::test]
async fn refused_edits_of_a_row_change_nothing(app: Application) {
    let (plan, map, made) = a_created_plan(&app).await;
    let export = add(
        &app,
        &plan,
        "issue",
        "Export",
        made["epics"][0]["plan_item_id"].as_str().and_then(|id| id.parse().ok()),
    )
    .await;
    change(&app, &plan, export, json!({ "criteria": ["Writes a file"] })).await;
    let refuse = async |item: Uuid, body: Value| {
        app.patch(format!("{}/items/{item}", plan.url))
            .json(body)
            .acting_as(&plan.owner)
            .await
            .assert_unprocessable();
    };

    refuse(map, json!({ "title": "Mine" })).await;
    refuse(
        export,
        json!({ "criterion": { "was": "Writes two files", "text": "Mine" } }),
    )
    .await;

    let seen = read(&app, &plan, plan.url.clone()).await;
    assert_eq!(seen["issues"][1]["criteria"], json!(["Writes a file"]));
}

// Create carries what was learned, and Undo forgets the memory it saved.
// GIVEN a decision, and an open question of the draft issue "Export"
// WHEN I press Create with the decision ticked, then Undo
// THEN the epic holds the decision, the issue asks the question, and a memory is saved
// AND after Undo there is no memory
#[laravel::test]
async fn create_carries_the_facts_of_the_plan(app: Application) {
    let plan = a_plan(&app).await;
    let epic = add(&app, &plan, "epic", "Offline", None).await;
    let export = add(&app, &plan, "issue", "Export", Some(epic)).await;
    let decision = uuid();
    send(
        &app,
        &plan,
        "/facts",
        json!({ "plan_item_id": decision, "kind": "decision", "text": "Keep a whole shift" }),
    )
    .await;
    send(
        &app,
        &plan,
        "/facts",
        json!({ "plan_item_id": uuid(), "kind": "question", "text": "How long?", "issue_item_ids": [export] }),
    )
    .await;
    let body = json!({ "project_id": plan.project["project_id"], "memory_fact_ids": [decision] });

    let made = send(&app, &plan, "/create", body).await;

    let epic_text = db::query!("SELECT description FROM epics")
        .scalar::<String>()
        .await
        .expect("a query")
        .expect("an epic");
    let issue_text = db::query!("SELECT description FROM issues")
        .scalar::<String>()
        .await
        .expect("a query")
        .expect("an issue");
    assert!(epic_text.contains("- Decision: Keep a whole shift"));
    assert!(issue_text.contains("Ask before you build this: How long?"));
    app.assert_database_count("agent_memories", 1).await;

    undo(&app, &plan, &made["batch"]).await;

    app.assert_database_count("agent_memories", 0).await;
}

// A limited key reads facts, not the chat, and no source leads to a script.
// GIVEN a fact whose source is a message of the plan's chat
// WHEN the owner and a key limited to the plan's project read the facts
// THEN only the owner sees the words of the message
// AND a "javascript:" source is refused
#[laravel::test]
async fn a_fact_source_shows_a_limited_key_no_chat(app: Application) {
    let plan = a_plan(&app).await;
    let session_id = uuid();
    let owner_id = plan.owner.id;
    let plan_id: Uuid = plan
        .url
        .rsplit('/')
        .next()
        .and_then(|id| id.parse().ok())
        .expect("a plan id");
    db::query!(
        "INSERT INTO agent_sessions (id, workspace_id, agent_id, plan_id, started_by_id, title, status, last_activity_at, started_at) \
         SELECT {session_id}, workspace_id, {owner_id}, id, {owner_id}, 'Chat', 'running', now(), now() FROM plans WHERE id = {plan_id}"
    )
    .statement()
    .await
    .expect("a session");
    let workspace_id = db::query!("SELECT workspace_id FROM plans WHERE id = {plan_id}")
        .scalar::<Uuid>()
        .await
        .expect("a query")
        .expect("a plan");
    let prompt = create!(SessionEntry {
        workspace_id,
        session_id,
        kind: SessionEntryKind::Prompt,
        author_id: owner_id,
        body: json!({ "text": "The salary list" }),
        sent_at: laravel::now(),
    })
    .await
    .expect("a prompt");
    let key: Value = app
        .post("/api/workspaces/acme/connections")
        .json(json!({ "name": "CI", "scope": "write", "project_ids": [plan.project["project_id"]] }))
        .acting_as(&plan.owner)
        .await
        .assert_created()
        .json();
    let fact =
        json!({ "plan_item_id": uuid(), "kind": "decision", "text": "Keep it", "source": { "entry_id": prompt.id } });
    let seen = send(&app, &plan, "/facts", fact).await;

    let limited: Value = app
        .get(format!("{}/facts", plan.url))
        .header("Authorization", format!("Bearer {}", text(&key, "token")))
        .await
        .assert_ok()
        .json();
    app.post(format!("{}/facts", plan.url))
        .json(
            json!({ "plan_item_id": uuid(), "kind": "risk", "text": "x", "source": { "url": "javascript:alert(1)" } }),
        )
        .acting_as(&plan.owner)
        .await
        .assert_unprocessable();

    assert!(
        seen[0]["source"]["label"]
            .as_str()
            .is_some_and(|label| label.ends_with("The salary list"))
    );
    assert_eq!(limited[0]["source"]["label"], "Chat message");
}

// Deleting a project keeps a file that a plan's notes still show.
// GIVEN a file of an issue of project "API" that the scratchpad of a plan names too
// WHEN the project "API" is deleted
// THEN the file stays
#[laravel::test]
async fn a_deleted_project_leaves_the_files_of_a_plan(app: Application) {
    let _disk = fake_default_disk();
    let plan = a_plan(&app).await;
    let other = a_project(&app, "acme", &plan.owner, "API").await;
    let file = an_uploaded_file(&app, &plan.owner, "a.png", "image/png", 10).await;
    let markdown = format!("![a](file:{})", text(&file, "file_id"));
    let issue = an_issue(&app, "acme", &other, &plan.owner, "Upload").await;
    app.patch(issue_url("acme", &other, &issue))
        .json(json!({ "description": markdown }))
        .acting_as(&plan.owner)
        .await
        .assert_ok();
    app.put(format!("{}/scratchpad", plan.url))
        .json(json!({ "text": markdown, "base": "" }))
        .acting_as(&plan.owner)
        .await
        .assert_no_content();

    app.delete(format!("/api/workspaces/acme/projects/{}", text(&other, "project_id")))
        .acting_as(&plan.owner)
        .await
        .assert_no_content();

    let kept: File = file_with_id(&file).await;
    assert!(kept.deleted_at.is_none());
}

// Purging an epic keeps the drafts that the plan still holds for it.
// GIVEN a draft issue "Export" under a picked epic that was deleted 31 days ago
// WHEN the trash is purged
// THEN the plan still has "Export", under a draft epic with the same title
#[laravel::test]
async fn a_purged_epic_leaves_the_drafts_of_a_plan(app: Application) {
    let plan = a_plan(&app).await;
    let (offline, real) = picked(&app, &plan).await;
    add(&app, &plan, "issue", "Export", Some(offline)).await;
    app.delete(format!(
        "/api/workspaces/acme/projects/{}/epics/{}",
        text(&plan.project, "project_id"),
        text(&real, "epic_id")
    ))
    .acting_as(&plan.owner)
    .await
    .assert_no_content();
    db::query!("UPDATE epics SET deleted_at = now() - interval '31 days'")
        .statement()
        .await
        .expect("an old deletion");

    purge_trash().await.expect("a purge");

    let seen = read(&app, &plan, plan.url.clone()).await;
    assert_eq!(seen["issues"][0]["title"], "Export");
    assert_eq!(seen["epics"][0]["title"], "Planned work");
    assert_eq!(seen["epics"][0]["epic"], Value::Null);
}
