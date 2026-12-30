use laravel::str::Uuid;
use laravel::validation::{Sometimes, Validate};
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::{Caller, Denrei, ToolError, ToolResult, invalid, parse_id, parse_optional_id, pick, present, reply};
use crate::actions::projects::{ProjectScope, list_projects};
use crate::actions::webhook_deliveries::{delivery_detail, delivery_views, resend, send_test};
use crate::actions::webhooks::{
    EVENTS, NewWebhook, WebhookChange, create_webhook, delete_webhook, replace_secret, update_webhook, webhook_views,
};

#[derive(Deserialize, schemars::JsonSchema)]
struct WebhookCreateParams {
    name: String,
    /// The https address that receives the events.
    url: String,
    /// Event names from `webhook_list`, or `*` for every event, also ones added later.
    events: Vec<String>,
    /// Project keys; omit for every project and the wiki.
    projects: Option<Vec<String>>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct WebhookUpdateParams {
    /// The webhook id from `webhook_list`.
    webhook_id: String,
    name: Option<String>,
    /// The https address that receives the events.
    url: Option<String>,
    /// Event names from `webhook_list`, or `*` for every event; replaces the webhook's events.
    events: Option<Vec<String>>,
    /// Project keys; replaces the webhook's projects.
    projects: Option<Vec<String>>,
    /// `true` covers every project and the wiki. Give this or projects.
    all_projects: Option<bool>,
    /// `false` turns the webhook off; `true` turns it on.
    is_enabled: Option<bool>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct WebhookIdParams {
    /// The webhook id from `webhook_list`.
    webhook_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct WebhookDeliveriesParams {
    /// The webhook id from `webhook_list`.
    webhook_id: String,
    /// The `next_cursor` of the previous reply.
    cursor: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct WebhookDeliveryParams {
    /// The webhook id from `webhook_list`.
    webhook_id: String,
    /// The delivery id from `webhook_deliveries`.
    delivery_id: String,
}

async fn ensure_webhook_manager(caller: &Caller) -> Result<(), ToolError> {
    if caller.projects != ProjectScope::All {
        return Err(invalid(
            "This connection works in some projects only. Webhooks belong to the whole workspace.",
        ));
    }

    caller.ensure_manager().await
}

async fn project_ids(caller: &Caller, keys: &[String]) -> Result<Vec<Uuid>, ToolError> {
    let projects = list_projects(caller.workspace_id, &caller.projects).await?;

    keys.iter()
        .map(|key| pick(&projects, key, "project", |project| &project.key).map(|project| project.id))
        .collect()
}

#[tool_router(router = webhook_router, vis = "pub(super)")]
impl Denrei {
    #[tool(
        description = "List the workspace's outgoing webhooks and the event names a webhook can subscribe to. Webhook tools need an owner or admin.",
        annotations(read_only_hint = true)
    )]
    async fn webhook_list(&self, caller: Caller) -> ToolResult {
        ensure_webhook_manager(&caller).await?;

        reply(json!({ "webhooks": webhook_views(caller.workspace_id).await?, "events": EVENTS }))
    }

    #[tool(
        description = "Create a webhook that posts the chosen events to an address as signed JSON. Only this reply holds the signing secret."
    )]
    async fn webhook_create(&self, Parameters(params): Parameters<WebhookCreateParams>, caller: Caller) -> ToolResult {
        ensure_webhook_manager(&caller).await?;
        let input = NewWebhook {
            name: params.name.trim().to_owned(),
            url: params.url.trim().to_owned(),
            events: params.events,
            project_ids: match &params.projects {
                Some(keys) => Some(project_ids(&caller, keys).await?),
                None => None,
            },
        };
        input.validate().await?;

        reply(json!({ "webhook": create_webhook(caller.workspace_id, caller.user_id, input).await? }))
    }

