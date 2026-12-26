use laravel::prelude::*;

use crate::actions::activity::ActivityView;
use crate::actions::epics::find_epic_in_project;
use crate::http::handlers::epics::EpicParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{Activity, User};

const ACTIVITY_PER_EPIC: u64 = 500;

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(EpicParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
    }): Params<EpicParams>,
) -> laravel::Result<Json<Vec<ActivityView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let epic = find_epic_in_project(workspace.id, project_id, epic_id).await?;

    let mut activity = Activity::query()
        .filter(
            Activity::workspace_id.eq(workspace.id)
                & Activity::epic_id.eq(epic.id)
                & !Activity::kind.starts_with("comment."),
        )
        .order_by(Activity::created_at.desc())
        .order_by(Activity::id.desc())
        .limit(ACTIVITY_PER_EPIC)
        .get()
        .await?;
    activity.reverse();

    Ok(Json(activity.iter().map(ActivityView::from).collect()))
}
