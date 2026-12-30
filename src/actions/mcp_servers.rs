use std::collections::{BTreeMap, HashMap};
use std::time::Duration;

use axum::http::{HeaderName, HeaderValue};
use denrei_client::Client;
use denrei_client::guarded::{UrlRefused, check_url as check_guarded_url, guarded_client};
use denrei_client::mcp::{
    ListError, is_initialize_unauthorized, is_unauthorized, is_valid_tool_name, list_tools, streamable_transport,
};
use laravel::db;
use laravel::model::{ModelList, Relation, create, row, update};
use laravel::queue::{Queueable, job};
use laravel::str::Uuid;
use laravel::stream::TryStreamExt;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use rmcp::model::Tool;
use rmcp::{ServiceError, ServiceExt};
use serde::Serialize;

use crate::actions::mcp_oauth::{allow_private_urls, oauth_grants, queue_revocation, queue_token_refresh};
use crate::actions::members::lock_workspace;
use crate::actions::projects::checked_project_ids;
use crate::actions::workspaces::in_live_workspace;
use crate::models::{McpAuthKind, McpCredentials, McpServer, McpServerStatus, McpServerTool};
use crate::rules::{NoHiddenCharacters, is_hidden};
use crate::sync::{Action, mcp_change, record_change};

pub const SERVERS_PER_WORKSPACE: u64 = 50;
const LISTING_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_RESPONSE_BYTES: usize = 5 * 1024 * 1024;
const MAX_TOOL_DESCRIPTION_LENGTH: usize = 2000;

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

