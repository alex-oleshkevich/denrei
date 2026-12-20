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

#[derive(Clone, Default, Serialize, Deserialize, db::Json)]
pub struct McpCredentials {
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    #[serde(default)]
    pub access_token: Option<String>,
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
