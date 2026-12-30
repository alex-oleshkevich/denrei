use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum CriterionStatus {
    Open,
    Passed,
    Failed,
}

#[model(table = "acceptance_criteria")]
pub struct AcceptanceCriterion {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub issue_id: Uuid,
    pub position: i32,
    pub text: String,
    #[default]
    pub status: CriterionStatus,
    pub evidence_url: Option<String>,
    pub evidence_reference_id: Option<Uuid>,
    pub evidence_note: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
