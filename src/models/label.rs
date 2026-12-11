use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;

use crate::models::Hue;

#[model]
pub struct Label {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Option<Uuid>,
    pub name: String,
    pub hue: Hue,
    pub group_name: Option<String>,
    #[default]
    pub description: String,
    pub archived_at: Option<Timestamp>,
    pub deleted_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[model]
pub struct IssueLabel {
    #[key]
    pub issue_id: Uuid,
    pub label_id: Uuid,
}
