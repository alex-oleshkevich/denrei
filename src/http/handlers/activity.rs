use laravel::prelude::*;

use crate::actions::activity::ActivityView;
use crate::actions::issues::find_issue_in_project;
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{Activity, User};

const ACTIVITY_PER_ISSUE: u64 = 500;

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
) -> laravel::Result<Json<Vec<ActivityView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let issue = find_issue_in_project(workspace.id, project_id, issue_id).await?;

    let mut activity = Activity::query()
        .filter(Activity::workspace_id.eq(workspace.id) & Activity::issue_id.eq(issue.id))
        .order_by(Activity::created_at.desc())
        .order_by(Activity::id.desc())
        .limit(ACTIVITY_PER_ISSUE)
        .get()
        .await?;
    activity.reverse();

    Ok(Json(activity.iter().map(ActivityView::from).collect()))
}
