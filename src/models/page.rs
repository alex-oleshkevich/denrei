use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;

#[model]
pub struct Page {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Option<Uuid>,
    pub parent_id: Option<Uuid>,
    #[default]
    pub sort_order: f64,
    pub title: String,
    pub icon: Option<String>,
    #[default]
    pub body: String,
    pub version: i32,
    pub discardable: bool,
    #[default]
    pub full_width: bool,
    pub author_id: Uuid,
    pub deleted_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
