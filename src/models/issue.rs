use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum IssueType {
    Bug,
    Task,
}

#[model]
pub struct Issue {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Uuid,
    pub number: i32,
    pub r#type: IssueType,
    pub title: String,
    #[default]
    pub description: String,
    pub status_id: Uuid,
    #[default]
    pub priority: i16,
    pub assignee_id: Option<Uuid>,
    pub delegate_id: Option<Uuid>,
    pub reporter_id: Uuid,
    pub parent_id: Option<Uuid>,
    pub epic_id: Option<Uuid>,
    pub release_id: Option<Uuid>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
    pub deleted_at: Option<Timestamp>,
}

#[model]
pub(crate) struct IssueApp {
    #[key]
    pub issue_id: Uuid,
    pub app_id: Uuid,
}
