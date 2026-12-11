use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde_json::Value;

#[model]
pub struct Runner {
    #[key]
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub user_id: Uuid,
    pub name: String,
    #[default]
    pub labels: Value,
    pub agent_info: Option<Value>,
    pub status: String,
    pub status_reason: Option<String>,
    pub status_changed_at: Timestamp,
    pub quotas: Option<Value>,
    pub quotas_reported_at: Option<Timestamp>,
}
