use std::collections::{BTreeMap, HashMap, HashSet};
use std::time::Duration;

use axum::http::{HeaderName, HeaderValue};
use denrei_client::Client;
use denrei_client::mcp::{is_initialize_unauthorized, is_unauthorized, streamable_transport};
use denrei_client::guarded::{UrlRefused, check_url as check_guarded_url, guarded_client};
use denrei_client::{Client, HttpError, StatusCode};
use laravel::db::{self, Json};
use laravel::model::{create, row, update};
use laravel::queue::{self, Queueable, job};
use laravel::str::Uuid;
use laravel::stream::TryStreamExt;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use rmcp::model::{PaginatedRequestParams, Tool};
use rmcp::service::ClientInitializeError;
use rmcp::transport::streamable_http_client::{StreamableHttpClientTransportConfig, StreamableHttpError};
use rmcp::transport::{DynamicTransportError, StreamableHttpClientTransport};
use rmcp::{ServiceError, ServiceExt};
use serde::Serialize;

use crate::actions::mcp_oauth::{RefreshMcpToken, oauth_grants, queue_revocation};
use crate::actions::mcp_runner::ensure_snapshot_fits;
use crate::actions::members::lock_workspace;
use crate::actions::projects::checked_project_ids;
use crate::config::mcp::Mcp;
use crate::models::{McpAuthKind, McpCredentials, McpServer, McpServerProject, McpServerStatus, McpServerTool};
use crate::rules::{NoHiddenCharacters, is_hidden};
use crate::sync::{Action, mcp_change, record_change};

pub const SERVERS_PER_WORKSPACE: u64 = 50;
pub const QUEUE_BATCH: u64 = 200;
const LISTING_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_RESPONSE_BYTES: usize = 5 * 1024 * 1024;
const MAX_TOOLS: usize = 500;
const MAX_PAGES: usize = 10;
const MAX_TOOL_NAME_LENGTH: usize = 128;
const MAX_TOOL_DESCRIPTION_LENGTH: usize = 2000;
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

pub async fn project_ids_by_server(server_ids: Vec<Uuid>) -> laravel::Result<HashMap<Uuid, Vec<Uuid>>> {
    let mut projects: HashMap<Uuid, Vec<Uuid>> = HashMap::new();
    for row in McpServerProject::query()
        .filter(McpServerProject::mcp_server_id.is_in(server_ids))
        .get()
        .await?
    {
        projects.entry(row.mcp_server_id).or_default().push(row.project_id);
    }

    Ok(projects)
}

