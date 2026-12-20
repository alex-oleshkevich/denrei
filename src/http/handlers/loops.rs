use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use laravel::validation::invalid;
use serde::{Deserialize, Serialize};

use crate::actions::loops::{
    LoopChange, LoopView, create_loop, delete_loop, duplicate_loop, find_loop, loop_view, loop_views,
    preview_recurrence, run_loop, update_loop,
};
use crate::http::handlers::agent_sessions::SessionStarted;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::http::principal::ensure_human;
use crate::models::{MemberPolicy, User, WorkspaceMember};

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
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(loop_views(workspace.id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(change): Valid<LoopChange>,
) -> laravel::Result<Created<LoopView>> {
    ensure_human(&user)?;
    let (workspace, member) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    authorize_owner_change(&user, &member, change.owner_id.present().copied())?;
    let loop_id = create_loop(workspace.id, user.id, change).await?;

    Ok(Created(found_view(workspace.id, loop_id).await?))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(LoopParams {
        slug: SlugParam(slug),
        loop_id,
    }): Params<LoopParams>,
) -> laravel::Result<Json<LoopView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(found_view(workspace.id, loop_id).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(LoopParams {
        slug: SlugParam(slug),
        loop_id,
    }): Params<LoopParams>,
    Valid(change): Valid<LoopChange>,
) -> laravel::Result<Json<LoopView>> {
    let (workspace_id, member) = authorize_edit(&user, &slug, loop_id).await?;
    authorize_owner_change(&user, &member, change.owner_id.present().copied())?;
    update_loop(workspace_id, loop_id, change).await?;

    Ok(Json(found_view(workspace_id, loop_id).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(LoopParams {
        slug: SlugParam(slug),
        loop_id,
    }): Params<LoopParams>,
) -> laravel::Result<NoContent> {
    let (workspace_id, _) = authorize_edit(&user, &slug, loop_id).await?;
    delete_loop(workspace_id, loop_id).await?;

    Ok(NoContent)
}

pub async fn duplicate(
    Authenticated(user): Authenticated<User>,
    Params(LoopParams {
        slug: SlugParam(slug),
        loop_id,
    }): Params<LoopParams>,
) -> laravel::Result<Created<LoopView>> {
    let (workspace_id, _) = authorize_edit(&user, &slug, loop_id).await?;
    let copy_id = duplicate_loop(workspace_id, user.id, loop_id).await?;

    Ok(Created(found_view(workspace_id, copy_id).await?))
}

pub async fn run(
    Authenticated(user): Authenticated<User>,
    Params(LoopParams {
        slug: SlugParam(slug),
        loop_id,
    }): Params<LoopParams>,
) -> laravel::Result<Created<SessionStarted>> {
    let (workspace_id, _) = authorize_edit(&user, &slug, loop_id).await?;

    Ok(Created(SessionStarted {
        session_id: run_loop(workspace_id, loop_id).await?,
    }))
}

pub async fn preview(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<RecurrencePreviewInput>,
) -> laravel::Result<Json<RecurrencePreview>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let upcoming_runs = preview_recurrence(workspace.id, &input.recurrence, input.starts_on).await?;

    Ok(Json(RecurrencePreview { upcoming_runs }))
}

async fn found_view(workspace_id: Uuid, loop_id: Uuid) -> laravel::Result<LoopView> {
    loop_view(workspace_id, loop_id)
        .await?
        .ok_or_else(|| laravel::abort(404))
}

/// Only the owner and the workspace's owners and admins change a loop.
async fn authorize_edit(user: &User, slug: &str, loop_id: Uuid) -> laravel::Result<(Uuid, WorkspaceMember)> {
    ensure_human(user)?;
    let (workspace, member) = active_membership(slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let existing = find_loop(workspace.id, loop_id).await?;
    if existing.owner_id != user.id {
        user.authorize(MemberPolicy::manage, &member).await?;
    }

    Ok((workspace.id, member))
}

fn authorize_owner_change(user: &User, member: &WorkspaceMember, owner_id: Option<Uuid>) -> laravel::Result<()> {
    if owner_id.is_some_and(|owner_id| owner_id != user.id) && !MemberPolicy::manage(user, member) {
        invalid!(owner_id => "Only a workspace owner or admin can give a loop to someone else.");
    }

    Ok(())
}
