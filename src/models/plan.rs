use laravel::db::Json;
use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[model]
pub struct Plan {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Option<Uuid>,
    pub title: String,
    pub created_by: Uuid,
    pub deleted_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum PlanItemKind {
    Epic,
    Draft,
    Arrow,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct PlanItemBody {
    pub title: String,
    pub description: String,
    pub criteria: Vec<String>,
    pub is_later: bool,
    /// Set on what Create made, to the time of that press, so Undo takes back one press and nothing else.
    pub made_at: Option<i64>,
}

#[model]
pub struct PlanItem {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub plan_id: Uuid,
    pub kind: PlanItemKind,
    pub body: Json<PlanItemBody>,
    pub sort_order: Option<f64>,
    pub epic_item_id: Option<Uuid>,
    pub epic_id: Option<Uuid>,
    pub issue_id: Option<Uuid>,
    pub from_id: Option<Uuid>,
    pub to_id: Option<Uuid>,
    pub deleted_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
