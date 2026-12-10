use laravel::db;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::validation::invalid;

use crate::models::{Workspace, WorkspaceMember};

const SLUG_UNIQUE_INDEX: &str = "workspaces_slug_unique";

pub async fn create_with_owner(
    owner_id: Uuid,
    name: &str,
    slug: &str,
) -> laravel::Result<(Workspace, WorkspaceMember)> {
    let created = db::transaction(async |_| {
        let workspace = create!(Workspace { name, slug }).await?;
        let member = create!(WorkspaceMember {
            workspace_id: workspace.id,
            user_id: owner_id,
            role: "owner",
        })
        .await?;

        Ok((workspace, member))
    })
    .await;

    // Two requests for one free slug both pass `unique`; the slug's unique index stops the second.
    match created {
        Err(error) if is_taken_slug(&error) => invalid!(slug => "The slug has already been taken."),
        created => created,
    }
}

pub fn is_taken_slug(error: &laravel::Error) -> bool {
    error
        .downcast_ref::<db::DatabaseError>()
        .and_then(db::DatabaseError::as_server_error)
        .is_some_and(|server| server.constraint.as_deref() == Some(SLUG_UNIQUE_INDEX))
}
