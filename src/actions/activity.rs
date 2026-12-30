use laravel::db::{self, Condition, Json};
use laravel::model::create;
use laravel::prelude::*;
use laravel::str::{Uuid, uuid};
use laravel::time::Timestamp;
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::projects::ProjectScope;
use crate::actions::webhooks::{EVENTS, event_name};
use crate::models::{Activity, Issue, User, UserKind};
use crate::sync::{Action, Change};

pub const TEXT_EDIT_WINDOW_MINUTES: i64 = 10;

#[derive(Clone, Copy)]
pub enum Subject {
    Epic(Uuid),
    Release(Uuid),
    Page(Uuid),
}

#[derive(Serialize)]
pub struct ActivityView {
    activity_id: Uuid,
    issue_id: Option<Uuid>,
    epic_id: Option<Uuid>,
    release_id: Option<Uuid>,
    page_id: Option<Uuid>,
    actor_id: Uuid,
    actor_name: Option<String>,
    on_behalf_of: Option<Uuid>,
    kind: String,
    data: Value,
    created_at: Timestamp,
}

impl From<&Activity> for ActivityView {
    fn from(activity: &Activity) -> Self {
        Self {
            activity_id: activity.id,
            issue_id: activity.issue_id,
            epic_id: activity.epic_id,
            release_id: activity.release_id,
            page_id: activity.page_id,
            actor_id: activity.actor_id,
            actor_name: None,
            on_behalf_of: activity.on_behalf_of,
            kind: activity.kind.clone(),
            data: activity.data.clone(),
            created_at: activity.created_at,
        }
    }
}

// A service account is in no member list, so the view carries its name.
pub async fn issue_activity_views(activity: &[Activity]) -> laravel::Result<Vec<ActivityView>> {
    let actor_ids: Vec<Uuid> = activity.iter().map(|row| row.actor_id).collect();
    let services = User::query()
        .filter(User::id.is_in(actor_ids) & User::kind.eq(UserKind::Service))
        .get()
        .await?;

    Ok(activity
        .iter()
        .map(|row| ActivityView {
            actor_name: services
                .iter()
                .find(|service| service.id == row.actor_id)
                .map(|service| service.name.clone()),
            ..ActivityView::from(row)
        })
        .collect())
}

pub async fn activity_view(workspace_id: Uuid, activity_id: Uuid) -> laravel::Result<Option<ActivityView>> {
    let activity = Activity::query()
        .filter(Activity::workspace_id.eq(workspace_id) & Activity::id.eq(activity_id))
        .get()
        .await?;
    Ok(issue_activity_views(&activity).await?.pop())
}

/// The editor saves after every short pause, so edits of one text by one person become one row.
pub const TEXT_EDITS: [&str; 7] = [
    "issue.title_changed",
    "issue.description_changed",
    "epic.title_changed",
    "epic.description_changed",
    "release.notes_updated",
    "page.title_changed",
    "page.body_changed",
];

