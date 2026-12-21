use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use serde::{Deserialize, Serialize};

use crate::actions::loops::{
    LoopChange, LoopView, create_loop, delete_loop, duplicate_loop, loop_view, loop_views, preview_recurrence,
    run_loop, update_loop,
};
use crate::http::handlers::agent_sessions::SessionStarted;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::http::principal::ensure_human;
use crate::models::{User, Workspace};

#[derive(Deserialize)]
pub struct LoopParams {
    slug: SlugParam,
    loop_id: Uuid,
}

#[derive(Serialize)]
pub struct RecurrencePreview {
    upcoming_runs: Vec<Timestamp>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct RecurrencePreviewInput {
    #[validate(required, max_length(500))]
    recurrence: String,
    starts_on: Date,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<LoopView>>> {
    let workspace = human_workspace(&user, &slug).await?;

    Ok(Json(loop_views(workspace.id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(change): Valid<LoopChange>,
) -> laravel::Result<Created<LoopView>> {
    let workspace = human_workspace(&user, &slug).await?;
    let loop_id = create_loop(workspace.id, &user, change).await?;

    Ok(Created(loop_view(&workspace, loop_id).await?))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(LoopParams {
        slug: SlugParam(slug),
        loop_id,
    }): Params<LoopParams>,
) -> laravel::Result<Json<LoopView>> {
    let workspace = human_workspace(&user, &slug).await?;

    Ok(Json(loop_view(&workspace, loop_id).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(LoopParams {
        slug: SlugParam(slug),
        loop_id,
    }): Params<LoopParams>,
    Valid(change): Valid<LoopChange>,
) -> laravel::Result<Json<LoopView>> {
    let workspace = human_workspace(&user, &slug).await?;
    update_loop(workspace.id, &user, loop_id, change).await?;

    Ok(Json(loop_view(&workspace, loop_id).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(LoopParams {
        slug: SlugParam(slug),
        loop_id,
    }): Params<LoopParams>,
) -> laravel::Result<NoContent> {
    let workspace = human_workspace(&user, &slug).await?;
    delete_loop(workspace.id, &user, loop_id).await?;

    Ok(NoContent)
}

pub async fn duplicate(
    Authenticated(user): Authenticated<User>,
    Params(LoopParams {
        slug: SlugParam(slug),
        loop_id,
    }): Params<LoopParams>,
) -> laravel::Result<Created<LoopView>> {
    let workspace = human_workspace(&user, &slug).await?;
    let copy_id = duplicate_loop(workspace.id, &user, loop_id).await?;

    Ok(Created(loop_view(&workspace, copy_id).await?))
}

pub async fn run(
    Authenticated(user): Authenticated<User>,
    Params(LoopParams {
        slug: SlugParam(slug),
        loop_id,
    }): Params<LoopParams>,
) -> laravel::Result<Created<SessionStarted>> {
    let workspace = human_workspace(&user, &slug).await?;

    Ok(Created(SessionStarted {
        session_id: run_loop(workspace.id, &user, loop_id).await?,
    }))
}

pub async fn preview(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<RecurrencePreviewInput>,
) -> laravel::Result<Json<RecurrencePreview>> {
    let workspace = human_workspace(&user, &slug).await?;
    let upcoming_runs = preview_recurrence(&workspace.timezone, &input.recurrence, input.starts_on)?;

    Ok(Json(RecurrencePreview { upcoming_runs }))
}

async fn human_workspace(user: &User, slug: &str) -> laravel::Result<Workspace> {
    ensure_human(user)?;
    let (workspace, _) = active_membership(slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(workspace)
}
