use app::actions::workspaces::{create_with_owner, is_taken_slug};
use app::models::{User, Workspace, WorkspaceMember};
use laravel::db;
use laravel::model::create;
use laravel::testing::prelude::*;
use laravel::validation::InvalidInput;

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

// L2: a workspace name shows on other people's screens.
// GIVEN no workspace
// WHEN a POST has a name with a NUL, a line break, a right-to-left override, a zero-width space, a tag character, or
// is only a Hangul filler
// THEN each reply is 422 on the name and no row is written
#[laravel::test]
async fn a_workspace_name_with_hidden_characters_is_unprocessable(app: Application) {
    for name in [
        "Ac\u{0000}me",
        "Ac\nme",
        "Ac\u{202E}me",
        "Ac\u{200B}me",
        "Ac\u{E0041}me",
        "\u{3164}",
    ] {
        app.post("/api/workspaces")
            .json(json!({ "name": name, "slug": "acme" }))
            .await
            .assert_unprocessable()
            .assert_invalid(&["name"]);
    }

    app.assert_database_empty("workspaces").await;
}

// L3: the slug's unique index, not only the form's check, decides who gets a slug.
// Two requests for one free slug can both pass the form's check; the test database shares one connection, so
// requests can't race there. This holds the first request's insert as already done instead.
// GIVEN workspace "acme" exists, inserted after a second request's form check passed
// WHEN that second request creates "acme"
// THEN it fails as a 422 on the slug, not a 500
// AND one workspace exists
#[laravel::test]
async fn a_slug_taken_after_the_form_check_is_unprocessable(app: Application) {
    let user = a_user("a@example.com").await;
    a_member(&user, "acme").await;

    let error = create_with_owner(user.id, "Acme", "acme")
        .await
        .expect_err("a taken slug");

    assert_eq!(
        error.downcast_ref::<InvalidInput>(),
        Some(&InvalidInput::new().with("slug", "The slug has already been taken."))
    );
    app.assert_database_count("workspaces", 1).await;
}

// L3: only the slug's own index means "the slug has already been taken".
// GIVEN a user with the email ada@example.com
// WHEN a second user with that email is inserted
// THEN the database refuses it as a unique violation
// AND that violation does not count as a taken slug
#[laravel::test]
async fn another_unique_violation_is_not_a_taken_slug(_app: Application) {
    a_user("ada@example.com").await;

    let error = create!(User {
        name: "Ada",
        email: "ada@example.com",
    })
    .await
    .expect_err("a duplicate email");

    assert!(db::is_unique_violation(&error));
    assert!(!is_taken_slug(&error));
}

// L4: a NUL byte in the slug is a missing workspace, not a server error.
// GIVEN a member of workspace "acme"
// WHEN they ask for /api/workspaces/a%00
// THEN the reply is 404
#[laravel::test]
async fn a_slug_with_a_nul_byte_is_not_found(app: Application) {
    let user = a_user("a@example.com").await;
    a_member(&user, "acme").await;

    app.get("/api/workspaces/a%00")
        .acting_as(&user)
        .await
        .assert_not_found();
}
