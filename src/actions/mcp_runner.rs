use std::collections::HashMap;

use denrei_client::protocol::{McpConfig, McpServerConfig, McpStatus, McpStatusKind};
use laravel::db;
use laravel::str::Uuid;

use crate::actions::mcp_oauth::queue_token_refresh;
use crate::actions::mcp_servers::{ListingFailure, SERVERS_PER_WORKSPACE, record_listing};
use crate::actions::members::lock_workspace;
use crate::config::mcp::Mcp;
use crate::models::{McpAuthKind, McpServer, McpServerStatus, McpServerTool};
use crate::runner::RunnerKey;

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
            servers: server_configs(workspace_id).await?,
        })
    })
    .await
}

async fn server_configs(workspace_id: Uuid) -> laravel::Result<Vec<McpServerConfig>> {
    let servers = McpServer::query()
        .filter(
            McpServer::workspace_id.eq(workspace_id)
                & (McpServer::status.eq(McpServerStatus::Connected)
                    | McpServer::status.eq(McpServerStatus::Unreachable)),
        )
        .order_by(McpServer::handle.asc())
        .limit(SERVERS_PER_WORKSPACE)
        .with(McpServer::projects)
        .get()
        .await?;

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
                project_ids: (!server.all_projects)
                    .then(|| server.projects.iter().map(|project| project.id.to_string()).collect()),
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

    let failure = match (status.kind, server.auth_kind) {
        (McpStatusKind::Unreachable, _) => ListingFailure::Unreachable,
        (McpStatusKind::AuthFailed, McpAuthKind::Oauth) => {
            queue_token_refresh(server.id, false).await?;

            return Ok(());
        }
        (McpStatusKind::AuthFailed, McpAuthKind::Headers) => ListingFailure::Unauthorized,
        (McpStatusKind::AuthFailed, McpAuthKind::None) => return Ok(()),
    };
    let can_fail = matches!(server.status, McpServerStatus::Connected | McpServerStatus::Unreachable);
    if !can_fail || server.status == failure.outcome().0 {
        return Ok(());
    }

    record_listing(&server, Err(failure)).await
}
