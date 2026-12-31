use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum SessionStatus {
    Idle,
    Running,
    Asking,
    Error,
    Closed,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum SessionErrorReason {
    TurnFailed,
    AgentCrashed,
    UsageLimit,
    ContextFull,
}

#[model(table = "agent_sessions")]
pub struct AgentSession {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub agent_id: Uuid,
    pub provider_id: Option<Uuid>,
    pub project_id: Option<Uuid>,
    pub issue_id: Option<Uuid>,
    pub loop_id: Option<Uuid>,
    pub plan_id: Option<Uuid>,
    pub started_by_id: Uuid,
    pub title: String,
    pub status: SessionStatus,
    pub error_reason: Option<SessionErrorReason>,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub context_used_tokens: Option<i64>,
    pub context_window_tokens: Option<i64>,
    pub input_tokens: Option<i64>,
    pub output_tokens: Option<i64>,
    pub cache_read_tokens: Option<i64>,
    #[default]
    pub active_ms: i64,
    pub cost_micro_usd: Option<i64>,
    pub last_activity_at: Timestamp,
    pub started_at: Timestamp,
    pub closed_at: Option<Timestamp>,
}
