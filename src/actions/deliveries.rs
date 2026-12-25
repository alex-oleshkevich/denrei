use laravel::model::create;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};

use crate::models::{DeliveryCategory, DeliveryStatus};

const WEB_STATUSES: [(&str, DeliveryCategory); 4] = [
    ("Pending", DeliveryCategory::Pending),
    ("Deploying", DeliveryCategory::Active),
    ("Deployed", DeliveryCategory::Live),
    ("Failed", DeliveryCategory::Failed),
];
const STORE_STATUSES: [(&str, DeliveryCategory); 6] = [
    ("Pending", DeliveryCategory::Pending),
    ("Submitted", DeliveryCategory::Active),
    ("In review", DeliveryCategory::Active),
    ("Approved", DeliveryCategory::Active),
    ("Released", DeliveryCategory::Live),
    ("Rejected", DeliveryCategory::Failed),
];

#[derive(Clone, Copy, Default, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum DeliveryPreset {
    #[default]
    Web,
    Store,
}

pub async fn create_delivery_statuses(project_id: Uuid, app_id: Uuid, preset: DeliveryPreset) -> laravel::Result<()> {
    let statuses: &[_] = match preset {
        DeliveryPreset::Web => &WEB_STATUSES,
        DeliveryPreset::Store => &STORE_STATUSES,
    };
    for (position, &(name, category)) in (1_u8..).zip(statuses) {
        create!(DeliveryStatus {
            project_id,
            app_id,
            name,
            category,
            sort_order: f64::from(position),
        })
        .await?;
    }

    Ok(())
}
