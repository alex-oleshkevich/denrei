use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;

#[model]
pub struct Environment {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Uuid,
    pub name: String,
    pub url: Option<String>,
    pub pull_request_url: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
