use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};
use std::time::Duration;

use agent_client_protocol::Error;
use agent_client_protocol::mcp_server::{MCP_BACKEND_FAILURE, MCP_SERVER_UNAVAILABLE};
use agent_client_protocol::v1::schema::{McpError, McpServer, McpServerAcp, MessageMcpResponse};
use denrei_client::guarded::{check_url, guarded_client};
use denrei_client::login::read_capped;
use denrei_client::mcp::{
    ListError, is_initialize_unauthorized, is_unauthorized, is_valid_tool_name, list_tools, streamable_transport,
};
use denrei_client::{Client, Response, StatusCode, client_without_redirects};
use denrei_protocol::{McpConfig, McpServerConfig, McpStatus, McpStatusKind};
use rmcp::model::{
    CallToolRequestParams, DiscoverResult, Implementation, ProtocolVersion, ServerCapabilities, ServerConfig,
    ToolsCapability,
};
use rmcp::service::{ClientInitializeError, RunningService};
use rmcp::{RoleClient, ServiceError, ServiceExt};
use serde_json::{Map, Value, json};
use tokio::sync::{mpsc, watch};
use tokio::time::timeout;
use tracing::warn;

use crate::acp::Outbound;
use crate::options::base_url;
use crate::runner::Account;
use crate::text::{strip_invisible, strip_invisible_json};

mod secrets;
pub(crate) use secrets::{SecretValues, Secrets};

const MAX_PARAMS_BYTES: usize = 1_048_576;
const MAX_REPLY_BYTES: usize = 5 * 1_048_576;
const INVALID_PARAMS: i32 = -32602;
const METHOD_NOT_FOUND: i32 = -32601;
const NO_REVISION: i64 = -1;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);
const REFRESH_WAIT: Duration = Duration::from_secs(10);
const TOKEN_MIN_VALID: Duration = Duration::from_secs(60);
// No stored token stays valid this long, so `Account::token` refreshes.
const FORCE_REFRESH: Duration = Duration::MAX;

/// The servers a session declared to its agent, and what the session may use of each.
pub struct Declared {
    pub servers: Vec<McpServer>,
    grants: Arc<Mutex<Grants>>,
}

impl Declared {
    pub fn includes(&self, server_id: &str) -> bool {
        self.servers
            .iter()
            .any(|server| matches!(server, McpServer::Acp(acp) if &*acp.server_id.0 == server_id))
    }

    fn allows_tool(&self, handle: &str, tool: &str) -> bool {
        lock(&self.grants)
            .servers
            .get(handle)
            .is_some_and(|grant| grant.allows(tool))
    }

    /// A session keeps no server the agent cannot take over ACP.
    pub fn clear(&mut self) {
        self.servers.clear();
        lock(&self.grants).servers.clear();
    }
}

/// The upstream servers of a session's project. Every new snapshot narrows them, and nothing gives back what a session lost.
struct Grants {
    project_id: Option<String>,
    servers: HashMap<String, Grant>,
}

#[derive(Clone)]
struct Grant {
    // The URL only, not the headers: an OAuth token refresh rewrites them under a running session.
    url: String,
    tools: Option<Vec<String>>,
}

impl Grants {
    fn narrow(&mut self, config: &McpConfig) {
        let project_id = self.project_id.as_deref();
        self.servers.retain(|handle, grant| {
            let Some(server) = latest(config, project_id, handle, &grant.url) else {
                return false;
            };
            grant.tools = match (grant.tools.take(), &server.tools) {
                (start, None) => start,
                (None, latest) => latest.clone(),
                (Some(start), Some(latest)) => Some(start.into_iter().filter(|tool| latest.contains(tool)).collect()),
            };

            true
        });
    }
}

impl Grant {
    fn allows(&self, tool: &str) -> bool {
        is_valid_tool_name(tool)
            && self
                .tools
                .as_ref()
                .is_none_or(|allowed| allowed.iter().any(|name| name == tool))
    }
}

fn latest<'a>(
    config: &'a McpConfig,
    project_id: Option<&'a str>,
    handle: &str,
    url: &str,
) -> Option<&'a McpServerConfig> {
    config
        .servers_for_project(project_id)
        .find(|server| server.handle == handle && server.url == url)
}

