use laravel::db::{self, Transaction};
use laravel::str::Uuid;
use serde::Serialize;
use serde_json::json;

use crate::actions::webhook_deliveries::queue_deliveries;

// A change is at most about 100 bytes, so 64 of them stay under the 8000-byte NOTIFY limit.
const CHANGES_PER_NOTIFICATION: usize = 64;

tokio::task_local! {
    static WRITER: Uuid;
}

/// Every notification that `write` sends names `user_id` as its writer, also one with no activity row.
pub async fn written_by<F: Future>(user_id: Uuid, write: F) -> F::Output {
    WRITER.scope(user_id, write).await
}

#[derive(Clone, Copy, Serialize)]
pub enum Action {
    #[serde(rename = "I")]
    Insert,
    #[serde(rename = "U")]
    Update,
    #[serde(rename = "D")]
    Delete,
}

pub fn trash_action(is_trashed: bool) -> Action {
    if is_trashed { Action::Delete } else { Action::Insert }
}

#[derive(Serialize)]
pub struct Change {
    pub model: &'static str,
    pub id: Uuid,
    pub action: Action,
}

pub fn mcp_change(mcp_server_id: Uuid, action: Action) -> Change {
    Change {
        model: "mcp_servers",
        id: mcp_server_id,
        action,
    }
}

/// Call it as the last statement of the transaction. Its UPDATE locks the workspace row until commit, as `lock_workspace` does from the start.
pub async fn record_change(tx: &mut Transaction<'_>, workspace_id: Uuid, changes: &[Change]) -> laravel::Result<i64> {
    let sync_id = db::query!(
        tx,
        "UPDATE workspaces SET last_sync_id = last_sync_id + 1 WHERE id = {workspace_id} RETURNING last_sync_id"
    )
    .scalar::<i64>()
    .await?
    .ok_or_else(|| laravel::Error::msg("the workspace does not exist"))?;

    let new_activity_ids: Vec<Uuid> = changes
        .iter()
        .filter(|change| change.model == "activity" && matches!(change.action, Action::Insert))
        .map(|change| change.id)
        .collect();
    if !new_activity_ids.is_empty() {
        queue_deliveries(workspace_id, new_activity_ids).await?;
    }

    let writer_id = WRITER.try_with(|writer_id| *writer_id).ok();
    for chunk in changes.chunks(CHANGES_PER_NOTIFICATION) {
        let payload =
            json!({ "workspace_id": workspace_id, "writer_id": writer_id, "sync_id": sync_id, "changes": chunk })
                .to_string();
        db::query!(tx, "SELECT pg_notify('sync', {payload})")
            .statement()
            .await?;
    }

    // A server change covers its project, tool and token changes; a deleted project narrows the servers of that project.
    let reaches_runners = changes.iter().any(|change| {
        change.model == "mcp_servers" || (change.model == "projects" && matches!(change.action, Action::Delete))
    });
    if reaches_runners {
        let payload = workspace_id.to_string();
        db::query!(tx, "SELECT pg_notify('runner_mcp', {payload})")
            .statement()
            .await?;
    }

    Ok(sync_id)
}
