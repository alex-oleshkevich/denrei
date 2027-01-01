use crate::common::roster;

use crate::common::http;

use app::models::{Issue, IssueType, Status, User, UserKind};
use http::{a_project, a_workspace_with_member, an_api_key, an_issue, issue_url, issues_url};
use laravel::db;
use laravel::model::create;
use laravel::str::{Uuid, uuid};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join, join_disabled, last_sync_id};
use serde_json::{Value, json};

const TITLE_LIMIT: usize = 255;
const DESCRIPTION_LIMIT: usize = 100_000;
const PROJECT_ISSUE_LIMIT: usize = 1000;

fn epics_url(slug: &str, project: &Value) -> String {
    format!(
        "/api/workspaces/{slug}/projects/{}/epics",
        project["project_id"].as_str().expect("a project id")
    )
}

fn epic_url(slug: &str, project: &Value, epic: &Value) -> String {
    format!(
        "{}/{}",
        epics_url(slug, project),
        epic["epic_id"].as_str().expect("an epic id")
    )
}

async fn an_epic(app: &Application, user: &User, project: &Value, body: Value) -> Value {
    app.post(epics_url("acme", project))
        .json(body)
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn the_epics(app: &Application, user: &User, project: &Value) -> Value {
    app.get(epics_url("acme", project))
        .acting_as(user)
        .await
        .assert_ok()
        .json()
}

// GIVEN an epic with more issues than the project list allows and one blocked issue older than the cap
// WHEN a member filters by epic and focuses the older issue
// THEN the reply includes it within the cap and keeps newest-first order
// AND a focus outside the current filters is omitted and an epic from another project returns 404
#[laravel::test]
async fn an_epic_issue_list_keeps_a_matching_focus_in_scope(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let other = a_project(&app, "acme", &member, "API").await;
    let epic = an_epic(&app, &member, &project, json!({"title":"Launch","hue":"blue"})).await;
    let foreign = an_epic(&app, &member, &other, json!({"title":"Elsewhere","hue":"blue"})).await;
    let epic_id = epic["epic_id"].as_str().expect("epic id");
    let foreign_id = foreign["epic_id"].as_str().expect("foreign epic id");
    let url = issues_url("acme", &project);
    let focus = app
        .post(&url)
        .json(json!({"title":"First issue","type":"task","epic_id":epic_id}))
        .acting_as(&member)
        .await
        .assert_created()
        .json();
    let focus_id: Uuid = focus["issue_id"].as_str().expect("issue id").parse().expect("UUID");
    let blocker = an_issue(&app, "acme", &project, &member, "Blocker").await;
    let blocker_id = blocker["issue_id"].as_str().expect("blocker id");
    app.put(format!("{url}/{focus_id}/relations/blocked_by/{blocker_id}"))
        .json(json!({}))
        .acting_as(&member)
        .await
        .assert_ok();

    let last_number = PROJECT_ISSUE_LIMIT as i32 + 3;
    db::query!(
        "INSERT INTO issues (id, workspace_id, project_id, number, type, title, status_id, reporter_id, epic_id, created_at, updated_at)
         SELECT gen_random_uuid(), workspace_id, project_id, issue_number, type, title, status_id, reporter_id,
                CASE WHEN issue_number < {last_number} THEN epic_id END, now(), now()
         FROM issues CROSS JOIN generate_series(3, {last_number}) AS newer(issue_number)
         WHERE id = {focus_id}"
    )
    .statement()
    .await
    .expect("issues over the project cap");

    let view = app
        .get(format!("{url}?epic_id={epic_id}&focus_issue_id={focus_id}"))
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_count(PROJECT_ISSUE_LIMIT)
        .json();
    let rows = view.as_array().expect("issues");
    assert!(rows.iter().all(|issue| issue["epic_id"] == epic_id));
    assert!(
        rows.windows(2)
            .all(|pair| pair[0]["number"].as_i64() > pair[1]["number"].as_i64())
    );
    assert_eq!(rows.last().expect("focused issue")["issue_id"], focus["issue_id"]);

    let unblocked_id = rows[0]["issue_id"].as_str().expect("unblocked issue id");
    app.get(format!(
        "{url}?epic_id={epic_id}&blocked=true&focus_issue_id={unblocked_id}"
    ))
    .acting_as(&member)
    .await
    .assert_ok()
    .assert_json_count(1)
    .assert_json_path("0.issue_id", focus["issue_id"].clone());
    app.get(format!("{url}?epic_id={foreign_id}"))
        .acting_as(&member)
        .await
        .assert_not_found();
}

// AC-1
// GIVEN project MOB with no epics and a member Jonas
// WHEN a member posts "Offline sync" with lead Jonas, start Nov 3, target Dec 5 and hue teal
// THEN the reply is 201 with the epic as Planned, dates as YYYY-MM-DD and an empty bar
// AND the row is stored, the list and detail return it and the workspace sync id moves by one
#[laravel::test]
async fn a_member_creates_an_epic(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let before = last_sync_id(&workspace).await;

    let epic = an_epic(
        &app,
        &member,
        &project,
        json!({
            "title": "Offline sync",
            "lead_id": member.id,
            "start_date": "2026-11-03",
            "target_date": "2026-12-05",
            "hue": "teal"
        }),
    )
    .await;

    assert_eq!(epic["title"], "Offline sync");
    assert_eq!(epic["project_id"], project["project_id"]);
    assert_eq!(epic["lead_id"], member.id.to_string());
    assert_eq!(epic["start_date"], "2026-11-03");
    assert_eq!(epic["target_date"], "2026-12-05");
    assert_eq!(epic["hue"], "teal");
    assert_eq!(epic["state"], "planned");
    assert_eq!(epic["counted_issues"], 0);
    assert_eq!(epic["completed_issues"], 0);
    app.assert_database_count("epics", 1).await;
    assert_eq!(the_epics(&app, &member, &project).await, json!([epic]));
    let detail = app
        .get(epic_url("acme", &project, &epic))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail, epic);
    assert_eq!(last_sync_id(&workspace).await, before + 1);
}

