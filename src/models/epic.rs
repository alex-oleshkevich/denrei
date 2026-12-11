use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::time::civil::Date;

use super::Hue;

#[model]
pub struct Epic {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Uuid,
    pub title: String,
    #[default]
    pub description: String,
    pub lead_id: Option<Uuid>,
    pub start_date: Option<Date>,
    pub target_date: Option<Date>,
    pub hue: Hue,
    pub deleted_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
