use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum AgentMemoryKind {
    Decision,
    Constraint,
    User,
    Metric,
    Risk,
    Question,
}

#[model]
pub struct AgentMemory {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Uuid,
    pub kind: AgentMemoryKind,
    pub text: String,
    #[default]
    pub is_pinned: bool,
    pub author_id: Uuid,
    pub source_issue_id: Option<Uuid>,
    pub source_comment_id: Option<Uuid>,
    pub source_epic_id: Option<Uuid>,
    pub superseded_by: Option<Uuid>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
