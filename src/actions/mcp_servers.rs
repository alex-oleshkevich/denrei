use std::collections::{BTreeMap, HashMap};
use std::net::IpAddr;

use axum::http::{HeaderName, HeaderValue, Uri};
use laravel::db::{self, Json};
use laravel::model::{create, row, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;

use crate::actions::members::lock_workspace;
use crate::actions::projects::checked_project_ids;
use crate::config::mcp::Mcp;
use crate::models::{McpAuthKind, McpCredentials, McpServer, McpServerProject, McpServerStatus, McpServerTool};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

pub const SERVERS_PER_WORKSPACE: u64 = 50;
const RESERVED_HEADERS: [&str; 8] = [
    "host",
    "accept",
    "content-length",
    "transfer-encoding",
    "cookie",
    "mcp-session-id",
    "mcp-protocol-version",
    "last-event-id",
];

#[laravel::input]
pub struct HeaderInput {
    #[validate(required, max_length(128))]
    name: String,
    #[validate(required, max_length(4096))]
    value: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewMcpServer {
    #[validate(required, max_length(80), NoHiddenCharacters)]
    name: String,
    #[validate(
        required,
        regex(r"\A[a-z][a-z0-9-]{0,19}\z"),
        not_regex(r"\Adenrei\z").message("This handle is reserved.")
    )]
    handle: String,
    #[validate(required, max_length(2048))]
    url: String,
    auth_kind: McpAuthKind,
    #[validate(max_items(20))]
    headers: Option<Vec<HeaderInput>>,
    project_ids: Option<Vec<Uuid>>,
}

