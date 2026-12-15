#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::connections::create_api_key;
use app::models::{User, UserKind, Workspace};
use http::{
    an_api_key, an_issue, an_uploaded_file, comments_url, fake_default_disk, issue_url, issues_url, labels_url,
};
use laravel::db;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join, join_disabled, last_sync_id};
use serde_json::Value;

const THUMBS_UP: &str = "%F0%9F%91%8D";
const DEPENDENT_TABLES: [&str; 17] = [
    "statuses",
    "issues",
    "activity",
    "comments",
    "comment_reactions",
    "issue_labels",
    "issue_relations",
    "reference_targets",
    "references",
    "links",
    "labels",
    "epics",
    "epic_comments",
    "epic_pages",
    "agent_memories",
    "pages",
    "page_favorites",
];

fn projects_url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/projects")
}

fn project_url(slug: &str, project_id: &Value) -> String {
    format!(
        "/api/workspaces/{slug}/projects/{}",
        project_id.as_str().expect("a project id")
    )
}

async fn a_project(app: &Application, slug: &str, user: &User, name: &str, key: &str) -> Value {
    app.post(projects_url(slug))
        .json(json!({ "name": name, "key": key, "hue": "blue" }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn a_workspace_with_member() -> (Workspace, User) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let member = a_user("member@example.com").await;
    join(&workspace, &member, "member").await;

    (workspace, member)
}

// GIVEN workspace "acme" with a member
// WHEN the member creates the project "Payments" with key PAY and hue teal
// THEN the reply is 201 with the ProjectView, one row exists, and the sync id grew by one
#[laravel::test]
async fn a_member_creates_a_project(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let sync_before = last_sync_id(&workspace).await;

    let reply = app
        .post(projects_url("acme"))
        .json(json!({ "name": " Payments ", "key": "PAY", "hue": "teal" }))
        .acting_as(&member)
        .await
        .assert_created()
        .assert_json(json!({ "key": "PAY", "name": "Payments", "hue": "teal" }))
        .json();

    assert!(reply["project_id"].is_string());

    app.assert_database_count("projects", 1).await;
    assert_eq!(last_sync_id(&workspace).await, sync_before + 1);
}

// GIVEN workspace "acme" with a member
// WHEN the member creates a project
// THEN the project has the six seeded statuses, each in its category
#[laravel::test]
async fn a_new_project_gets_the_seeded_statuses(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    a_project(&app, "acme", &member, "Payments", "PAY").await;

    app.assert_database_count("statuses", 8).await;
    for (name, category) in [
        ("Backlog", "backlog"),
        ("Todo", "unstarted"),
        ("In Progress", "started"),
        ("Testing", "started"),
        ("In Review", "started"),
        ("Done", "completed"),
        ("Canceled", "canceled"),
        ("Duplicate", "duplicate"),
    ] {
        app.assert_database_has("statuses", json!({ "name": name, "category": category }))
            .await;
    }

    let started =
        db::query!("SELECT string_agg(name, ',' ORDER BY sort_order) FROM statuses WHERE category = 'started'")
            .scalar::<String>()
            .await
            .expect("started statuses")
            .expect("started statuses");
    assert_eq!(started, "In Progress,Testing,In Review");
}

// GIVEN projects "Zeta", "Alpha" and "Beta" in "acme"
// WHEN a member lists the projects
// THEN they come back ordered by name
#[laravel::test]
async fn projects_are_listed_by_name(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    for (name, key) in [("Zeta", "ZET"), ("Alpha", "ALP"), ("Beta", "BET")] {
        a_project(&app, "acme", &member, name, key).await;
    }

    app.get(projects_url("acme"))
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_count(3)
        .assert_json_path("0.name", "Alpha")
        .assert_json_path("1.name", "Beta")
        .assert_json_path("2.name", "Zeta");
}

// GIVEN workspace "acme" with a member
// WHEN they create a project with a bad key, a bad hue, an empty name or a name over 64 characters
// THEN each reply is 422 on that field and no row is written
#[laravel::test]
async fn bad_input_is_unprocessable_and_writes_nothing(app: Application) {
    let (_, member) = a_workspace_with_member().await;

    for (body, field) in [
        (json!({ "name": "A", "key": "p", "hue": "blue" }), "key"),
        (json!({ "name": "A", "key": "pay", "hue": "blue" }), "key"),
        (json!({ "name": "A", "key": "1AB", "hue": "blue" }), "key"),
        (json!({ "name": "A", "key": "TOOLONG", "hue": "blue" }), "key"),
        (json!({ "name": "A", "key": "PAY", "hue": "chartreuse" }), "hue"),
        (json!({ "name": "   ", "key": "PAY", "hue": "blue" }), "name"),
        (json!({ "name": "x".repeat(65), "key": "PAY", "hue": "blue" }), "name"),
        (json!({ "name": "Ac\u{202E}me", "key": "PAY", "hue": "blue" }), "name"),
    ] {
        app.post(projects_url("acme"))
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    app.assert_database_count("projects", 0).await;
}

// GIVEN project PAY in "acme" and project API in "beta"
// WHEN a member creates another PAY in "acme", and creates API in "acme"
// THEN the first is 422 on key with "This key is already in use." and the second is 201
#[laravel::test]
async fn a_key_is_unique_within_its_workspace(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    a_workspace(&member, "beta").await;
    a_project(&app, "acme", &member, "Payments", "PAY").await;
    a_project(&app, "beta", &member, "Api", "API").await;
    let duplicate = json!({ "name": "Other", "key": "PAY", "hue": "red" });

    app.post(projects_url("acme"))
        .json(duplicate)
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid_messages(&[("key", "This key is already in use.")]);
    app.post(projects_url("acme"))
        .json(json!({ "name": "Api", "key": "API", "hue": "red" }))
        .acting_as(&member)
        .await
        .assert_created();
}

// GIVEN project PAY in "acme"
// WHEN a member renames it, recolors it and changes its key, each in its own PATCH
// THEN each reply is 200 with the new view, only that field changed, and the sync id grew by one each time
#[laravel::test]
async fn a_member_renames_recolors_and_rekeys_a_project(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "Payments", "PAY").await;
    let url = project_url("acme", &project["project_id"]);
    let mut sync_id = last_sync_id(&workspace).await;

    for (body, expected) in [
        (
            json!({ "name": "Billing" }),
            json!({ "name": "Billing", "key": "PAY", "hue": "blue" }),
        ),
        (
            json!({ "hue": "pink" }),
            json!({ "name": "Billing", "key": "PAY", "hue": "pink" }),
        ),
        (
            json!({ "key": "BIL" }),
            json!({ "name": "Billing", "key": "BIL", "hue": "pink" }),
        ),
        (json!({ "key": "BIL" }), json!({ "key": "BIL" })),
    ] {
        app.patch(&url)
            .json(body)
            .acting_as(&member)
            .await
            .assert_ok()
            .assert_json(expected);

        sync_id += 1;
        assert_eq!(last_sync_id(&workspace).await, sync_id);
    }
}

// GIVEN projects PAY and API in "acme"
// WHEN a member changes PAY to the key API, or sends a bad key, hue or name
// THEN each reply is 422 and PAY is unchanged
#[laravel::test]
async fn a_patch_cannot_take_another_projects_key(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "Payments", "PAY").await;
    a_project(&app, "acme", &member, "Api", "API").await;
    let url = project_url("acme", &project["project_id"]);

    for (body, field) in [
        (json!({ "key": "API" }), "key"),
        (json!({ "key": "api" }), "key"),
        (json!({ "hue": "chartreuse" }), "hue"),
        (json!({ "name": "" }), "name"),
    ] {
        app.patch(&url)
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    app.assert_database_has("projects", json!({ "key": "PAY", "name": "Payments" }))
        .await;
}

// GIVEN project PAY in "acme"
// WHEN a user outside "acme", a disabled member, or anyone on an unknown slug lists, creates or patches
// THEN every reply is 404 and nothing changes
#[laravel::test]
async fn non_members_and_disabled_members_get_404(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "Payments", "PAY").await;
    let (outsider, gone) = (a_user("out@example.com").await, a_user("gone@example.com").await);
    a_workspace(&outsider, "beta").await;
    join_disabled(&workspace, &gone).await;
    let sync_before = last_sync_id(&workspace).await;
    let body = json!({ "name": "Hack", "key": "HAK", "hue": "red" });

    for (actor, slug) in [(&outsider, "acme"), (&gone, "acme"), (&member, "missing")] {
        app.get(projects_url(slug)).acting_as(actor).await.assert_not_found();
        app.post(projects_url(slug))
            .json(&body)
            .acting_as(actor)
            .await
            .assert_not_found();
        app.patch(project_url(slug, &project["project_id"]))
            .json(&body)
            .acting_as(actor)
            .await
            .assert_not_found();
    }

    app.assert_database_count("projects", 1).await;
    assert_eq!(last_sync_id(&workspace).await, sync_before);
}

// GIVEN project API in workspace "beta" and project PAY in "acme"
// WHEN an "acme" member lists "acme" and patches the beta project through "acme"
// THEN only PAY is listed and the patch is 404 and leaves the beta project unchanged
#[laravel::test]
async fn a_project_of_another_workspace_is_invisible(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    a_workspace(&member, "beta").await;
    a_project(&app, "acme", &member, "Payments", "PAY").await;
    let foreign = a_project(&app, "beta", &member, "Api", "API").await;

    app.get(projects_url("acme"))
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_count(1)
        .assert_json_path("0.key", "PAY");
    app.patch(project_url("acme", &foreign["project_id"]))
        .json(json!({ "name": "Taken" }))
        .acting_as(&member)
        .await
        .assert_not_found();

    app.assert_database_has("projects", json!({ "key": "API", "name": "Api" }))
        .await;
}

async fn acme_with_roles() -> (User, User, User) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let (admin, member) = (a_user("admin@example.com").await, a_user("member@example.com").await);
    join(&workspace, &admin, "admin").await;
    join(&workspace, &member, "member").await;

    (owner, admin, member)
}

