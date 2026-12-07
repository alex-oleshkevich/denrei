use laravel::prelude::*;
use laravel::str::Uuid;

use crate::actions::issues::IssueView;
use crate::actions::labels::set_issue_labels;
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct IssueLabels {
    label_ids: Vec<Uuid>,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    Valid(input): Valid<IssueLabels>,
) -> laravel::Result<Json<IssueView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(
        set_issue_labels(workspace.id, user.id, project_id, issue_id, input.label_ids).await?,
    ))
}