#[laravel::input(fills = McpServer)]
#[validate(authenticated)]
pub struct McpServerChange {
    #[validate(required, max_length(80), NoHiddenCharacters)]
    name: Sometimes<String>,
    #[validate(required, max_length(2048))]
    url: Sometimes<String>,
    auth_kind: Sometimes<McpAuthKind>,
    #[fill(skip)]
    #[validate(max_items(20))]
    headers: Sometimes<Vec<HeaderInput>>,
    #[fill(skip)]
    project_ids: Sometimes<Option<Vec<Uuid>>>,
    all_tools: Sometimes<bool>,
    #[fill(skip)]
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

async fn views(mut servers: Vec<McpServer>) -> laravel::Result<Vec<McpServerView>> {
    servers
        .load((
            McpServer::projects,
            McpServer::tools.query(|tools| tools.order_by(McpServerTool::name.asc())),
        ))
        .await?;

    Ok(servers
        .into_iter()
        .map(|server| McpServerView {
            header_names: match server.credentials.as_deref() {
                Some(McpCredentials::Headers { headers }) => headers.keys().cloned().collect(),
                _ => Vec::new(),
            },
            project_ids: (!server.all_projects).then(|| server.projects.iter().map(|project| project.id).collect()),
            tools: server
                .tools
                .iter()
                .map(|tool| ToolView {
                    tool_id: tool.id,
                    name: tool.name.clone(),
                    description: tool.description.clone(),
                    is_read_only: tool.is_read_only,
                    is_destructive: tool.is_destructive,
                    is_enabled: tool.is_enabled,
                })
                .collect(),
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

pub fn check_url(url: &str, allow_private_urls: bool) -> laravel::Result<()> {
    if !url.starts_with("https://") {
        return Err(InvalidInput::new()
            .with("url", "The URL must start with https://.")
            .into());
    }

    check_guarded_url(url, allow_private_urls).map_err(|refused| {
        let message = match refused {
            UrlRefused::Invalid => "Enter a valid URL.",
            UrlRefused::NotHttps => "The URL must start with https://.",
            UrlRefused::NotPublic => "The URL must not point to a private IP address.",
        };
        InvalidInput::new().with("url", message).into()
    })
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
        HeaderValue::from_str(&header.value).map_err(|_| invalid("A header value is not valid."))?;
        if checked.insert(name.as_str().to_owned(), header.value.clone()).is_some() {
            return Err(invalid("Each header name can appear once.").into());
        }
    }

    Ok(Some(McpCredentials::Headers { headers: checked }))
}

pub async fn create_mcp_server(
    workspace_id: Uuid,
    user_id: Uuid,
    input: NewMcpServer,
) -> laravel::Result<McpServerView> {
    check_url(&input.url, allow_private_urls())?;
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
            server.projects().sync(project_ids.as_slice()).await?;
        }
        queue_listing(&server).await?;
        record_change(tx, workspace_id, &[mcp_change(server.id, Action::Insert)]).await?;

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
        check_url(url, allow_private_urls())?;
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

        let url_changed = change.url.present().is_some_and(|url| *url != server.url);
        let auth_kind = change.auth_kind.present().copied().unwrap_or(server.auth_kind);
        let connection_changed = url_changed || auth_kind != server.auth_kind;
        let has_new_headers = !change.headers.is_missing();
        let was_automatic = server.all_tools;
        let old_grants = oauth_grants(&server);

        let mut update = server.update().fill(&change);
        // Credentials must not follow the URL to another host, so a changed URL needs them again.
        if connection_changed || has_new_headers {
            let credentials = credentials_for(auth_kind, change.headers.present().map(Vec::as_slice))?;
            update = update.credentials(credentials);
        }
        if connection_changed {
            update = update
                .status(initial_status(auth_kind))
                .expires_at(None::<Timestamp>)
                .connected_by(None::<Uuid>)
                .last_error(None::<String>);
        }
        if url_changed {
            update = update.tools_listed_at(None::<Timestamp>);
        }
        if let Some(project_ids) = &project_ids {
            update = update.all_projects(project_ids.is_none());
        }
        update.await?;

        if connection_changed {
            queue_revocation(old_grants).await?;
        }
        if url_changed {
            McpServerTool::query()
                .filter(McpServerTool::mcp_server_id.eq(server.id))
                .delete()
                .await?;
        }
        if let Some(project_ids) = project_ids {
            let project_ids = project_ids.map(|project_ids| project_ids.0).unwrap_or_default();
            server.projects().sync(project_ids.as_slice()).await?;
        }

        // "Choose tools" starts from every current tool on.
        if was_automatic && !server.all_tools {
            let tools = McpServerTool::query().filter(McpServerTool::mcp_server_id.eq(server.id));
            update!(tools { is_enabled: true }).await?;
        }
        if let Some(switches) = change.tools.present() {
            switch_tools(server.id, switches).await?;
        }
        if connection_changed || has_new_headers {
            queue_listing(&server).await?;
        }

        record_change(tx, workspace_id, &[mcp_change(server.id, Action::Update)]).await?;

        Ok(())
    })
    .await?;

    mcp_server_view(workspace_id, mcp_server_id)
        .await?
        .ok_or_else(|| laravel::abort(404))
}

fn initial_status(auth_kind: McpAuthKind) -> McpServerStatus {
    match auth_kind {
        McpAuthKind::Oauth => McpServerStatus::NotConnected,
        McpAuthKind::None | McpAuthKind::Headers => McpServerStatus::Connected,
    }
}

async fn switch_tools(mcp_server_id: Uuid, switches: &[ToolSwitch]) -> laravel::Result<()> {
    let last_switch: HashMap<Uuid, bool> = switches
        .iter()
        .map(|switch| (switch.tool_id, switch.is_enabled))
        .collect();
    let known_tools = McpServerTool::query()
        .filter(
            McpServerTool::mcp_server_id.eq(mcp_server_id)
                & McpServerTool::id.is_in(last_switch.keys().copied().collect::<Vec<_>>()),
        )
        .count()
        .await?;
    if known_tools != last_switch.len() as u64 {
        return Err(InvalidInput::new().with("tools", "Choose tools of this server.").into());
    }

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
        queue_revocation(oauth_grants(&server)).await?;
        record_change(tx, workspace_id, &[mcp_change(server.id, Action::Delete)]).await?;

        Ok(())
    })
    .await
}

