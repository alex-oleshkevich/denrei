use laravel::http::Created;
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use crate::actions::apps::{
    APP_HISTORY_LIMIT, AppHistoryRow, AppName, AppView, SetVersion, app_history, app_rows, save_app, set_app_version,
};
use crate::actions::projects::find_project;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[derive(Deserialize)]
pub struct ProjectParams {
    pub slug: SlugParam,
    pub project_id: Uuid,
}

#[derive(Deserialize)]
pub struct AppParams {
    slug: SlugParam,
    project_id: Uuid,
    app_id: Uuid,
}

pub(super) async fn workspace_id(slug: &SlugParam, user_id: Uuid) -> laravel::Result<Uuid> {
    let (workspace, _) = active_membership(&slug.0, user_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    Ok(workspace.id)
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
) -> laravel::Result<Json<Vec<AppView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    find_project(workspace_id, params.project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    Ok(Json(
        app_rows(workspace_id, Some(params.project_id), None, None, 0).await?,
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
    Valid(input): Valid<AppName>,
) -> laravel::Result<Created<AppView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Created(save_app(workspace_id, params.project_id, None, input).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<AppParams>,
    Valid(input): Valid<AppName>,
) -> laravel::Result<Json<AppView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Json(
        save_app(workspace_id, params.project_id, Some(params.app_id), input).await?,
    ))
}

pub async fn versions(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<AppParams>,
) -> laravel::Result<Json<Vec<AppHistoryRow>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Json(
        app_history(workspace_id, params.project_id, params.app_id, APP_HISTORY_LIMIT, 0).await?,
    ))
}

pub async fn set_version(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<AppParams>,
    Valid(input): Valid<SetVersion>,
) -> laravel::Result<Json<AppView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Json(
        set_app_version(workspace_id, params.project_id, params.app_id, user.id, input).await?,
    ))
}
