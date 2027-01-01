use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::Sometimes;
use serde::Deserialize;

use super::apps::workspace_id;
use super::workspaces::{SlugParam, human_workspace};
use crate::actions::agent_sessions::{NewSession, PromptContext};
use crate::actions::plans::create::{CreateChoices, CreatedPlan, UndoneCreate, create_from_plan, undo_create};
use crate::actions::plans::items::{
    NewPlanItem, PlanItemChange, PlanItemRemoval, add_item, change_item, remove_item, restore_item,
};
use crate::actions::plans::replies::{PlanReply, UndoneReply, undo_reply, undoable_replies};
use crate::actions::plans::{
    NewPlan, PlanSummary, PlanUpdate, PlanView, create_plan, find_plan, list_plans, plan_view, set_plan_deleted,
    start_plan_session, update_plan,
};
use crate::actions::projects::ProjectScope;
use crate::models::{User, UserKind};

#[derive(Deserialize)]
pub struct PlanParams {
    pub(super) slug: SlugParam,
    pub(super) plan_id: Uuid,
}

#[derive(Deserialize)]
pub struct PlanItemParams {
    pub(super) slug: SlugParam,
    pub(super) plan_id: Uuid,
    pub(super) plan_item_id: Uuid,
}

#[derive(Deserialize)]
pub struct PlanReplyParams {
    slug: SlugParam,
    plan_id: Uuid,
    change_id: Uuid,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewPlanInput {
    project_id: Option<Uuid>,
    prompt: Option<String>,
    file_ids: Option<Vec<Uuid>>,
    #[validate(min_length(1), max_length(100))]
    model: Option<String>,
    #[validate(min_length(1), max_length(100))]
    effort: Sometimes<Option<String>>,
    agent_id: Option<Uuid>,
    provider_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct PlanSessionInput {
    #[validate(required)]
    text: String,
    file_ids: Option<Vec<Uuid>>,
    plan_item_ids: Option<Vec<String>>,
    #[validate(min_length(1), max_length(100))]
    model: Option<String>,
    #[validate(min_length(1), max_length(100))]
    effort: Sometimes<Option<String>>,
    project_id: Option<Uuid>,
    agent_id: Option<Uuid>,
    provider_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct CreateFromPlanInput {
    #[validate(required)]
    project_id: Uuid,
    release_id: Option<Uuid>,
    memory_fact_ids: Option<Vec<Uuid>>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UndoCreateInput {
    #[validate(required)]
    batch: i64,
}

// A chat's agent reaches more than a project-limited key does, so such a key starts none, as on /sessions.
pub(super) fn ensure_can_chat(scope: &ProjectScope) -> laravel::Result<()> {
    if *scope != ProjectScope::All {
        return Err(laravel::abort(404));
    }

    Ok(())
}

fn ensure_assistant(agent_id: Option<Uuid>) -> laravel::Result<()> {
    if agent_id.is_some() {
        laravel::validation::invalid!(agent_id => "Plans use the workspace Assistant.");
    }

    Ok(())
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<PlanSummary>>> {
    let workspace_id = workspace_id(&SlugParam(slug), user.id).await?;

    Ok(Json(list_plans(workspace_id, &scope).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    scope: ProjectScope,
    Valid(input): Valid<NewPlanInput>,
) -> laravel::Result<Created<PlanView>> {
    let workspace_id = workspace_id(&SlugParam(slug), user.id).await?;
    if !scope.allows_home(input.project_id) {
        return Err(laravel::abort(404));
    }
    ensure_assistant(input.agent_id)?;
    let session = match input.prompt {
        Some(prompt) => {
            ensure_can_chat(&scope)?;

            Some(NewSession {
                is_direct_human: user.kind == UserKind::Human,
                project_id: input.project_id,
                agent_id: None,
                provider_id: input.provider_id,
                text: prompt,
                file_ids: input.file_ids.unwrap_or_default(),
                context: PromptContext::default(),
                model: input.model,
                effort: input.effort,
                title: None,
                loop_id: None,
                plan_id: None,
            })
        }
        None => None,
    };
    let plan = NewPlan {
        project_id: input.project_id,
        session,
    };

    Ok(Created(create_plan(workspace_id, user.id, plan).await?))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<PlanView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let plan = find_plan(workspace_id, params.plan_id, &scope, false).await?;

    Ok(Json(plan_view(plan).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
    Valid(input): Valid<PlanUpdate>,
) -> laravel::Result<Json<PlanView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(update_plan(workspace_id, params.plan_id, input, &scope).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
) -> laravel::Result<NoContent> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    set_plan_deleted(workspace_id, params.plan_id, true, &scope).await?;

    Ok(NoContent)
}

pub async fn restore(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<PlanView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        set_plan_deleted(workspace_id, params.plan_id, false, &scope).await?,
    ))
}

pub async fn session(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
    Valid(input): Valid<PlanSessionInput>,
) -> laravel::Result<Json<PlanView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    ensure_can_chat(&scope)?;
    ensure_assistant(input.agent_id)?;
    let session = NewSession {
        is_direct_human: user.kind == UserKind::Human,
        project_id: input.project_id,
        agent_id: None,
        provider_id: input.provider_id,
        text: input.text,
        file_ids: input.file_ids.unwrap_or_default(),
        context: PromptContext {
            plan_item_ids: input.plan_item_ids.unwrap_or_default(),
            ..PromptContext::default()
        },
        model: input.model,
        effort: input.effort,
        title: None,
        loop_id: None,
        plan_id: None,
    };

    Ok(Json(
        start_plan_session(workspace_id, user.id, params.plan_id, session).await?,
    ))
}

pub async fn store_item(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
    Valid(input): Valid<NewPlanItem>,
) -> laravel::Result<Json<PlanView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(add_item(workspace_id, params.plan_id, input, &scope).await?))
}

pub async fn update_item(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanItemParams>,
    scope: ProjectScope,
    Valid(change): Valid<PlanItemChange>,
) -> laravel::Result<Json<PlanView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        change_item(workspace_id, params.plan_id, params.plan_item_id, change, &scope).await?,
    ))
}