#[derive(Queueable)]
pub struct ListMcpServerTools {
    pub mcp_server_id: Uuid,
    pub after_refresh: bool,
}

#[job]
impl ListMcpServerTools {
    async fn handle(self) -> laravel::Result<()> {
        list_mcp_server_tools(self.mcp_server_id, self.after_refresh).await
    }
}

pub async fn queue_listing(server: &McpServer) -> laravel::Result<()> {
    if server.request_headers().is_some() {
        ListMcpServerTools {
            mcp_server_id: server.id,
            after_refresh: false,
        }
        .dispatch()
        .await?;
    }

    Ok(())
}

pub async fn refresh_mcp_server(workspace_id: Uuid, mcp_server_id: Uuid) -> laravel::Result<()> {
    let server = find_mcp_server(workspace_id, mcp_server_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    queue_listing(&server).await
}

pub async fn queue_mcp_server_listings() -> laravel::Result<()> {
    let mut servers = McpServer::query()
        .filter(in_live_workspace("mcp_servers.workspace_id"))
        .cursor();
    while let Some(server) = servers.try_next().await? {
        queue_listing(&server).await?;
    }

    Ok(())
}

#[derive(Debug, PartialEq)]
pub struct ListedTool {
    pub name: String,
    pub description: String,
    pub is_read_only: bool,
    pub is_destructive: bool,
}

/// Why a listing failed. What it leaves on the server is a status and a message of ours, never the upstream's words.
#[derive(Debug, PartialEq)]
pub enum ListingFailure {
    Unauthorized,
    Unreachable,
    TimedOut,
    NotAllowed,
}

impl ListingFailure {
    pub fn outcome(&self) -> (McpServerStatus, &'static str) {
        match self {
            Self::Unauthorized => (
                McpServerStatus::ReconnectNeeded,
                "The server asked for new credentials.",
            ),
            Self::Unreachable => (McpServerStatus::Unreachable, "The server could not be reached."),
            Self::TimedOut => (McpServerStatus::Unreachable, "The server did not answer in time."),
            Self::NotAllowed => (
                McpServerStatus::Unreachable,
                "Denrei is not allowed to connect to this address.",
            ),
        }
    }
}

/// A guarded client for `url`, or none when the URL fails the guarded check.
fn guarded_client_for(url: &str) -> Option<Client> {
    let allow_private_urls = allow_private_urls();
    check_guarded_url(url, allow_private_urls).ok()?;

    guarded_client(allow_private_urls).ok()
}

pub async fn list_mcp_server_tools(mcp_server_id: Uuid, after_refresh: bool) -> laravel::Result<()> {
    let Some(server) =
        McpServer::first_where(McpServer::id.eq(mcp_server_id) & in_live_workspace("mcp_servers.workspace_id")).await?
    else {
        return Ok(());
    };
    let Some(headers) = server.request_headers() else {
        return Ok(());
    };

    let outcome = match guarded_client_for(&server.url) {
        Some(client) => fetch_tools(&client, &server.url, &headers).await,
        None => Err(ListingFailure::NotAllowed),
    };

    // The token may only have expired, and a successful refresh lists again. A 401 after a refresh means the fresh
    // token fails too.
    if server.auth_kind == McpAuthKind::Oauth && matches!(outcome, Err(ListingFailure::Unauthorized)) && !after_refresh
    {
        queue_token_refresh(mcp_server_id, false).await?;

        return Ok(());
    }

    record_listing(&server, outcome).await
}

/// `client` must be a guarded client, and `url` must have passed `check_guarded_url`. One timeout covers the whole
/// listing. A listing past the limits of `list_tools` fails, so the stored tools are never replaced by part of a list.
pub async fn fetch_tools(
    client: &Client,
    url: &str,
    headers: &BTreeMap<String, String>,
) -> Result<Vec<ListedTool>, ListingFailure> {
    tokio::time::timeout(LISTING_TIMEOUT, list_pages(client, url, headers))
        .await
        .map_err(|_| ListingFailure::TimedOut)?
}

async fn list_pages(
    client: &Client,
    url: &str,
    headers: &BTreeMap<String, String>,
) -> Result<Vec<ListedTool>, ListingFailure> {
    let transport = streamable_transport(client.clone(), url, headers, MAX_RESPONSE_BYTES);

    let service = ().serve(transport).await.map_err(|error| {
        if is_initialize_unauthorized(&error) {
            ListingFailure::Unauthorized
        } else {
            ListingFailure::Unreachable
        }
    })?;
    let tools = list_tools(&service, |_| true).await.map_err(|error| match error {
        ListError::Service(ServiceError::TransportSend(error)) if is_unauthorized(&error) => {
            ListingFailure::Unauthorized
        }
        _ => ListingFailure::Unreachable,
    })?;
    let tools: BTreeMap<String, ListedTool> = tools
        .into_iter()
        .filter_map(listed_tool)
        .map(|tool| (tool.name.clone(), tool))
        .collect();

    Ok(tools.into_values().collect())
}

fn listed_tool(tool: Tool) -> Option<ListedTool> {
    let name = tool.name.to_string();
    if !is_valid_tool_name(&name) {
        return None;
    }
    let description = tool
        .description
        .iter()
        .flat_map(|description| description.chars())
        .filter(|character| matches!(character, '\n' | '\t') || !is_hidden(*character))
        .take(MAX_TOOL_DESCRIPTION_LENGTH)
        .collect();
    let annotations = tool.annotations.as_ref();

    Some(ListedTool {
        name,
        description,
        is_read_only: annotations
            .and_then(|annotations| annotations.read_only_hint)
            .unwrap_or(false),
        is_destructive: annotations
            .and_then(|annotations| annotations.destructive_hint)
            .unwrap_or(false),
    })
}

/// `fetched` is the server as the fetch read it: a listing made with another URL or other credentials is dropped, so it
/// cannot overwrite what a reconnect, a refresh or an edit has set since. A runner's failure report records the same way.
pub async fn record_listing(
    fetched: &McpServer,
    outcome: Result<Vec<ListedTool>, ListingFailure>,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(fetched.workspace_id).await?;
        let Some(mut server) = find_mcp_server(fetched.workspace_id, fetched.id).await? else {
            return Ok(());
        };
        let headers = fetched.request_headers();
        if headers.is_none() || server.url != fetched.url || server.request_headers() != headers {
            return Ok(());
        }

        match outcome {
            Ok(tools) => {
                sync_tools(&server, tools).await?;
                update!(server {
                    status: McpServerStatus::Connected,
                    last_error: None,
                    tools_listed_at: Some(laravel::now().timestamp())
                })
                .await?;
            }
            Err(failure) => {
                let (status, message) = failure.outcome();
                update!(server {
                    status,
                    last_error: Some(message.to_owned())
                })
                .await?;
            }
        }
        record_change(tx, server.workspace_id, &[mcp_change(server.id, Action::Update)]).await?;

        Ok(())
    })
    .await
}

async fn sync_tools(server: &McpServer, listed: Vec<ListedTool>) -> laravel::Result<()> {
    let names: Vec<&str> = listed.iter().map(|tool| tool.name.as_str()).collect();
    McpServerTool::query()
        .filter(McpServerTool::mcp_server_id.eq(server.id) & McpServerTool::name.is_not_in(names))
        .delete()
        .await?;
    if listed.is_empty() {
        return Ok(());
    }

    let rows = listed.into_iter().map(|tool| {
        row!(McpServerTool {
            mcp_server_id: server.id,
            name: tool.name,
            description: tool.description,
            is_read_only: tool.is_read_only,
            is_destructive: tool.is_destructive,
            is_enabled: server.all_tools,
        })
    });
    McpServerTool::upsert(
        rows,
        (McpServerTool::mcp_server_id, McpServerTool::name),
        (
            McpServerTool::description,
            McpServerTool::is_read_only,
            McpServerTool::is_destructive,
        ),
    )
    .await?;

    Ok(())
}
