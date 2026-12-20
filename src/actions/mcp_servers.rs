use std::collections::{BTreeMap, HashMap, HashSet};
use std::time::Duration;

use axum::http::{HeaderName, HeaderValue};
use denrei_client::guarded::{UrlRefused, check_url as check_guarded_url, guarded_client};
use denrei_client::reqwest::{Client, Error as HttpError, StatusCode};
use laravel::db;
use laravel::model::{create, update};
use laravel::queue::{self, Queueable, job};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use rmcp::model::{PaginatedRequestParams, Tool};
use rmcp::service::ClientInitializeError;
use rmcp::transport::streamable_http_client::{StreamableHttpClientTransportConfig, StreamableHttpError};
use rmcp::transport::{DynamicTransportError, StreamableHttpClientTransport};
use rmcp::{ServiceError, ServiceExt};
use serde::Serialize;

use crate::actions::members::lock_workspace;
use crate::actions::projects::checked_project_ids;
use crate::config::mcp::Mcp;
use crate::models::{McpAuthKind, McpCredentials, McpServer, McpServerProject, McpServerStatus, McpServerTool};
use crate::rules::{NoHiddenCharacters, is_hidden, strip_hidden_characters};
use crate::sync::{Action, Change, record_change};

pub const SERVERS_PER_WORKSPACE: u64 = 50;
const LISTING_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_RESPONSE_BYTES: usize = 5 * 1024 * 1024;
const MAX_TOOLS: usize = 500;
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
#[validate(authenticated)]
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
#[validate(authenticated)]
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

fn is_unconnected_oauth(auth_kind: McpAuthKind, status: McpServerStatus) -> bool {
    auth_kind == McpAuthKind::Oauth && status == McpServerStatus::NotConnected
}

