use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum WebhookDeliveryState {
    Queued,
    Delivered,
    Failed,
}

#[model]
pub struct WebhookDelivery {
    pub id: Uuid,
    pub webhook_id: Uuid,
    pub activity_id: Option<Uuid>,
    pub event: String,
    pub body: Option<String>,
    pub state: WebhookDeliveryState,
    #[default]
    pub attempts: i32,
    pub http_status: Option<i16>,
    pub error: Option<String>,
    pub created_at: Timestamp,
    pub last_attempt_at: Option<Timestamp>,
}
