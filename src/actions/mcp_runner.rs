use std::collections::HashMap;

use denrei_client::protocol::{
    self, MAX_MESSAGE_BYTES, MCP_CONFIG, McpConfig, McpServerConfig, McpStatus, McpStatusKind,
};
use laravel::db;
use laravel::model::update;
use laravel::str::Uuid;
use laravel::validation::InvalidInput;

use crate::actions::mcp_oauth::queue_token_refresh;
use crate::actions::mcp_servers::{SERVERS_PER_WORKSPACE, find_mcp_server, project_ids_by_server};
use crate::actions::members::lock_workspace;
use crate::config::mcp::Mcp;
use crate::models::{McpAuthKind, McpServer, McpServerStatus, McpServerTool};
use crate::runner::RunnerKey;
use crate::sync::{Action, mcp_change, record_change};

/// The runners' view of the workspace's servers. It holds secrets: never log it.
pub async fn mcp_snapshot(workspace_id: Uuid) -> laravel::Result<McpConfig> {
    db::transaction(async |_| {
        lock_workspace(workspace_id).await?;
        let revision = db::query!("SELECT last_sync_id FROM workspaces WHERE id = {workspace_id}")
            .scalar::<i64>()
            .await?
            .ok_or_else(|| laravel::abort(404))?;

        Ok(McpConfig {
            revision,
            allow_private_urls: laravel::config().section::<Mcp>().allow_private_urls,
            servers: server_configs(workspace_id, true).await?,
        })
    })
    .await
}

/// Refuses a change that leaves the snapshot too big for a runner frame. Every server counts as if it were connected,
/// because a listing connects it later.
pub async fn ensure_snapshot_fits(workspace_id: Uuid) -> laravel::Result<()> {
    let config = McpConfig {
        revision: i64::MAX,
        allow_private_urls: false,
        servers: server_configs(workspace_id, false).await?,
    };
    if protocol::notification(MCP_CONFIG, &config).len() > MAX_MESSAGE_BYTES {
        return Err(InvalidInput::new()
            .with(
                "name",
                "The MCP servers of this workspace are too large to send to runners.",
            )
            .into());
    }

    Ok(())
}

async fn server_configs(workspace_id: Uuid, is_live_only: bool) -> laravel::Result<Vec<McpServerConfig>> {
    let in_workspace = McpServer::workspace_id.eq(workspace_id);
    let filter = if is_live_only {
        in_workspace
            & (McpServer::status.eq(McpServerStatus::Connected) | McpServer::status.eq(McpServerStatus::Unreachable))
    } else {
        in_workspace
    };
    let servers = McpServer::query()
        .filter(filter)
        .order_by(McpServer::handle.asc())
        .limit(SERVERS_PER_WORKSPACE)
        .get()
        .await?;

    let scoped_ids: Vec<Uuid> = servers
        .iter()
        .filter(|server| !server.all_projects)
        .map(|server| server.id)
        .collect();
    let mut projects = project_ids_by_server(scoped_ids).await?;

    let chosen_ids: Vec<Uuid> = servers
        .iter()
        .filter(|server| !server.all_tools)
        .map(|server| server.id)
        .collect();
    let mut tools: HashMap<Uuid, Vec<String>> = HashMap::new();
    for tool in McpServerTool::query()
        .filter(McpServerTool::mcp_server_id.is_in(chosen_ids) & McpServerTool::is_enabled.eq(true))
        .order_by(McpServerTool::name.asc())
        .get()
        .await?
    {
        tools.entry(tool.mcp_server_id).or_default().push(tool.name);
    }

    Ok(servers
        .into_iter()
        .filter_map(|server| {
            Some(McpServerConfig {
                headers: server.request_headers()?,
                project_ids: (!server.all_projects).then(|| {
                    let project_ids = projects.remove(&server.id).unwrap_or_default();
                    project_ids.iter().map(Uuid::to_string).collect()
                }),
                tools: (!server.all_tools).then(|| tools.remove(&server.id).unwrap_or_default()),
                handle: server.handle,
                url: server.url,
            })
        })
        .collect())
}

/// A report from a runner with an older snapshot can be stale; the next listing sets the status right.
pub async fn report_mcp_status(key: &RunnerKey, status: McpStatus) -> laravel::Result<()> {
    let server = McpServer::first_where(
        McpServer::workspace_id.eq(key.workspace_id) & McpServer::handle.eq(status.handle.as_str()),
    )
    .await?;
    let Some(server) = server else {
        return Ok(());
    };

    match (status.kind, server.auth_kind) {
        (McpStatusKind::Unreachable, _) => {
            mark_failed(
                &server,
                McpServerStatus::Unreachable,
                "A runner could not reach this server.",
            )
            .await
        }
        (McpStatusKind::AuthFailed, McpAuthKind::Oauth) => {
            queue_token_refresh(server.id).await?;

            Ok(())
        }
        (McpStatusKind::AuthFailed, McpAuthKind::Headers) => {
            mark_failed(
                &server,
                McpServerStatus::ReconnectNeeded,
                "The server refused the headers.",
            )
            .await
        }
        (McpStatusKind::AuthFailed, McpAuthKind::None) => Ok(()),
    }
}

async fn mark_failed(reported: &McpServer, status: McpServerStatus, message: &str) -> laravel::Result<()> {
    let workspace_id = reported.workspace_id;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let Some(mut server) = find_mcp_server(workspace_id, reported.id).await? else {
            return Ok(());
        };
        let can_fail = matches!(server.status, McpServerStatus::Connected | McpServerStatus::Unreachable);
        if !can_fail || server.status == status {
            return Ok(());
        }

        update!(server {
            status,
            last_error: Some(message.to_owned())
        })
        .await?;
        record_change(tx, workspace_id, &[mcp_change(server.id, Action::Update)]).await?;

        Ok(())
    })
    .await
}
