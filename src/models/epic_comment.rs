use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;

#[model]
pub struct EpicComment {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub epic_id: Uuid,
    pub author_id: Uuid,
    pub body: String,
    pub deleted_at: Option<Timestamp>,
    pub deleted_by: Option<Uuid>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
