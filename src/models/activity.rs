use laravel::model::model;
use laravel::str::Uuid;
use laravel::time::Timestamp;

#[model(table = "activity")]
pub struct Activity {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub issue_id: Option<Uuid>,
    pub epic_id: Option<Uuid>,
    pub release_id: Option<Uuid>,
    pub page_id: Option<Uuid>,
    pub actor_id: Uuid,
    pub on_behalf_of: Option<Uuid>,
    pub kind: String,
    #[default]
    pub data: serde_json::Value,
    pub created_at: Timestamp,
}
