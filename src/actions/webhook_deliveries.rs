use std::time::Duration;

use denrei_client::guarded::{check_url as check_guarded_url, guarded_client};
use hmac::{Hmac, KeyInit, Mac};
use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::queue;
use laravel::rate_limit::{self, Limit};
use laravel::str::{Uuid, uuid};
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::Serialize;
use serde_json::{Value, json};
use sha2::Sha256;

use crate::actions::activity::{TEXT_EDIT_WINDOW_MINUTES, TEXT_EDITS};
use crate::actions::members::lock_workspace;
use crate::actions::webhook_messages::{direct_message, message};
use crate::actions::webhooks::{ALL_EVENTS, EVENTS, allow_private_urls, event_name, find_webhook, webhook_change};
use crate::jobs::send_webhook::SendWebhook;
use crate::models::{Activity, Webhook, WebhookDelivery, WebhookDeliveryState, Workspace};
use crate::sync::{Action, record_change};

const SEND_TIMEOUT: Duration = Duration::from_secs(10);
const ATTEMPTS: u32 = 7;
const DAYS_BEFORE_TURNING_OFF: i64 = 3;
const RETENTION_DAYS: i64 = 7;
const DELIVERIES_PER_PAGE: usize = 50;
const TEXT_SAVE_SECONDS: i64 = 30;
const LOST_AFTER_MINUTES: i64 = 2;
const REQUEUED_AT_ONCE: i64 = 1000;
const LAST_HTTP_STATUS: i16 = 599;
const SENDS_PER_MINUTE: u32 = 10;

#[derive(db::FromRow)]
struct QueuedDelivery {
    id: Uuid,
    event: String,
}

#[derive(db::FromRow, Serialize)]
pub struct DeliveryView {
    delivery_id: Uuid,
    event: String,
    state: WebhookDeliveryState,
    attempts: i32,
    http_status: Option<i16>,
    error: Option<String>,
    created_at: Timestamp,
    last_attempt_at: Option<Timestamp>,
}

#[derive(Serialize)]
pub struct DeliveryDetail {
    #[serde(flatten)]
    delivery: DeliveryView,
    body: Option<String>,
}

pub async fn has_webhook(workspace_id: Uuid) -> laravel::Result<bool> {
    Webhook::query()
        .filter(Webhook::workspace_id.eq(workspace_id) & Webhook::is_enabled.eq(true))
        .exists()
        .await
}

/// Runs inside the transaction of the change, so a rollback removes the deliveries too.
pub async fn queue_deliveries(workspace_id: Uuid, activity_ids: Vec<Uuid>) -> laravel::Result<()> {
    if !has_webhook(workspace_id).await? {
        return Ok(());
    }

    let events: Vec<(Uuid, String)> = Activity::query()
        .filter(Activity::workspace_id.eq(workspace_id) & Activity::id.is_in(activity_ids))
        .get()
        .await?
        .iter()
        // This row says that an agent woke. The sync of the pull request sends the event for every failure.
        .filter(|activity| activity.kind != "pull_request.ci_failed")
        .map(|activity| (activity.id, event_name(&activity.kind, &activity.data)))
        .collect();
    let events = db::Json(events);
    let now = laravel::now().timestamp();
    let deliveries = db::query!(
        "INSERT INTO webhook_deliveries (id, webhook_id, activity_id, event, state, created_at) \
         SELECT gen_random_uuid(), webhooks.id, activity.id, named.event, 'queued', {now} \
         FROM (SELECT (value->>0)::uuid AS activity_id, value->>1 AS event FROM jsonb_array_elements({events}::jsonb)) named \
         JOIN activity ON activity.id = named.activity_id AND activity.workspace_id = {workspace_id} \
         LEFT JOIN issues ON issues.id = activity.issue_id AND issues.workspace_id = activity.workspace_id \
         LEFT JOIN epics ON epics.id = activity.epic_id AND epics.workspace_id = activity.workspace_id \
         LEFT JOIN releases ON releases.id = activity.release_id AND releases.workspace_id = activity.workspace_id \
         LEFT JOIN pages ON pages.id = activity.page_id AND pages.workspace_id = activity.workspace_id \
         JOIN webhooks ON webhooks.workspace_id = {workspace_id} AND webhooks.is_enabled \
          AND (webhooks.events @> to_jsonb(named.event) OR webhooks.events @> '\"*\"') \
          AND (webhooks.all_projects OR EXISTS ( \
               SELECT 1 FROM webhook_projects WHERE webhook_projects.webhook_id = webhooks.id \
                AND webhook_projects.project_id \
                    = COALESCE(issues.project_id, epics.project_id, releases.project_id, pages.project_id))) \
         RETURNING id, event"
    )
    .select_as::<QueuedDelivery>()
    .await?;

    dispatch_after_commit(deliveries).await
}

