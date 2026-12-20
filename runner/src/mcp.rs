use std::sync::Arc;
use std::time::Duration;

use agent_client_protocol::Error;
use agent_client_protocol::mcp_server::{MCP_BACKEND_FAILURE, MCP_SERVER_UNAVAILABLE};
use agent_client_protocol::v1::schema::{McpError, McpServer, McpServerAcp, MessageMcpResponse};
use denrei_client::reqwest::{Client, Response, StatusCode, redirect};
use serde_json::{Map, Value, json};
use tokio::time::timeout;
use tracing::warn;

use crate::options::base_url;
use crate::runner::Account;
use crate::text::strip_invisible_json;

const MAX_PARAMS_BYTES: usize = 1_048_576;
const MAX_REPLY_BYTES: usize = 5 * 1_048_576;
const INVALID_PARAMS: i32 = -32602;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);
const TOKEN_MIN_VALID: Duration = Duration::from_secs(60);
// No stored token stays valid this long, so `Account::token` refreshes.
const FORCE_REFRESH: Duration = Duration::MAX;

pub fn servers() -> Vec<McpServer> {
    vec![McpServer::Acp(McpServerAcp::new("denrei", "denrei"))]
}

pub fn declares(servers: &[McpServer], server_id: &str) -> bool {
    servers
        .iter()
        .any(|server| matches!(server, McpServer::Acp(acp) if &*acp.server_id.0 == server_id))
}

#[derive(Clone)]
pub struct Forwarder {
    client: Client,
    account: Arc<Account>,
}

impl Forwarder {
    #[expect(
        clippy::expect_used,
        reason = "the builder fails only where Client::new would panic too"
    )]
    pub fn new(account: Arc<Account>) -> Self {
        Self {
            client: Client::builder()
                .redirect(redirect::Policy::none())
                .build()
                .expect("a client without redirects"),
            account,
        }
    }

    pub async fn forward(
        &self,
        is_declared: bool,
        server_id: &str,
        method: &str,
        params: Option<Map<String, Value>>,
    ) -> Result<MessageMcpResponse, Error> {
        match server_id {
            "denrei" if is_declared => {
                let params = Value::Object(params.unwrap_or_default());

                timeout(REQUEST_TIMEOUT, self.forward_to_denrei(method, params))
                    .await
                    .map_err(|_| backend_failure())?
            }
            _ => Err(Error::new(MCP_SERVER_UNAVAILABLE, "no such MCP server")),
        }
    }

    async fn forward_to_denrei(&self, method: &str, params: Value) -> Result<MessageMcpResponse, Error> {
        if params.to_string().len() > MAX_PARAMS_BYTES {
            return Ok(MessageMcpResponse::error(McpError::new(
                INVALID_PARAMS,
                "the params are over 1 MiB",
            )));
        }

        let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        let name = matches!(method, "tools/call" | "prompts/get")
            .then(|| params["name"].as_str())
            .flatten();

        let mut response = self.post(TOKEN_MIN_VALID, method, name, &body).await?;
        if response.status() == StatusCode::UNAUTHORIZED {
            response = self.post(FORCE_REFRESH, method, name, &body).await?;
        }

        let mut reply = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| backend_failure())? {
            if reply.len() + chunk.len() > MAX_REPLY_BYTES {
                return Err(backend_failure());
            }
            reply.extend_from_slice(&chunk);
        }

        let mut reply: Value = serde_json::from_slice(&reply).map_err(|_| backend_failure())?;
        strip_invisible_json(&mut reply);
        let fields = reply.as_object_mut().ok_or_else(backend_failure)?;

        if let Some(error) = fields.remove("error") {
            let error = serde_json::from_value(error).map_err(|_| backend_failure())?;
            return Ok(MessageMcpResponse::error(error));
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
        body: &Value,
    ) -> Result<Response, Error> {
        let credential = self.account.token(min_valid).await.map_err(|_| backend_failure())?;
        let mut request = self
            .client
            .post(format!("{}/mcp", base_url(&self.account.url)))
            .bearer_auth(credential.access_token)
            .header("Accept", "application/json, text/event-stream")
            .header("MCP-Protocol-Version", "2026-07-28")
            .header("Mcp-Method", method)
            .json(body);
        if let Some(name) = name {
            request = request.header("Mcp-Name", name);
        }

        request.send().await.map_err(|_| backend_failure())
    }
}

fn backend_failure() -> Error {
    warn!("the MCP request to Denrei failed");

    Error::new(MCP_BACKEND_FAILURE, "the MCP request to Denrei failed")
}
