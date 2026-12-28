use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use super::apps::workspace_id;
use super::projects::ProjectParams;
use crate::actions::projects::find_project;
use crate::actions::release_statuses::{
    NewReleaseStatus, ReleaseStatusChange, ReleaseStatusRemoval, ReleaseStatusView, create_release_status,
    delete_release_status, release_status_rows, update_release_status,
};
use crate::http::handlers::workspaces::SlugParam;
use crate::models::User;

#[derive(Deserialize)]
pub struct ReleaseStatusParams {
    slug: SlugParam,
    project_id: Uuid,
    status_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
) -> laravel::Result<Json<Vec<ReleaseStatusView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    find_project(workspace_id, params.project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(release_status_rows(params.project_id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
    Valid(input): Valid<NewReleaseStatus>,
) -> laravel::Result<Created<ReleaseStatusView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Created(
        create_release_status(workspace_id, params.project_id, input).await?,
    ))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ReleaseStatusParams>,
    Valid(input): Valid<ReleaseStatusChange>,
) -> laravel::Result<Json<ReleaseStatusView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Json(
        update_release_status(workspace_id, params.project_id, params.status_id, input).await?,
    ))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ReleaseStatusParams>,
    Valid(input): Valid<ReleaseStatusRemoval>,
) -> laravel::Result<NoContent> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    delete_release_status(
        workspace_id,
        params.project_id,
        params.status_id,
        user.id,
        input.move_to,
    )
    .await?;
    Ok(NoContent)
}
