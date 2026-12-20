use std::collections::BTreeMap;

use laravel::crypt::Encrypted;
use laravel::db;
use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum McpAuthKind {
    None,
    Oauth,
    Headers,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum McpServerStatus {
    NotConnected,
    Connected,
    ReconnectNeeded,
    Unreachable,
}

/// An OAuth client Denrei holds for one MCP server: registered by Denrei or entered by a member.
#[derive(Clone, Serialize, Deserialize)]
pub struct McpOauthClient {
    pub client_id: String,
    pub client_secret: Option<String>,
    pub issuer: Option<String>,
    pub token_endpoint: String,
    #[serde(default)]
    pub token_endpoint_auth_methods_supported: Option<Vec<String>>,
    pub revocation_endpoint: Option<String>,
    pub resource: String,
}

impl McpOauthClient {
    /// The rule rmcp applies to the token endpoint: the secret goes in the body only when the server offers no Basic.
    pub fn uses_secret_post(&self) -> bool {
        let supports = |method| {
            self.token_endpoint_auth_methods_supported
                .iter()
                .flatten()
                .any(|supported| supported == method)
        };

        supports("client_secret_post") && !supports("client_secret_basic")
    }
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct McpOauthTokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
}

/// A sign-in that has started. The callback must name its `attempt_id`, so a newer start voids an older link.
#[derive(Clone, Serialize, Deserialize)]
pub struct McpPendingOauth {
    pub attempt_id: Uuid,
    pub client: McpOauthClient,
}

#[derive(Clone, Serialize, Deserialize, db::Json)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[expect(
    clippy::large_enum_variant,
    reason = "a server holds one value, and boxing would clutter every match"
)]
pub enum McpCredentials {
    Headers {
        headers: BTreeMap<String, String>,
    },
    /// `client` and `tokens` are the working connection; they stay until a new sign-in replaces them.
    Oauth {
        client: Option<McpOauthClient>,
        tokens: Option<McpOauthTokens>,
        pending: Option<McpPendingOauth>,
    },
}

#[model]
pub struct McpServer {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub name: String,
    pub handle: String,
    pub url: String,
    pub auth_kind: McpAuthKind,
    #[serde(skip)]
    pub credentials: Option<Encrypted<McpCredentials>>,
    pub expires_at: Option<Timestamp>,
    #[default]
    pub all_projects: bool,
    #[default]
    pub all_tools: bool,
    pub status: McpServerStatus,
    pub last_error: Option<String>,
    pub tools_listed_at: Option<Timestamp>,
    pub connected_by: Option<Uuid>,
    pub created_by: Uuid,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct McpServerProject {
    #[key]
    pub mcp_server_id: Uuid,
    pub project_id: Uuid,
}

#[model]
pub struct McpServerTool {
    pub id: Uuid,
    pub mcp_server_id: Uuid,
    pub name: String,
    pub description: String,
    pub is_read_only: bool,
    pub is_destructive: bool,
    pub is_enabled: bool,
}

impl McpServer {
    /// The headers a request to the server carries. None when the server cannot be called yet: an OAuth server without
    /// an access token, or header authentication without headers.
    pub fn request_headers(&self) -> Option<BTreeMap<String, String>> {
        match (self.auth_kind, self.credentials.as_deref()) {
            (McpAuthKind::None, _) => Some(BTreeMap::new()),
            (McpAuthKind::Headers, Some(McpCredentials::Headers { headers })) => Some(headers.clone()),
            (
                McpAuthKind::Oauth,
                Some(McpCredentials::Oauth {
                    tokens: Some(McpOauthTokens { access_token, .. }),
                    ..
                }),
            ) => Some(BTreeMap::from([(
                "Authorization".to_owned(),
                format!("Bearer {access_token}"),
            )])),
            _ => None,
        }
    }
}
