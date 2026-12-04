use laravel::db;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::validation::invalid;

use crate::models::{Workspace, WorkspaceMember};

/// Creates a workspace and its owner in one transaction, so a workspace never exists without one.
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

    // Two requests for one free slug both pass the form's `unique` check; the slug's unique index stops the second.
    match created {
        Err(error) if db::is_unique_violation(&error) => invalid!(slug => "The slug has already been taken."),
        created => created,
    }
}