fn id_of(value: &Value, key: &str) -> String {
    value[key].as_str().expect("an id").to_owned()
}

async fn project_is_listed(app: &Application, user: &User, project: &Value) -> bool {
    let listed: Value = app.get(projects_url("acme")).acting_as(user).await.assert_ok().json();

    listed
        .as_array()
        .expect("projects")
        .iter()
        .any(|listed| listed["project_id"] == project["project_id"])
}

async fn a_busy_project(app: &Application, owner: &User) -> (Value, Value) {
    let project = a_project(app, "acme", owner, "Payments", "PAY").await;
    let project_id = id_of(&project, "project_id");
    let first = an_issue(app, "acme", &project, owner, "First").await;
    let second = app
        .post(issues_url("acme", &project))
        .json(json!({ "title": "Second", "type": "task", "description": "after PAY-1" }))
        .acting_as(owner)
        .await
        .assert_created()
        .json();

    let comments = comments_url("acme", &project, &first);
    let comment = http::a_comment(app, "acme", &project, &first, owner, json!({ "body": "Hi" })).await;
    app.put(format!(
        "{comments}/{}/reactions/{THUMBS_UP}",
        id_of(&comment, "comment_id")
    ))
    .acting_as(owner)
    .await
    .assert_ok();

    let label = app
        .post(labels_url("acme"))
        .json(json!({ "name": "Bug", "hue": "red", "project_id": project_id }))
        .acting_as(owner)
        .await
        .assert_created()
        .json();
    app.put(format!("{}/labels", issue_url("acme", &project, &first)))
        .json(json!({ "label_ids": [label["label_id"]] }))
        .acting_as(owner)
        .await
        .assert_ok();
    app.put(format!(
        "{}/relations/related/{}",
        issue_url("acme", &project, &first),
        id_of(&second, "issue_id")
    ))
    .json(json!({}))
    .acting_as(owner)
    .await
    .assert_ok();
    app.post(format!("{}/references", issue_url("acme", &project, &first)))
        .json(json!({ "url": "https://example.com/spec", "name": "Spec" }))
        .acting_as(owner)
        .await
        .assert_created();

    let epic: Value = app
        .post(format!("/api/workspaces/acme/projects/{project_id}/epics"))
        .json(json!({ "title": "Plan", "hue": "blue" }))
        .acting_as(owner)
        .await
        .assert_created()
        .json();
    let epic_url = format!(
        "/api/workspaces/acme/projects/{project_id}/epics/{}",
        id_of(&epic, "epic_id")
    );
    app.post(format!("{epic_url}/comments"))
        .json(json!({ "body": "Go" }))
        .acting_as(owner)
        .await
        .assert_created();
    app.post("/api/workspaces/acme/projects/{project_id}/memories".replace("{project_id}", &project_id))
        .json(json!({ "kind": "risk", "text": "Flaky" }))
        .acting_as(owner)
        .await
        .assert_created();

    let page: Value = app
        .post("/api/workspaces/acme/pages")
        .json(json!({ "title": "Notes", "project_id": project_id }))
        .acting_as(owner)
        .await
        .assert_created()
        .json();
    let page_url = format!("/api/workspaces/acme/pages/{}", id_of(&page, "page_id"));
    app.put(format!("{page_url}/favorite"))
        .acting_as(owner)
        .await
        .assert_no_content();
    app.put(format!("{epic_url}/pages/{}", id_of(&page, "page_id")))
        .acting_as(owner)
        .await
        .assert_no_content();

    (project, first)
}

