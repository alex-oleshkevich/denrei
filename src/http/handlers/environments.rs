use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::ValidRequest;
use serde::Deserialize;

use super::apps::workspace_id;
use super::projects::ProjectParams;
use super::workspaces::{SlugParam, active_membership};
use crate::actions::environments::{
    EnvironmentChange, EnvironmentView, NewEnvironment, create_environment, delete_environment, environment_rows,
    update_environment,
};
use crate::actions::projects::find_project;
use crate::http::principal::Principal;
use crate::models::{MemberPolicy, User};

#[derive(Deserialize)]
pub struct EnvironmentParams {
    slug: SlugParam,
    project_id: Uuid,
    environment_id: Uuid,
}

/// A key in an agent's hands must not edit where code runs: this needs a person's session.
async fn managed_workspace(user: &User, slug: &SlugParam, request: &Request) -> laravel::Result<Uuid> {
    let (workspace, membership) = active_membership(&slug.0, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if request.extension::<Principal>().is_some() {
        return Err(laravel::abort(403));
    }
    user.authorize(MemberPolicy::manage, &membership).await?;

    Ok(workspace.id)
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
) -> laravel::Result<Json<Vec<EnvironmentView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    find_project(workspace_id, params.project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(environment_rows(workspace_id, params.project_id, None).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
    request: ValidRequest<NewEnvironment>,
) -> laravel::Result<Created<EnvironmentView>> {
    let (input, request) = request.into_parts();
    let workspace_id = managed_workspace(&user, &params.slug, &request).await?;

    Ok(Created(
        create_environment(workspace_id, params.project_id, input).await?,
    ))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<EnvironmentParams>,
    request: ValidRequest<EnvironmentChange>,
) -> laravel::Result<Json<EnvironmentView>> {
    let (change, request) = request.into_parts();
    let workspace_id = managed_workspace(&user, &params.slug, &request).await?;

    Ok(Json(
        update_environment(workspace_id, params.project_id, params.environment_id, change).await?,
    ))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<EnvironmentParams>,
    request: Request,
) -> laravel::Result<NoContent> {
    let workspace_id = managed_workspace(&user, &params.slug, &request).await?;
    delete_environment(workspace_id, params.project_id, params.environment_id, user.id).await?;

    Ok(NoContent)
}