/// For an event without an activity row, such as a deleted environment. Runs inside the transaction of the change.
pub async fn queue_event(
    workspace_id: Uuid,
    project_id: Uuid,
    actor_id: Uuid,
    event: &str,
    fields: Value,
) -> laravel::Result<()> {
    debug_assert!(EVENTS.contains(&event), "add {event} to EVENTS");
    let webhook_ids = db::query!(
        "SELECT id FROM webhooks WHERE workspace_id = {workspace_id} AND is_enabled \
          AND (events @> to_jsonb({event}::text) OR events @> '\"*\"') \
          AND (all_projects OR EXISTS ( \
               SELECT 1 FROM webhook_projects WHERE webhook_id = webhooks.id AND project_id = {project_id}))"
    )
    .select_as::<Uuid>()
    .await?;
    if webhook_ids.is_empty() {
        return Ok(());
    }

    let mut body = direct_message(workspace_id, project_id, actor_id, event, fields).await?;
    let mut deliveries = Vec::with_capacity(webhook_ids.len());
    for webhook_id in webhook_ids {
        let delivery_id = uuid();
        body["id"] = json!(delivery_id);
        create!(WebhookDelivery {
            id: delivery_id,
            webhook_id,
            event,
            body: Some(body.to_string()),
            state: WebhookDeliveryState::Queued,
        })
        .await?;
        deliveries.push(QueuedDelivery {
            id: delivery_id,
            event: event.to_owned(),
        });
    }

    dispatch_after_commit(deliveries).await
}

/// The change is saved by then, so its author gets no error: `requeue_lost_deliveries` finds what was not queued.
async fn dispatch_after_commit(deliveries: Vec<QueuedDelivery>) -> laravel::Result<()> {
    db::after_commit(async move || {
        if let Err(error) = dispatch(deliveries).await {
            tracing::error!(error = %format_args!("{error:#}"), "could not queue webhook deliveries");
        }

        Ok(())
    })
    .await
}

async fn dispatch(deliveries: Vec<QueuedDelivery>) -> laravel::Result<()> {
    let (text_edits, others): (Vec<_>, Vec<_>) = deliveries
        .into_iter()
        .partition(|delivery| TEXT_EDITS.contains(&delivery.event.as_str()));

    queue::bulk(others.into_iter().map(|delivery| SendWebhook {
        delivery_id: delivery.id,
        earlier_attempts: 0,
    }))
    .await?;
    for delivery in text_edits {
        SendWebhook {
            delivery_id: delivery.id,
            earlier_attempts: 0,
        }
        .dispatch()
        .delay(TEXT_EDIT_WINDOW_MINUTES.minutes().seconds(TEXT_SAVE_SECONDS))
        .await?;
    }

    Ok(())
}