// AC-2
// GIVEN a project, an agent, a removed member and a user of another workspace
// WHEN an epic is posted with a 256-char title, an empty title, a 100 001-char description, a target before
// the start, each of those three as lead, or the hue "black"
// THEN each reply is 422 naming the field (hue for the hue) and no row and no change is recorded
// AND a 255-char title and a 100 000-char description are accepted
#[laravel::test]
async fn bad_epic_input_stores_nothing(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let agent = create!(User {
        name: "Bot",
        email: "bot@example.com",
        kind: UserKind::Agent
    })
    .await
    .expect("an agent");
    join(&workspace, &agent, "member").await;
    let removed = a_user("removed@example.com").await;
    join_disabled(&workspace, &removed).await;
    let stranger = a_user("stranger@example.com").await;
    let cases = [
        (json!({ "title": "x".repeat(TITLE_LIMIT + 1) }), "title"),
        (json!({ "title": "" }), "title"),
        (json!({ "title": "Ac\u{202E}me" }), "title"),
        (
            json!({ "description": "x".repeat(DESCRIPTION_LIMIT + 1) }),
            "description",
        ),
        (
            json!({ "start_date": "2026-12-05", "target_date": "2026-11-03" }),
            "target_date",
        ),
        (json!({ "lead_id": agent.id }), "lead_id"),
        (json!({ "lead_id": removed.id }), "lead_id"),
        (json!({ "lead_id": stranger.id }), "lead_id"),
        (json!({ "hue": "black" }), "hue"),
    ];
    let before = last_sync_id(&workspace).await;

    for (overrides, field) in cases {
        let mut body = json!({ "title": "Offline sync", "hue": "teal" });
        body.as_object_mut()
            .expect("a body")
            .extend(overrides.as_object().expect("overrides").clone());

        app.post(epics_url("acme", &project))
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    app.assert_database_empty("epics").await;
    assert_eq!(last_sync_id(&workspace).await, before);
    an_epic(
        &app,
        &member,
        &project,
        json!({
            "title": "x".repeat(TITLE_LIMIT),
            "description": "x".repeat(DESCRIPTION_LIMIT),
            "hue": "teal"
        }),
    )
    .await;
}

// AC-7
// GIVEN an epic with a lead and both dates
// WHEN each of title, description, lead, start date, target date and hue is patched alone
// THEN that field changes, the others keep their value and every patch moves the sync id by one
// AND null clears the lead and a date, and the reply is the whole epic
#[laravel::test]
async fn a_patch_changes_only_the_fields_it_names(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(
        &app,
        &member,
        &project,
        json!({
            "title": "Offline sync",
            "description": "Work offline",
            "lead_id": member.id,
            "start_date": "2026-11-03",
            "target_date": "2026-12-05",
            "hue": "teal"
        }),
    )
    .await;
    let patches = [
        json!({ "title": "Sync" }),
        json!({ "description": "Offline first" }),
        json!({ "lead_id": null }),
        json!({ "start_date": "2026-11-10" }),
        json!({ "target_date": null }),
        json!({ "hue": "pink" }),
    ];
    let mut expected = epic.clone();
    let mut sync_id = last_sync_id(&workspace).await;

    for patch in patches {
        let reply: Value = app
            .patch(epic_url("acme", &project, &epic))
            .json(patch.clone())
            .acting_as(&member)
            .await
            .assert_ok()
            .json();

        expected
            .as_object_mut()
            .expect("an epic")
            .extend(patch.as_object().expect("a patch").clone());
        for field in ["title", "description", "lead_id", "start_date", "target_date", "hue"] {
            assert_eq!(reply[field], expected[field], "{field} after {patch}");
        }
        sync_id += 1;
        assert_eq!(last_sync_id(&workspace).await, sync_id);
    }
}

// AC-14
// GIVEN an epic with 3 issues
// WHEN a member deletes it
// THEN the reply is 204, the list is empty, the 3 issues remain with epic_id null
// AND the delete is one recorded change set
#[laravel::test]
async fn deleting_an_epic_keeps_its_issues(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(
        &app,
        &member,
        &project,
        json!({ "title": "Offline sync", "hue": "teal" }),
    )
    .await;
    let (project_id, epic_id): (Uuid, Uuid) = (
        project["project_id"].as_str().expect("an id").parse().expect("a uuid"),
        epic["epic_id"].as_str().expect("an id").parse().expect("a uuid"),
    );
    let status = Status::first_where(Status::project_id.eq(project_id))
        .await
        .expect("a query")
        .expect("a status");
    for number in 1..=3 {
        create!(Issue {
            workspace_id: workspace.id,
            project_id: project_id,
            number: number,
            r#type: IssueType::Task,
            title: "Fix it",
            status_id: status.id,
            reporter_id: member.id,
            epic_id: epic_id
        })
        .await
        .expect("an issue");
    }
    let before = last_sync_id(&workspace).await;

    app.delete(epic_url("acme", &project, &epic))
        .acting_as(&member)
        .await
        .assert_no_content();

    assert_eq!(the_epics(&app, &member, &project).await, json!([]));
    app.assert_database_count("issues", 3).await;
    let kept = Issue::query()
        .filter(Issue::project_id.eq(project_id) & Issue::epic_id.eq(epic_id))
        .count()
        .await
        .expect("a count");
    assert_eq!(kept, 3);
    assert_eq!(last_sync_id(&workspace).await, before + 1);
}

// GIVEN an epic
// WHEN a member deletes it twice, lists with ?trashed=only, then posts to restore
// THEN the trash list keeps the first deletion time, detail returns 404, and restore clears the deletion
#[laravel::test]
async fn a_deleted_epic_is_trashed_and_restorable(app: Application) {
    let (_workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(
        &app,
        &member,
        &project,
        json!({ "title": "Offline sync", "hue": "teal" }),
    )
    .await;
    let trash_url = format!("{}?trashed=only", epics_url("acme", &project));

    app.delete(epic_url("acme", &project, &epic))
        .acting_as(&member)
        .await
        .assert_no_content();
    app.get(epic_url("acme", &project, &epic))
        .acting_as(&member)
        .await
        .assert_not_found();
    let first: Value = app.get(&trash_url).acting_as(&member).await.assert_ok().json();
    app.delete(epic_url("acme", &project, &epic))
        .acting_as(&member)
        .await
        .assert_no_content();
    let second: Value = app.get(&trash_url).acting_as(&member).await.assert_ok().json();

    app.assert_database_count("epics", 1).await;
    assert!(first[0]["deleted_at"].is_string());
    assert_eq!(first[0]["deleted_at"], second[0]["deleted_at"]);
    assert_eq!(the_epics(&app, &member, &project).await, json!([]));

    let restored: Value = app
        .post(format!("{}/restore", epic_url("acme", &project, &epic)))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();

    assert!(restored["deleted_at"].is_null());
    assert_eq!(the_epics(&app, &member, &project).await[0]["epic_id"], epic["epic_id"]);
    let trashed: Value = app.get(&trash_url).acting_as(&member).await.assert_ok().json();
    assert_eq!(trashed, json!([]));
}

// AC-15
// GIVEN epics in project MOB and PAY of workspace A, and a member of workspace B
// WHEN B's member lists, reads, patches or deletes A's epic, through A's or B's slug
// AND Pay's epic is used under MOB's path, through a key scoped to MOB, or with an unknown id
// THEN every reply is 404 and nothing changes
#[laravel::test]
async fn an_epic_is_reachable_only_through_its_own_project_and_workspace(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let mobile = a_project(&app, "acme", &member, "MOB").await;
    let payments = a_project(&app, "acme", &member, "PAY").await;
    let epic = an_epic(
        &app,
        &member,
        &payments,
        json!({ "title": "Payments v2", "hue": "teal" }),
    )
    .await;
    let outsider_owner = a_user("owner-b@example.com").await;
    let other = a_workspace(&outsider_owner, "beta").await;
    let key = app
        .post("/api/workspaces/acme/connections")
        .acting_as(&member)
        .json(json!({"name":"Mobile reader","scope":"read","project_ids":[mobile["project_id"]]}))
        .await
        .assert_created()
        .json();
    let token = key["token"].as_str().expect("a scoped token");
    let before = (last_sync_id(&workspace).await, last_sync_id(&other).await);
    let unknown = json!({ "epic_id": uuid() });

    for slug in ["acme", "beta"] {
        app.get(epics_url(slug, &payments))
            .acting_as(&outsider_owner)
            .await
            .assert_not_found();
        app.get(epic_url(slug, &payments, &epic))
            .acting_as(&outsider_owner)
            .await
            .assert_not_found();
        app.patch(epic_url(slug, &payments, &epic))
            .json(json!({ "title": "Hijacked" }))
            .acting_as(&outsider_owner)
            .await
            .assert_not_found();
        app.delete(epic_url(slug, &payments, &epic))
            .acting_as(&outsider_owner)
            .await
            .assert_not_found();
    }
    for target in [&epic, &unknown] {
        app.get(epic_url("acme", &mobile, target))
            .acting_as(&member)
            .await
            .assert_not_found();
        app.patch(epic_url("acme", &mobile, target))
            .json(json!({ "title": "Hijacked" }))
            .acting_as(&member)
            .await
            .assert_not_found();
        app.delete(epic_url("acme", &mobile, target))
            .acting_as(&member)
            .await
            .assert_not_found();
    }
    app.get(epic_url("acme", &payments, &epic))
        .token(token)
        .await
        .assert_not_found();

    assert_eq!(the_epics(&app, &member, &payments).await, json!([epic]));
    assert_eq!((last_sync_id(&workspace).await, last_sync_id(&other).await), before);
}

// AC-15
// GIVEN a read-only API key
// WHEN it lists, then creates, patches and deletes
// THEN the list is 200 and each write is 403 with nothing changed
#[laravel::test]
async fn a_read_only_token_cannot_write_epics(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(
        &app,
        &member,
        &project,
        json!({ "title": "Offline sync", "hue": "teal" }),
    )
    .await;
    let token = an_api_key(&app, &member, "read").await;

    app.get(epics_url("acme", &project)).token(&token).await.assert_ok();
    app.post(epics_url("acme", &project))
        .token(&token)
        .json(json!({ "title": "Late", "hue": "teal" }))
        .await
        .assert_forbidden();
    app.patch(epic_url("acme", &project, &epic))
        .token(&token)
        .json(json!({ "title": "Late" }))
        .await
        .assert_forbidden();
    app.delete(epic_url("acme", &project, &epic))
        .token(&token)
        .await
        .assert_forbidden();

    assert_eq!(the_epics(&app, &member, &project).await, json!([epic]));
}

async fn the_issues(app: &Application, user: &User, project: &Value) -> Vec<Value> {
    app.get(issues_url("acme", project))
        .acting_as(user)
        .await
        .assert_ok()
        .json()
        .as_array()
        .expect("issues")
        .clone()
}

async fn the_epic_activity(app: &Application, user: &User, project: &Value, issue: &Value) -> Vec<Value> {
    app.get(format!("{}/activity", issue_url("acme", project, issue)))
        .acting_as(user)
        .await
        .assert_ok()
        .json()
        .as_array()
        .expect("a feed")
        .iter()
        .filter(|row| row["data"]["field"] == "epic_id")
        .cloned()
        .collect()
}

// AC-9
// GIVEN issue MOB-1 with no epic and the epic "Offline sync"
// WHEN a member patches epic_id to the epic, then to null
// THEN each reply carries epic_id, the issue GET agrees, each patch is one recorded change set
// AND the activity logs epic_id from null to the epic, then from the epic to null
#[laravel::test]
async fn a_member_puts_an_issue_in_an_epic_and_takes_it_out(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(
        &app,
        &member,
        &project,
        json!({ "title": "Offline sync", "hue": "teal" }),
    )
    .await;
    let issue = an_issue(&app, "acme", &project, &member, "Sync it").await;
    let url = issue_url("acme", &project, &issue);
    assert_eq!(issue["epic_id"], Value::Null);
    let before = last_sync_id(&workspace).await;

    let set = app
        .patch(&url)
        .json(json!({ "epic_id": epic["epic_id"] }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();

    assert_eq!(set["epic_id"], epic["epic_id"]);
    assert_eq!(last_sync_id(&workspace).await, before + 1);
    assert_eq!(the_issues(&app, &member, &project).await[0]["epic_id"], epic["epic_id"]);

    let cleared = app
        .patch(&url)
        .json(json!({ "epic_id": null }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();

    assert_eq!(cleared["epic_id"], Value::Null);
    assert_eq!(last_sync_id(&workspace).await, before + 2);
    let feed = the_epic_activity(&app, &member, &project, &issue).await;
    assert_eq!(feed.len(), 2);
    for (from, to) in [(Value::Null, &epic["epic_id"]), (epic["epic_id"].clone(), &Value::Null)] {
        assert!(
            feed.iter()
                .any(|row| row["data"]["from"] == from && &row["data"]["to"] == to)
        );
    }
}

// AC-11
// GIVEN issue MOB-1, an epic of project PAY, and a deleted issue of MOB
// WHEN MOB-1 is patched with PAY's epic or a random uuid
// THEN each is 422 on epic_id, "This epic does not belong to the project.", and nothing is stored
// AND patching the deleted issue with a valid epic is 404
#[laravel::test]
async fn an_issue_refuses_an_epic_outside_its_project(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let mobile = a_project(&app, "acme", &member, "MOB").await;
    let payments = a_project(&app, "acme", &member, "PAY").await;
    let foreign = an_epic(
        &app,
        &member,
        &payments,
        json!({ "title": "Payments v2", "hue": "teal" }),
    )
    .await;
    let own = an_epic(
        &app,
        &member,
        &mobile,
        json!({ "title": "Offline sync", "hue": "teal" }),
    )
    .await;
    let issue = an_issue(&app, "acme", &mobile, &member, "Sync it").await;
    let url = issue_url("acme", &mobile, &issue);
    let before = last_sync_id(&workspace).await;

    for epic_id in [json!(foreign["epic_id"]), json!(uuid())] {
        app.patch(&url)
            .json(json!({ "epic_id": epic_id }))
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid_messages(&[("epic_id", "This epic does not belong to the project.")]);
    }

    assert_eq!(the_issues(&app, &member, &mobile).await[0]["epic_id"], Value::Null);
    assert_eq!(last_sync_id(&workspace).await, before);
    app.delete(&url).acting_as(&member).await.assert_ok();
    app.patch(&url)
        .json(json!({ "epic_id": own["epic_id"] }))
        .acting_as(&member)
        .await
        .assert_not_found();
}