pub async fn destroy_item(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanItemParams>,
    scope: ProjectScope,
    Valid(input): Valid<PlanItemRemoval>,
) -> laravel::Result<Json<PlanView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        remove_item(workspace_id, params.plan_id, params.plan_item_id, input.known, &scope).await?,
    ))
}

pub async fn restore_removed_item(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanItemParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<PlanView>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        restore_item(workspace_id, params.plan_id, params.plan_item_id, &scope).await?,
    ))
}

// Only a person presses Create.
pub async fn create(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
    Valid(input): Valid<CreateFromPlanInput>,
) -> laravel::Result<Json<CreatedPlan>> {
    let workspace = human_workspace(&user, &params.slug.0).await?;
    let choices = CreateChoices {
        project_id: input.project_id,
        release_id: input.release_id,
        memory_fact_ids: input.memory_fact_ids.unwrap_or_default(),
    };

    Ok(Json(
        create_from_plan(workspace.id, user.id, params.plan_id, choices, &scope).await?,
    ))
}

pub async fn undo(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
    Valid(input): Valid<UndoCreateInput>,
) -> laravel::Result<Json<UndoneCreate>> {
    let workspace = human_workspace(&user, &params.slug.0).await?;

    Ok(Json(
        undo_create(workspace.id, user.id, params.plan_id, input.batch, &scope).await?,
    ))
}

pub async fn replies(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<PlanReply>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let plan = find_plan(workspace_id, params.plan_id, &scope, false).await?;

    Ok(Json(undoable_replies(&plan).await?))
}

pub async fn undo_reply_changes(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<PlanReplyParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<UndoneReply>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;

    Ok(Json(
        undo_reply(workspace_id, params.plan_id, params.change_id, &scope).await?,
    ))
}