pub async fn requeue_lost_deliveries() -> laravel::Result<()> {
    let queue = queue::manager();
    let waiting = queue.sizes(queue.default_connection(), "webhooks").await?;
    // The worker is behind, so an untried delivery most likely still has its job.
    if waiting.is_some_and(|sizes| sizes.pending > 0) {
        return Ok(());
    }

    let lost_before = laravel::now().minus(LOST_AFTER_MINUTES.minutes());
    let lost_text_before = lost_before
        .minus(TEXT_EDIT_WINDOW_MINUTES.minutes().seconds(TEXT_SAVE_SECONDS))
        .timestamp();
    let lost_before = lost_before.timestamp();
    let text_edits = db::Json(TEXT_EDITS);
    let deliveries = db::query!(
        "SELECT id, attempts FROM webhook_deliveries \
         WHERE state = 'queued' AND last_attempt_at IS NULL AND created_at < {lost_before} \
           AND (created_at < {lost_text_before} OR NOT {text_edits}::jsonb @> to_jsonb(event)) \
         ORDER BY created_at LIMIT {REQUEUED_AT_ONCE}"
    )
    .select_as::<(Uuid, i32)>()
    .await?;

    let mut jobs = Vec::with_capacity(deliveries.len());
    for (delivery_id, attempts) in deliveries {
        jobs.push(SendWebhook {
            delivery_id,
            earlier_attempts: u32::try_from(attempts)?,
        });
    }
    queue::bulk(jobs).await?;

    Ok(())
}

pub async fn delete_old_deliveries() -> laravel::Result<()> {
    let cutoff = laravel::now().minus(RETENTION_DAYS.days()).timestamp();
    WebhookDelivery::query()
        .filter(WebhookDelivery::created_at.lt(cutoff))
        .delete()
        .await?;

    Ok(())
}

fn attempt_limit(event: &str) -> u32 {
    match event {
        "webhook.test" => 1,
        _ => ATTEMPTS,
    }
}

/// An error makes the queue try again later. The last attempt ends without one, or a dead receiver fills `failed_jobs`.
pub async fn send_delivery(delivery_id: Uuid, earlier_attempts: u32, attempt: u32) -> laravel::Result<()> {
    let Some(mut delivery) = claim(delivery_id, earlier_attempts + attempt).await? else {
        return Ok(());
    };
    let webhook = Webhook::find_or_fail(delivery.webhook_id).await?;
    let is_deleted = Workspace::find_or_fail(webhook.workspace_id)
        .await?
        .deleted_at
        .is_some();
    let stopped = if is_deleted {
        Some("The workspace was deleted.")
    } else {
        (!webhook.is_enabled).then_some("The webhook was turned off.")
    };
    if let Some(error) = stopped {
        update!(delivery {
            state: WebhookDeliveryState::Failed,
            error: Some(error.to_owned())
        })
        .await?;
        return Ok(());
    }

    let body = match &delivery.body {
        Some(body) => body.clone(),
        None => message(&webhook, &delivery).await?,
    };
    if !subscribed(&webhook, &delivery, &body).await? {
        update!(delivery {
            state: WebhookDeliveryState::Failed,
            error: Some("The event is outside this webhook's subscription.".to_owned())
        })
        .await?;
        return Ok(());
    }
    if delivery.body.is_none() {
        update!(delivery {
            body: Some(body.clone())
        })
        .await?;
    }
    let (http_status, error) = post(&webhook, &delivery, body).await?;

    let is_delivered = error.is_none();
    let is_last = attempt >= attempt_limit(&delivery.event);
    let state = match (is_delivered, is_last) {
        (true, _) => WebhookDeliveryState::Delivered,
        (false, true) => WebhookDeliveryState::Failed,
        (false, false) => WebhookDeliveryState::Queued,
    };
    tracing::info!(%delivery_id, http_status, attempt, ?state, "webhook sent");

    // Send again or a second job may have started a newer attempt while this one waited for its answer.
    let this_attempt = WebhookDelivery::query().filter(
        WebhookDelivery::id.eq(delivery_id)
            & WebhookDelivery::state.eq(WebhookDeliveryState::Queued)
            & WebhookDelivery::attempts.eq(delivery.attempts)
            & WebhookDelivery::last_attempt_at.eq(delivery.last_attempt_at),
    );
    let recorded = update!(this_attempt {
        state,
        http_status,
        error: error.clone()
    })
    .await?;
    if recorded == 0 {
        return Ok(());
    }
    record_health(&webhook, is_delivered).await?;

    match error {
        Some(error) if !is_last => Err(laravel::Error::msg(error)),
        _ => Ok(()),
    }
}

