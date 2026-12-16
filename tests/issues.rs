#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

mod common;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::issues::{purge_deleted_issues, take_issue_number};
use app::models::{User, UserKind};
use common::{CommittedRow, a_committed_workspace, committing};
use http::{a_project, a_workspace_with_member, an_issue, issue_url, issues_url, statuses_url};
use laravel::db::{self, Connection};
use laravel::model::create;
use laravel::str::uuid;
use laravel::stream::{StreamExt, iter};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join, join_disabled, last_sync_id};
use serde_json::Value;

const CONCURRENT_CREATES: usize = 12;

async fn a_committed_owner(connection: &Connection, url: &str) -> CommittedRow {
    let user_id = uuid();
    db::query!(
        connection,
        "INSERT INTO users (id, name, email, created_at, updated_at) VALUES ({user_id}, 'Owner', 'owner@localhost', now(), now())"
    )
    .statement()
    .await
    .expect("an inserted user");

    CommittedRow::new(user_id, "users", url)
}

// GIVEN several new projects in "acme"
// WHEN a member lists the statuses of each
// THEN they come back in workflow order every time
#[laravel::test]
async fn a_projects_statuses_come_back_in_workflow_order(app: Application) {
    let (_, member) = a_workspace_with_member().await;

    for key in ["ONE", "TWO", "THR", "FOU", "FIV", "SIX"] {
        let project = a_project(&app, "acme", &member, key).await;
        let statuses = app
            .get(statuses_url("acme", &project))
            .acting_as(&member)
            .await
            .assert_ok()
            .json();
        let names: Vec<&str> = statuses
            .as_array()
            .expect("statuses")
            .iter()
            .map(|status| status["name"].as_str().expect("name"))
            .collect();

        assert_eq!(
            names,
            [
                "Backlog",
                "Todo",
                "In Progress",
                "Testing",
                "In Review",
                "Done",
                "Canceled",
                "Duplicate"
            ]
        );
    }
}

// GIVEN project PAY in "acme"
// WHEN a member creates two issues with only a title and a type
// THEN they are numbered 1 and 2 in a row, in the first backlog status, with priority 0 and the member as reporter
#[laravel::test]
async fn issues_are_numbered_per_project_with_defaults(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let other = a_project(&app, "acme", &member, "API").await;
    let statuses = app
        .get(statuses_url("acme", &project))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let backlog = statuses
        .as_array()
        .expect("statuses")
        .iter()
        .find(|status| status["category"] == "backlog")
        .expect("a backlog status")["status_id"]
        .clone();

    let first = an_issue(&app, "acme", &project, &member, " First ").await;
    let second = an_issue(&app, "acme", &project, &member, "Second").await;
    let foreign = an_issue(&app, "acme", &other, &member, "Other").await;

    assert_eq!(
        (first["number"].clone(), second["number"].clone()),
        (json!(1), json!(2))
    );
    assert_eq!(foreign["number"], 1);
    assert_eq!(first["title"], "First");
    assert_eq!(first["status_id"], backlog);
    assert_eq!(first["priority"], 0);
    assert_eq!(first["description"], "");
    assert_eq!(first["assignee_id"], Value::Null);
    assert_eq!(first["reporter_id"], json!(member.id.to_string()));

    app.get(issues_url("acme", &project))
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_count(2)
        .assert_json_path("0.number", 2);
}

