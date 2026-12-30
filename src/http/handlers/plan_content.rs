use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};

use super::apps::workspace_id;
use super::plans::{PlanItemParams, PlanParams};
use super::workspaces::SlugParam;
use crate::actions::plans::facts::{
    FactChange, FactView, NewFact, add_fact, change_fact, facts_view, set_fact_deleted,
};
use crate::actions::plans::find_plan;
use crate::actions::plans::scratchpad::{ScratchpadInput, read_scratchpad, write_scratchpad};
use crate::actions::projects::ProjectScope;
use crate::actions::references::{
    NewReference, ReferenceChange, ReferenceView, Target, attach_plan_reference, change_plan_reference, references_on,
    remove_plan_reference,
};
use crate::models::User;

#[derive(Deserialize)]
pub struct PlanReferenceParams {
    slug: SlugParam,
    plan_id: Uuid,
    reference_id: Uuid,
}

#[derive(Serialize)]
pub struct Scratchpad {
    text: String,
}

#[derive(Serialize)]
pub struct PlanReferences {
    references: Vec<ReferenceView>,
}

pub async fn facts(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<FactView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let plan = find_plan(workspace_id, params.plan_id, &scope, false).await?;

    Ok(Json(facts_view(&plan, &scope).await?))
}

pub async fn store_fact(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
    Valid(input): Valid<NewFact>,
) -> laravel::Result<Json<Vec<FactView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(add_fact(workspace_id, params.plan_id, input, &scope).await?))
}

pub async fn update_fact(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanItemParams>,
    scope: ProjectScope,
    Valid(change): Valid<FactChange>,
) -> laravel::Result<Json<Vec<FactView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        change_fact(workspace_id, params.plan_id, params.plan_item_id, change, &scope).await?,
    ))
}

pub async fn destroy_fact(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanItemParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<FactView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        set_fact_deleted(workspace_id, params.plan_id, params.plan_item_id, true, &scope).await?,
    ))
}

pub async fn restore_fact(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanItemParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<FactView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        set_fact_deleted(workspace_id, params.plan_id, params.plan_item_id, false, &scope).await?,
    ))
}

pub async fn scratchpad(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Scratchpad>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let plan = find_plan(workspace_id, params.plan_id, &scope, false).await?;

    Ok(Json(Scratchpad {
        text: read_scratchpad(&plan).await?,
    }))
}

pub async fn update_scratchpad(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
    Valid(input): Valid<ScratchpadInput>,
) -> laravel::Result<NoContent> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    write_scratchpad(workspace_id, user.id, params.plan_id, input, &scope).await?;

    Ok(NoContent)
}

pub async fn references(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<PlanReferences>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let plan = find_plan(workspace_id, params.plan_id, &scope, false).await?;
    let references = references_on(workspace_id, Target::Plan(plan.id)).await?;

    Ok(Json(PlanReferences {
        references: references.iter().map(ReferenceView::from).collect(),
    }))
}

pub async fn store_reference(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
    Valid(input): Valid<NewReference>,
) -> laravel::Result<Created<ReferenceView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let reference = attach_plan_reference(workspace_id, user.id, params.plan_id, input, &scope).await?;

    Ok(Created(ReferenceView::from(&reference)))
}

pub async fn update_reference(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanReferenceParams>,
    scope: ProjectScope,
    Valid(change): Valid<ReferenceChange>,
) -> laravel::Result<Json<ReferenceView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let reference = change_plan_reference(
        workspace_id,
        user.id,
        params.plan_id,
        params.reference_id,
        change,
        &scope,
    )
    .await?;

    Ok(Json(ReferenceView::from(&reference)))
}

pub async fn destroy_reference(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanReferenceParams>,
    scope: ProjectScope,
) -> laravel::Result<NoContent> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    remove_plan_reference(workspace_id, params.plan_id, params.reference_id, &scope).await?;

    Ok(NoContent)
}
