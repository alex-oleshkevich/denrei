use std::collections::{BTreeMap, HashMap};

use denrei_client::protocol::{McpConfig, McpServerConfig, McpStatus, McpStatusKind};
use laravel::cache;
use laravel::db;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;

use crate::actions::mcp_servers::SERVERS_PER_WORKSPACE;
use crate::actions::members::lock_workspace;
use crate::config::mcp::Mcp;
use crate::models::{McpAuthKind, McpServer, McpServerProject, McpServerStatus, McpServerTool};
use crate::runner::RunnerKey;
use crate::sync::{Action, Change, record_change};

const REFRESH_COOLDOWN_SECONDS: i64 = 30;
const UNREACHABLE_ERROR: &str = "A runner could not reach this server.";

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
        let mut projects: HashMap<Uuid, Vec<String>> = HashMap::new();
        for row in McpServerProject::query()
            .filter(McpServerProject::mcp_server_id.is_in(scoped_ids))
            .get()
            .await?
        {
            projects
                .entry(row.mcp_server_id)
                .or_default()
                .push(row.project_id.to_string());
        }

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
                    project_ids: (!server.all_projects).then(|| projects.remove(&server.id).unwrap_or_default()),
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

/// None when an OAuth server holds no access token yet.
fn request_headers(server: &McpServer) -> Option<BTreeMap<String, String>> {
    let credentials = server.credentials.as_deref();

    match server.auth_kind {
        McpAuthKind::None => Some(BTreeMap::new()),
        McpAuthKind::Headers => Some(
            credentials
                .map(|credentials| credentials.headers.clone())
                .unwrap_or_default(),
        ),
        McpAuthKind::Oauth => {
            let token = credentials?.access_token.as_ref()?;

            Some(BTreeMap::from([(
                "Authorization".to_owned(),
                format!("Bearer {token}"),
            )]))
        }
    }
}

pub async fn report_mcp_status(key: &RunnerKey, status: McpStatus) -> laravel::Result<()> {
    let server = McpServer::first_where(
        McpServer::workspace_id.eq(key.workspace_id) & McpServer::handle.eq(status.handle.as_str()),
    )
    .await?;
    let Some(server) = server else {
        return Ok(());
    };

    match status.kind {
        McpStatusKind::Unreachable => mark_unreachable(server).await,
        McpStatusKind::AuthFailed => {
            let revision = db::query!("SELECT last_sync_id FROM workspaces WHERE id = {key.workspace_id}")
                .scalar::<i64>()
                .await?
                .unwrap_or_default();
            let is_stale = status.revision < revision;
            if server.auth_kind != McpAuthKind::Oauth
                || is_stale
                || !cache::add(&refresh_key(server.id), true, REFRESH_COOLDOWN_SECONDS.seconds()).await?
            {
                return Ok(());
            }

            refresh_oauth_token(&server).await
        }
    }
}

fn refresh_key(mcp_server_id: Uuid) -> String {
    format!("mcp-refresh:{mcp_server_id}")
}

async fn mark_unreachable(server: McpServer) -> laravel::Result<()> {
    let workspace_id = server.workspace_id;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let Some(mut server) = McpServer::first_where(McpServer::id.eq(server.id)).await? else {
            return Ok(());
        };
        if server.status != McpServerStatus::Connected {
            return Ok(());
        }

        update!(server {
            status: McpServerStatus::Unreachable,
            last_error: Some(UNREACHABLE_ERROR.to_owned())
        })
        .await?;
        let changes = [Change {
            model: "mcp_servers",
            id: server.id,
            action: Action::Update,
        }];
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

/// DEN-454 builds this: exchange the refresh token, store the new access token, then `record_change` the server so the runners get a new snapshot.
async fn refresh_oauth_token(_server: &McpServer) -> laravel::Result<()> {
    Ok(())
}