async fn subscribed(webhook: &Webhook, delivery: &WebhookDelivery, body: &str) -> laravel::Result<bool> {
    if delivery.event == "webhook.test" {
        return Ok(true);
    }
    let is_chosen = |event: &String| *event == delivery.event || event == ALL_EVENTS;
    if !webhook.events.iter().any(is_chosen) {
        return Ok(false);
    }
    if webhook.all_projects {
        return Ok(true);
    }

    // Both the page and the subscription can change while a saved message awaits a retry.
    let payload: serde_json::Value = serde_json::from_str(body)?;
    let Some(project_id) = payload["project"]["id"].as_str().and_then(|id| id.parse::<Uuid>().ok()) else {
        return Ok(false);
    };
    let activity_id = delivery.activity_id;
    let allowed = db::query!(
        "WITH allowed AS (SELECT project_id FROM webhook_projects WHERE webhook_id = {webhook.id})
         SELECT {project_id}::uuid IN (SELECT project_id FROM allowed) AND ({activity_id}::uuid IS NULL OR EXISTS (
             SELECT 1 FROM activity a
             WHERE a.workspace_id = {webhook.workspace_id} AND a.id = {activity_id}
               AND (a.page_id IS NULL OR EXISTS (
                   SELECT 1 FROM pages p WHERE p.id = a.page_id AND p.project_id IN (SELECT project_id FROM allowed)))
               AND (a.kind <> 'page.moved' OR (
                   (a.data->'from'->>'project_id')::uuid IN (SELECT project_id FROM allowed)
                   AND (a.data->'to'->>'project_id')::uuid IN (SELECT project_id FROM allowed)))
               AND (a.kind NOT LIKE 'relation.%' OR EXISTS (
                   SELECT 1 FROM issues i WHERE i.id = (a.data->>'issue_id')::uuid
                     AND i.project_id IN (SELECT project_id FROM allowed)))))"
    )
    .scalar::<bool>()
    .await?;

    Ok(allowed.unwrap_or_default())
}

/// A delivery can have two jobs after a requeue or Send again. Only the first to reach an attempt number makes it.
async fn claim(delivery_id: Uuid, attempt: u32) -> laravel::Result<Option<WebhookDelivery>> {
    let now = laravel::now().timestamp();
    let attempt = i32::try_from(attempt)?;
    let claimed = db::query!(
        "UPDATE webhook_deliveries SET attempts = {attempt}, last_attempt_at = {now} \
         WHERE id = {delivery_id} AND state = 'queued' AND attempts < {attempt}"
    )
    .update()
    .await?;
    if claimed == 0 {
        return Ok(None);
    }

    WebhookDelivery::find(delivery_id).await
}

/// The answer's status, and our own sentence when it was not a success: the client's errors can hold the address.
async fn post(
    webhook: &Webhook,
    delivery: &WebhookDelivery,
    body: String,
) -> laravel::Result<(Option<i16>, Option<String>)> {
    let failed = |error: &str| Ok((None, Some(error.to_owned())));
    let allow_private_urls = allow_private_urls();
    // The client checks names when it resolves them, but never an IP address in the URL.
    if check_guarded_url(&webhook.url, allow_private_urls).is_err() {
        return failed("Denrei is not allowed to connect to this address.");
    }

    let timestamp = laravel::now().timestamp().as_second();
    let answer = guarded_client(allow_private_urls)?
        .post(&webhook.url)
        .timeout(SEND_TIMEOUT)
        .header("content-type", "application/json")
        .header("user-agent", "Denrei")
        .header(
            "idempotency-key",
            delivery.activity_id.unwrap_or(delivery.id).to_string(),
        )
        .header("denrei-event", &delivery.event)
        .header("denrei-timestamp", timestamp)
        .header("denrei-signature", signature(&webhook.secret, timestamp, &body)?)
        .body(body)
        .send()
        .await;

    match answer {
        Ok(answer) => {
            let status = answer.status();
            let error = (!status.is_success()).then(|| format!("The server answered with {}.", status.as_u16()));
            let http_status = i16::try_from(status.as_u16())
                .ok()
                .filter(|code| *code <= LAST_HTTP_STATUS);
            Ok((http_status, error))
        }
        Err(error) if error.is_timeout() => failed("The server did not answer within 10 seconds."),
        Err(_) => failed("The server could not be reached."),
    }
}

