use laravel::str::Uuid;
use laravel::validation::InvalidInput;
use serde::Serialize;

use crate::models::{Hue, Project};

#[derive(Serialize)]
pub struct ProjectView {
    project_id: Uuid,
    key: String,
    name: String,
    hue: Hue,
}

impl From<&Project> for ProjectView {
    fn from(project: &Project) -> Self {
        Self {
            project_id: project.id,
            key: project.key.clone(),
            name: project.name.clone(),
            hue: project.hue,
        }
    }
}

pub async fn find_project(workspace_id: Uuid, project_id: Uuid) -> laravel::Result<Option<Project>> {
    Project::first_where(Project::workspace_id.eq(workspace_id) & Project::id.eq(project_id)).await
}

pub async fn find_project_by_key(workspace_id: Uuid, key: &str) -> laravel::Result<Option<Project>> {
    Project::first_where(Project::workspace_id.eq(workspace_id) & Project::key.eq(key.to_uppercase())).await
}

pub async fn list_projects(workspace_id: Uuid) -> laravel::Result<Vec<Project>> {
    Project::query()
        .filter(Project::workspace_id.eq(workspace_id))
        .order_by(Project::name.asc())
        .order_by(Project::id.asc())
        .get()
        .await
}

pub async fn ensure_key_is_free(workspace_id: Uuid, key: &str, except: Option<Uuid>) -> laravel::Result<()> {
    let holder = Project::first_where(Project::workspace_id.eq(workspace_id) & Project::key.eq(key)).await?;
    if holder.is_some_and(|holder| Some(holder.id) != except) {
        return Err(InvalidInput::new().with("key", "This key is already in use.").into());
    }

    Ok(())
}
