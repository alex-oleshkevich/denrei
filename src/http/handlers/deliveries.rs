use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use super::apps::workspace_id;
use super::projects::ProjectParams;
use super::workspaces::SlugParam;
use crate::actions::deliveries::{DeliveryReply, DeliveryReport, DeliveryUpdate, report_delivery, update_delivery};
use crate::actions::releases::ReleaseDetail;
use crate::models::User;

#[derive(Deserialize)]
pub struct DeliveryParams {
    slug: SlugParam,
    project_id: Uuid,
    release_id: Uuid,
    app_id: Uuid,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
    Valid(report): Valid<DeliveryReport>,
) -> laravel::Result<Json<DeliveryReply>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Json(
        report_delivery(workspace_id, params.project_id, user.id, report).await?,
    ))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<DeliveryParams>,
    Valid(input): Valid<DeliveryUpdate>,
) -> laravel::Result<Json<ReleaseDetail>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let (project_id, release_id, app_id) = (params.project_id, params.release_id, params.app_id);
    Ok(Json(
        update_delivery(workspace_id, project_id, release_id, app_id, user.id, input).await?,
    ))
}
