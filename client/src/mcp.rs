use std::collections::{BTreeMap, HashSet};

use reqwest::header::{HeaderName, HeaderValue};
use reqwest::{Client, Error as HttpError, StatusCode};
use rmcp::model::{PaginatedRequestParams, Tool};
use rmcp::service::{ClientInitializeError, RunningService};
use rmcp::transport::streamable_http_client::{StreamableHttpClientTransportConfig, StreamableHttpError};
use rmcp::transport::{DynamicTransportError, StreamableHttpClientTransport};
use rmcp::{RoleClient, ServiceError};
use serde_json::json;

const MAX_TOOL_NAME_LENGTH: usize = 128;
const MAX_TOOLS: usize = 500;
const MAX_TOOL_PAGES: usize = 64;
const MAX_LIST_BYTES: usize = 5 * 1_048_576;

/// The MCP tool-name rule: 1 to 128 characters of `A-Z a-z 0-9 _ . -`.
pub fn is_valid_tool_name(name: &str) -> bool {
    (1..=MAX_TOOL_NAME_LENGTH).contains(&name.len())
        && name
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '_' | '.' | '-'))
}

/// `client` must be a guarded client, and `url` must have passed the URL check.
/// A header that is not valid is left out. Header values stay out of logs.
pub fn streamable_transport(
    client: Client,
    url: &str,
    headers: &BTreeMap<String, String>,
    max_bytes: usize,
) -> StreamableHttpClientTransport<Client> {
    let mut config = StreamableHttpClientTransportConfig::with_uri(url);
    config.max_json_response_size = max_bytes;
    config.max_sse_event_size = max_bytes;
    for (name, value) in headers {
        if let (Ok(name), Ok(mut value)) = (HeaderName::from_bytes(name.as_bytes()), HeaderValue::from_str(value)) {
            value.set_sensitive(true);
            config.custom_headers.insert(name, value);
        }
    }

    StreamableHttpClientTransport::with_client(client, config)
}

pub fn is_initialize_unauthorized(error: &ClientInitializeError) -> bool {
    matches!(error, ClientInitializeError::TransportError { error, .. } if is_unauthorized(error))
}

pub fn is_unauthorized(error: &DynamicTransportError) -> bool {
    match error.error.downcast_ref::<StreamableHttpError<HttpError>>() {
        Some(StreamableHttpError::AuthRequired(_)) => true,
        Some(StreamableHttpError::Client(error)) => error.status() == Some(StatusCode::UNAUTHORIZED),
        // rmcp keeps no status for a 401 without a usable challenge, only these messages.
        Some(StreamableHttpError::UnexpectedServerResponse(message)) => {
            message.starts_with(&format!("HTTP {}", StatusCode::UNAUTHORIZED))
                || message == "invalid www-authenticate header value"
        }
        _ => false,
    }
}

pub enum ListError {
    Service(ServiceError),
    TooLarge,
}

/// Pages `tools/list` and keeps the tools `keep` accepts. The list ends with the upstream, an empty page or a cursor
/// seen before. Past the tool, page or byte limit it fails with `TooLarge` rather than return part of a list.
pub async fn list_tools(
    service: &RunningService<RoleClient, ()>,
    keep: impl Fn(&str) -> bool,
) -> Result<Vec<Tool>, ListError> {
    let mut tools = Vec::new();
    let mut bytes = 0;
    let mut cursors = HashSet::new();
    let mut cursor = None;

    for _ in 0..MAX_TOOL_PAGES {
        let params = PaginatedRequestParams::default().with_cursor(cursor);
        let page = service.list_tools(Some(params)).await.map_err(ListError::Service)?;
        if page.tools.is_empty() {
            return Ok(tools);
        }
        for tool in page.tools.into_iter().filter(|tool| keep(&tool.name)) {
            bytes += json!(tool).to_string().len();
            if tools.len() >= MAX_TOOLS || bytes > MAX_LIST_BYTES {
                return Err(ListError::TooLarge);
            }

            tools.push(tool);
        }

        match page.next_cursor {
            Some(next_cursor) if cursors.insert(next_cursor.clone()) => cursor = Some(next_cursor),
            _ => return Ok(tools),
        }
    }

    Err(ListError::TooLarge)
}
