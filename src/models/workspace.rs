use laravel::model::{HasMany, model};
use laravel::str::Uuid;
use laravel::time::Timestamp;

use crate::models::WorkspaceMember;

#[model(route_key = "slug")]
pub struct Workspace {
    pub id: Uuid,
    pub name: String,
    pub slug: String,
    #[default]
    pub session_close_days: i16,
    #[default]
    pub timezone: String,
    pub search_limit_micro_usd: Option<i64>,
    pub deleted_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[has_many]
    pub members: HasMany<WorkspaceMember>,
}