fn signature(secret: &str, timestamp: i64, body: &str) -> laravel::Result<String> {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes())?;
    mac.update(format!("{timestamp}.{body}").as_bytes());

    Ok(format!("v1={}", hex::encode(mac.finalize().into_bytes())))
}

enum Health {
    Unchanged,
    Recovered,
    Failing,
    TurnOff,
}

fn health_after(webhook: &Webhook, sent: &Webhook, is_delivered: bool) -> Health {
    let limit = laravel::now().minus(DAYS_BEFORE_TURNING_OFF.days()).timestamp();

    match (is_delivered, webhook.failing_since) {
        _ if !webhook.is_enabled || webhook.url != sent.url => Health::Unchanged,
        (true, Some(_)) => Health::Recovered,
        (false, None) => Health::Failing,
        (false, Some(since)) if since <= limit => Health::TurnOff,
        _ => Health::Unchanged,
    }
}

async fn record_health(sent: &Webhook, is_delivered: bool) -> laravel::Result<()> {
    // Read again: another delivery or an edit may have changed the webhook while this one was on its way.
    let now = Webhook::find(sent.id).await?;
    if now.is_none_or(|webhook| matches!(health_after(&webhook, sent, is_delivered), Health::Unchanged)) {
        return Ok(());
    }

    db::transaction(async |tx| {
        lock_workspace(sent.workspace_id).await?;
        let Some(mut webhook) = Webhook::find(sent.id).await? else {
            return Ok(());
        };
        match health_after(&webhook, sent, is_delivered) {
            Health::Unchanged => return Ok(()),
            Health::Recovered => update!(webhook { failing_since: None }).await?,
            Health::Failing => {
                let now = laravel::now().timestamp();
                update!(webhook {
                    failing_since: Some(now)
                })
                .await?;
            }
            Health::TurnOff => {
                let reason = format!("No event was delivered for {DAYS_BEFORE_TURNING_OFF} days.");
                update!(webhook {
                    is_enabled: false,
                    disabled_reason: Some(reason)
                })
                .await?;
            }
        }
        record_change(tx, webhook.workspace_id, &[webhook_change(webhook.id, Action::Update)]).await?;

        Ok(())
    })
    .await
}

/// For a job that ended without an answer, such as one whose worker died on the last attempt.
pub async fn give_up(delivery_id: Uuid) -> laravel::Result<()> {
    let deliveries = WebhookDelivery::query()
        .filter(WebhookDelivery::id.eq(delivery_id) & WebhookDelivery::state.eq(WebhookDeliveryState::Queued));
    update!(deliveries {
        state: WebhookDeliveryState::Failed,
        error: Some("Denrei could not send this event.".to_owned())
    })
    .await?;

    Ok(())
}

async fn find_enabled_webhook(workspace_id: Uuid, webhook_id: Uuid) -> laravel::Result<Webhook> {
    let webhook = find_webhook(workspace_id, webhook_id).await?;
    if !webhook.is_enabled {
        return Err(InvalidInput::new()
            .with("is_enabled", "Turn the webhook on first.")
            .into());
    }

    Ok(webhook)
}

async fn take_send_quota(user_id: Uuid) -> laravel::Result<()> {
    rate_limit::attempt(&format!("webhook-sends:{user_id}"), Limit::per_minute(SENDS_PER_MINUTE)).await??;

    Ok(())
}

