use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::actions::members::manager;
use crate::actions::webhook_deliveries::{DeliveryDetail, delivery_detail, delivery_views, resend, send_test};
use crate::actions::webhooks::{
    CreatedWebhook, NewWebhook, WebhookChange, WebhookView, create_webhook, delete_webhook, replace_secret,
    update_webhook, webhook_view, webhook_views,
};
use crate::http::handlers::workspaces::SlugParam;
use crate::models::User;

#[derive(Deserialize)]
pub struct WebhookParams {
    slug: SlugParam,
    webhook_id: Uuid,
}

#[derive(Deserialize)]
pub struct DeliveryParams {
    slug: SlugParam,
    webhook_id: Uuid,
    delivery_id: Uuid,
}

#[laravel::query]
pub struct DeliveryQuery {
    cursor: Option<Uuid>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<WebhookView>>> {
    let (workspace, _) = manager(&user, &slug).await?;

    Ok(Json(webhook_views(workspace.id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewWebhook>,
) -> laravel::Result<Created<CreatedWebhook>> {
    let (workspace, _) = manager(&user, &slug).await?;

    Ok(Created(create_webhook(workspace.id, user.id, input).await?))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(WebhookParams {
        slug: SlugParam(slug),
        webhook_id,
    }): Params<WebhookParams>,
) -> laravel::Result<Json<WebhookView>> {
    let (workspace, _) = manager(&user, &slug).await?;

    Ok(Json(webhook_view(workspace.id, webhook_id).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(WebhookParams {
        slug: SlugParam(slug),
        webhook_id,
    }): Params<WebhookParams>,
    Valid(change): Valid<WebhookChange>,
) -> laravel::Result<Json<WebhookView>> {
    let (workspace, _) = manager(&user, &slug).await?;

    Ok(Json(update_webhook(workspace.id, webhook_id, change).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(WebhookParams {
        slug: SlugParam(slug),
        webhook_id,
    }): Params<WebhookParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = manager(&user, &slug).await?;
    delete_webhook(workspace.id, webhook_id).await?;

    Ok(NoContent)
}

pub async fn secret(
    Authenticated(user): Authenticated<User>,
    Params(WebhookParams {
        slug: SlugParam(slug),
        webhook_id,
    }): Params<WebhookParams>,
) -> laravel::Result<Json<Value>> {
    let (workspace, _) = manager(&user, &slug).await?;
    let secret = replace_secret(workspace.id, webhook_id).await?;

    Ok(Json(json!({ "secret": secret })))
}

pub async fn test(
    Authenticated(user): Authenticated<User>,
    Params(WebhookParams {
        slug: SlugParam(slug),
        webhook_id,
    }): Params<WebhookParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = manager(&user, &slug).await?;
    send_test(workspace.id, webhook_id, user.id).await?;

    Ok(NoContent)
}

pub async fn deliveries(
    Authenticated(user): Authenticated<User>,
    Params(WebhookParams {
        slug: SlugParam(slug),
        webhook_id,
    }): Params<WebhookParams>,
    Query(query): Query<DeliveryQuery>,
) -> laravel::Result<Json<Value>> {
    let (workspace, _) = manager(&user, &slug).await?;
    let (deliveries, next_cursor) = delivery_views(workspace.id, webhook_id, query.cursor).await?;

    Ok(Json(
        json!({ "items": deliveries, "page": { "next_cursor": next_cursor } }),
    ))
}

pub async fn delivery(
    Authenticated(user): Authenticated<User>,
    Params(DeliveryParams {
        slug: SlugParam(slug),
        webhook_id,
        delivery_id,
    }): Params<DeliveryParams>,
) -> laravel::Result<Json<DeliveryDetail>> {
    let (workspace, _) = manager(&user, &slug).await?;

    Ok(Json(delivery_detail(workspace.id, webhook_id, delivery_id).await?))
}

pub async fn resend_delivery(
    Authenticated(user): Authenticated<User>,
    Params(DeliveryParams {
        slug: SlugParam(slug),
        webhook_id,
        delivery_id,
    }): Params<DeliveryParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = manager(&user, &slug).await?;
    resend(workspace.id, webhook_id, delivery_id, user.id).await?;

    Ok(NoContent)
}
