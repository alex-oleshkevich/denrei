use laravel::str::Uuid;

use crate::models::{User, UserKind, WorkspaceMember};

pub async fn find_active_agent(workspace_id: Uuid, agent_id: Uuid) -> laravel::Result<Option<User>> {
    let membership = WorkspaceMember::first_where(
        WorkspaceMember::workspace_id.eq(workspace_id)
            & WorkspaceMember::removed_at.is_null()
            & WorkspaceMember::user_id.eq(agent_id),
    )
    .await?;
    if membership.is_none() {
        return Ok(None);
    }

    User::first_where(User::id.eq(agent_id) & User::kind.eq(UserKind::Agent)).await
}
