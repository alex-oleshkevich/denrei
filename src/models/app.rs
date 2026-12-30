use laravel::db::{self, Transaction};
use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::{Uuid, uuid7};
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use serde::{Deserialize, Serialize};

#[model]
pub struct App {
    pub id: Uuid,
    pub workspace_id: Uuid,
    pub project_id: Uuid,
    pub name: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum DeliveryCategory {
    Pending,
    Active,
    Live,
    Failed,
}

#[model]
pub struct DeliveryStatus {
    pub id: Uuid,
    pub project_id: Uuid,
    pub app_id: Uuid,
    pub name: String,
    pub category: DeliveryCategory,
    pub sort_order: f64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[derive(db::FromRow)]
pub struct AppVersion {
    pub id: Uuid,
    pub project_id: Uuid,
    pub app_id: Uuid,
    pub version: String,
    pub released_on: Date,
    pub release_id: Option<Uuid>,
    pub actor_id: Uuid,
    pub on_behalf_of: Option<Uuid>,
    pub created_at: Timestamp,
}

pub struct NewAppVersion<'a> {
    pub project_id: Uuid,
    pub app_id: Uuid,
    pub version: &'a str,
    pub released_on: Date,
    pub release_id: Option<Uuid>,
    pub actor_id: Uuid,
    pub on_behalf_of: Option<Uuid>,
}

impl AppVersion {
    pub async fn record(tx: &mut Transaction<'_>, new: NewAppVersion<'_>) -> laravel::Result<()> {
        let (id, created_at) = (uuid7(), laravel::now().timestamp());

        db::query!(
            tx,
            "INSERT INTO app_versions (id, project_id, app_id, version, released_on, release_id, actor_id, on_behalf_of, created_at) \
             VALUES ({id}, {new.project_id}, {new.app_id}, {new.version}, {new.released_on}, {new.release_id}, {new.actor_id}, {new.on_behalf_of}, {created_at})"
        )
        .statement()
        .await?;

        Ok(())
    }
}
