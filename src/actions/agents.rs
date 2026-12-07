use laravel::db::Condition;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::models::{User, UserKind, WorkspaceMember};

pub const AGENTS_PER_WORKSPACE: u64 = 100;

#[derive(Serialize)]
pub struct AgentView {
    user_id: Uuid,
    name: String,
    description: Option<String>,
    created_at: Timestamp,
}

impl From<&User> for AgentView {
    fn from(agent: &User) -> Self {
        Self {
            user_id: agent.id,
            name: agent.name.clone(),
            description: agent.description.clone(),
            created_at: agent.created_at,
        }
    }
}

pub fn placeholder_email(agent_id: Uuid) -> String {
    format!("agent-{agent_id}@agents.invalid")
}

fn active_members(workspace_id: Uuid) -> Condition {
    WorkspaceMember::workspace_id.eq(workspace_id) & WorkspaceMember::removed_at.is_null()
}

pub async fn active_agents(workspace_id: Uuid) -> laravel::Result<Vec<User>> {
    let member_ids: Vec<Uuid> = WorkspaceMember::query()
        .filter(active_members(workspace_id))
        .get()
        .await?
        .into_iter()
        .map(|member| member.user_id)
        .collect();

    User::query()
        .filter(User::id.is_in(member_ids) & User::kind.eq(UserKind::Agent))
        .order_by(User::created_at.asc())
        .order_by(User::id.asc())
        .limit(AGENTS_PER_WORKSPACE)
        .get()
        .await
}

pub async fn find_active_agent(workspace_id: Uuid, agent_id: Uuid) -> laravel::Result<Option<User>> {
    let membership =
        WorkspaceMember::first_where(active_members(workspace_id) & WorkspaceMember::user_id.eq(agent_id)).await?;
    if membership.is_none() {
        return Ok(None);
    }

    User::first_where(User::id.eq(agent_id) & User::kind.eq(UserKind::Agent)).await
}
