use laravel::prelude::*;
use laravel::validation::InvalidInput;

use crate::actions::search::{SearchResults, search_workspace};
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[laravel::query]
pub struct WorkspaceSearch {
    #[default]
    q: String,
    project_key: Option<String>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(search): Query<WorkspaceSearch>,
) -> laravel::Result<Json<SearchResults>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if search.q.contains('\0') {
        return Err(InvalidInput::new()
            .with("q", "Search text cannot contain a NUL character.")
            .into());
    }

    Ok(Json(
        search_workspace(workspace.id, &search.q, search.project_key.as_deref()).await?,
    ))
}
