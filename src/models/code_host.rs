use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum CodeHostKind {
    Github,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum CodeHostState {
    Active,
    Suspended,
    Disconnected,
}

#[model]
pub struct CodeHost {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub kind: CodeHostKind,
    pub state: CodeHostState,
    pub account_id: String,
    pub account_name: String,
    pub installation_id: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