// As an owner, I want to delete a project, so that its data is gone for good.
// GIVEN an owner session and project PAY
// WHEN the owner sends DELETE for PAY
// THEN the reply is 204 and PAY is not listed
// AND the sync id grew by one
#[laravel::test]
async fn an_owner_deletes_a_project(app: Application) {
    let (owner, _, _) = acme_with_roles().await;
    let workspace = Workspace::first_where(Workspace::slug.eq("acme"))
        .await
        .expect("a query")
        .expect("acme");
    let project = a_project(&app, "acme", &owner, "Payments", "PAY").await;
    let sync_before = last_sync_id(&workspace).await;

    app.delete(project_url("acme", &project["project_id"]))
        .acting_as(&owner)
        .await
        .assert_no_content();

    assert!(!project_is_listed(&app, &owner, &project).await);
    assert_eq!(last_sync_id(&workspace).await, sync_before + 1);
}

// As an admin, I want the same.
// GIVEN an admin session and project PAY
// WHEN the admin sends DELETE for PAY
// THEN the reply is 204
#[laravel::test]
async fn an_admin_deletes_a_project(app: Application) {
    let (owner, admin, _) = acme_with_roles().await;
    let project = a_project(&app, "acme", &owner, "Payments", "PAY").await;

    app.delete(project_url("acme", &project["project_id"]))
        .acting_as(&admin)
        .await
        .assert_no_content();

    assert!(!project_is_listed(&app, &owner, &project).await);
}