#[laravel::input]
pub struct ToolSwitch {
    tool_id: Uuid,
    is_enabled: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct McpServerChange {
    #[validate(required, max_length(80), NoHiddenCharacters)]
    name: Sometimes<String>,
    #[validate(required, max_length(2048))]
    url: Sometimes<String>,
    auth_kind: Sometimes<McpAuthKind>,
    #[validate(max_items(20))]
    headers: Sometimes<Vec<HeaderInput>>,
    project_ids: Sometimes<Option<Vec<Uuid>>>,
    all_tools: Sometimes<bool>,
    #[validate(max_items(500))]
    tools: Sometimes<Vec<ToolSwitch>>,
}

#[derive(Serialize)]
struct ToolView {
    tool_id: Uuid,
    name: String,
    description: String,
    is_read_only: bool,
    is_destructive: bool,
    is_enabled: bool,
}

#[derive(Serialize)]
pub struct McpServerView {
    mcp_server_id: Uuid,
    name: String,
    handle: String,
    url: String,
    auth_kind: McpAuthKind,
    header_names: Vec<String>,
    status: McpServerStatus,
    last_error: Option<String>,
    project_ids: Option<Vec<Uuid>>,
    all_tools: bool,
    tools: Vec<ToolView>,
    tools_listed_at: Option<Timestamp>,
    connected_by: Option<Uuid>,
    created_at: Timestamp,
    updated_at: Timestamp,
}

pub async fn find_mcp_server(workspace_id: Uuid, mcp_server_id: Uuid) -> laravel::Result<Option<McpServer>> {
    McpServer::first_where(McpServer::workspace_id.eq(workspace_id) & McpServer::id.eq(mcp_server_id)).await
}

pub async fn mcp_server_view(workspace_id: Uuid, mcp_server_id: Uuid) -> laravel::Result<Option<McpServerView>> {
    let servers = find_mcp_server(workspace_id, mcp_server_id).await?;

    Ok(views(servers.into_iter().collect()).await?.pop())
}

pub async fn mcp_server_views(workspace_id: Uuid) -> laravel::Result<Vec<McpServerView>> {
    let servers = McpServer::query()
        .filter(McpServer::workspace_id.eq(workspace_id))
        .order_by(McpServer::name.asc())
        .order_by(McpServer::id.asc())
        .limit(SERVERS_PER_WORKSPACE)
        .get()
        .await?;

    views(servers).await
}

async fn views(servers: Vec<McpServer>) -> laravel::Result<Vec<McpServerView>> {
    if servers.is_empty() {
        return Ok(Vec::new());
    }

    let server_ids: Vec<Uuid> = servers.iter().map(|server| server.id).collect();
    let mut projects: HashMap<Uuid, Vec<Uuid>> = HashMap::new();
    for row in McpServerProject::query()
        .filter(McpServerProject::mcp_server_id.is_in(server_ids.clone()))
        .get()
        .await?
    {
        projects.entry(row.mcp_server_id).or_default().push(row.project_id);
    }
    let mut tools: HashMap<Uuid, Vec<ToolView>> = HashMap::new();
    for tool in McpServerTool::query()
        .filter(McpServerTool::mcp_server_id.is_in(server_ids))
        .order_by(McpServerTool::name.asc())
        .get()
        .await?
    {
        tools.entry(tool.mcp_server_id).or_default().push(ToolView {
            tool_id: tool.id,
            name: tool.name,
            description: tool.description,
            is_read_only: tool.is_read_only,
            is_destructive: tool.is_destructive,
            is_enabled: tool.is_enabled,
        });
    }

    Ok(servers
        .into_iter()
        .map(|server| McpServerView {
            header_names: server
                .credentials
                .as_ref()
                .map(|credentials| credentials.headers.keys().cloned().collect())
                .unwrap_or_default(),
            project_ids: (!server.all_projects).then(|| projects.remove(&server.id).unwrap_or_default()),
            tools: tools.remove(&server.id).unwrap_or_default(),
            mcp_server_id: server.id,
            name: server.name,
            handle: server.handle,
            url: server.url,
            auth_kind: server.auth_kind,
            status: server.status,
            last_error: server.last_error,
            all_tools: server.all_tools,
            tools_listed_at: server.tools_listed_at,
            connected_by: server.connected_by,
            created_at: server.created_at,
            updated_at: server.updated_at,
        })
        .collect())
}

fn check_url(url: &str) -> laravel::Result<()> {
    let invalid = |message| InvalidInput::new().with("url", message);
    let uri = url.parse::<Uri>().map_err(|_| invalid("Enter a valid URL."))?;
    if !url.starts_with("https://") {
        return Err(invalid("The URL must start with https://.").into());
    }
    let host = uri.host().ok_or_else(|| invalid("Enter a valid URL."))?;
    if uri
        .authority()
        .is_some_and(|authority| authority.as_str().contains('@'))
    {
        return Err(invalid("The URL must not contain a username or password.").into());
    }

    if !laravel::config().section::<Mcp>().allow_private_urls {
        let host = host.trim_end_matches('.').to_ascii_lowercase();
        let is_ip_literal = host.trim_matches(['[', ']']).parse::<IpAddr>().is_ok();
        if is_ip_literal || host == "localhost" || host.ends_with(".localhost") {
            return Err(invalid("Use a public host name, not an IP address or localhost.").into());
        }
    }

    Ok(())
}

fn credentials_for(auth_kind: McpAuthKind, headers: Option<&[HeaderInput]>) -> laravel::Result<Option<McpCredentials>> {
    let invalid = |message| InvalidInput::new().with("headers", message);
    if auth_kind != McpAuthKind::Headers {
        if headers.is_some() {
            return Err(invalid("Headers apply only to header authentication.").into());
        }
        return Ok(None);
    }
    let headers = headers
        .filter(|headers| !headers.is_empty())
        .ok_or_else(|| invalid("Add at least one header."))?;

    let mut checked = BTreeMap::new();
    for header in headers {
        let name =
            HeaderName::from_bytes(header.name.as_bytes()).map_err(|_| invalid("A header name is not valid."))?;
        if RESERVED_HEADERS.contains(&name.as_str()) {
            return Err(invalid("Denrei sets some header names itself. Pick another one.").into());
        }
        HeaderValue::from_str(&header.value).map_err(|_| invalid("A header value is not valid."))?;
        if checked.insert(name.as_str().to_owned(), header.value.clone()).is_some() {
            return Err(invalid("Each header name can appear once.").into());
        }
    }

    Ok(Some(McpCredentials { headers: checked }))
}

fn initial_status(auth_kind: McpAuthKind) -> McpServerStatus {
    match auth_kind {
        McpAuthKind::Oauth => McpServerStatus::NotConnected,
        McpAuthKind::None | McpAuthKind::Headers => McpServerStatus::Connected,
    }
}

pub async fn create_mcp_server(
    workspace_id: Uuid,
    user_id: Uuid,
    input: NewMcpServer,
) -> laravel::Result<McpServerView> {
    check_url(&input.url)?;
    let credentials = credentials_for(input.auth_kind, input.headers.as_deref())?;

    let mcp_server_id = db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project_ids = checked_project_ids(workspace_id, input.project_ids.clone()).await?;
        let invalid = |field, message| InvalidInput::new().with(field, message);
        if McpServer::query()
            .filter(McpServer::workspace_id.eq(workspace_id))
            .count()
            .await?
            >= SERVERS_PER_WORKSPACE
        {
            return Err(invalid("name", "This workspace has reached its MCP server limit.").into());
        }
        if McpServer::first_where(McpServer::workspace_id.eq(workspace_id) & McpServer::handle.eq(&input.handle))
            .await?
            .is_some()
        {
            return Err(invalid("handle", "This handle is already in use.").into());
        }

        let server = create!(McpServer {
            workspace_id,
            name: input.name.as_str(),
            handle: input.handle.as_str(),
            url: input.url.as_str(),
            auth_kind: input.auth_kind,
            credentials,
            all_projects: project_ids.is_none(),
            status: initial_status(input.auth_kind),
            created_by: user_id,
        })
        .await?;
        if let Some(project_ids) = &project_ids {
            add_projects(server.id, project_ids).await?;
        }
        let changes = [Change {
            model: "mcp_servers",
            id: server.id,
            action: Action::Insert,
        }];
        record_change(tx, workspace_id, &changes).await?;

        Ok(server.id)
    })
    .await?;

    mcp_server_view(workspace_id, mcp_server_id)
        .await?
        .ok_or_else(|| laravel::abort(404))
}

