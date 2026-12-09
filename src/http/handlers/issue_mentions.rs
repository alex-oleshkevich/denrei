use laravel::prelude::*;

use crate::actions::issues::find_live_issue_in_project;
use crate::actions::links::{LinkedFrom, mentioned_in};
use crate::actions::projects::ProjectScope;
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<LinkedFrom>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;

    Ok(Json(mentioned_in(workspace.id, issue.id, &scope).await?))
}
