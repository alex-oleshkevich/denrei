use laravel::crypt::Encrypted;
use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum SearchProviderKind {
    Exa,
    Brave,
}

impl SearchProviderKind {
    pub fn name(self) -> &'static str {
        match self {
            Self::Exa => "Exa",
            Self::Brave => "Brave Search",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum SearchProviderStatus {
    Connected,
    KeyRejected,
    OutOfCredit,
}

#[model(table = "search_providers")]
pub struct SearchProvider {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub kind: SearchProviderKind,
    #[serde(skip)]
    pub encrypted_api_key: Encrypted<String>,
    pub price_micro_usd: Option<i64>,
    pub status: SearchProviderStatus,
    pub is_default: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model(table = "web_searches")]
pub struct WebSearch {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub agent_id: Uuid,
    pub session_id: Option<Uuid>,
    pub provider_kind: SearchProviderKind,
    pub cost_micro_usd: Option<i64>,
    pub created_at: Timestamp,
}
