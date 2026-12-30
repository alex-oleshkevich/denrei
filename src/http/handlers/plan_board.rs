use laravel::prelude::*;

use super::apps::workspace_id;
use super::plans::PlanParams;
use crate::actions::plans::board::{BoardChange, BoardItemView, BoardSaved, board_view, change_board};
use crate::actions::plans::find_plan;
use crate::actions::projects::ProjectScope;
use crate::models::User;

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<BoardItemView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let plan = find_plan(workspace_id, params.plan_id, &scope, false).await?;

    Ok(Json(board_view(&plan, &scope).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
    Valid(change): Valid<BoardChange>,
) -> laravel::Result<Json<BoardSaved>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        change_board(workspace_id, user.id, params.plan_id, change, &scope).await?,
    ))
}
