use laravel::http::NoContent;
use laravel::prelude::*;

use super::apps::workspace_id;
use super::plans::{PlanItemParams, PlanParams, ensure_can_chat};
use super::workspaces::human_workspace;
use crate::actions::plans::find_plan;
use crate::actions::plans::grill::{AnswerInput, QuestionView, RoundEndInput, answer_question, end_round, round_view};
use crate::actions::projects::ProjectScope;
use crate::models::User;

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<QuestionView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let plan = find_plan(workspace_id, params.plan_id, &scope, false).await?;

    Ok(Json(round_view(&plan).await?))
}

pub async fn answer(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanItemParams>,
    scope: ProjectScope,
    Valid(input): Valid<AnswerInput>,
) -> laravel::Result<Json<Vec<QuestionView>>> {
    // The answer goes to the agent as the words of a person.
    let workspace = human_workspace(&user, &params.slug.0).await?;
    ensure_can_chat(&scope)?;

    Ok(Json(
        answer_question(workspace.id, params.plan_id, params.plan_item_id, &input).await?,
    ))
}

pub async fn end(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
    Valid(input): Valid<RoundEndInput>,
) -> laravel::Result<NoContent> {
    let workspace = human_workspace(&user, &params.slug.0).await?;
    ensure_can_chat(&scope)?;
    end_round(workspace.id, user.id, params.plan_id, &input).await?;

    Ok(NoContent)
}
