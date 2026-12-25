use laravel::prelude::*;

use crate::actions::issues::{IssueView, set_deleted_at};
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::http::principal::ByPerson;
use crate::models::User;

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    ByPerson(by_person): ByPerson,
) -> laravel::Result<Json<IssueView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(
        set_deleted_at(workspace.id, user.id, project_id, issue_id, None, by_person).await?,
    ))
}
