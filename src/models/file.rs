use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;

#[model]
pub struct File {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub issue_id: Option<Uuid>,
    pub comment_id: Option<Uuid>,
    pub page_id: Option<Uuid>,
    pub session_entry_id: Option<Uuid>,
    pub uploader_id: Uuid,
    pub disk: String,
    pub path: String,
    pub name: String,
    pub mime: String,
    pub size: i64,
    pub deleted_at: Option<Timestamp>,
    pub created_at: Timestamp,
}
