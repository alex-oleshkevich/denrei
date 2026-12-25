use laravel::str::Uuid;
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::projects::find_project;
use crate::models::{ReleaseStage, ReleaseStatus};

#[derive(Serialize)]
pub struct ReleaseStatusView {
    pub status_id: Uuid,
    project_id: Uuid,
    pub name: String,
    pub category: ReleaseStage,
    sort_order: f64,
}

impl ReleaseStatusView {
    pub fn label(&self) -> Value {
        json!({ "name": self.name, "category": self.category })
    }
}

impl From<ReleaseStatus> for ReleaseStatusView {
    fn from(status: ReleaseStatus) -> Self {
        Self {
            status_id: status.id,
            project_id: status.project_id,
            name: status.name,
            category: status.category,
            sort_order: status.sort_order,
        }
    }
}

pub async fn release_status_rows(project_id: Uuid) -> laravel::Result<Vec<ReleaseStatusView>> {
    let mut statuses = ReleaseStatus::query()
        .filter(ReleaseStatus::project_id.eq(project_id))
        .order_by(ReleaseStatus::sort_order.asc())
        .order_by(ReleaseStatus::id.asc())
        .get()
        .await?;
    statuses.sort_by_key(|status| status.category as u8);

    Ok(statuses.into_iter().map(ReleaseStatusView::from).collect())
}

pub async fn release_status_view(workspace_id: Uuid, status_id: Uuid) -> laravel::Result<Option<ReleaseStatusView>> {
    let Some(status) = ReleaseStatus::first_where(ReleaseStatus::id.eq(status_id)).await? else {
        return Ok(None);
    };
    let project = find_project(workspace_id, status.project_id).await?;

    Ok(project.map(|_| status.into()))
}

pub fn first_status(statuses: &[ReleaseStatusView], category: ReleaseStage) -> laravel::Result<&ReleaseStatusView> {
    statuses
        .iter()
        .find(|status| status.category == category)
        .ok_or_else(|| laravel::Error::msg("the project has no release status of this category"))
}