// GIVEN a committed project, with a dozen transactions on separate pooled connections
// WHEN each takes an issue number, inserts its issue and commits after a short pause
// THEN no insert fails and the numbers are exactly 1 to 12
#[laravel::test]
async fn concurrent_creates_never_repeat_a_number(_app: Application) {
    let (connection, url) = committing().await;
    let owner = a_committed_owner(&connection, &url).await;
    let workspace = a_committed_workspace(&connection, &url).await;
    let (owner_id, workspace_id) = (owner.id, workspace.id);
    let (project_id, status_id) = (uuid(), uuid());
    db::query!(
        &connection,
        "INSERT INTO projects (id, workspace_id, key, name, hue, created_at, updated_at) VALUES ({project_id}, {workspace_id}, 'PAY', 'Payments', 'blue', now(), now())"
    )
    .statement()
    .await
    .expect("an inserted project");
    db::query!(
        &connection,
        "INSERT INTO statuses (id, project_id, name, category, sort_order, created_at, updated_at) VALUES ({status_id}, {project_id}, 'Backlog', 'backlog', 1, now(), now())"
    )
    .statement()
    .await
    .expect("an inserted status");

    let mut numbers: Vec<i32> = iter(0..CONCURRENT_CREATES)
        .map(|_| {
            connection.transaction(async |tx| {
                let number = take_issue_number(tx, project_id).await?;
                let issue_id = uuid();
                db::query!(
                    tx,
                    "INSERT INTO issues (id, workspace_id, project_id, number, type, title, status_id, reporter_id, created_at, updated_at) VALUES ({issue_id}, {workspace_id}, {project_id}, {number}, 'task', 'Issue', {status_id}, {owner_id}, now(), now())"
                )
                .statement()
                .await?;
                db::query!(tx, "SELECT pg_sleep(0.05)").statement().await?;

                Ok(number)
            })
        })
        .buffer_unordered(CONCURRENT_CREATES)
        .map(|result| result.expect("a committed issue"))
        .collect()
        .await;

    numbers.sort_unstable();
    assert_eq!(numbers, (1..=CONCURRENT_CREATES as i32).collect::<Vec<_>>());
}