fn credentials_for(auth_kind: McpAuthKind, headers: Option<&[HeaderInput]>) -> laravel::Result<Option<McpCredentials>> {
    if auth_kind != McpAuthKind::Headers {
        return Ok(None);
    }
    let invalid = |message| InvalidInput::new().with("headers", message);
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
    let project_ids = checked_project_ids(workspace_id, input.project_ids).await?;

    let mcp_server_id = db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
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
        for project_id in project_ids.iter().flat_map(|ids| ids.0.iter().copied()) {
            create!(McpServerProject {
                mcp_server_id: server.id,
                project_id,
            })
            .await?;
        }
        ListMcpServerTools {
            mcp_server_id: server.id,
        }
        .dispatch()
        .await?;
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
    let project_ids = match change.project_ids {
        Sometimes::Present(project_ids) => Some(checked_project_ids(workspace_id, project_ids).await?),
        Sometimes::Missing => None,
    };

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut server = find_mcp_server(workspace_id, mcp_server_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;

        let name = change.name.present().unwrap_or(&server.name).clone();
        let url = change.url.present().unwrap_or(&server.url).clone();
        let auth_kind = change.auth_kind.present().copied().unwrap_or(server.auth_kind);
        let was_automatic = server.all_tools;
        let all_tools = change.all_tools.present().copied().unwrap_or(was_automatic);

        // A bearer token must not follow the URL to another host, so a changed OAuth URL ends the connection.
        let is_new_account = auth_kind != server.auth_kind || (url != server.url && auth_kind == McpAuthKind::Oauth);
        let mut expires_at = server.expires_at;
        let mut connected_by = server.connected_by;
        let mut status = server.status;
        let mut last_error = server.last_error.clone();
        let mut credentials = server.credentials.as_ref().map(|credentials| (**credentials).clone());
        if is_new_account || !change.headers.is_missing() {
            credentials = credentials_for(auth_kind, change.headers.present().map(Vec::as_slice))?;
        }
        if is_new_account {
            expires_at = None;
            connected_by = None;
            status = initial_status(auth_kind);
            last_error = None;
        }
        let all_projects = project_ids.as_ref().map_or(server.all_projects, Option::is_none);
        let has_new_connection = url != server.url || auth_kind != server.auth_kind || !change.headers.is_missing();
        let should_list = has_new_connection && !is_unconnected_oauth(auth_kind, status);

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
            all_tools
        })
        .await?;

        if let Some(project_ids) = project_ids {
            McpServerProject::query()
                .filter(McpServerProject::mcp_server_id.eq(server.id))
                .delete()
                .await?;
            for project_id in project_ids.iter().flat_map(|ids| ids.0.iter().copied()) {
                create!(McpServerProject {
                    mcp_server_id: server.id,
                    project_id,
                })
                .await?;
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
        if should_list {
            ListMcpServerTools {
                mcp_server_id: server.id,
            }
            .dispatch()
            .await?;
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

async fn switch_tools(mcp_server_id: Uuid, switches: &[ToolSwitch]) -> laravel::Result<()> {
    for is_enabled in [true, false] {
        let tool_ids: Vec<Uuid> = switches
            .iter()
            .filter(|switch| switch.is_enabled == is_enabled)
            .map(|switch| switch.tool_id)
            .collect();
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
        McpServer::query().filter(McpServer::id.eq(server.id)).delete().await?;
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
    let mcp_server_ids = McpServer::query()
        .filter(McpServer::auth_kind.ne(McpAuthKind::Oauth) | McpServer::status.ne(McpServerStatus::NotConnected))
        .pluck(McpServer::id)
        .await?;
    queue::bulk(
        mcp_server_ids
            .into_iter()
            .map(|mcp_server_id| ListMcpServerTools { mcp_server_id }),
    )
    .await?;

    Ok(())
}

#[derive(Debug, PartialEq)]
pub struct ListedTool {
    pub name: String,
    pub description: String,
    pub is_read_only: bool,
    pub is_destructive: bool,
}

/// What a failed listing leaves on the server: a status and a message of ours, never the upstream's words.
#[derive(Debug, PartialEq)]
pub struct ListingFailure {
    pub status: McpServerStatus,
    pub message: &'static str,
}

const UNAUTHORIZED: ListingFailure = ListingFailure {
    status: McpServerStatus::ReconnectNeeded,
    message: "The server asked for new credentials.",
};
const UNREACHABLE: ListingFailure = ListingFailure {
    status: McpServerStatus::Unreachable,
    message: "The server did not list its tools.",
};
const TIMED_OUT: ListingFailure = ListingFailure {
    status: McpServerStatus::Unreachable,
    message: "The server did not answer in time.",
};
const NOT_ALLOWED: ListingFailure = ListingFailure {
    status: McpServerStatus::Unreachable,
    message: "Denrei is not allowed to connect to this address.",
};

pub async fn list_mcp_server_tools(mcp_server_id: Uuid) -> laravel::Result<()> {
    let Some(server) = McpServer::first_where(McpServer::id.eq(mcp_server_id)).await? else {
        return Ok(());
    };
    if is_unconnected_oauth(server.auth_kind, server.status) {
        return Ok(());
    }

    let allow_private_urls = laravel::config().section::<Mcp>().allow_private_urls;
    let outcome = match (
        check_guarded_url(&server.url, allow_private_urls),
        guarded_client(allow_private_urls),
    ) {
        (Ok(()), Ok(client)) => {
            let headers = server
                .credentials
                .as_ref()
                .map(|credentials| credentials.headers.clone())
                .unwrap_or_default();
            fetch_tools(&client, &server.url, &headers).await
        }
        _ => Err(NOT_ALLOWED),
    };

    record_listing(&server, outcome).await
}

/// `client` must be a guarded client, and `url` must have passed `check_guarded_url`.
pub async fn fetch_tools(
    client: &Client,
    url: &str,
    headers: &BTreeMap<String, String>,
) -> Result<Vec<ListedTool>, ListingFailure> {
    let mut config = StreamableHttpClientTransportConfig::with_uri(url);
    config.max_json_response_size = MAX_RESPONSE_BYTES;
    config.max_sse_event_size = MAX_RESPONSE_BYTES;
    for (name, value) in headers {
        if let (Ok(name), Ok(mut value)) = (HeaderName::from_bytes(name.as_bytes()), HeaderValue::from_str(value)) {
            value.set_sensitive(true);
            config.custom_headers.insert(name, value);
        }
    }
    let transport = StreamableHttpClientTransport::with_client(client.clone(), config);

    let service = tokio::time::timeout(LISTING_TIMEOUT, ().serve(transport))
        .await
        .map_err(|_| TIMED_OUT)?
        .map_err(|error| match &error {
            ClientInitializeError::TransportError { error, .. } if is_unauthorized(error) => UNAUTHORIZED,
            _ => UNREACHABLE,
        })?;
    let mut tools = Vec::new();
    let mut cursors = HashSet::new();
    let mut cursor = None;
    loop {
        let params = PaginatedRequestParams::default().with_cursor(cursor);
        let page = tokio::time::timeout(LISTING_TIMEOUT, service.list_tools(Some(params)))
            .await
            .map_err(|_| TIMED_OUT)?
            .map_err(|error| match &error {
                ServiceError::TransportSend(error) if is_unauthorized(error) => UNAUTHORIZED,
                _ => UNREACHABLE,
            })?;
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

fn is_unauthorized(error: &DynamicTransportError) -> bool {
    match error.error.downcast_ref::<StreamableHttpError<HttpError>>() {
        Some(StreamableHttpError::AuthRequired(_)) => true,
        Some(StreamableHttpError::Client(error)) => error.status() == Some(StatusCode::UNAUTHORIZED),
        Some(StreamableHttpError::UnexpectedServerResponse(message)) => message.starts_with("HTTP 401"),
        _ => false,
    }
}

fn listed_tool(tool: Tool) -> Option<ListedTool> {
    let name = strip_hidden_characters(&tool.name);
    if name.is_empty() || name.chars().count() > MAX_TOOL_NAME_LENGTH {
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

/// `fetched` is the server as the fetch read it: a listing of another URL or auth kind is dropped.
pub async fn record_listing(
    fetched: &McpServer,
    outcome: Result<Vec<ListedTool>, ListingFailure>,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(fetched.workspace_id).await?;
        let Some(mut server) = find_mcp_server(fetched.workspace_id, fetched.id).await? else {
            return Ok(());
        };
        if server.url != fetched.url
            || server.auth_kind != fetched.auth_kind
            || is_unconnected_oauth(server.auth_kind, server.status)
        {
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
                update!(server {
                    status: failure.status,
                    last_error: Some(failure.message.to_owned())
                })
                .await?;
            }
        }
        let changes = [Change {
            model: "mcp_servers",
            id: server.id,
            action: Action::Update,
        }];
        record_change(tx, server.workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

async fn sync_tools(server: &McpServer, listed: Vec<ListedTool>) -> laravel::Result<()> {
    let mut stored: HashMap<String, McpServerTool> = McpServerTool::query()
        .filter(McpServerTool::mcp_server_id.eq(server.id))
        .get()
        .await?
        .into_iter()
        .map(|tool| (tool.name.clone(), tool))
        .collect();

    for tool in listed {
        match stored.remove(&tool.name) {
            Some(mut existing) => {
                if (&existing.description, existing.is_read_only, existing.is_destructive)
                    != (&tool.description, tool.is_read_only, tool.is_destructive)
                {
                    update!(existing {
                        description: tool.description,
                        is_read_only: tool.is_read_only,
                        is_destructive: tool.is_destructive
                    })
                    .await?;
                }
            }
            None => {
                create!(McpServerTool {
                    mcp_server_id: server.id,
                    name: tool.name,
                    description: tool.description,
                    is_read_only: tool.is_read_only,
                    is_destructive: tool.is_destructive,
                    is_enabled: server.all_tools,
                })
                .await?;
            }
        }
    }

    let missing_ids: Vec<Uuid> = stored.into_values().map(|tool| tool.id).collect();
    McpServerTool::query()
        .filter(McpServerTool::id.is_in(missing_ids))
        .delete()
        .await?;

    Ok(())
}
