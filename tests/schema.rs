use app::models::{User, Workspace, WorkspaceMember};
use laravel::model::create;
use laravel::testing::prelude::*;

async fn a_user(email: &str) -> User {
    create!(User { name: "Ada", email }).await.expect("a valid user")
}

async fn a_workspace(slug: &str) -> Workspace {
    create!(Workspace { name: "Acme", slug })
        .await
        .expect("a valid workspace")
}

// A slug outside the pattern never reaches the table.
// GIVEN a migrated database
// WHEN a workspace is inserted with a slug that breaks the pattern
// THEN the insert fails
#[laravel::test]
async fn a_workspace_with_a_bad_slug_is_rejected(_app: Application) {
    for slug in ["Bad Slug", "-lead", "trail-", "ab", "UPPER", "under_score"] {
        assert!(
            create!(Workspace { name: "Acme", slug }).await.is_err(),
            "slug `{slug}` was accepted"
        );
    }

    a_workspace("acme-1").await;
}

// A role outside the three never reaches the table.
// GIVEN a user and a workspace
// WHEN a membership is inserted with the role `boss`
// THEN the insert fails
#[laravel::test]
async fn a_member_with_an_unknown_role_is_rejected(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);

    let result = create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: user.id,
        role: "boss"
    })
    .await;

    assert!(result.is_err());
}

// A user joins a workspace once.
// GIVEN a user who is a member of a workspace
// WHEN the same membership is inserted again
// THEN the insert fails
#[laravel::test]
async fn a_user_cannot_join_the_same_workspace_twice(_app: Application) {
    let (user, workspace) = (a_user("ada@example.com").await, a_workspace("acme").await);
    create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: user.id,
        role: "owner"
    })
    .await
    .expect("the first membership");

    let result = create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: user.id,
        role: "member"
    })
    .await;

    assert!(result.is_err());
}

// Emails are unique and lowercase.
// GIVEN a user with an email
// WHEN another user takes the same email, or an email with capitals
// THEN both inserts fail
#[laravel::test]
async fn an_email_is_unique_and_lowercase(_app: Application) {
    a_user("ada@example.com").await;

    assert!(
        create!(User {
            name: "Bob",
            email: "ada@example.com"
        })
        .await
        .is_err()
    );
    assert!(
        create!(User {
            name: "Bob",
            email: "Bob@Example.com"
        })
        .await
        .is_err()
    );
}
