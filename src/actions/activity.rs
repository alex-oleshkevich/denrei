use laravel::model::create;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;
use serde_json::Value;

use crate::models::Activity;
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
