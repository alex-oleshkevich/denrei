use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;

#[model]
pub struct Repository {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub code_host_id: Uuid,
    pub host_repository_id: i64,
    pub path: String,
    pub project_id: Option<Uuid>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
