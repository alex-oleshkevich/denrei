use crate::common::http;
use crate::common::roster;

use app::models::{User, Workspace, WorkspaceMember};
use http::{a_comment, a_project, an_api_key, an_issue, app_in_password_mode, comments_url};
use laravel::model::update;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, an_agent, invite, join, join_disabled};
use serde_json::{Value, json};

async fn reloaded(user: &User) -> User {
    User::find(user.id).await.expect("a query").expect("the user")
}

async fn membership(workspace: &Workspace, user: &User) -> WorkspaceMember {
    WorkspaceMember::first_where(WorkspaceMember::workspace_id.eq(workspace.id) & WorkspaceMember::user_id.eq(user.id))
        .await
        .expect("a query")
        .expect("a membership")
}

async fn deleted_at(workspace: &Workspace) -> Option<laravel::time::Timestamp> {
    let row = Workspace::find(workspace.id).await.expect("a query");

    row.expect("the workspace").deleted_at
}

struct Leaver {
    person: User,
    teammate: User,
    project: Value,
    issue: Value,
    key: String,
}

async fn a_leaver_with_history(app: &Application) -> Leaver {
    let teammate = a_user("teammate@example.com").await;
    let mut person = a_user("person@example.com").await;
    let workspace = a_workspace(&teammate, "acme").await;
    join(&workspace, &person, "member").await;
    update!(person {
        password: "correct-horse-battery",
        external_id: "user_leaving"
    })
    .await
    .expect("sign-in data");
    let other = a_workspace(&teammate, "globex").await;
    invite(&other, &teammate, "person@example.com", "for-the-leaver").await;
    let project = a_project(app, "acme", &teammate, "PAY").await;
    let issue = an_issue(app, "acme", &project, &person, "Refunds").await;
    a_comment(
        app,
        "acme",
        &project,
        &issue,
        &person,
        json!({ "body": "Done on my side" }),
    )
    .await;
    let key = an_api_key(app, &person, "write").await;

    Leaver {
        person,
        teammate,
        project,
        issue,
        key,
    }
}

async fn assert_no_personal_data(app: &Application, person: &User, key: &str) {
    let erased = reloaded(person).await;

    assert_eq!(erased.name, "Deleted user");
    assert_eq!(erased.email, format!("{}@deleted.invalid", person.id));
    assert!(erased.password.is_none() && erased.external_id.is_none());
    app.get("/api/me").token(key).await.assert_unauthorized();
    app.assert_database_count("workspace_invitations", 0).await;
}

// GIVEN a member with an issue, a comment, an API key and an invitation to their address elsewhere
// WHEN they delete their account
// THEN their name, email, password, sign-in id, key and invitation are gone
// AND a teammate still reads the comment, by "Deleted user"
#[laravel::test(app = app_in_password_mode)]
async fn a_deleted_account_keeps_its_work_without_personal_data(app: Application) {
    let leaver = a_leaver_with_history(&app).await;

    app.delete("/api/me")
        .acting_as(&leaver.person)
        .await
        .assert_no_content();

    assert_no_personal_data(&app, &leaver.person, &leaver.key).await;
    app.get(comments_url("acme", &leaver.project, &leaver.issue))
        .acting_as(&leaver.teammate)
        .await
        .assert_ok()
        .assert_json_path("0.body", "Done on my side")
        .assert_json_path("0.author_id", leaver.person.id.to_string());
    app.get("/api/workspaces/acme/members")
        .acting_as(&leaver.teammate)
        .await
        .assert_ok()
        .assert_json_path("members.1.name", "Deleted user");
}

struct Owner {
    person: User,
    admin: User,
    member: User,
    shared: Workspace,
    agents_only: Workspace,
    trashed: Workspace,
    left_before: Workspace,
}

async fn an_owner_of_workspaces() -> Owner {
    let person = a_user("person@example.com").await;
    let member = a_user("member@example.com").await;
    let mut admin = a_user("admin@example.com").await;
    update!(admin { name: "Maria" }).await.expect("a name");
    let shared = a_workspace(&person, "shared").await;
    join(&shared, &member, "member").await;
    join(&shared, &admin, "admin").await;
    let agents_only = a_workspace(&person, "agents-only").await;
    an_agent(&agents_only, "Bot").await;
    let mut trashed = a_workspace(&person, "trashed").await;
    update!(trashed {
        deleted_at: Some(laravel::now().minus(2.days()).timestamp())
    })
    .await
    .expect("a trashed workspace");
    let left_before = a_workspace(&member, "left-before").await;
    join_disabled(&left_before, &person).await;

    Owner {
        person,
        admin,
        member,
        shared,
        agents_only,
        trashed,
        left_before,
    }
}

async fn successors(app: &Application, person: &User) -> Vec<(String, Value)> {
    let listed = app.get("/api/me/deletion").acting_as(person).await.assert_ok().json();
    let mut successors: Vec<(String, Value)> = listed
        .as_array()
        .expect("a list")
        .iter()
        .map(|owned| {
            let slug = owned["slug"].as_str().expect("a slug").to_owned();
            (slug, owned["successor_name"].clone())
        })
        .collect();
    successors.sort_by(|left, right| left.0.cmp(&right.0));

    successors
}

// GIVEN an owner of a workspace with an older member and an admin, one with only an agent, and one in the trash
// WHEN they look at what deletion does, and then delete their account
// THEN the admin takes over, and the workspace with only an agent goes to the trash
// AND the trashed one keeps its date, and a membership removed earlier keeps its date
#[laravel::test(app = app_in_password_mode)]
async fn owned_workspaces_pass_to_the_next_person_or_the_trash(app: Application) {
    let owner = an_owner_of_workspaces().await;
    let trashed_at = deleted_at(&owner.trashed).await;
    let left_at = membership(&owner.left_before, &owner.person).await.removed_at;
    assert_eq!(
        successors(&app, &owner.person).await,
        [
            ("agents-only".to_owned(), Value::Null),
            ("shared".to_owned(), json!("Maria")),
            ("trashed".to_owned(), Value::Null),
        ]
    );

    app.delete("/api/me").acting_as(&owner.person).await.assert_no_content();

    assert_eq!(membership(&owner.shared, &owner.admin).await.role, "owner");
    assert_eq!(membership(&owner.shared, &owner.member).await.role, "member");
    let former = membership(&owner.shared, &owner.person).await;
    assert_eq!((former.role.as_str(), former.removed_at.is_some()), ("member", true));
    assert!(deleted_at(&owner.agents_only).await.is_some());
    assert_eq!(deleted_at(&owner.trashed).await, trashed_at);
    assert_eq!(membership(&owner.left_before, &owner.person).await.removed_at, left_at);
}

// GIVEN an owner's write key
// WHEN it deletes the account, or asks what deletion does
// THEN the first is 403, the second 404 as on every route closed to keys, and the account stays
#[laravel::test(app = app_in_password_mode)]
async fn an_api_key_cannot_delete_its_owner(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let key = an_api_key(&app, &owner, "write").await;

    app.delete("/api/me").token(&key).await.assert_forbidden();
    app.get("/api/me/deletion").token(&key).await.assert_not_found();

    assert_eq!(reloaded(&owner).await.email, "owner@example.com");
}

// GIVEN auth mode none, which has no sign-in
// WHEN /api/me is deleted
// THEN the reply is 403
#[laravel::test]
async fn the_local_owner_cannot_be_deleted(app: Application) {
    app.delete("/api/me").await.assert_forbidden();
}
