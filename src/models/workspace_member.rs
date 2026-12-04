use laravel::model::{BelongsTo, model};
use laravel::str::Uuid;
use laravel::time::Timestamp;

use crate::models::Workspace;

/// A user's role in a workspace. A removed member keeps the row with `removed_at` set.
#[model]
pub struct WorkspaceMember {
    #[key]
    pub user_id: Uuid,
    pub workspace_id: Uuid,
    pub role: String,
    pub created_at: Timestamp,
    pub removed_at: Option<Timestamp>,

    #[belongs_to]
    pub workspace: BelongsTo<Workspace>,
}
