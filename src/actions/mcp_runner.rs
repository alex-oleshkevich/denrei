use std::collections::{BTreeMap, HashMap};

use denrei_client::protocol::{McpConfig, McpServerConfig, McpStatus, McpStatusKind};
use laravel::cache;
use laravel::db;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;

use crate::actions::mcp_servers::{SERVERS_PER_WORKSPACE, find_mcp_server, project_ids_by_server};
use crate::actions::members::lock_workspace;
use crate::config::mcp::Mcp;
use crate::models::{McpAuthKind, McpServer, McpServerStatus, McpServerTool};
use crate::runner::RunnerKey;
use crate::sync::{Action, Change, last_server_change, record_ui_change};

const REFRESH_COOLDOWN_SECONDS: i64 = 30;

/// The runners' view of the workspace's servers. It holds secrets: never log it.
pub async fn mcp_snapshot(workspace_id: Uuid) -> laravel::Result<McpConfig> {
    db::transaction(async |_| {
        lock_workspace(workspace_id).await?;
        let revision = db::query!("SELECT last_sync_id FROM workspaces WHERE id = {workspace_id}")
            .scalar::<i64>()
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let servers = McpServer::query()
            .filter(
                McpServer::workspace_id.eq(workspace_id)
                    & (McpServer::status.eq(McpServerStatus::Connected)
                        | McpServer::status.eq(McpServerStatus::Unreachable)),
            )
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

        let servers = servers
            .into_iter()
            .filter_map(|server| {
                Some(McpServerConfig {
                    headers: request_headers(&server)?,
                    project_ids: (!server.all_projects).then(|| {
                        let project_ids = projects.remove(&server.id).unwrap_or_default();
                        project_ids.iter().map(Uuid::to_string).collect()
                    }),
                    tools: (!server.all_tools).then(|| tools.remove(&server.id).unwrap_or_default()),
                    handle: server.handle,
                    url: server.url,
                })
            })
            .collect();

        Ok(McpConfig {
            revision,
            allow_private_urls: laravel::config().section::<Mcp>().allow_private_urls,
            servers,
        })
    })
    .await
}

/// A report from before the server's last change describes a connection that no longer exists, so it is ignored.
pub async fn report_mcp_status(key: &RunnerKey, status: McpStatus) -> laravel::Result<()> {
    let server = McpServer::first_where(
        McpServer::workspace_id.eq(key.workspace_id) & McpServer::handle.eq(status.handle.as_str()),
    )
    .await?;
    let Some(server) = server else {
        return Ok(());
    };

    match status.kind {
        McpStatusKind::Unreachable => mark_unreachable(&server, status.revision).await,
        McpStatusKind::AuthFailed => {
            if server.auth_kind == McpAuthKind::Oauth && status.revision >= last_server_change(server.id).await? {
                RefreshMcpToken {
                    mcp_server_id: server.id,
                    only_if_due: false,
                }
                .dispatch()
                .await?;
            }

            refresh_oauth_token(&server).await
        }
    }
}

async fn mark_unreachable(reported: &McpServer, revision: i64) -> laravel::Result<()> {
    let workspace_id = reported.workspace_id;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let Some(mut server) = find_mcp_server(workspace_id, reported.id).await? else {
            return Ok(());
        };
        if server.status != McpServerStatus::Connected || revision < last_server_change(server.id).await? {
            return Ok(());
        }

        update!(server {
            status: McpServerStatus::Unreachable,
            last_error: Some("A runner could not reach this server.".to_owned())
        })
        .await?;
        let changes = [Change {
            model: "mcp_servers",
            id: server.id,
            action: Action::Update,
        }];
        record_ui_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

/// DEN-454 builds this: exchange the refresh token, store the new access token, then `record_change` the server so the runners get a new snapshot.
async fn refresh_oauth_token(_server: &McpServer) -> laravel::Result<()> {
    Ok(())
}