// GIVEN project PAY in "acme" and a project in "beta"
// WHEN a member sends a bad title, type, priority, status, assignee or reporter
// THEN each reply is 422 on that field and no issue is written
#[laravel::test]
async fn bad_input_is_unprocessable_and_writes_nothing(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    a_workspace(&member, "beta").await;
    let foreign = a_project(&app, "beta", &member, "API").await;
    let foreign_statuses = app.get(statuses_url("beta", &foreign)).acting_as(&member).await.json();
    let (gone, outsider) = (a_user("gone@example.com").await, a_user("out@example.com").await);
    join_disabled(&workspace, &gone).await;

    for (body, field) in [
        (json!({ "title": "   ", "type": "task" }), "title"),
        (json!({ "title": "x".repeat(256), "type": "task" }), "title"),
        (json!({ "title": "Ac\u{202E}me", "type": "task" }), "title"),
        (json!({ "title": "Ac\nme", "type": "task" }), "title"),
        (json!({ "title": "A", "type": "story" }), "type"),
        (json!({ "title": "A" }), "type"),
        (json!({ "title": "A", "type": "bug", "priority": 5 }), "priority"),
        (json!({ "title": "A", "type": "bug", "priority": -1 }), "priority"),
        (
            json!({ "title": "A", "type": "bug", "description": "x".repeat(100_001) }),
            "description",
        ),
        (
            json!({ "title": "A", "type": "bug", "status_id": foreign_statuses[0]["status_id"] }),
            "status_id",
        ),
        (
            json!({ "title": "A", "type": "bug", "assignee_id": gone.id }),
            "assignee_id",
        ),
        (
            json!({ "title": "A", "type": "bug", "assignee_id": outsider.id }),
            "assignee_id",
        ),
        (
            json!({ "title": "A", "type": "bug", "reporter_id": gone.id }),
            "reporter_id",
        ),
    ] {
        app.post(issues_url("acme", &project))
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    app.assert_database_count("issues", 0).await;
}

// GIVEN issue PAY-1 in "acme"
// WHEN an outsider, a disabled member or an unknown slug lists, creates, reads or patches
// THEN every reply is 404 and nothing changes
#[laravel::test]
async fn strangers_and_disabled_members_get_404(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Mine").await;
    let (outsider, gone) = (a_user("out@example.com").await, a_user("gone@example.com").await);
    a_workspace(&outsider, "gamma").await;
    join_disabled(&workspace, &gone).await;
    let sync_before = last_sync_id(&workspace).await;
    let body = json!({ "title": "Hack", "type": "bug" });

    for (actor, slug) in [(&outsider, "acme"), (&gone, "acme"), (&member, "missing")] {
        app.get(issues_url(slug, &project))
            .acting_as(actor)
            .await
            .assert_not_found();
        app.get(statuses_url(slug, &project))
            .acting_as(actor)
            .await
            .assert_not_found();
        app.post(issues_url(slug, &project))
            .json(&body)
            .acting_as(actor)
            .await
            .assert_not_found();
        app.get(format!("/api/workspaces/{slug}/issues/PAY-1"))
            .acting_as(actor)
            .await
            .assert_not_found();
        app.patch(issue_url(slug, &project, &issue))
            .json(&body)
            .acting_as(actor)
            .await
            .assert_not_found();
    }

    app.assert_database_count("issues", 1).await;
    assert_eq!(last_sync_id(&workspace).await, sync_before);
}

// GIVEN issue API-1 in workspace "beta" and a member of both workspaces
// WHEN they reach for it through "acme", by project, key or id
// THEN every reply is 404 and the issue is unchanged
#[laravel::test]
async fn an_issue_of_another_workspace_is_invisible(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    a_workspace(&member, "beta").await;
    let foreign_project = a_project(&app, "beta", &member, "API").await;
    let foreign = an_issue(&app, "beta", &foreign_project, &member, "Theirs").await;
    let body = json!({ "title": "Taken", "type": "bug" });

    app.get(issues_url("acme", &foreign_project))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.post(issues_url("acme", &foreign_project))
        .json(&body)
        .acting_as(&member)
        .await
        .assert_not_found();
    app.get("/api/workspaces/acme/issues/API-1")
        .acting_as(&member)
        .await
        .assert_not_found();
    for url in [
        issue_url("acme", &foreign_project, &foreign),
        issue_url("acme", &project, &foreign),
    ] {
        app.patch(url).json(&body).acting_as(&member).await.assert_not_found();
    }

    app.assert_database_has("issues", json!({ "title": "Theirs" })).await;
}

// GIVEN issue PAY-1
// WHEN the project's key changes to BIL
// THEN GET BIL-1 and bil-1 find it, and PAY-1 is 404
#[laravel::test]
async fn an_issue_is_found_by_the_projects_current_key(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Mine").await;
    app.get("/api/workspaces/acme/issues/pay-1")
        .acting_as(&member)
        .await
        .assert_ok();

    app.patch(format!(
        "/api/workspaces/acme/projects/{}",
        project["project_id"].as_str().expect("a project id")
    ))
    .json(json!({ "key": "BIL" }))
    .acting_as(&member)
    .await
    .assert_ok();

    for key in ["BIL-1", "bil-1"] {
        app.get(format!("/api/workspaces/acme/issues/{key}"))
            .acting_as(&member)
            .await
            .assert_ok()
            .assert_json_path("issue_id", &issue["issue_id"]);
    }
    for key in ["PAY-1", "BIL-9", "BIL", "BIL-x"] {
        app.get(format!("/api/workspaces/acme/issues/{key}"))
            .acting_as(&member)
            .await
            .assert_not_found();
    }
}

// GIVEN issue PAY-1 and a second member
// WHEN a member patches title, description, type, status, priority, assignee and reporter, each in its own PATCH, then clears the assignee
// THEN each reply is 200 with the change, the sync id grew by one each time, and bad values are 422 leaving the issue unchanged
#[laravel::test]
async fn a_member_edits_every_property(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let colleague = a_user("colleague@example.com").await;
    join(&workspace, &colleague, "member").await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Mine").await;
    let statuses = app.get(statuses_url("acme", &project)).acting_as(&member).await.json();
    let done = statuses
        .as_array()
        .expect("statuses")
        .iter()
        .find(|status| status["category"] == "completed")
        .expect("a completed status")["status_id"]
        .clone();
    let url = issue_url("acme", &project, &issue);
    let mut sync_id = last_sync_id(&workspace).await;

    for (body, path, expected) in [
        (json!({ "title": " Renamed " }), "title", json!("Renamed")),
        (json!({ "description": "Body" }), "description", json!("Body")),
        (json!({ "type": "bug" }), "type", json!("bug")),
        (json!({ "status_id": done }), "status_id", done.clone()),
        (json!({ "priority": 3 }), "priority", json!(3)),
        (
            json!({ "assignee_id": colleague.id }),
            "assignee_id",
            json!(colleague.id.to_string()),
        ),
        (
            json!({ "reporter_id": colleague.id }),
            "reporter_id",
            json!(colleague.id.to_string()),
        ),
        (json!({ "assignee_id": null }), "assignee_id", Value::Null),
        (json!({ "description": null }), "description", json!("")),
    ] {
        app.patch(&url)
            .json(body)
            .acting_as(&member)
            .await
            .assert_ok()
            .assert_json_path(path, expected);

        sync_id += 1;
        assert_eq!(last_sync_id(&workspace).await, sync_id);
    }

    let other_project = a_project(&app, "acme", &member, "API").await;
    let other_statuses = app
        .get(statuses_url("acme", &other_project))
        .acting_as(&member)
        .await
        .json();
    let (outsider, gone) = (a_user("out@example.com").await, a_user("gone@example.com").await);
    join_disabled(&workspace, &gone).await;

    for (body, field) in [
        (json!({ "title": "" }), "title"),
        (json!({ "title": "Ac\u{200B}me" }), "title"),
        (json!({ "priority": 9 }), "priority"),
        (json!({ "status_id": other_statuses[0]["status_id"] }), "status_id"),
        (json!({ "reporter_id": outsider.id }), "reporter_id"),
        (json!({ "reporter_id": gone.id }), "reporter_id"),
        (json!({ "type": "epic" }), "type"),
        (json!({ "status_id": uuid_of_nothing() }), "status_id"),
        (json!({ "assignee_id": uuid_of_nothing() }), "assignee_id"),
    ] {
        app.patch(&url)
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    app.assert_database_has("issues", json!({ "title": "Renamed", "priority": 3 }))
        .await;
}

// GIVEN issue PAY-1 in project PAY
// WHEN a member deletes it and then restores it
// THEN the list hides it and the key still finds it with deleted_at while deleted, and the list shows it again after the restore
#[laravel::test]
async fn deleting_hides_an_issue_and_restoring_brings_it_back(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Mine").await;
    let url = issue_url("acme", &project, &issue);
    let sync_before = last_sync_id(&workspace).await;

    app.delete(&url).acting_as(&member).await.assert_ok();

    let listed = app.get(issues_url("acme", &project)).acting_as(&member).await.json();
    assert_eq!(listed.as_array().expect("issues").len(), 0);
    let found = app
        .get("/api/workspaces/acme/issues/PAY-1")
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert!(found["deleted_at"].is_string());
    assert_eq!(last_sync_id(&workspace).await, sync_before + 1);

    app.patch(&url)
        .json(json!({ "title": "Nope" }))
        .acting_as(&member)
        .await
        .assert_not_found();

    app.post(format!("{url}/restore")).acting_as(&member).await.assert_ok();

    let listed = app.get(issues_url("acme", &project)).acting_as(&member).await.json();
    assert_eq!(listed.as_array().expect("issues").len(), 1);
    assert!(listed[0]["deleted_at"].is_null());
    assert_eq!(last_sync_id(&workspace).await, sync_before + 2);
}

// GIVEN an issue in "acme"
// WHEN a stranger deletes or restores it
// THEN both replies are 404 and the issue stays as it was
#[laravel::test]
async fn a_stranger_cannot_delete_or_restore_an_issue(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Mine").await;
    let url = issue_url("acme", &project, &issue);
    let outsider = a_user("out@example.com").await;
    a_workspace(&outsider, "gamma").await;

    app.delete(&url).acting_as(&outsider).await.assert_not_found();
    app.delete(issue_url("gamma", &project, &issue))
        .acting_as(&outsider)
        .await
        .assert_not_found();
    app.post(format!("{url}/restore"))
        .acting_as(&outsider)
        .await
        .assert_not_found();

    let listed = app.get(issues_url("acme", &project)).acting_as(&member).await.json();
    assert_eq!(listed.as_array().expect("issues").len(), 1);
}

// GIVEN issues deleted 29 and 31 days ago, and one live issue
// WHEN the purge runs
// THEN only the issue deleted 31 days ago is gone, clients are told, and restoring it is 404
#[laravel::test]
async fn the_purge_removes_only_issues_deleted_over_thirty_days_ago(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let old = an_issue(&app, "acme", &project, &member, "Old").await;
    for title in ["Recent", "Live"] {
        an_issue(&app, "acme", &project, &member, title).await;
    }
    db::query!("UPDATE issues SET deleted_at = now() - interval '31 days' WHERE title = 'Old'")
        .statement()
        .await
        .expect("an old deletion");
    db::query!("UPDATE issues SET deleted_at = now() - interval '29 days' WHERE title = 'Recent'")
        .statement()
        .await
        .expect("a recent deletion");

    let sync_before = last_sync_id(&workspace).await;

    purge_deleted_issues().await.expect("a purge");

    assert_eq!(last_sync_id(&workspace).await, sync_before + 1);
    app.post(format!("{}/restore", issue_url("acme", &project, &old)))
        .acting_as(&member)
        .await
        .assert_not_found();

    app.assert_database_count("issues", 2).await;
    app.assert_database_missing("issues", json!({ "title": "Old" })).await;
}

async fn an_agent(workspace: &app::models::Workspace, email: &str) -> User {
    let agent = create!(User {
        name: "Builder",
        email,
        kind: UserKind::Agent
    })
    .await
    .expect("an agent");
    join(workspace, &agent, "member").await;

    agent
}

// GIVEN an issue without assignee, a colleague and an agent
// WHEN the member delegates it to the agent, then to a person, then assigns the agent, then clears the delegate
// THEN the agent is the delegate and the member the assignee; the person and the agent are 422; the delegate clears to null
#[laravel::test]
async fn delegating_requires_an_agent_and_defaults_the_assignee(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let colleague = a_user("colleague@example.com").await;
    join(&workspace, &colleague, "member").await;
    let agent = an_agent(&workspace, "agent@example.com").await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Mine").await;
    let url = issue_url("acme", &project, &issue);

    for (body, field) in [
        (json!({ "delegate_id": colleague.id }), "delegate_id"),
        (json!({ "assignee_id": agent.id }), "assignee_id"),
        (json!({ "delegate_id": uuid_of_nothing() }), "delegate_id"),
    ] {
        app.patch(&url)
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    app.patch(&url)
        .json(json!({ "delegate_id": agent.id }))
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_path("delegate_id", json!(agent.id.to_string()))
        .assert_json_path("assignee_id", json!(member.id.to_string()));

    app.patch(&url)
        .json(json!({ "assignee_id": colleague.id }))
        .acting_as(&member)
        .await
        .assert_ok();
    app.patch(&url)
        .json(json!({ "delegate_id": null }))
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_path("delegate_id", Value::Null)
        .assert_json_path("assignee_id", json!(colleague.id.to_string()));
}

// GIVEN a colleague as assignee and an agent
// WHEN a member creates an issue with both, and another with only the agent
// THEN the first keeps the colleague as assignee and the second is assigned to the creator
#[laravel::test]
async fn creating_with_a_delegate_keeps_or_defaults_the_assignee(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let colleague = a_user("colleague@example.com").await;
    join(&workspace, &colleague, "member").await;
    let agent = an_agent(&workspace, "agent@example.com").await;
    let project = a_project(&app, "acme", &member, "PAY").await;

    app.post(issues_url("acme", &project))
        .json(json!({ "title": "A", "type": "task", "assignee_id": colleague.id, "delegate_id": agent.id }))
        .acting_as(&member)
        .await
        .assert_created()
        .assert_json_path("assignee_id", json!(colleague.id.to_string()))
        .assert_json_path("delegate_id", json!(agent.id.to_string()));
    app.post(issues_url("acme", &project))
        .json(json!({ "title": "B", "type": "task", "delegate_id": agent.id }))
        .acting_as(&member)
        .await
        .assert_created()
        .assert_json_path("assignee_id", json!(member.id.to_string()));
    app.post(issues_url("acme", &project))
        .json(json!({ "title": "C", "type": "task", "delegate_id": colleague.id }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["delegate_id"]);
}

// GIVEN an issue and an agent in "acme", and an agent of another workspace
// WHEN the member delegates to the foreign agent, and a disabled agent
// THEN both are 422 and the delegate stays empty; the activity feed logs the delegation with from and to
#[laravel::test]
async fn delegates_are_workspace_scoped_and_logged(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let agent = an_agent(&workspace, "agent@example.com").await;
    let foreign = create!(User {
        name: "Elsewhere",
        email: "else@example.com",
        kind: UserKind::Agent
    })
    .await
    .expect("an agent");
    let gone = create!(User {
        name: "Gone",
        email: "gone-agent@example.com",
        kind: UserKind::Agent
    })
    .await
    .expect("an agent");
    join_disabled(&workspace, &gone).await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Mine").await;
    let url = issue_url("acme", &project, &issue);

    for delegate in [&foreign, &gone] {
        app.patch(&url)
            .json(json!({ "delegate_id": delegate.id }))
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&["delegate_id"]);
    }
    app.patch(&url)
        .json(json!({ "delegate_id": agent.id }))
        .acting_as(&member)
        .await
        .assert_ok();

    let feed = app
        .get(format!("{url}/activity"))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let delegated = feed
        .as_array()
        .expect("a feed")
        .iter()
        .find(|row| row["data"]["field"] == "delegate_id")
        .expect("a delegate entry");
    assert_eq!(delegated["data"]["from"], Value::Null);
    assert_eq!(delegated["data"]["to"], json!(agent.id.to_string()));
}

fn uuid_of_nothing() -> String {
    "00000000-0000-4000-8000-000000000000".to_owned()
}

// GIVEN a member of "acme"
// WHEN the member searches with a NUL byte in q, or reads an issue by a key with one
// THEN the search is 422 on q and the read is 404
#[laravel::test]
async fn a_nul_byte_in_a_search_or_an_issue_key_is_refused(app: Application) {
    let (_, member) = a_workspace_with_member().await;

    app.get("/api/workspaces/acme/issues?q=a%00b")
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["q"]);
    app.get("/api/workspaces/acme/issues?q=%00")
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["q"]);
    app.get("/api/workspaces/acme/pages/search?q=a%00b")
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["q"]);
    app.get("/api/workspaces/acme/issues/A%00-1")
        .acting_as(&member)
        .await
        .assert_not_found();
}

// GIVEN a page "Launch" in "acme", and a description of 99,990 characters ending in [[Launch]]
// WHEN a member creates an issue with it, and then updates an issue to it
// THEN each reply is 422 on description, because the link makes the text longer than 100,000 characters
#[laravel::test]
async fn a_description_over_the_limit_once_linked_is_refused(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    app.post("/api/workspaces/acme/pages")
        .json(json!({ "title": "Launch" }))
        .acting_as(&member)
        .await
        .assert_created();
    let description = format!("{}[[Launch]]", "x".repeat(99_990));

    app.post(issues_url("acme", &project))
        .json(json!({ "title": "Long", "type": "task", "description": description }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["description"]);
    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "description": description }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["description"]);
}
