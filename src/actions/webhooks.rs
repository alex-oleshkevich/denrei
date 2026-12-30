use laravel::db::{self, Json};
use laravel::model::{ModelList, create, update};
use laravel::str::{self, Uuid};
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;
use serde_json::Value;

use crate::actions::mcp_servers::check_url;
use crate::actions::members::lock_workspace;
use crate::actions::projects::checked_project_ids;
use crate::config::webhooks::Webhooks;
use crate::models::Webhook;
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

pub const WEBHOOKS_PER_WORKSPACE: u64 = 20;
const SECRET_LENGTH: usize = 48;

/// The settings page shows the same list from `webhooks-data.ts`; a test compares the two.
pub const EVENTS: &[&str] = &[
    "issue.created",
    "issue.deleted",
    "issue.restored",
    "issue.status_changed",
    "issue.assignee_changed",
    "issue.delegate_changed",
    "issue.title_changed",
    "issue.description_changed",
    "issue.type_changed",
    "issue.priority_changed",
    "issue.reporter_changed",
    "issue.parent_changed",
    "issue.epic_changed",
    "issue.release_changed",
    "issue.apps_changed",
    "label.added",
    "label.removed",
    "relation.added",
    "relation.removed",
    "criterion.added",
    "criterion.edited",
    "criterion.marked",
    "criterion.removed",
    "attachment.added",
    "attachment.changed",
    "attachment.removed",
    "pull_request.opened",
    "pull_request.approved",
    "pull_request.merged",
    "pull_request.closed",
    "pull_request.reopened",
    "pull_request.ci_passed",
    "pull_request.ci_failed",
    "pull_request.reviewed",
    "comment.created",
    "comment.edited",
    "comment.deleted",
    "comment.restored",
    "epic.created",
    "epic.deleted",
    "epic.restored",
    "epic.title_changed",
    "epic.description_changed",
    "epic.lead_changed",
    "epic.start_date_changed",
    "epic.target_date_changed",
    "epic.hue_changed",
    "epic.page_added",
    "epic.page_removed",
    "release.created",
    "release.deleted",
    "release.restored",
    "release.released",
    "release.notes_updated",
    "release.version_changed",
    "release.name_changed",
    "release.target_date_changed",
    "release.apps_changed",
    "release.status_changed",
    "release.issues_added",
    "release.issues_removed",
    "release.delivery_changed",
    "page.created",
    "page.deleted",
    "page.restored",
    "page.moved",
    "page.title_changed",
    "page.icon_changed",
    "page.body_changed",
    "environment.deleted",
    "deployment.started",
    "deployment.succeeded",
    "deployment.failed",
];

/// A subscription to every event, also to the ones added later.
pub const ALL_EVENTS: &str = "*";

/// `issue.changed` with the field `status_id` is the event `issue.status_changed`; other kinds are their own event.
pub fn event_name(kind: &str, data: &Value) -> String {
    match (kind.strip_suffix(".changed"), data["field"].as_str()) {
        (Some(subject), Some(field)) => {
            format!("{subject}.{}_changed", field_name(field))
        }
        _ => kind.to_owned(),
    }
}

