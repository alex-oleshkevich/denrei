use std::collections::BTreeMap;

use laravel::crypt::Encrypted;
use laravel::db;
use laravel::model::{BelongsToMany, HasMany, model};
use laravel::prelude::{Dates, Enum};
use laravel::str::Uuid;
use laravel::time::{Timestamp, ToSpan};
use rmcp::transport::auth::AuthorizationMetadata;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::models::Project;

const MAX_TOKEN_LIFETIME_SECONDS: i64 = 365 * 24 * 60 * 60;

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

/// An OAuth client Denrei holds for one MCP server: registered by Denrei or entered by a member, with the metadata of the
/// authorization server that issued it.
#[derive(Clone, Serialize, Deserialize)]
pub struct McpOauthClient {
    pub client_id: String,
    pub client_secret: Option<String>,
    pub metadata: AuthorizationMetadata,
    pub resource: String,
}

impl McpOauthClient {
    pub fn revocation_endpoint(&self) -> Option<&str> {
        self.metadata.additional_fields.get("revocation_endpoint")?.as_str()
    }

    /// The rule rmcp applies to the token endpoint: the secret goes in the body only when the server offers no Basic.
    pub fn uses_secret_post(&self) -> bool {
        let supports = |method: &str| {
            self.metadata
                .additional_fields
                .get("token_endpoint_auth_methods_supported")
                .and_then(Value::as_array)
                .is_some_and(|methods| methods.iter().any(|supported| supported == method))
        };

        supports("client_secret_post") && !supports("client_secret_basic")
    }
}

/// The token response as RFC 6749 §5.1 writes it, which rmcp's response type reads and writes too.
#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct McpOauthTokens {
    pub access_token: String,
    #[serde(default = "bearer")]
    pub token_type: String,
    pub refresh_token: Option<String>,
    pub expires_in: Option<i64>,
}

fn bearer() -> String {
    "bearer".to_owned()
}

impl McpOauthTokens {
    pub fn expires_at(&self) -> Option<Timestamp> {
        let lifetime = self.expires_in?.clamp(0, MAX_TOKEN_LIFETIME_SECONDS);

        Some(laravel::now().plus(lifetime.seconds()).timestamp())
    }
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

    #[belongs_to_many(table = "mcp_server_projects")]
    pub projects: BelongsToMany<Project>,
    #[has_many]
    pub tools: HasMany<McpServerTool>,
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
