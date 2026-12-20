use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum ReleaseStage {
    Planned,
    InProgress,
    Released,
    Canceled,
}

#[model]
pub struct Release {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Uuid,
    pub version: String,
    pub name: Option<String>,
    pub stage: ReleaseStage,
    pub target_date: Option<Date>,
    pub released_on: Option<Date>,
    #[default]
    pub notes: String,
    #[default]
    pub release_notes: String,
    pub deleted_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct ReleaseApp {
    #[key]
    pub release_id: Uuid,
    pub project_id: Uuid,
    pub app_id: Uuid,
    pub version: String,
}
