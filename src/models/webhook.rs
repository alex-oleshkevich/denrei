use laravel::crypt::Encrypted;
use laravel::db::Json;
use laravel::model::{BelongsToMany, model};
use laravel::str::Uuid;
use laravel::time::Timestamp;

use crate::models::Project;

#[model]
pub struct Webhook {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub name: String,
    pub url: String,
    #[serde(skip)]
    pub secret: Encrypted<String>,
    pub events: Json<Vec<String>>,
    #[default]
    pub all_projects: bool,
    #[default]
    pub is_enabled: bool,
    pub failing_since: Option<Timestamp>,
    pub disabled_reason: Option<String>,
    pub created_by: Uuid,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to_many(table = "webhook_projects")]
    pub projects: BelongsToMany<Project>,
}
