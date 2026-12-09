use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use crate::actions::agent_memories::{
    MEMORIES_PER_PROJECT, MemoryChange, MemoryFilter, MemoryView, NewMemory, create_memory, delete_memory,
    list_memories, update_memory,
};
use crate::actions::projects::find_project;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[derive(Deserialize)]
pub struct ProjectParams {
    slug: SlugParam,
    project_id: Uuid,
}

#[derive(Deserialize)]
pub struct MemoryParams {
    slug: SlugParam,
    project_id: Uuid,
    memory_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
) -> laravel::Result<Json<Vec<MemoryView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let project = find_project(workspace.id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let filter = MemoryFilter {
        kind: None,
        is_pinned_only: false,
        query: None,
        include_superseded: true,
        limit: MEMORIES_PER_PROJECT,
    };

    Ok(Json(list_memories(workspace.id, project.id, &filter).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
    Valid(input): Valid<NewMemory>,
) -> laravel::Result<Created<MemoryView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Created(create_memory(workspace.id, user.id, project_id, input).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(MemoryParams {
        slug: SlugParam(slug),
        project_id,
        memory_id,
    }): Params<MemoryParams>,
    Valid(change): Valid<MemoryChange>,
) -> laravel::Result<Json<MemoryView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(update_memory(workspace.id, project_id, memory_id, change).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(MemoryParams {
        slug: SlugParam(slug),
        project_id,
        memory_id,
    }): Params<MemoryParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    delete_memory(workspace.id, project_id, memory_id).await?;

    Ok(NoContent)
}