// As a workspace, I want plain members kept out, so that one person cannot wipe shared work.
// GIVEN a member session and project PAY
// WHEN the member sends DELETE for PAY
// THEN the reply is 403 and PAY is still listed
#[laravel::test]
async fn a_member_gets_403_and_nothing_is_deleted(app: Application) {
    let (owner, _, member) = acme_with_roles().await;
    let project = a_project(&app, "acme", &owner, "Payments", "PAY").await;

    app.delete(project_url("acme", &project["project_id"]))
        .acting_as(&member)
        .await
        .assert_forbidden();

    assert!(project_is_listed(&app, &owner, &project).await);
}

// As an owner, I want agents and keys kept out, so that an agent cannot wipe a project.
// GIVEN a write API key of an agent, and a write API key of the owner
// WHEN each sends DELETE for PAY
// THEN both replies are 403 and PAY is still listed
#[laravel::test]
async fn a_token_gets_403_even_for_an_owner(app: Application) {
    let (owner, admin, _) = acme_with_roles().await;
    let workspace = Workspace::first_where(Workspace::slug.eq("acme"))
        .await
        .expect("a query")
        .expect("acme");
    let agent = create!(User {
        name: "Builder",
        email: "builder@agents.invalid",
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    join(&workspace, &agent, "admin").await;
    let project = a_project(&app, "acme", &owner, "Payments", "PAY").await;
    let (_, agent_key) = create_api_key(workspace.id, agent.id, "runner", "write", None, None)
        .await
        .expect("a key");

    for key in [
        agent_key,
        an_api_key(&app, &owner, "write").await,
        an_api_key(&app, &admin, "write").await,
    ] {
        app.delete(project_url("acme", &project["project_id"]))
            .token(&key)
            .await
            .assert_forbidden();
    }

    assert!(project_is_listed(&app, &owner, &project).await);
}

// As a tenant, I want other workspaces' projects invisible.
// GIVEN an owner of "acme" who also owns "beta" with project API
// WHEN the owner sends DELETE for the beta project through "acme"
// THEN the reply is 404 and the beta project exists
// AND a user outside "acme" gets 404 for an "acme" project and it exists
#[laravel::test]
async fn a_project_of_another_workspace_is_404_on_delete(app: Application) {
    let (owner, _, _) = acme_with_roles().await;
    a_workspace(&owner, "beta").await;
    let foreign = a_project(&app, "beta", &owner, "Api", "API").await;
    let own = a_project(&app, "acme", &owner, "Payments", "PAY").await;
    let outsider = a_user("out@example.com").await;
    a_workspace(&outsider, "gamma").await;

    app.delete(project_url("acme", &foreign["project_id"]))
        .acting_as(&owner)
        .await
        .assert_not_found();
    app.delete(project_url("acme", &own["project_id"]))
        .acting_as(&outsider)
        .await
        .assert_not_found();

    app.assert_database_count("projects", 2).await;
}

// As an owner, I want every dependent row gone.
// GIVEN PAY with a status, issues with a comment, reaction, label, relation, reference and link,
//   an epic with a comment, a page in an epic with a favorite, and a memory
// WHEN the owner deletes PAY
// THEN the reply is 204 and each dependent table has zero rows
#[laravel::test]
async fn deleting_a_project_removes_every_dependent_row(app: Application) {
    let (owner, _, _) = acme_with_roles().await;
    let (project, _) = a_busy_project(&app, &owner).await;
    for table in DEPENDENT_TABLES {
        assert!(
            db::table(table).count().await.expect("a count") > 0,
            "{table} starts with rows"
        );
    }

    app.delete(project_url("acme", &project["project_id"]))
        .acting_as(&owner)
        .await
        .assert_no_content();

    for table in DEPENDENT_TABLES {
        assert_eq!(db::table(table).count().await.expect("a count"), 0, "{table}");
    }
}

// As an owner, I want its files gone from storage at once.
// GIVEN files on an issue, a comment, a page and a reference of PAY, on a fake disk
// WHEN the owner deletes PAY
// THEN no file row remains and each path is missing on the disk
#[laravel::test]
async fn deleting_a_project_deletes_its_files_and_objects(app: Application) {
    let disk = fake_default_disk();
    let (owner, _, _) = acme_with_roles().await;
    let (project, issue) = a_busy_project(&app, &owner).await;
    let issue_id: Uuid = id_of(&issue, "issue_id").parse().expect("an id");
    let comment_id = db::query!("SELECT id FROM comments")
        .scalar::<Uuid>()
        .await
        .expect("a comment")
        .expect("a comment");
    let page_id = db::query!("SELECT id FROM pages")
        .scalar::<Uuid>()
        .await
        .expect("a page")
        .expect("a page");
    let mut paths = Vec::new();

    for index in 0..4 {
        let file = an_uploaded_file(&app, &owner, &format!("f{index}.png"), "image/png", 10).await;
        let file_id: Uuid = id_of(&file, "file_id").parse().expect("an id");
        match index {
            0 => {
                db::query!("UPDATE files SET issue_id = {issue_id} WHERE id = {file_id}")
                    .statement()
                    .await
            }
            1 => {
                db::query!("UPDATE files SET comment_id = {comment_id} WHERE id = {file_id}")
                    .statement()
                    .await
            }
            _ => {
                db::query!("UPDATE files SET page_id = {page_id} WHERE id = {file_id}")
                    .statement()
                    .await
            }
        }
        .expect("a claimed file");
        paths.push(http::file_with_id(&file).await.path);
    }
    let file = an_uploaded_file(&app, &owner, "ref.png", "image/png", 10).await;
    app.post(format!("{}/references", issue_url("acme", &project, &issue)))
        .json(json!({ "file_id": file["file_id"] }))
        .acting_as(&owner)
        .await
        .assert_created();
    paths.push(http::file_with_id(&file).await.path);
    app.assert_database_count("files", 5).await;

    app.delete(project_url("acme", &project["project_id"]))
        .acting_as(&owner)
        .await
        .assert_no_content();

    app.assert_database_empty("files").await;
    for path in paths {
        disk.assert_missing(&path).await;
    }
}

// As a member of another project, I want my issue to survive.
// GIVEN issue Q in WEB, related to and linking PAY-1
// WHEN PAY is deleted
// THEN Q exists and its relation and link rows are gone
#[laravel::test]
async fn other_projects_keep_their_issues_and_lose_the_ties(app: Application) {
    let (owner, _, _) = acme_with_roles().await;
    let pay = a_project(&app, "acme", &owner, "Payments", "PAY").await;
    let web = a_project(&app, "acme", &owner, "Web", "WEB").await;
    let parent = an_issue(&app, "acme", &pay, &owner, "Parent").await;
    let child: Value = app
        .post(issues_url("acme", &web))
        .json(json!({ "title": "Q", "type": "task", "description": "see PAY-1" }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    app.put(format!(
        "{}/relations/related/{}",
        issue_url("acme", &web, &child),
        id_of(&parent, "issue_id")
    ))
    .json(json!({}))
    .acting_as(&owner)
    .await
    .assert_ok();
    assert!(db::table("links").count().await.expect("a count") > 0);

    app.delete(project_url("acme", &pay["project_id"]))
        .acting_as(&owner)
        .await
        .assert_no_content();

    let survivor: Value = app
        .get("/api/workspaces/acme/issues/WEB-1")
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(survivor["title"], "Q");
    app.assert_database_empty("issue_relations").await;
    app.assert_database_empty("links").await;
}
