use laravel::http::NoContent;
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use crate::actions::epics::find_epic_in_project;
use crate::actions::pages::{PageSummary, attach_epic_page, detach_epic_page, epic_pages};
use crate::actions::projects::ProjectScope;
use crate::http::handlers::epics::EpicParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[derive(Deserialize)]
pub struct EpicPageParams {
    slug: SlugParam,
    project_id: Uuid,
    epic_id: Uuid,
    page_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(EpicParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
    }): Params<EpicParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<PageSummary>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let epic = find_epic_in_project(workspace.id, project_id, epic_id).await?;

    Ok(Json(epic_pages(workspace.id, epic.id, &scope).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(EpicPageParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
        page_id,
    }): Params<EpicPageParams>,
    scope: ProjectScope,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    attach_epic_page(workspace.id, user.id, project_id, epic_id, page_id, &scope).await?;

    Ok(NoContent)
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(EpicPageParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
        page_id,
    }): Params<EpicPageParams>,
    scope: ProjectScope,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    detach_epic_page(workspace.id, user.id, project_id, epic_id, page_id, &scope).await?;

    Ok(NoContent)
}
