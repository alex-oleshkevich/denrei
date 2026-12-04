use laravel::db;
use laravel::model::create;
use laravel::str::Uuid;

use crate::models::{Workspace, WorkspaceMember};

/// Creates a workspace and its owner in one transaction, so a workspace never exists without one.
pub async fn create_with_owner(
    owner_id: Uuid,
    name: &str,
    slug: &str,
) -> laravel::Result<(Workspace, WorkspaceMember)> {
    db::transaction(async |_| {
        let workspace = create!(Workspace { name, slug }).await?;
        let member = create!(WorkspaceMember {
            workspace_id: workspace.id,
            user_id: owner_id,
            role: "owner",
        })
        .await?;

        Ok((workspace, member))
    })
    .await
}
