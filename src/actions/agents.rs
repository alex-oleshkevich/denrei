use laravel::db::Transaction;
use laravel::model::create;
use laravel::str::{self, Uuid};

use crate::models::{AgentSetting, User, UserKind, WorkspaceMember};
use crate::sync::{Action, Change, record_change};

pub const MAX_AGENTS_PER_WORKSPACE: u64 = 50;

pub async fn agent_setting(workspace_id: Uuid, agent_id: Uuid) -> laravel::Result<Option<AgentSetting>> {
    AgentSetting::first_where(AgentSetting::workspace_id.eq(workspace_id) & AgentSetting::agent_id.eq(agent_id)).await
}

/// The caller holds `lock_workspace`.
pub async fn create_agent(tx: &mut Transaction<'_>, workspace_id: Uuid, name: &str) -> laravel::Result<(User, i64)> {
    let agent = create!(User {
        name,
        email: format!("agent-{}@agents.invalid", str::uuid()),
        kind: UserKind::Agent,
    })
    .await?;
    create!(WorkspaceMember {
        workspace_id,
        user_id: agent.id,
        role: "member",
    })
    .await?;
    let changes = [Change {
        model: "workspace_members",
        id: agent.id,
        action: Action::Insert,
    }];
    let sync_id = record_change(tx, workspace_id, &changes).await?;

    Ok((agent, sync_id))
}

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
