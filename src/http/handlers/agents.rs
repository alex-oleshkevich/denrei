use laravel::db;
use laravel::http::{Created, NoContent};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::{self, Uuid};
use laravel::validation::{InvalidInput, Sometimes};
use serde::Deserialize;

use crate::actions::agents::{AGENTS_PER_WORKSPACE, AgentView, active_agents, find_active_agent, placeholder_email};
use crate::actions::members::{lock_workspace, manager};
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{User, UserKind, WorkspaceMember};
use crate::sync::{Action, Change, record_change};

#[laravel::input]
#[validate(authenticated)]
pub struct NewAgent {
    #[validate(required, max_length(100))]
    name: String,
    #[validate(max_length(280))]
    description: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct AgentChange {
    #[validate(required, max_length(100))]
    name: Sometimes<String>,
    #[validate(max_length(280))]
    description: Sometimes<Option<String>>,
}

#[derive(Deserialize)]
pub struct AgentParams {
    slug: SlugParam,
    agent_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<AgentView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let agents = active_agents(workspace.id).await?;

    Ok(Json(agents.iter().map(AgentView::from).collect()))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewAgent>,
) -> laravel::Result<Created<AgentView>> {
    let (workspace, _) = manager(&user, &slug).await?;

    let agent = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        if active_agents(workspace.id).await?.len() as u64 >= AGENTS_PER_WORKSPACE {
            return Err(InvalidInput::new()
                .with("name", "This workspace has reached its agent limit.")
                .into());
        }

        let agent_id = str::uuid7();
        let agent = create!(User {
            id: agent_id,
            name: input.name.as_str(),
            email: placeholder_email(agent_id),
            kind: UserKind::Agent,
            description: input.description.as_deref().filter(|text| !text.is_empty()),
            created_by: user.id,
        })
        .await?;
        create!(WorkspaceMember {
            workspace_id: workspace.id,
            user_id: agent.id,
            role: "member",
        })
        .await?;
        let changes = [Change {
            model: "workspace_members",
            id: agent.id,
            action: Action::Insert,
        }];
        record_change(tx, workspace.id, &changes).await?;

        Ok(AgentView::from(&agent))
    })
    .await?;

    Ok(Created(agent))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(AgentParams {
        slug: SlugParam(slug),
        agent_id,
    }): Params<AgentParams>,
    Valid(change): Valid<AgentChange>,
) -> laravel::Result<Json<AgentView>> {
    let (workspace, _) = manager(&user, &slug).await?;

    let agent = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let mut agent = find_active_agent(workspace.id, agent_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let name = change.name.present().unwrap_or(&agent.name).clone();
        let description = match &change.description {
            Sometimes::Present(description) => description.clone().filter(|text| !text.is_empty()),
            Sometimes::Missing => agent.description.clone(),
        };
        update!(agent { name, description }).await?;
        let changes = [Change {
            model: "workspace_members",
            id: agent.id,
            action: Action::Update,
        }];
        record_change(tx, workspace.id, &changes).await?;

        Ok(AgentView::from(&agent))
    })
    .await?;

    Ok(Json(agent))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(AgentParams {
        slug: SlugParam(slug),
        agent_id,
    }): Params<AgentParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = manager(&user, &slug).await?;

    db::transaction(async |tx| {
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
        let changes = [Change {
            model: "workspace_members",
            id: agent_id,
            action: Action::Update,
        }];
        record_change(tx, workspace.id, &changes).await?;

        Ok(())
    })
    .await?;

    Ok(NoContent)
}
