use laravel::http::{Created, StatusCode};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use super::apps::workspace_id;
use super::projects::ProjectParams;
use super::workspaces::SlugParam;
use crate::actions::deployments::{
    DeploymentFilter, DeploymentReport, DeploymentView, DeploymentsPage, deployment_view, deployments_page,
    report_deployment, report_progress,
};
use crate::actions::projects::find_project;
use crate::models::User;

#[derive(Deserialize)]
pub struct DeploymentParams {
    slug: SlugParam,
    project_id: Uuid,
    deployment_id: Uuid,
}

#[laravel::query]
pub struct DeploymentQuery {
    environment_id: Option<Uuid>,
    cursor: Option<Uuid>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
    Query(query): Query<DeploymentQuery>,
) -> laravel::Result<Json<DeploymentsPage>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    find_project(workspace_id, params.project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let filter = DeploymentFilter {
        environment_id: query.environment_id,
        cursor: query.cursor,
    };

    Ok(Json(deployments_page(workspace_id, params.project_id, filter).await?))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<DeploymentParams>,
) -> laravel::Result<Json<DeploymentView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        deployment_view(workspace_id, params.project_id, params.deployment_id).await?,
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
    Valid(report): Valid<DeploymentReport>,
) -> laravel::Result<Response> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let deployment = report_deployment(workspace_id, params.project_id, user.id, report).await?;

    Ok(match deployment {
        Some(deployment) => Created(deployment).into_response(),
        None => StatusCode::NO_CONTENT.into_response(),
    })
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<DeploymentParams>,
    Valid(report): Valid<DeploymentReport>,
) -> laravel::Result<Json<DeploymentView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        report_progress(workspace_id, params.project_id, params.deployment_id, user.id, report).await?,
    ))
}