pub async fn update_mcp_server(
    workspace_id: Uuid,
    mcp_server_id: Uuid,
    change: McpServerChange,
) -> laravel::Result<McpServerView> {
    if let Some(url) = change.url.present() {
        check_url(url)?;
    }

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project_ids = match change.project_ids.clone() {
            Sometimes::Present(project_ids) => Some(checked_project_ids(workspace_id, project_ids).await?),
            Sometimes::Missing => None,
        };
        let mut server = find_mcp_server(workspace_id, mcp_server_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;

        let name = change.name.present().unwrap_or(&server.name).clone();
        let url = change.url.present().unwrap_or(&server.url).clone();
        let auth_kind = change.auth_kind.present().copied().unwrap_or(server.auth_kind);
        let was_automatic = server.all_tools;
        let all_tools = change.all_tools.present().copied().unwrap_or(was_automatic);
        let url_changed = url != server.url;
        let tools_listed_at = if url_changed { None } else { server.tools_listed_at };

        // Credentials must not follow the URL to another host, so a changed URL needs them again.
        let is_new_account = auth_kind != server.auth_kind || (url_changed && auth_kind != McpAuthKind::None);
        let credentials = if is_new_account || !change.headers.is_missing() {
            credentials_for(auth_kind, change.headers.present().map(Vec::as_slice))?
        } else {
            server.credentials.as_ref().map(|credentials| (**credentials).clone())
        };
        let (expires_at, connected_by, status, last_error) = if is_new_account {
            (None, None, initial_status(auth_kind), None)
        } else {
            (
                server.expires_at,
                server.connected_by,
                server.status,
                server.last_error.clone(),
            )
        };
        let all_projects = project_ids.as_ref().map_or(server.all_projects, Option::is_none);

        update!(server {
            name,
            url,
            auth_kind,
            credentials,
            expires_at,
            connected_by,
            status,
            last_error,
            all_projects,
            all_tools,
            tools_listed_at
        })
        .await?;

        if url_changed {
            McpServerTool::query()
                .filter(McpServerTool::mcp_server_id.eq(server.id))
                .delete()
                .await?;
        }

        if let Some(project_ids) = project_ids {
            McpServerProject::query()
                .filter(McpServerProject::mcp_server_id.eq(server.id))
                .delete()
                .await?;
            if let Some(project_ids) = &project_ids {
                add_projects(server.id, project_ids).await?;
            }
        }

        // "Choose tools" starts from every current tool on.
        if was_automatic && !all_tools {
            let tools = McpServerTool::query().filter(McpServerTool::mcp_server_id.eq(server.id));
            update!(tools { is_enabled: true }).await?;
        }
        if let Some(switches) = change.tools.present() {
            switch_tools(server.id, switches).await?;
        }

        let changes = [Change {
            model: "mcp_servers",
            id: server.id,
            action: Action::Update,
        }];
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await?;

    mcp_server_view(workspace_id, mcp_server_id)
        .await?
        .ok_or_else(|| laravel::abort(404))
}

async fn add_projects(mcp_server_id: Uuid, project_ids: &Json<Vec<Uuid>>) -> laravel::Result<()> {
    McpServerProject::insert(project_ids.iter().map(|&project_id| {
        row!(McpServerProject {
            mcp_server_id,
            project_id
        })
    }))
    .await?;

    Ok(())
}

async fn switch_tools(mcp_server_id: Uuid, switches: &[ToolSwitch]) -> laravel::Result<()> {
    let last_switch: HashMap<Uuid, bool> = switches
        .iter()
        .map(|switch| (switch.tool_id, switch.is_enabled))
        .collect();

    for is_enabled in [true, false] {
        let tool_ids: Vec<Uuid> = last_switch
            .iter()
            .filter(|&(_, &switch_enabled)| switch_enabled == is_enabled)
            .map(|(&tool_id, _)| tool_id)
            .collect();
        if tool_ids.is_empty() {
            continue;
        }
        let tools = McpServerTool::query()
            .filter(McpServerTool::mcp_server_id.eq(mcp_server_id) & McpServerTool::id.is_in(tool_ids));
        update!(tools { is_enabled }).await?;
    }

    Ok(())
}

pub async fn delete_mcp_server(workspace_id: Uuid, mcp_server_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let server = find_mcp_server(workspace_id, mcp_server_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        McpServer::query()
            .filter(McpServer::workspace_id.eq(workspace_id) & McpServer::id.eq(server.id))
            .delete()
            .await?;
        let changes = [Change {
            model: "mcp_servers",
            id: server.id,
            action: Action::Delete,
        }];
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}
