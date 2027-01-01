use laravel::http::{Created, NoContent, StatusCode};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::Sometimes;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::agent_sessions::{
    AgentChoiceView, NewPrompt, NewSession, PromptChange, PromptContext, SendMode, SessionDetail, SessionSummary,
    agent_choices, change_prompt, find_session, release_queue, remove_prompt, send_prompt, session_detail,
    session_entry_view, session_summaries, set_options, start_session_with_prompt, steer_prompt, stop_session,
};
use crate::actions::issue_agents;
use crate::actions::projects::find_project_by_key;
use crate::http::handlers::workspaces::{SlugParam, active_membership, human_workspace};
use crate::http::principal::Principal;
use crate::models::{User, UserKind};

#[derive(Deserialize)]
pub struct SessionParams {
    slug: SlugParam,
    session_id: Uuid,
}

#[derive(Deserialize)]
pub struct MessageParams {
    slug: SlugParam,
    session_id: Uuid,
    entry_id: Uuid,
}

#[derive(Serialize)]
pub struct SessionStarted {
    pub(super) session_id: Uuid,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) prompt_entry_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewSessionInput {
    #[validate(required)]
    text: String,
    file_ids: Vec<Uuid>,
    #[validate(min_length(1), max_length(100))]
    model: Option<String>,
    #[validate(min_length(1), max_length(100))]
    effort: Option<String>,
    project_id: Option<Uuid>,
    #[validate(required)]
    agent_id: Uuid,
    plan_id: Sometimes<Option<Uuid>>,
    plan_item_ids: Option<Vec<String>>,
    /// The page the person reads, for an Assistant.
    page_id: Option<Uuid>,
    #[validate(max_length(20_000))]
    selected_text: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SendInput {
    #[validate(required)]
    text: String,
    file_ids: Vec<Uuid>,
    /// What is selected on the board of the plan: items, or a part as `mockup id/part id`.
    plan_item_ids: Option<Vec<String>>,
    plan_id: Sometimes<Option<Uuid>>,
    mode: Option<SendMode>,
    /// The open question that this message answers.
    question_id: Option<Uuid>,
    page_id: Option<Uuid>,
    #[validate(max_length(20_000))]
    selected_text: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SessionOptionsInput {
    #[validate(min_length(1), max_length(100))]
    model: Option<String>,
    #[validate(min_length(1), max_length(100))]
    effort: Option<String>,
}

#[laravel::query]
pub struct SessionFilters {
    project: Option<String>,
    loop_id: Option<Uuid>,
}

#[laravel::query]
pub struct AgentChoiceFilters {
    session_id: Option<Uuid>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(filters): Query<SessionFilters>,
) -> laravel::Result<Json<Vec<SessionSummary>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let project_id = match filters.project {
        Some(key) => Some(
            find_project_by_key(workspace.id, &key)
                .await?
                .ok_or_else(|| laravel::abort(404))?
                .id,
        ),
        None => None,
    };

    Ok(Json(
        session_summaries(workspace.id, project_id, filters.loop_id).await?,
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewSessionInput>,
) -> laravel::Result<Created<SessionStarted>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let (session_id, prompt_entry_id) = start_session_with_prompt(
        workspace.id,
        user.id,
        NewSession {
            is_direct_human: user.kind == UserKind::Human,
            project_id: input.project_id,
            agent_id: input.agent_id,
            text: input.text,
            file_ids: input.file_ids,
            context: PromptContext {
                plan_id: input.plan_id,
                plan_item_ids: input.plan_item_ids.unwrap_or_default(),
                page_id: input.page_id,
                selected_text: input.selected_text,
            },
            model: input.model,
            effort: input.effort,
            title: None,
            loop_id: None,
            plan_id: None,
        },
    )
    .await?;

    Ok(Created(SessionStarted {
        session_id,
        prompt_entry_id,
    }))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(SessionParams {
        slug: SlugParam(slug),
        session_id,
    }): Params<SessionParams>,
) -> laravel::Result<Json<SessionDetail>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let session = find_session(workspace.id, session_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(session_detail(session).await?))
}

pub async fn message(
    Authenticated(user): Authenticated<User>,
    Params(SessionParams {
        slug: SlugParam(slug),
        session_id,
    }): Params<SessionParams>,
    Valid(input): Valid<SendInput>,
) -> laravel::Result<(StatusCode, Json<Value>)> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let entry_id = send_prompt(
        workspace.id,
        session_id,
        user.id,
        NewPrompt {
            is_direct_human: user.kind == UserKind::Human,
            text: &input.text,
            file_ids: &input.file_ids,
            context: PromptContext {
                plan_id: input.plan_id,
                plan_item_ids: input.plan_item_ids.unwrap_or_default(),
                page_id: input.page_id,
                selected_text: input.selected_text,
            },
            mode: input.mode.unwrap_or(SendMode::Queue),
            question_id: input.question_id,
        },
    )
    .await?;
    let entry = session_entry_view(workspace.id, entry_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok((StatusCode::ACCEPTED, Json(entry)))
}

pub async fn stop(
    Authenticated(user): Authenticated<User>,
    Params(SessionParams {
        slug: SlugParam(slug),
        session_id,
    }): Params<SessionParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    stop_session(workspace.id, session_id, user.id).await?;

    Ok(NoContent)
}

pub async fn release(
    Authenticated(user): Authenticated<User>,
    Params(SessionParams {
        slug: SlugParam(slug),
        session_id,
    }): Params<SessionParams>,
) -> laravel::Result<NoContent> {
    let workspace = human_workspace(&user, &slug).await?;
    release_queue(workspace.id, session_id).await?;

    Ok(NoContent)
}

pub async fn run_again(
    Authenticated(user): Authenticated<User>,
    Params(SessionParams {
        slug: SlugParam(slug),
        session_id,
    }): Params<SessionParams>,
    request: Request,
) -> laravel::Result<NoContent> {
    let workspace = human_workspace(&user, &slug).await?;
    // An agent holding a key, even a person's, must not restart itself.
    if request.extension::<Principal>().is_some() {
        return Err(laravel::abort(403));
    }
    issue_agents::run_again(workspace.id, session_id, user.id).await?;

    Ok(NoContent)
}

pub async fn update_message(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MessageParams>,
    Valid(change): Valid<PromptChange>,
) -> laravel::Result<Json<Value>> {
    let (workspace, _) = active_membership(&params.slug.0, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    change_prompt(workspace.id, params.session_id, user.id, params.entry_id, change).await?;

    message_view(workspace.id, params.entry_id).await
}

pub async fn destroy_message(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MessageParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&params.slug.0, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    remove_prompt(workspace.id, params.session_id, user.id, params.entry_id).await?;

    Ok(NoContent)
}

pub async fn steer_message(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<MessageParams>,
) -> laravel::Result<Json<Value>> {
    let workspace = human_workspace(&user, &params.slug.0).await?;
    steer_prompt(workspace.id, params.session_id, params.entry_id).await?;

    message_view(workspace.id, params.entry_id).await
}

async fn message_view(workspace_id: Uuid, entry_id: Uuid) -> laravel::Result<Json<Value>> {
    let entry = session_entry_view(workspace_id, entry_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(entry))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(SessionParams {
        slug: SlugParam(slug),
        session_id,
    }): Params<SessionParams>,
    Valid(input): Valid<SessionOptionsInput>,
) -> laravel::Result<Json<Value>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    set_options(workspace.id, session_id, user.id, input.model, input.effort).await?;

    Ok(Json(json!({})))
}

pub async fn choices(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(filters): Query<AgentChoiceFilters>,
) -> laravel::Result<Json<Vec<AgentChoiceView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(agent_choices(workspace.id, filters.session_id).await?))
}
