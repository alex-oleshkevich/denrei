use laravel::db;
use laravel::http::Created;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::InvalidInput;
use serde::{Deserialize, Serialize};

use crate::actions::agents::{MAX_AGENTS_PER_WORKSPACE, create_agent, find_active_agent};
use crate::actions::connections::{close_runners, revoke};
use crate::actions::members::{lock_workspace, manager};
use crate::actions::oauth::RUNNER_CLIENT_ID;
use crate::actions::runners::{active_agents, delete_agent_runners};
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{Connection, User, UserKind, WorkspaceMember};
use crate::runner::RunnerKey;
use crate::sync::{Action, Change, record_change};

#[derive(Serialize)]
pub struct AgentRemoved {
    sync_id: i64,
}

#[derive(Serialize)]
pub struct AgentCreated {
    user_id: Uuid,
    name: String,
    sync_id: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewAgent {
    #[validate(required, max_length(64))]
    name: String,
}

#[derive(Deserialize)]
pub struct AgentParams {
    slug: SlugParam,
    agent_id: Uuid,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewAgent>,
) -> laravel::Result<Created<AgentCreated>> {
    if user.kind != UserKind::Human {
        return Err(laravel::abort(403));
    }
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let created = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        if active_agents(workspace.id).await?.len() as u64 >= MAX_AGENTS_PER_WORKSPACE {
            return Err(InvalidInput::new()
                .with(
                    "name",
                    format!("A workspace has at most {MAX_AGENTS_PER_WORKSPACE} agents."),
                )
                .into());
        }
        let (agent, sync_id) = create_agent(tx, workspace.id, &input.name).await?;

        Ok(AgentCreated {
            user_id: agent.id,
            name: agent.name,
            sync_id,
        })
    })
    .await?;

    Ok(Created(created))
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
        revoke(
            Connection::workspace_id.eq(workspace.id)
                & Connection::user_id.eq(agent_id)
                & Connection::client_id.eq(RUNNER_CLIENT_ID),
        )
        .await?;
        let sync_id = record_change(tx, workspace.id, &changes).await?;

        Ok(AgentRemoved { sync_id })
    })
    .await?;
    close_runners(&[RunnerKey {
        workspace_id: workspace.id,
        user_id: agent_id,
    }])
    .await?;

    Ok(Json(removed))
}
