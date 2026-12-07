#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use app::models::{User, UserKind};
use laravel::model::{create, update};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join, last_sync_id};
use serde_json::Value;

fn agents_url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/agents")
}

async fn an_agent(app: &Application, owner: &User, name: &str) -> Value {
    app.post(agents_url("acme"))
        .json(json!({ "name": name, "description": "Writes code" }))
        .acting_as(owner)
        .await
        .assert_created()
        .json()
}

// AC-1
// GIVEN an admin of "acme"
// WHEN they create agent "Builder"
// THEN it is a member of kind agent with role member, a placeholder email and no password, and every member lists it
// GIVEN a plain member WHEN they try to create one THEN 403
#[laravel::test]
async fn an_admin_creates_an_agent_and_a_member_cannot(app: Application) {
    let (owner, member) = (a_user("owner@example.com").await, a_user("member@example.com").await);
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    let sync_before = last_sync_id(&workspace).await;

    let agent = an_agent(&app, &owner, "Builder").await;

    assert_eq!(agent["name"], "Builder");
    let agent_id = agent["user_id"].as_str().expect("an id").to_string();
    app.assert_database_has(
        "users",
        json!({ "id": agent_id, "kind": "agent", "email": format!("agent-{agent_id}@agents.invalid"), "created_by": owner.id }),
    )
    .await;
    app.assert_database_has("workspace_members", json!({ "user_id": agent_id, "role": "member" }))
        .await;
    assert!(last_sync_id(&workspace).await > sync_before);
    app.get(agents_url("acme"))
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_count_at("", 1)
        .assert_json_path("0.name", "Builder");

    app.post(agents_url("acme"))
        .json(json!({ "name": "Other" }))
        .acting_as(&member)
        .await
        .assert_forbidden();
    app.assert_database_count("users", 3).await;
}

// GIVEN a user of "beta" only
// WHEN they use the agents endpoints of "acme"
// THEN every reply is 404
#[laravel::test]
async fn a_non_member_gets_404_on_every_agent_endpoint(app: Application) {
    let (owner, outsider) = (a_user("owner@example.com").await, a_user("out@example.com").await);
    a_workspace(&owner, "acme").await;
    a_workspace(&outsider, "beta").await;
    let agent = an_agent(&app, &owner, "Builder").await;
    let url = format!("{}/{}", agents_url("acme"), agent["user_id"].as_str().expect("an id"));

    app.get(agents_url("acme"))
        .acting_as(&outsider)
        .await
        .assert_not_found();
    app.post(agents_url("acme"))
        .json(json!({ "name": "X" }))
        .acting_as(&outsider)
        .await
        .assert_not_found();
    app.patch(&url)
        .json(json!({ "name": "X" }))
        .acting_as(&outsider)
        .await
        .assert_not_found();
    app.delete(&url).acting_as(&outsider).await.assert_not_found();
}

// GIVEN an agent with a description
// WHEN an admin renames it, clears the description, then removes it
// THEN the changes show in the list and the removed agent is gone from it but its user row stays
// AND a member cannot rename or remove it
#[laravel::test]
async fn an_admin_edits_and_removes_an_agent(app: Application) {
    let (owner, member) = (a_user("owner@example.com").await, a_user("member@example.com").await);
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    let agent = an_agent(&app, &owner, "Builder").await;
    let url = format!("{}/{}", agents_url("acme"), agent["user_id"].as_str().expect("an id"));

    app.patch(&url)
        .json(json!({ "name": "X" }))
        .acting_as(&member)
        .await
        .assert_forbidden();
    app.delete(&url).acting_as(&member).await.assert_forbidden();
    app.patch(&url)
        .json(json!({ "name": "Reviewer", "description": null }))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("name", "Reviewer")
        .assert_json_path("description", Value::Null);
    app.patch(&url)
        .json(json!({ "name": "" }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"]);

    app.delete(&url).acting_as(&owner).await.assert_no_content();

    app.get(agents_url("acme"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_count_at("", 0);
    app.assert_database_has("users", json!({ "id": agent["user_id"], "name": "Reviewer" }))
        .await;
    app.delete(&url).acting_as(&owner).await.assert_not_found();
}

// AC-15
// GIVEN an agent in "acme"
// WHEN an admin changes its role through the members endpoint
// THEN it is 422 on role and the role stays member
#[laravel::test]
async fn an_agents_role_cannot_be_changed(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let agent = an_agent(&app, &owner, "Builder").await;
    let agent_id = agent["user_id"].as_str().expect("an id").to_string();

    app.patch(format!("/api/workspaces/acme/members/{agent_id}"))
        .json(json!({ "role": "admin" }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["role"]);

    app.assert_database_has("workspace_members", json!({ "user_id": agent_id, "role": "member" }))
        .await;
}

// AC-15
// GIVEN password mode and an agent that somehow has a password
// WHEN someone logs in with its email and that password
// THEN it is 422 and no session starts
#[laravel::test(app = app_in_password_mode)]
async fn an_agent_cannot_sign_in_by_password(app: Application) {
    let mut agent = create!(User {
        name: "Builder",
        email: "agent-1@agents.invalid",
        kind: UserKind::Agent,
        password: "correct-horse-battery",
    })
    .await
    .expect("an agent");
    update!(agent {
        description: "Writes code"
    })
    .await
    .expect("an agent");

    app.post("/api/login")
        .json(json!({ "email": "agent-1@agents.invalid", "password": "correct-horse-battery" }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);
}

fn app_in_password_mode() -> Application {
    app::testing::configure().with_env("AUTH_MODE", "password").create()
}

// AC-15
// GIVEN an agent
// WHEN `user:password` runs for its email
// THEN it fails and the agent still has no password
#[laravel::test(app = app_in_password_mode)]
async fn the_console_refuses_to_set_an_agents_password(app: Application) {
    create!(User {
        name: "Builder",
        email: "agent-2@agents.invalid",
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");

    app.command("user:password agent-2@agents.invalid")
        .await
        .assert_failed()
        .assert_error_output_contains("Agents cannot sign in");
}
