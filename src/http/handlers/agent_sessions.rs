use laravel::http::{Created, StatusCode};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::agent_sessions::{
    AgentChoiceView, NewSession, SessionDetail, SessionSummary, agent_choices, find_session, send_prompt,
    session_detail, session_summaries, set_options, start_session,
};
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[derive(Deserialize)]
pub struct SessionParams {
    slug: SlugParam,
    session_id: Uuid,
}

#[derive(Serialize)]
pub struct SessionStarted {
    session_id: Uuid,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewSessionInput {
    #[validate(required, max_length(100000))]
    text: String,
    file_ids: Vec<Uuid>,
    #[validate(min_length(1), max_length(100))]
    model: Option<String>,
    #[validate(min_length(1), max_length(100))]
    effort: Option<String>,
    project_id: Option<Uuid>,
    #[validate(required)]
    agent_id: Uuid,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SendInput {
    #[validate(required, max_length(100000))]
    text: String,
    file_ids: Vec<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SessionOptionsInput {
    #[validate(min_length(1), max_length(100))]
    model: Option<String>,
    #[validate(min_length(1), max_length(100))]
    effort: Option<String>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<SessionSummary>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(session_summaries(workspace.id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewSessionInput>,
) -> laravel::Result<Created<SessionStarted>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let session_id = start_session(
        workspace.id,
        user.id,
        NewSession {
            project_id: input.project_id,
            agent_id: input.agent_id,
            text: input.text,
            file_ids: input.file_ids,
            model: input.model,
            effort: input.effort,
        },
    )
    .await?;

    Ok(Created(SessionStarted { session_id }))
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
    send_prompt(workspace.id, session_id, user.id, &input.text, &input.file_ids).await?;

    Ok((StatusCode::ACCEPTED, Json(json!({}))))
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
) -> laravel::Result<Json<Vec<AgentChoiceView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(agent_choices(workspace.id).await?))
}
