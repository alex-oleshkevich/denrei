use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use crate::actions::epics::{
    EpicChange, EpicTrash, EpicView, NewEpic, create_epic, project_epic_view, project_epics, set_epic_deleted_at,
    update_epic,
};
use crate::actions::projects::{ProjectScope, find_project};
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[derive(Deserialize)]
pub struct ProjectParams {
    slug: SlugParam,
    project_id: Uuid,
}

#[derive(Deserialize)]
pub struct EpicParams {
    pub slug: SlugParam,
    pub project_id: Uuid,
    pub epic_id: Uuid,
}

#[laravel::query]
pub struct EpicListFilters {
    #[default]
    trashed: EpicTrash,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
    Query(filters): Query<EpicListFilters>,
) -> laravel::Result<Json<Vec<EpicView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let project = find_project(workspace.id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(project_epics(workspace.id, project.id, filters.trashed).await?))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(EpicParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
    }): Params<EpicParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<EpicView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if !scope.allows(project_id) {
        return Err(laravel::abort(404));
    }

    Ok(Json(project_epic_view(workspace.id, project_id, epic_id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
    Valid(input): Valid<NewEpic>,
) -> laravel::Result<Created<EpicView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Created(create_epic(workspace.id, user.id, project_id, input).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(EpicParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
    }): Params<EpicParams>,
    Valid(change): Valid<EpicChange>,
) -> laravel::Result<Json<EpicView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(
        update_epic(workspace.id, user.id, project_id, epic_id, change).await?,
    ))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(EpicParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
    }): Params<EpicParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    set_epic_deleted_at(workspace.id, user.id, project_id, epic_id, Some(laravel::now().into())).await?;

    Ok(NoContent)
}

pub async fn restore(
    Authenticated(user): Authenticated<User>,
    Params(EpicParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
    }): Params<EpicParams>,
) -> laravel::Result<Json<EpicView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(
        set_epic_deleted_at(workspace.id, user.id, project_id, epic_id, None).await?,
    ))
}
