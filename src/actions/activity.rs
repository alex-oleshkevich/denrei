use laravel::db::{self, Json};
use laravel::model::create;
use laravel::str::{Uuid, uuid};
use laravel::time::Timestamp;
use serde::Serialize;
use serde_json::Value;

use crate::actions::projects::ProjectScope;
use crate::models::{Activity, Issue, User, UserKind};
use crate::sync::{Action, Change};

#[derive(Serialize)]
pub struct ActivityView {
    activity_id: Uuid,
    issue_id: Option<Uuid>,
    epic_id: Option<Uuid>,
    release_id: Option<Uuid>,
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

pub async fn record_activity(
    workspace_id: Uuid,
    issue_id: Uuid,
    actor_id: Uuid,
    on_behalf_of: Option<Uuid>,
    kind: &str,
    data: Value,
    created_at: Option<Timestamp>,
) -> laravel::Result<Option<Change>> {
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

pub async fn record_epic_activity(
    workspace_id: Uuid,
    epic_id: Uuid,
    actor_id: Uuid,
    kind: &str,
    data: Value,
) -> laravel::Result<Change> {
    let activity = create!(Activity {
        workspace_id,
        epic_id,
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
