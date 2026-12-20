use laravel::cache;
use laravel::db::{self, Transaction};
use laravel::str::Uuid;
use laravel::time::ToSpan;
use serde::Serialize;
use serde_json::json;

// A change is at most about 100 bytes, so 64 of them stay under the 8000-byte NOTIFY limit.
const CHANGES_PER_NOTIFICATION: usize = 64;
const SERVER_CHANGE_DAYS: i64 = 30;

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

/// Call it as the last statement of the transaction. Its UPDATE locks the workspace row until commit, as `lock_workspace` does from the start.
pub async fn record_change(tx: &mut Transaction<'_>, workspace_id: Uuid, changes: &[Change]) -> laravel::Result<i64> {
    let sync_id = record_ui_change(tx, workspace_id, changes).await?;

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

/// Like `record_change`, but the runners are not told: for a change they do not read, such as a server's status.
pub async fn record_ui_change(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    changes: &[Change],
) -> laravel::Result<i64> {
    let sync_id = db::query!(
        tx,
        "UPDATE workspaces SET last_sync_id = last_sync_id + 1 WHERE id = {workspace_id} RETURNING last_sync_id"
    )
    .scalar::<i64>()
    .await?
    .ok_or_else(|| laravel::Error::msg("the workspace does not exist"))?;

    for change in changes.iter().filter(|change| change.model == "mcp_servers") {
        cache::put(&server_change_key(change.id), sync_id, SERVER_CHANGE_DAYS.days()).await?;
    }

    for chunk in changes.chunks(CHANGES_PER_NOTIFICATION) {
        let payload = json!({ "workspace_id": workspace_id, "sync_id": sync_id, "changes": chunk }).to_string();
        db::query!(tx, "SELECT pg_notify('sync', {payload})")
            .statement()
            .await?;
    }

    Ok(sync_id)
}

fn server_change_key(mcp_server_id: Uuid) -> String {
    format!("mcp-server-change:{mcp_server_id}")
}

/// The sync id of the last change to an MCP server, 0 when the cache has forgotten it. A runner's status report names
/// the revision of the snapshot it acted on, and a report older than the server's last change is stale.
pub async fn last_server_change(mcp_server_id: Uuid) -> laravel::Result<i64> {
    Ok(cache::get(&server_change_key(mcp_server_id)).await?.unwrap_or(0))
}