fn granted(declared: &Declared, config: &McpConfig, handle: &str) -> Option<(McpServerConfig, Grant)> {
    let (project_id, grant) = {
        let grants = lock(&declared.grants);

        (grants.project_id.clone(), grants.servers.get(handle).cloned()?)
    };
    let server = latest(config, project_id.as_deref(), handle, &grant.url)?.clone();

    Some((server, grant))
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Builds the client for one upstream URL, or refuses the URL.
pub type Guard = fn(&str, bool) -> Option<Client>;

pub fn guarded(url: &str, allow_private_urls: bool) -> Option<Client> {
    check_url(url, allow_private_urls).ok()?;

    guarded_client(allow_private_urls).ok()
}

type Service = Arc<RunningService<RoleClient, ()>>;
type Slot = Arc<tokio::sync::Mutex<Option<Upstream>>>;

struct Upstream {
    url: String,
    headers: BTreeMap<String, String>,
    allow_private_urls: bool,
    service: Service,
}

#[derive(Clone)]
enum Request {
    List,
    Call(Box<CallToolRequestParams>),
}

enum Failure {
    Remote(Box<McpError>),
    Unauthorized,
    Unreachable,
}

impl From<ServiceError> for Failure {
    fn from(error: ServiceError) -> Self {
        match error {
            ServiceError::McpError(data) => {
                Self::Remote(Box::new(McpError::new(data.code.0, strip_invisible(&data.message))))
            }
            ServiceError::TransportSend(error) if is_unauthorized(&error) => Self::Unauthorized,
            _ => Self::Unreachable,
        }
    }
}

impl From<ListError> for Failure {
    fn from(error: ListError) -> Self {
        match error {
            ListError::Service(error) => error.into(),
            ListError::TooLarge => Self::Unreachable,
        }
    }
}

impl From<ClientInitializeError> for Failure {
    fn from(error: ClientInitializeError) -> Self {
        if is_initialize_unauthorized(&error) {
            Self::Unauthorized
        } else {
            Self::Unreachable
        }
    }
}

struct ExternalState {
    config: watch::Sender<Arc<McpConfig>>,
    slots: HashMap<String, Slot>,
    sessions: Vec<Weak<Mutex<Grants>>>,
}

struct External {
    state: Mutex<ExternalState>,
    guard: Guard,
    outbound: mpsc::Sender<Outbound>,
}

#[derive(Clone)]
pub struct Forwarder {
    pub(crate) secrets: Option<Arc<Secrets>>,
    client: Client,
    account: Arc<Account>,
    external: Arc<External>,
}

impl Forwarder {
    #[expect(
        clippy::expect_used,
        reason = "the builder fails only where Client::new would panic too"
    )]
    pub fn new(account: Arc<Account>, outbound: mpsc::Sender<Outbound>, guard: Guard) -> Self {
        let empty = McpConfig {
            revision: NO_REVISION,
            allow_private_urls: false,
            servers: Vec::new(),
        };

        Self {
            secrets: None,
            client: client_without_redirects().expect("a client without redirects"),
            account,
            external: Arc::new(External {
                state: Mutex::new(ExternalState {
                    config: watch::Sender::new(Arc::new(empty)),
                    slots: HashMap::new(),
                    sessions: Vec::new(),
                }),
                guard,
                outbound,
            }),
        }
    }

    /// Keeps the snapshot unless its revision is lower, narrows every live session to it, and drops the clients of servers that left it.
    pub fn update_config(&self, config: McpConfig) {
        let mut state = self.state();
        let ExternalState {
            config: current,
            slots,
            sessions,
        } = &mut *state;
        current.send_if_modified(|current| {
            let is_newer = config.revision >= current.revision;
            if is_newer {
                *current = Arc::new(config);
            }

            is_newer
        });
        let current = current.borrow().clone();

        sessions.retain(|grants| {
            let Some(grants) = grants.upgrade() else {
                return false;
            };
            lock(&grants).narrow(&current);

            true
        });
        slots.retain(|handle, _| current.servers.iter().any(|server| &server.handle == handle));
    }

    /// `denrei` and the servers the latest snapshot gives `project_id`, with the grants the session keeps.
    pub fn declare(&self, project_id: Option<String>) -> Declared {
        let mut state = self.state();
        let acp = |handle: &str| McpServer::Acp(McpServerAcp::new(handle.to_owned(), handle.to_owned()));
        let config = Arc::clone(&state.config.borrow());
        let granted: Vec<&McpServerConfig> = config.servers_for_project(project_id.as_deref()).collect();
        let servers = std::iter::once(acp("denrei"))
            .chain(granted.iter().map(|server| acp(&server.handle)))
            .collect();
        let grants = Arc::new(Mutex::new(Grants {
            servers: granted
                .iter()
                .map(|server| {
                    let grant = Grant {
                        url: server.url.clone(),
                        tools: server.tools.clone(),
                    };

                    (server.handle.clone(), grant)
                })
                .collect(),
            project_id,
        }));
        state.sessions.retain(|session| session.strong_count() > 0);
        state.sessions.push(Arc::downgrade(&grants));

        Declared { servers, grants }
    }

    pub async fn forward(
        &self,
        declared: Option<&Declared>,
        server_id: &str,
        method: &str,
        params: Option<Map<String, Value>>,
    ) -> Result<MessageMcpResponse, Error> {
        let Some(declared) = declared.filter(|declared| declared.includes(server_id)) else {
            return Err(unavailable());
        };

        match server_id {
            "denrei" => {
                let params = Value::Object(params.unwrap_or_default());

                timeout(REQUEST_TIMEOUT, self.forward_to_denrei(method, params))
                    .await
                    .map_err(|_| backend_failure())?
            }
            handle => {
                self.forward_to_upstream(declared, handle, method, params.unwrap_or_default())
                    .await
            }
        }
    }

    fn state(&self) -> MutexGuard<'_, ExternalState> {
        lock(&self.external.state)
    }

    async fn forward_to_upstream(
        &self,
        declared: &Declared,
        handle: &str,
        method: &str,
        params: Map<String, Value>,
    ) -> Result<MessageMcpResponse, Error> {
        let mut changes = self.state().config.subscribe();
        let config = Arc::clone(&changes.borrow_and_update());
        let Some((server, grant)) = granted(declared, &config, handle) else {
            return if method == "tools/call" {
                Ok(turned_off())
            } else {
                Err(unavailable())
            };
        };
        let request = match method {
            "initialize" => return Ok(MessageMcpResponse::success(initialize_result(&params))),
            "server/discover" => return Ok(MessageMcpResponse::success(discover_result())),
            "ping" => return Ok(MessageMcpResponse::success(json!({}))),
            "tools/list" => Request::List,
            "tools/call" => {
                let Ok(call) = serde_json::from_value::<CallToolRequestParams>(Value::Object(params)) else {
                    return Ok(MessageMcpResponse::error(McpError::new(
                        INVALID_PARAMS,
                        "invalid params",
                    )));
                };
                if !grant.allows(&call.name) {
                    return Ok(turned_off());
                }

                Request::Call(Box::new(call))
            }
            _ => {
                return Ok(MessageMcpResponse::error(McpError::new(
                    METHOD_NOT_FOUND,
                    "method not found",
                )));
            }
        };

        let mut revision = config.revision;
        let mut outcome = self.send(declared, &config, &server, request.clone()).await;
        if let Err(Failure::Unauthorized) = &outcome {
            let Some(retried) = self
                .retry_with_new_headers(declared, handle, revision, &server.headers, &mut changes, request)
                .await
            else {
                return Err(backend_failure());
            };
            (revision, outcome) = retried;
        }

        match outcome {
            Ok(mut result) => {
                strip_invisible_json(&mut result);

                Ok(MessageMcpResponse::success(result))
            }
            Err(Failure::Remote(error)) => Ok(MessageMcpResponse::error(*error)),
            Err(failure) => {
                self.report(handle, &failure, revision);

                Err(backend_failure())
            }
        }
    }

    fn report(&self, handle: &str, failure: &Failure, revision: i64) {
        let _ = self
            .external
            .outbound
            .try_send(Outbound::McpStatus(status(handle, failure, revision)));
    }

    /// Reports the 401, waits for a snapshot whose headers for `handle` differ from the ones that got it, then sends the request once more. `None` when the server leaves the snapshot, or the report or new headers do not come in time.
    async fn retry_with_new_headers(
        &self,
        declared: &Declared,
        handle: &str,
        revision: i64,
        stale_headers: &BTreeMap<String, String>,
        changes: &mut watch::Receiver<Arc<McpConfig>>,
        request: Request,
    ) -> Option<(i64, Result<Value, Failure>)> {
        let unauthorized = Outbound::McpStatus(status(handle, &Failure::Unauthorized, revision));
        let config = timeout(REFRESH_WAIT, async {
            self.external.outbound.send(unauthorized).await.ok()?;
            loop {
                let config = Arc::clone(&changes.borrow_and_update());
                let (server, _) = granted(declared, &config, handle)?;
                if server.headers != *stale_headers {
                    return Some(config);
                }

                changes.changed().await.ok()?;
            }
        })
        .await
        .ok()??;
        let (server, _) = granted(declared, &config, handle)?;

        Some((config.revision, self.send(declared, &config, &server, request).await))
    }

    async fn send(
        &self,
        declared: &Declared,
        config: &McpConfig,
        server: &McpServerConfig,
        request: Request,
    ) -> Result<Value, Failure> {
        let mut connected = None;
        let outcome = timeout(REQUEST_TIMEOUT, async {
            let service = connected.insert(self.service(config, server).await?);
            // The request may have waited for the client or the provider; the grant is as live as it is now.
            let allows = |tool: &str| declared.allows_tool(&server.handle, tool);

            Ok(match request {
                Request::List => {
                    let mut tools = list_tools(service, allows).await?;
                    tools.retain(|tool| allows(&tool.name));

                    json!({ "tools": tools })
                }
                Request::Call(call) if !allows(&call.name) => {
                    return Err(Failure::Remote(Box::new(turned_off_error())));
                }
                Request::Call(call) => json!(service.call_tool(*call).await?),
            })
        })
        .await
        .unwrap_or(Err(Failure::Unreachable));

        if let (Some(service), Err(Failure::Unauthorized | Failure::Unreachable)) = (connected, &outcome) {
            self.evict(&server.handle, &service);
        }

        outcome
    }

    /// Drops the slot of `handle` unless a later request already replaced the failed service or still holds the slot.
    fn evict(&self, handle: &str, failed: &Service) {
        let slot = self.state().slots.get(handle).cloned();
        if let Some(slot) = slot
            && let Ok(mut slot) = slot.try_lock()
            && slot
                .as_ref()
                .is_some_and(|upstream| Arc::ptr_eq(&upstream.service, failed))
        {
            slot.take();
        }
    }

    async fn service(&self, config: &McpConfig, server: &McpServerConfig) -> Result<Service, Failure> {
        let slot = Arc::clone(self.state().slots.entry(server.handle.clone()).or_default());
        let mut slot = slot.lock().await;
        if let Some(upstream) = slot.as_ref().filter(|upstream| {
            upstream.url == server.url
                && upstream.headers == server.headers
                && upstream.allow_private_urls == config.allow_private_urls
        }) {
            return Ok(Arc::clone(&upstream.service));
        }

        let client = (self.external.guard)(&server.url, config.allow_private_urls).ok_or(Failure::Unreachable)?;
        let transport = streamable_transport(client, &server.url, &server.headers, MAX_REPLY_BYTES);
        let service = Arc::new(().serve(transport).await?);
        *slot = Some(Upstream {
            url: server.url.clone(),
            headers: server.headers.clone(),
            allow_private_urls: config.allow_private_urls,
            service: Arc::clone(&service),
        });

        Ok(service)
    }

    async fn forward_to_denrei(&self, method: &str, params: Value) -> Result<MessageMcpResponse, Error> {
        let name = matches!(method, "tools/call" | "prompts/get")
            .then(|| params["name"].as_str())
            .flatten();
        let body = serde_json::to_vec(&json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }))
            .map_err(|_| backend_failure())?;
        if body.len() > MAX_PARAMS_BYTES {
            return Ok(MessageMcpResponse::error(McpError::new(
                INVALID_PARAMS,
                "the params are over 1 MiB",
            )));
        }

        if method == "tools/call"
            && let Some(secrets) = &self.secrets
            && let Some(reply) = secrets.call(&params).await
        {
            return Ok(reply);
        }
        let mut response = self.post(TOKEN_MIN_VALID, method, name, &body).await?;
        if response.status() == StatusCode::UNAUTHORIZED {
            response = self.post(FORCE_REFRESH, method, name, &body).await?;
        }

        let reply = read_capped(response, MAX_REPLY_BYTES)
            .await
            .map_err(|_| backend_failure())?;
        let mut reply: Value = serde_json::from_slice(&reply).map_err(|_| backend_failure())?;
        strip_invisible_json(&mut reply);
        let fields = reply.as_object_mut().ok_or_else(backend_failure)?;

        if let Some(error) = fields.remove("error") {
            let error = serde_json::from_value(error).map_err(|_| backend_failure())?;
            return Ok(MessageMcpResponse::error(error));
        }

        if method == "tools/list"
            && let Some(secrets) = &self.secrets
            && params.get("cursor").is_none()
            && let Some(tools) = fields
                .get_mut("result")
                .and_then(|result| result["tools"].as_array_mut())
        {
            secrets.add_tools(tools).await;
        }
        fields
            .remove("result")
            .map(MessageMcpResponse::success)
            .ok_or_else(backend_failure)
    }

    async fn post(
        &self,
        min_valid: Duration,
        method: &str,
        name: Option<&str>,
        body: &[u8],
    ) -> Result<Response, Error> {
        let credential = self.account.token(min_valid).await.map_err(|_| backend_failure())?;

        let mut request = self
            .client
            .post(format!("{}/mcp", base_url(&self.account.url)))
            .bearer_auth(credential.access_token)
            .header("Accept", "application/json, text/event-stream")
            .header("MCP-Protocol-Version", "2026-07-28")
            .header("Mcp-Method", method)
            .header("Content-Type", "application/json")
            .body(body.to_vec());
        if let Some(name) = name {
            request = request.header("Mcp-Name", name);
        }

        request.send().await.map_err(|_| backend_failure())
    }
}