    #[tool(description = "Update a webhook, or turn it on or off; omitted fields stay as they are.")]
    async fn webhook_update(&self, Parameters(params): Parameters<WebhookUpdateParams>, caller: Caller) -> ToolResult {
        ensure_webhook_manager(&caller).await?;
        let project_ids = match (params.all_projects, &params.projects) {
            (None, None) => Sometimes::Missing,
            (None | Some(false), Some(keys)) => Sometimes::Present(Some(project_ids(&caller, keys).await?)),
            (Some(true), None) => Sometimes::Present(None),
            _ => return Err(invalid("Give projects, or all_projects: true.")),
        };
        let change = WebhookChange {
            name: present(params.name.map(|name| name.trim().to_owned())),
            url: present(params.url.map(|url| url.trim().to_owned())),
            events: present(params.events),
            project_ids,
            is_enabled: present(params.is_enabled),
        };
        change.validate().await?;
        let webhook_id = parse_id("webhook_id", &params.webhook_id)?;

        reply(json!({ "webhook": update_webhook(caller.workspace_id, webhook_id, change).await? }))
    }

    #[tool(description = "Delete a webhook and its delivery log for good.")]
    async fn webhook_delete(&self, Parameters(params): Parameters<WebhookIdParams>, caller: Caller) -> ToolResult {
        ensure_webhook_manager(&caller).await?;
        let webhook_id = parse_id("webhook_id", &params.webhook_id)?;
        delete_webhook(caller.workspace_id, webhook_id).await?;

        reply(json!({ "deleted": webhook_id }))
    }

    #[tool(
        description = "Replace a webhook's signing secret. The old one stops working at once, and only this reply holds the new one."
    )]
    async fn webhook_replace_secret(
        &self,
        Parameters(params): Parameters<WebhookIdParams>,
        caller: Caller,
    ) -> ToolResult {
        ensure_webhook_manager(&caller).await?;
        let webhook_id = parse_id("webhook_id", &params.webhook_id)?;

        reply(json!({ "secret": replace_secret(caller.workspace_id, webhook_id).await? }))
    }

    #[tool(description = "Send a `webhook.test` event to a webhook. Read the result with webhook_deliveries.")]
    async fn webhook_test(&self, Parameters(params): Parameters<WebhookIdParams>, caller: Caller) -> ToolResult {
        ensure_webhook_manager(&caller).await?;
        let webhook_id = parse_id("webhook_id", &params.webhook_id)?;
        send_test(caller.workspace_id, webhook_id, caller.user_id).await?;

        reply(json!({ "queued": true }))
    }

    #[tool(
        description = "List a webhook's deliveries of the last 7 days, newest first, 50 at a time.",
        annotations(read_only_hint = true)
    )]
    async fn webhook_deliveries(
        &self,
        Parameters(params): Parameters<WebhookDeliveriesParams>,
        caller: Caller,
    ) -> ToolResult {
        ensure_webhook_manager(&caller).await?;
        let webhook_id = parse_id("webhook_id", &params.webhook_id)?;
        let cursor = parse_optional_id("cursor", params.cursor.as_deref())?;
        let (deliveries, next_cursor) = delivery_views(caller.workspace_id, webhook_id, cursor).await?;

        reply(json!({ "deliveries": deliveries, "next_cursor": next_cursor }))
    }

    #[tool(
        description = "One delivery of a webhook with the body that was sent.",
        annotations(read_only_hint = true)
    )]
    async fn webhook_delivery_get(
        &self,
        Parameters(params): Parameters<WebhookDeliveryParams>,
        caller: Caller,
    ) -> ToolResult {
        ensure_webhook_manager(&caller).await?;
        let webhook_id = parse_id("webhook_id", &params.webhook_id)?;
        let delivery_id = parse_id("delivery_id", &params.delivery_id)?;

        reply(json!({ "delivery": delivery_detail(caller.workspace_id, webhook_id, delivery_id).await? }))
    }

    #[tool(description = "Send a delivery again with the same body and idempotency key.")]
    async fn webhook_resend(
        &self,
        Parameters(params): Parameters<WebhookDeliveryParams>,
        caller: Caller,
    ) -> ToolResult {
        ensure_webhook_manager(&caller).await?;
        let webhook_id = parse_id("webhook_id", &params.webhook_id)?;
        let delivery_id = parse_id("delivery_id", &params.delivery_id)?;
        resend(caller.workspace_id, webhook_id, delivery_id, caller.user_id).await?;

        reply(json!({ "queued": true }))
    }
}
