use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use super::apps::{AppParams, workspace_id};
use crate::actions::delivery_statuses::{
    DeliveryStatusChange, DeliveryStatusRemoval, DeliveryStatusView, NewDeliveryStatus, create_delivery_status,
    delete_delivery_status, delivery_status_rows, update_delivery_status,
};
use crate::http::handlers::workspaces::SlugParam;
use crate::models::User;

#[derive(Deserialize)]
pub struct DeliveryStatusParams {
    slug: SlugParam,
    project_id: Uuid,
    app_id: Uuid,
    status_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<AppParams>,
) -> laravel::Result<Json<Vec<DeliveryStatusView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Json(
        delivery_status_rows(workspace_id, params.project_id, params.app_id).await?,
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<AppParams>,
    Valid(input): Valid<NewDeliveryStatus>,
) -> laravel::Result<Created<DeliveryStatusView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Created(
        create_delivery_status(workspace_id, params.project_id, params.app_id, input).await?,
    ))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<DeliveryStatusParams>,
    Valid(input): Valid<DeliveryStatusChange>,
) -> laravel::Result<Json<DeliveryStatusView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Json(
        update_delivery_status(workspace_id, params.project_id, params.app_id, params.status_id, input).await?,
    ))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<DeliveryStatusParams>,
    Valid(input): Valid<DeliveryStatusRemoval>,
) -> laravel::Result<NoContent> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    delete_delivery_status(
        workspace_id,
        params.project_id,
        params.app_id,
        params.status_id,
        user.id,
        input.move_to,
    )
    .await?;
    Ok(NoContent)
}
