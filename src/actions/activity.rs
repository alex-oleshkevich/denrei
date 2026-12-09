use laravel::model::create;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;
use serde_json::Value;

use crate::actions::projects::ProjectScope;
use crate::models::{Activity, Issue};
use crate::sync::{Action, Change};

#[derive(Serialize)]
pub struct ActivityView {
    activity_id: Uuid,
    issue_id: Option<Uuid>,
    epic_id: Option<Uuid>,
    actor_id: Uuid,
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
            actor_id: activity.actor_id,
            on_behalf_of: activity.on_behalf_of,
            kind: activity.kind.clone(),
            data: activity.data.clone(),
            created_at: activity.created_at,
        }
    }
}

pub async fn record_activity(
    workspace_id: Uuid,
    issue_id: Uuid,
    actor_id: Uuid,
    on_behalf_of: Option<Uuid>,
    kind: &str,
    data: Value,
) -> laravel::Result<Change> {
    let activity = create!(Activity {
        workspace_id,
        issue_id,
        actor_id,
        on_behalf_of,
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
