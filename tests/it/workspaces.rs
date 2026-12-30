use crate::common::http::an_api_key;
use crate::common::roster::{an_agent, invite, join};

use app::actions::connections::hash_secret;
use app::actions::oauth::RUNNER_CLIENT_ID;
use app::actions::workspaces::create_with_owner;
use app::models::{Connection, User, Workspace, WorkspaceMember};
use app::runner::{RunnerKey, RunnerRegistry};
use laravel::model::create;
use laravel::testing::prelude::*;
use laravel::time::ToSpan;
use serde_json::Value;
use tokio::sync::mpsc;

async fn a_user(email: &str) -> User {
    create!(User { name: "Ada", email }).await.expect("a valid user")
}

async fn a_member(user: &User, slug: &str) -> Workspace {
    let (workspace, _) = create_with_owner(user.id, "Acme", slug).await.expect("a workspace");
    workspace
}

// GIVEN the owner has no workspace
// WHEN they POST /api/workspaces
// THEN it is 201 with the owner role, both rows exist, and /api/me lists it
#[laravel::test]
async fn creating_a_workspace_makes_the_caller_its_owner(app: Application) {
    let created = app
        .post("/api/workspaces")
        .json(json!({ "name": "  Acme  ", "slug": "acme" }))
        .await
        .assert_created()
        .assert_json(json!({ "name": "Acme", "slug": "acme", "role": "owner" }))
        .json();

    app.assert_database_count("workspaces", 1).await;
    app.assert_database_count("workspace_members", 1).await;
    app.get("/api/me").await.assert_ok().assert_json(
        json!({ "workspaces": [{ "workspace_id": created["workspace_id"], "slug": "acme", "role": "owner" }] }),
    );
}

// GIVEN a workspace with the slug `acme`
// WHEN a POST has a taken slug, a reserved slug, a malformed slug, an empty name, or a name over 64 characters
// THEN it is 422 with the error on that field and no row is written
#[laravel::test]
async fn invalid_input_is_unprocessable_and_writes_nothing(app: Application) {
    app.post("/api/workspaces")
        .json(json!({ "name": "Acme", "slug": "acme" }))
        .await
        .assert_created();

    for (body, field) in [
        (json!({ "name": "Other", "slug": "acme" }), "slug"),
        (json!({ "name": "Other", "slug": "Bad Slug" }), "slug"),
        (json!({ "name": "Other", "slug": "ab" }), "slug"),
        (json!({ "name": "Other", "slug": "sign-in" }), "slug"),
        (json!({ "name": "   ", "slug": "other" }), "name"),
        (json!({ "name": "x".repeat(65), "slug": "other" }), "name"),
    ] {
        app.post("/api/workspaces")
            .json(body)
            .await
            .assert_unprocessable()
            .assert_json_structure(json!({ "errors": { field: ["*"] } }));
    }

    app.assert_database_count("workspaces", 1).await;
    app.assert_database_count("workspace_members", 1).await;
}

// GIVEN an owner id with no users row, so the membership insert must fail
// WHEN a workspace is created for it
// THEN it fails and no workspace row remains
#[laravel::test]
async fn a_failed_membership_leaves_no_workspace(app: Application) {
    let missing_owner = laravel::str::Uuid::nil();

    let result = create_with_owner(missing_owner, "Acme", "acme").await;

    assert!(result.is_err());
    app.assert_database_empty("workspaces").await;
}

// Tenancy: a workspace is visible only to its active members.
// GIVEN A is a member of `alpha`, B of `beta` only, and C was removed from `alpha`
// WHEN each of them GETs /api/workspaces/alpha
// THEN A gets 200 with a role, and B and C get 404
#[laravel::test]
async fn only_active_members_see_a_workspace(app: Application) {
    let (a, b, c) = (
        a_user("a@example.com").await,
        a_user("b@example.com").await,
        a_user("c@example.com").await,
    );
    let workspace = a_member(&a, "alpha").await;
    a_member(&b, "beta").await;
    create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: c.id,
        role: "member",
        removed_at: laravel::now(),
    })
    .await
    .expect("a removed member");

    app.get("/api/workspaces/alpha")
        .acting_as(&a)
        .await
        .assert_ok()
        .assert_json(json!({ "slug": "alpha", "role": "owner" }));
    app.get("/api/workspaces/alpha").acting_as(&b).await.assert_not_found();
    app.get("/api/workspaces/alpha").acting_as(&c).await.assert_not_found();
    app.get("/api/workspaces/missing")
        .acting_as(&a)
        .await
        .assert_not_found();
}

