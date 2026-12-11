use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum SessionEntryKind {
    Prompt,
    Reply,
    Thought,
    Tool,
    Approval,
    Error,
    Options,
    Stop,
}

#[model]
pub struct SessionEntry {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub session_id: Uuid,
    pub kind: SessionEntryKind,
    pub author_id: Option<Uuid>,
    pub acp_id: Option<String>,
    pub body: Value,
    #[default]
    pub is_queued: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
