use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum DeploymentStatus {
    Requested,
    Running,
    Succeeded,
    Failed,
    Canceled,
}

#[model]
pub struct Deployment {
    pub id: Uuid,
    pub environment_id: Uuid,
    pub status: DeploymentStatus,
    pub r#ref: Option<String>,
    pub sha: Option<String>,
    pub error: Option<String>,
    pub log_url: Option<String>,
    pub actor_id: Option<Uuid>,
    pub created_at: Timestamp,
    pub started_at: Option<Timestamp>,
    pub finished_at: Option<Timestamp>,
}