/// `status_id` is `status` and `app_ids` is `apps` outside Denrei.
pub fn field_name(field: &str) -> String {
    field.replace("_ids", "s").replace("_id", "")
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewWebhook {
    #[validate(required, max_length(80), NoHiddenCharacters)]
    pub name: String,
    #[validate(required, max_length(2048))]
    pub url: String,
    #[validate(max_items(100))]
    pub events: Vec<String>,
    pub project_ids: Option<Vec<Uuid>>,
}

#[laravel::input(fills = Webhook)]
#[validate(authenticated)]
pub struct WebhookChange {
    #[validate(required, max_length(80), NoHiddenCharacters)]
    pub name: Sometimes<String>,
    #[validate(required, max_length(2048))]
    pub url: Sometimes<String>,
    #[fill(skip)]
    #[validate(max_items(100))]
    pub events: Sometimes<Vec<String>>,
    #[fill(skip)]
    pub project_ids: Sometimes<Option<Vec<Uuid>>>,
    pub is_enabled: Sometimes<bool>,
}

#[derive(Serialize)]
pub struct WebhookView {
    webhook_id: Uuid,
    name: String,
    url: String,
    events: Vec<String>,
    project_ids: Option<Vec<Uuid>>,
    is_enabled: bool,
    failing_since: Option<Timestamp>,
    disabled_reason: Option<String>,
}

#[derive(Serialize)]
pub struct CreatedWebhook {
    #[serde(flatten)]
    webhook: WebhookView,
    secret: String,
}

pub async fn find_webhook(workspace_id: Uuid, webhook_id: Uuid) -> laravel::Result<Webhook> {
    Webhook::first_where(Webhook::workspace_id.eq(workspace_id) & Webhook::id.eq(webhook_id))
        .await?
        .ok_or_else(|| laravel::abort(404))
}

pub async fn webhook_view(workspace_id: Uuid, webhook_id: Uuid) -> laravel::Result<WebhookView> {
    let webhook = find_webhook(workspace_id, webhook_id).await?;

    views(vec![webhook]).await?.pop().ok_or_else(|| laravel::abort(404))
}

pub async fn webhook_views(workspace_id: Uuid) -> laravel::Result<Vec<WebhookView>> {
    let webhooks = Webhook::query()
        .filter(Webhook::workspace_id.eq(workspace_id))
        .order_by(Webhook::name.asc())
        .order_by(Webhook::id.asc())
        .limit(WEBHOOKS_PER_WORKSPACE)
        .get()
        .await?;

    views(webhooks).await
}

async fn views(mut webhooks: Vec<Webhook>) -> laravel::Result<Vec<WebhookView>> {
    webhooks.load(Webhook::projects).await?;

    Ok(webhooks
        .into_iter()
        .map(|webhook| WebhookView {
            project_ids: (!webhook.all_projects).then(|| webhook.projects.iter().map(|project| project.id).collect()),
            webhook_id: webhook.id,
            name: webhook.name,
            url: webhook.url,
            events: webhook.events.0,
            is_enabled: webhook.is_enabled,
            failing_since: webhook.failing_since,
            disabled_reason: webhook.disabled_reason,
        })
        .collect())
}

fn new_secret() -> String {
    format!("whsec_{}", str::random(SECRET_LENGTH))
}

pub fn allow_private_urls() -> bool {
    laravel::config().section::<Webhooks>().allow_private_urls
}

fn checked_events(events: &[String]) -> laravel::Result<Json<Vec<String>>> {
    if events.iter().any(|event| event == ALL_EVENTS) {
        return Ok(Json(vec![ALL_EVENTS.to_owned()]));
    }

    let mut events = events.to_vec();
    events.sort_unstable();
    events.dedup();
    if events.is_empty() || !events.iter().all(|event| EVENTS.contains(&event.as_str())) {
        return Err(InvalidInput::new()
            .with("events", "Choose one or more events from the list.")
            .into());
    }

    Ok(Json(events))
}

pub fn webhook_change(webhook_id: Uuid, action: Action) -> Change {
    Change {
        model: "webhooks",
        id: webhook_id,
        action,
    }
}

pub async fn create_webhook(workspace_id: Uuid, user_id: Uuid, input: NewWebhook) -> laravel::Result<CreatedWebhook> {
    check_url(&input.url, allow_private_urls())?;
    let events = checked_events(&input.events)?;
    let secret = new_secret();

    let webhook_id = db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project_ids = checked_project_ids(workspace_id, input.project_ids.clone()).await?;
        let webhooks = Webhook::query()
            .filter(Webhook::workspace_id.eq(workspace_id))
            .count()
            .await?;
        if webhooks >= WEBHOOKS_PER_WORKSPACE {
            return Err(InvalidInput::new()
                .with("name", "This workspace has reached its webhook limit.")
                .into());
        }

        let webhook = create!(Webhook {
            workspace_id,
            name: input.name.as_str(),
            url: input.url.as_str(),
            secret: secret.clone(),
            events: events.clone(),
            all_projects: project_ids.is_none(),
            created_by: user_id,
        })
        .await?;
        if let Some(project_ids) = &project_ids {
            webhook.projects().sync(project_ids.as_slice()).await?;
        }
        record_change(tx, workspace_id, &[webhook_change(webhook.id, Action::Insert)]).await?;

        Ok(webhook.id)
    })
    .await?;

    Ok(CreatedWebhook {
        webhook: webhook_view(workspace_id, webhook_id).await?,
        secret,
    })
}

pub async fn update_webhook(
    workspace_id: Uuid,
    webhook_id: Uuid,
    change: WebhookChange,
) -> laravel::Result<WebhookView> {
    if let Some(url) = change.url.present() {
        check_url(url, allow_private_urls())?;
    }
    let events = change
        .events
        .present()
        .map(|events| checked_events(events))
        .transpose()?;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut webhook = find_webhook(workspace_id, webhook_id).await?;
        let project_ids = match change.project_ids.clone() {
            Sometimes::Present(project_ids) => Some(checked_project_ids(workspace_id, project_ids).await?),
            Sometimes::Missing => None,
        };

        let is_turned_on = change.is_enabled.present() == Some(&true);
        let has_new_url = change.url.present().is_some_and(|url| *url != webhook.url);
        let mut update = webhook.update().fill(&change);
        if let Some(events) = events.clone() {
            update = update.events(events);
        }
        if let Some(project_ids) = &project_ids {
            update = update.all_projects(project_ids.is_none());
        }
        if is_turned_on || has_new_url {
            update = update.failing_since(None::<Timestamp>);
        }
        if is_turned_on {
            update = update.disabled_reason(None::<String>);
        }
        update.await?;
        if let Some(project_ids) = project_ids {
            let project_ids = project_ids.map(|project_ids| project_ids.0).unwrap_or_default();
            webhook.projects().sync(project_ids.as_slice()).await?;
        }
        record_change(tx, workspace_id, &[webhook_change(webhook.id, Action::Update)]).await?;

        Ok(())
    })
    .await?;

    webhook_view(workspace_id, webhook_id).await
}

pub async fn replace_secret(workspace_id: Uuid, webhook_id: Uuid) -> laravel::Result<String> {
    let mut webhook = find_webhook(workspace_id, webhook_id).await?;
    let secret = new_secret();
    update!(webhook { secret: secret.clone() }).await?;

    Ok(secret)
}

pub async fn delete_webhook(workspace_id: Uuid, webhook_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let webhook = find_webhook(workspace_id, webhook_id).await?;
        Webhook::query().filter(Webhook::id.eq(webhook.id)).delete().await?;
        record_change(tx, workspace_id, &[webhook_change(webhook.id, Action::Delete)]).await?;

        Ok(())
    })
    .await
}
