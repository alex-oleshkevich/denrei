use laravel::db;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};

use crate::actions::agents::find_active_agent;
use crate::actions::members::{lock_workspace, manager};
use crate::actions::runners::delete_agent_runners;
use crate::http::handlers::workspaces::SlugParam;
use crate::models::{User, WorkspaceMember};
use crate::sync::{Action, Change, record_change};

#[derive(Serialize)]
pub struct AgentRemoved {
    sync_id: i64,
}

#[derive(Deserialize)]
pub struct AgentParams {
    slug: SlugParam,
    agent_id: Uuid,
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(AgentParams {
        slug: SlugParam(slug),
        agent_id,
    }): Params<AgentParams>,
) -> laravel::Result<Json<AgentRemoved>> {
    let (workspace, _) = manager(&user, &slug).await?;

    let removed = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        find_active_agent(workspace.id, agent_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let membership = WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(workspace.id) & WorkspaceMember::user_id.eq(agent_id));
        update!(membership {
            removed_at: laravel::now()
        })
        .await?;
        let mut changes = vec![Change {
            model: "workspace_members",
            id: agent_id,
            action: Action::Update,
        }];
        changes.extend(delete_agent_runners(tx, workspace.id, agent_id).await?);
        let sync_id = record_change(tx, workspace.id, &changes).await?;

        Ok(AgentRemoved { sync_id })
    })
    .await?;

    Ok(Json(removed))
}