pub async fn send_test(workspace_id: Uuid, webhook_id: Uuid, user_id: Uuid) -> laravel::Result<()> {
    take_send_quota(user_id).await?;
    let webhook = find_enabled_webhook(workspace_id, webhook_id).await?;
    let delivery = create!(WebhookDelivery {
        webhook_id: webhook.id,
        event: "webhook.test",
        state: WebhookDeliveryState::Queued,
    })
    .await?;
    SendWebhook {
        delivery_id: delivery.id,
        earlier_attempts: 0,
    }
    .dispatch()
    .await?;

    Ok(())
}

pub async fn resend(workspace_id: Uuid, webhook_id: Uuid, delivery_id: Uuid, user_id: Uuid) -> laravel::Result<()> {
    take_send_quota(user_id).await?;
    let webhook = find_enabled_webhook(workspace_id, webhook_id).await?;
    let delivery = find_delivery(webhook.id, delivery_id).await?;
    // A delivery without an attempt is on its way already.
    let tried = WebhookDelivery::query().filter(WebhookDelivery::id.eq(delivery.id) & WebhookDelivery::attempts.gt(0));
    let restarted = update!(tried {
        state: WebhookDeliveryState::Queued,
        last_attempt_at: None,
        http_status: None,
        error: None
    })
    .await?;
    if restarted > 0 {
        SendWebhook {
            delivery_id,
            earlier_attempts: u32::try_from(delivery.attempts)?,
        }
        .dispatch()
        .await?;
    }

    Ok(())
}

async fn find_delivery(webhook_id: Uuid, delivery_id: Uuid) -> laravel::Result<WebhookDelivery> {
    WebhookDelivery::first_where(WebhookDelivery::webhook_id.eq(webhook_id) & WebhookDelivery::id.eq(delivery_id))
        .await?
        .ok_or_else(|| laravel::abort(404))
}

pub async fn delivery_detail(
    workspace_id: Uuid,
    webhook_id: Uuid,
    delivery_id: Uuid,
) -> laravel::Result<DeliveryDetail> {
    let webhook = find_webhook(workspace_id, webhook_id).await?;
    let delivery = find_delivery(webhook.id, delivery_id).await?;

    Ok(DeliveryDetail {
        body: delivery.body,
        delivery: DeliveryView {
            delivery_id: delivery.id,
            event: delivery.event,
            state: delivery.state,
            attempts: delivery.attempts,
            http_status: delivery.http_status,
            error: delivery.error,
            created_at: delivery.created_at,
            last_attempt_at: delivery.last_attempt_at,
        },
    })
}

/// Newest first, with the id of the last row as the cursor of the next page.
pub async fn delivery_views(
    workspace_id: Uuid,
    webhook_id: Uuid,
    after: Option<Uuid>,
) -> laravel::Result<(Vec<DeliveryView>, Option<Uuid>)> {
    let webhook_id = find_webhook(workspace_id, webhook_id).await?.id;
    let limit = i64::try_from(DELIVERIES_PER_PAGE + 1)?;
    let mut deliveries = db::query!(
        "SELECT id AS delivery_id, event, state, attempts, http_status, error, created_at, last_attempt_at \
         FROM webhook_deliveries WHERE webhook_id = {webhook_id} \
          AND ({after}::uuid IS NULL OR (created_at, id) < ( \
               SELECT created_at, id FROM webhook_deliveries WHERE id = {after} AND webhook_id = {webhook_id})) \
         ORDER BY created_at DESC, id DESC LIMIT {limit}"
    )
    .select_as::<DeliveryView>()
    .await?;

    let has_more = deliveries.len() > DELIVERIES_PER_PAGE;
    deliveries.truncate(DELIVERIES_PER_PAGE);
    let next_cursor = deliveries
        .last()
        .filter(|_| has_more)
        .map(|delivery| delivery.delivery_id);

    Ok((deliveries, next_cursor))
}