pub fn field_changes(fields: impl IntoIterator<Item = (&'static str, Value, Value)>) -> Vec<Value> {
    fields
        .into_iter()
        .filter(|(_, from, to)| from != to)
        .map(|(field, from, to)| json!({ "field": field, "from": from, "to": to }))
        .collect()
}

async fn merge_text_edit(
    workspace_id: Uuid,
    subject: Condition,
    actor_id: Uuid,
    kind: &str,
    data: &Value,
) -> laravel::Result<Option<Change>> {
    let event = event_name(kind, data);
    debug_assert!(EVENTS.contains(&event.as_str()), "add {event} to EVENTS");
    if !TEXT_EDITS.contains(&event.as_str()) {
        return Ok(None);
    }

    let window_start = laravel::now().minus(TEXT_EDIT_WINDOW_MINUTES.minutes()).timestamp();
    let in_workspace = Activity::workspace_id.eq(workspace_id);
    let field = data["field"].as_str();
    let mut candidates =
        in_workspace.clone() & subject & Activity::kind.eq(kind) & Activity::created_at.gt(window_start);
    if data.get("to").is_none() {
        candidates = candidates & Activity::actor_id.eq(actor_id);
    }

    let recent = Activity::query()
        .filter(candidates)
        .filter(Condition::from(db::raw!("data->>'field' IS NOT DISTINCT FROM {field}")))
        .order_by(Activity::created_at.desc())
        .order_by(Activity::id.desc())
        .first()
        .await?;
    let Some(activity) = recent.filter(|row| row.actor_id == actor_id) else {
        return Ok(None);
    };

    if let Some(to) = data.get("to") {
        let mut data = activity.data;
        data["to"] = to.clone();
        Activity::query()
            .filter(in_workspace & Activity::id.eq(activity.id))
            .update()
            .data(data)
            .await?;
    }

    Ok(Some(Change {
        model: "activity",
        id: activity.id,
        action: Action::Update,
    }))
}

pub async fn record_activity(
    workspace_id: Uuid,
    issue_id: Uuid,
    actor_id: Uuid,
    on_behalf_of: Option<Uuid>,
    kind: &str,
    data: Value,
    created_at: Option<Timestamp>,
) -> laravel::Result<Option<Change>> {
    if let Some(change) = merge_text_edit(workspace_id, Activity::issue_id.eq(issue_id), actor_id, kind, &data).await? {
        return Ok(Some(change));
    }

    let activity_id = uuid();
    let data = Json(data);
    let created_at = created_at.unwrap_or_else(|| laravel::now().into());
    let inserted = db::default_connection()?
        .query(
            "INSERT INTO activity (id, workspace_id, issue_id, actor_id, on_behalf_of, kind, data, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (issue_id, (data->>'event_key')) WHERE data ? 'event_key' DO NOTHING
         RETURNING id",
        )
        .bind(activity_id)
        .bind(workspace_id)
        .bind(issue_id)
        .bind(actor_id)
        .bind(on_behalf_of)
        .bind(kind)
        .bind(data)
        .bind(created_at)
        .insert_returning_as::<Uuid>()
        .await?;

    Ok(inserted.map(|id| Change {
        model: "activity",
        id,
        action: Action::Insert,
    }))
}

pub async fn record_subject_activity(
    workspace_id: Uuid,
    subject: Subject,
    actor_id: Uuid,
    kind: &str,
    data: Value,
) -> laravel::Result<Change> {
    let (is_subject, epic_id, release_id, page_id) = match subject {
        Subject::Epic(id) => (Activity::epic_id.eq(id), Some(id), None, None),
        Subject::Release(id) => (Activity::release_id.eq(id), None, Some(id), None),
        Subject::Page(id) => (Activity::page_id.eq(id), None, None, Some(id)),
    };
    if let Some(change) = merge_text_edit(workspace_id, is_subject, actor_id, kind, &data).await? {
        return Ok(change);
    }

    let activity = create!(Activity {
        workspace_id,
        epic_id,
        release_id,
        page_id,
        actor_id,
        kind,
        data
    })
    .await?;

    Ok(Change {
        model: "activity",
        id: activity.id,
        action: Action::Insert,
    })
}

pub async fn without_relations_outside_scope(
    workspace_id: Uuid,
    scope: &ProjectScope,
    activity: Vec<Activity>,
) -> laravel::Result<Vec<Activity>> {
    let Some(project_ids) = scope.project_ids() else {
        return Ok(activity);
    };
    let related_id = |row: &Activity| {
        row.kind
            .starts_with("relation.")
            .then(|| row.data["issue_id"].as_str().and_then(|id| id.parse::<Uuid>().ok()))
            .flatten()
    };
    let related_ids: Vec<Uuid> = activity.iter().filter_map(related_id).collect();
    let allowed: Vec<Uuid> = Issue::query()
        .filter(
            Issue::workspace_id.eq(workspace_id) & Issue::id.is_in(related_ids) & Issue::project_id.is_in(project_ids),
        )
        .pluck(Issue::id)
        .await?;

    Ok(activity
        .into_iter()
        .filter(|row| related_id(row).is_none_or(|id| allowed.contains(&id)))
        .collect())
}
