#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::models::{User, UserKind, Workspace};
use http::app_in_password_mode;
use laravel::model::create;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join};

fn agents_url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/agents")
}

async fn an_agent(workspace: &Workspace, name: &str) -> String {
    let agent = create!(User {
        name: name,
        email: format!("{}@agents.invalid", name.to_lowercase()),
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    join(workspace, &agent, "member").await;
    agent.id.to_string()
}

// GIVEN an agent in "acme"
// WHEN a member, an outsider and then an admin remove it
// THEN only the admin succeeds: the agent is no longer a member and its user row stays
#[laravel::test]
async fn an_admin_removes_an_agent(app: Application) {
    let (owner, member, outsider) = (
        a_user("owner@example.com").await,
        a_user("member@example.com").await,
        a_user("out@example.com").await,
    );
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    a_workspace(&outsider, "beta").await;
    let agent_id = an_agent(&workspace, "Builder").await;
    let url = format!("{}/{agent_id}", agents_url("acme"));

    app.delete(&url).acting_as(&member).await.assert_forbidden();
    app.delete(&url).acting_as(&outsider).await.assert_not_found();
    app.delete(&url).acting_as(&owner).await.assert_ok();

    app.assert_database_has("users", json!({ "id": agent_id, "name": "Builder" }))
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
    let workspace = a_workspace(&owner, "acme").await;
    let agent_id = an_agent(&workspace, "Builder").await;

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
    create!(User {
        name: "Builder",
        email: "agent-1@agents.invalid",
        kind: UserKind::Agent,
        password: "correct-horse-battery",
    })
    .await
    .expect("an agent");

    app.post("/api/login")
        .json(json!({ "email": "agent-1@agents.invalid", "password": "correct-horse-battery" }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);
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