async fn views(servers: Vec<McpServer>) -> laravel::Result<Vec<McpServerView>> {
    if servers.is_empty() {
        return Ok(Vec::new());
    }

    let server_ids: Vec<Uuid> = servers.iter().map(|server| server.id).collect();
    let mut projects = project_ids_by_server(server_ids.clone()).await?;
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
            header_names: match server.credentials.as_deref() {
                Some(McpCredentials::Headers { headers }) => headers.keys().cloned().collect(),
                _ => Vec::new(),
            },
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
    if !url.starts_with("https://") {
        return Err(InvalidInput::new()
            .with("url", "The URL must start with https://.")
            .into());
    }

    let allow_private_urls = laravel::config().section::<Mcp>().allow_private_urls;
    check_guarded_url(url, allow_private_urls).map_err(|refused| {
        let message = match refused {
            UrlRefused::Invalid => "Enter a valid URL.",
            UrlRefused::NotHttps => "The URL must start with https://.",
            UrlRefused::UserInfo => "The URL must not contain a username or password.",
            UrlRefused::IpLiteral | UrlRefused::Localhost => "Use a public host name, not an IP address or localhost.",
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
        if RESERVED_HEADERS.contains(&name.as_str()) {
            return Err(invalid("Denrei sets some header names itself. Pick another one.").into());
        }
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
            status: McpServerStatus::NotConnected,
            created_by: user_id,
        })
        .await?;
        if let Some(project_ids) = &project_ids {
            add_projects(server.id, project_ids).await?;
        }
        if server.request_headers().is_some() {
            ListMcpServerTools {
                mcp_server_id: server.id,
            }
            .dispatch()
            .await?;
        }
        ensure_snapshot_fits(workspace_id).await?;
        let changes = [mcp_change(server.id, Action::Insert)];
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
            (None, None, McpServerStatus::NotConnected, None)
        } else {
            (
                server.expires_at,
                server.connected_by,
                server.status,
                server.last_error.clone(),
            )
        };
        let all_projects = project_ids.as_ref().map_or(server.all_projects, Option::is_none);
        let has_new_connection = url != server.url || auth_kind != server.auth_kind || !change.headers.is_missing();

        let old_grants = oauth_grants(&server);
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

        if is_new_account {
            queue_revocation(old_grants).await?;
        }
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
        if has_new_connection && server.request_headers().is_some() {
            ListMcpServerTools {
                mcp_server_id: server.id,
            }
            .dispatch()
            .await?;
        }

        ensure_snapshot_fits(workspace_id).await?;
        let changes = [mcp_change(server.id, Action::Update)];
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
        queue_revocation(oauth_grants(&server)).await?;
        let changes = [mcp_change(server.id, Action::Delete)];
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

#[derive(Queueable)]
pub struct ListMcpServerTools {
    pub mcp_server_id: Uuid,
}

#[job]
impl ListMcpServerTools {
    async fn handle(self) -> laravel::Result<()> {
        list_mcp_server_tools(self.mcp_server_id).await
    }
}

pub async fn refresh_mcp_server(workspace_id: Uuid, mcp_server_id: Uuid) -> laravel::Result<()> {
    find_mcp_server(workspace_id, mcp_server_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    ListMcpServerTools { mcp_server_id }.dispatch().await?;

    Ok(())
}

pub async fn queue_mcp_server_listings() -> laravel::Result<()> {
    let mut pages = McpServer::query()
        .filter(McpServer::auth_kind.ne(McpAuthKind::Oauth) | McpServer::status.ne(McpServerStatus::NotConnected))
        .chunk_by_id(QUEUE_BATCH);
    while let Some(servers) = pages.try_next().await? {
        queue::bulk(servers.into_iter().map(|server| ListMcpServerTools {
            mcp_server_id: server.id,
        }))
        .await?;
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
    fn outcome(&self) -> (McpServerStatus, &'static str) {
        match self {
            Self::Unauthorized => (
                McpServerStatus::ReconnectNeeded,
                "The server asked for new credentials.",
            ),
            Self::Unreachable => (McpServerStatus::Unreachable, "The server did not list its tools."),
            Self::TimedOut => (McpServerStatus::Unreachable, "The server did not answer in time."),
            Self::NotAllowed => (
                McpServerStatus::Unreachable,
                "Denrei is not allowed to connect to this address.",
            ),
        }
    }
}

pub async fn list_mcp_server_tools(mcp_server_id: Uuid) -> laravel::Result<()> {
    let Some(server) = McpServer::first_where(McpServer::id.eq(mcp_server_id)).await? else {
        return Ok(());
    };
    let Some(headers) = server.request_headers() else {
        return Ok(());
    };

    let allow_private_urls = laravel::config().section::<Mcp>().allow_private_urls;
    let outcome = match (
        check_guarded_url(&server.url, allow_private_urls),
        guarded_client(allow_private_urls),
    ) {
        (Ok(()), Ok(client)) => {
            let headers = match server.credentials.as_deref() {
                Some(McpCredentials::Headers { headers }) => headers.clone(),
                _ => BTreeMap::new(),
            };
            fetch_tools(&client, &server.url, &headers).await
        }
        _ => Err(NOT_ALLOWED),
    };

    // The token may only have expired, and a successful refresh lists again.
    if server.auth_kind == McpAuthKind::Oauth && matches!(outcome, Err(ListingFailure::Unauthorized)) {
        RefreshMcpToken {
            mcp_server_id,
            only_if_due: false,
        }
        .dispatch()
        .await?;

        return Ok(());
    }

    record_listing(&server, outcome).await
}

/// `client` must be a guarded client, and `url` must have passed `check_guarded_url`. One timeout covers the whole
/// listing, and the paging stops at `MAX_PAGES`, at `MAX_TOOLS`, on an empty page and on a cursor it has seen.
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
    let mut tools = Vec::new();
    let mut cursors = HashSet::new();
    let mut cursor = None;
    for _ in 0..MAX_PAGES {
        let params = PaginatedRequestParams::default().with_cursor(cursor);
        let page = service.list_tools(Some(params)).await.map_err(|error| match &error {
            ServiceError::TransportSend(error) if is_unauthorized(error) => ListingFailure::Unauthorized,
            _ => ListingFailure::Unreachable,
        })?;
        if page.tools.is_empty() {
            break;
        }
        tools.extend(page.tools);

        let Some(next_cursor) = page.next_cursor else {
            break;
        };
        if tools.len() >= MAX_TOOLS || !cursors.insert(next_cursor.clone()) {
            break;
        }
        cursor = Some(next_cursor);
    }

    let tools: BTreeMap<String, ListedTool> = tools
        .into_iter()
        .filter_map(listed_tool)
        .map(|tool| (tool.name.clone(), tool))
        .collect();

    Ok(tools.into_values().take(MAX_TOOLS).collect())
}

// rmcp 3.12 keeps no status for a 401 without a usable challenge, only these two messages.
const INVALID_CHALLENGE: &str = "invalid www-authenticate header value";

fn is_unauthorized(error: &DynamicTransportError) -> bool {
    match error.error.downcast_ref::<StreamableHttpError<HttpError>>() {
        Some(StreamableHttpError::AuthRequired(_)) => true,
        Some(StreamableHttpError::Client(error)) => error.status() == Some(StatusCode::UNAUTHORIZED),
        Some(StreamableHttpError::UnexpectedServerResponse(message)) => {
            message.starts_with(&format!("HTTP {}", StatusCode::UNAUTHORIZED)) || message == INVALID_CHALLENGE
        }
        _ => false,
    }
}

fn listed_tool(tool: Tool) -> Option<ListedTool> {
    let name = tool.name.to_string();
    if name.is_empty() || name.chars().count() > MAX_TOOL_NAME_LENGTH || name.chars().any(is_hidden) {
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
/// cannot overwrite what a reconnect, a refresh or an edit has set since.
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
        let changes = [mcp_change(server.id, Action::Update)];
        record_change(tx, server.workspace_id, &changes).await?;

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