// Only the owner, signed in as a person, deletes a workspace.
// GIVEN `acme` with an owner, an admin, a member and the owner's write key
// WHEN an outsider, the member, the admin and the key DELETE /api/workspaces/acme
// THEN they get 404, 403, 403 and 403, the key may not restore either, and the workspace is still there
#[laravel::test]
async fn only_the_owner_in_person_deletes_a_workspace(app: Application) {
    let (owner, admin, member) = (
        a_user("owner@example.com").await,
        a_user("admin@example.com").await,
        a_user("member@example.com").await,
    );
    let outsider = a_user("outsider@example.com").await;
    let workspace = a_member(&owner, "acme").await;
    join(&workspace, &admin, "admin").await;
    join(&workspace, &member, "member").await;
    let key = an_api_key(&app, &owner, "write").await;

    for (user, status) in [(&outsider, 404), (&member, 403), (&admin, 403)] {
        app.delete("/api/workspaces/acme")
            .acting_as(user)
            .await
            .assert_status(status);
    }
    for request in [
        app.delete("/api/workspaces/acme"),
        app.post("/api/workspaces/acme/restore"),
    ] {
        request.token(&key).await.assert_forbidden();
    }

    app.get("/api/workspaces/acme").acting_as(&owner).await.assert_ok();
}

// A deleted workspace closes every way in.
// GIVEN `acme` with an owner, an admin, a member, an invitation, a connected runner and the owner's write key
// WHEN the owner DELETEs /api/workspaces/acme
// THEN the members get 404, the key gets 401 on the API and MCP, and the invitation gives 404
// AND /api/me lists it only for the owner, as deleted, and the runner is told 4401
#[laravel::test]
async fn a_deleted_workspace_closes_every_way_in(app: Application) {
    let (owner, admin, member) = (
        a_user("owner@example.com").await,
        a_user("admin@example.com").await,
        a_user("member@example.com").await,
    );
    let workspace = a_member(&owner, "acme").await;
    join(&workspace, &admin, "admin").await;
    join(&workspace, &member, "member").await;
    invite(&workspace, &owner, "new@example.com", "a-token").await;
    let agent = an_agent(&workspace, "Builder").await;
    create!(Connection {
        id: laravel::str::uuid7(),
        workspace_id: workspace.id,
        user_id: agent.id,
        client_id: RUNNER_CLIENT_ID,
        scope: "write",
        granted_by: Some(owner.id),
        secret_hash: hash_secret("refresh"),
        expires_at: laravel::now().plus(30.days()).timestamp(),
    })
    .await
    .expect("a runner connection");
    let key = an_api_key(&app, &owner, "write").await;
    let bearer = format!("Bearer {key}");
    let (sender, mut runner) = mpsc::channel(1);
    let runner_key = RunnerKey {
        workspace_id: workspace.id,
        user_id: agent.id,
    };
    laravel::resolve::<RunnerRegistry>()
        .await
        .expect("a registry")
        .start(runner_key, sender);

    app.delete("/api/workspaces/acme")
        .acting_as(&owner)
        .await
        .assert_no_content();

    for user in [&owner, &admin, &member] {
        app.get("/api/workspaces/acme").acting_as(user).await.assert_not_found();
    }
    app.get("/api/me")
        .header("authorization", bearer.clone())
        .await
        .assert_status(401);
    app.post("/mcp")
        .header("authorization", bearer)
        .await
        .assert_status(401);
    app.get("/api/invitations/a-token").await.assert_not_found();
    for (user, deleted) in [(&owner, json!(["acme"])), (&admin, json!([]))] {
        let me = app.get("/api/me").acting_as(user).await.assert_ok().json();
        let slugs: Vec<&Value> = me["deleted_workspaces"]
            .as_array()
            .expect("a list")
            .iter()
            .map(|workspace| &workspace["slug"])
            .collect();
        assert_eq!(me["workspaces"], json!([]));
        assert_eq!(json!(slugs), deleted);
    }
    assert_eq!(runner.try_recv().map(|close| close.code).ok(), Some(4401));
}

// The owner restores a deleted workspace for 30 days.
// GIVEN a deleted workspace with a member and the owner's key
// WHEN the member and then the owner POST /api/workspaces/acme/restore
// THEN they get 404 and 204, and the member and the key get in again
// AND 31 days after a second delete the owner gets 404 and /api/me no longer lists it
#[laravel::test]
async fn the_owner_restores_a_deleted_workspace_for_30_days(app: Application) {
    let (owner, member) = (a_user("owner@example.com").await, a_user("member@example.com").await);
    let workspace = a_member(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    let key = an_api_key(&app, &owner, "read").await;
    app.delete("/api/workspaces/acme")
        .acting_as(&owner)
        .await
        .assert_no_content();

    app.post("/api/workspaces/acme/restore")
        .acting_as(&member)
        .await
        .assert_not_found();
    app.post("/api/workspaces/acme/restore")
        .acting_as(&owner)
        .await
        .assert_no_content();

    app.get("/api/workspaces/acme").acting_as(&member).await.assert_ok();
    app.get("/api/workspaces/acme")
        .header("authorization", format!("Bearer {key}"))
        .await
        .assert_ok();

    app.delete("/api/workspaces/acme")
        .acting_as(&owner)
        .await
        .assert_no_content();
    app.travel(31.days());

    app.post("/api/workspaces/acme/restore")
        .acting_as(&owner)
        .await
        .assert_not_found();
    let me = app.get("/api/me").acting_as(&owner).await.assert_ok().json();
    assert_eq!(me["deleted_workspaces"], json!([]));
}
