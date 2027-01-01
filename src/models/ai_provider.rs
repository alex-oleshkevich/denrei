use laravel::crypt::Encrypted;
use laravel::db::Json;
use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde_json::Value;

#[model(table = "ai_providers")]
pub struct AiProvider {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub name: String,
    pub kind: String,
    pub base_url: Option<String>,
    #[serde(skip)]
    pub encrypted_api_key: Encrypted<String>,
    #[default]
    pub can_read_code: bool,
    pub cached_models: Option<Json<Value>>,
    pub models_cached_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model(table = "agent_settings")]
pub struct AgentSetting {
    #[key]
    pub agent_id: Uuid,
    pub workspace_id: Uuid,
    pub provider_id: Option<Uuid>,
    pub model: Option<String>,
    pub effort: Option<String>,
    #[default]
    pub can_read_code: bool,
}