fn status(handle: &str, failure: &Failure, revision: i64) -> McpStatus {
    let (kind, error) = match failure {
        Failure::Unauthorized => (McpStatusKind::AuthFailed, "the server answered 401"),
        _ => (McpStatusKind::Unreachable, "the server did not answer"),
    };

    McpStatus {
        handle: handle.to_owned(),
        kind,
        revision,
        error: error.to_owned(),
    }
}

fn backend_failure() -> Error {
    warn!("the MCP request failed");

    Error::new(MCP_BACKEND_FAILURE, "the MCP request failed")
}

fn unavailable() -> Error {
    Error::new(MCP_SERVER_UNAVAILABLE, "no such MCP server")
}

fn turned_off_error() -> McpError {
    McpError::new(INVALID_PARAMS, "This tool was turned off in Denrei.")
}

fn turned_off() -> MessageMcpResponse {
    MessageMcpResponse::error(turned_off_error())
}

fn initialize_result(params: &Map<String, Value>) -> Value {
    let version = params
        .get("protocolVersion")
        .and_then(Value::as_str)
        .unwrap_or("2025-06-18");

    json!({
        "protocolVersion": version,
        "capabilities": { "tools": {} },
        "serverInfo": { "name": "denrei", "version": env!("CARGO_PKG_VERSION") },
    })
}

fn discover_result() -> Value {
    let mut capabilities = ServerCapabilities::default();
    capabilities.tools = Some(ToolsCapability::default());
    let config =
        ServerConfig::new(capabilities).with_server_info(Implementation::new("denrei", env!("CARGO_PKG_VERSION")));

    serde_json::to_value(DiscoverResult::from_server_info(
        ProtocolVersion::KNOWN_VERSIONS.to_vec(),
        config,
    ))
    .unwrap_or_default()
}
