use laravel::prelude::*;

use super::apps::workspace_id;
use super::projects::ProjectParams;
use crate::actions::projects::find_project;
use crate::actions::release_statuses::{ReleaseStatusView, release_status_rows};
use crate::models::User;

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
) -> laravel::Result<Json<Vec<ReleaseStatusView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    find_project(workspace_id, params.project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(release_status_rows(params.project_id).await?))
}
