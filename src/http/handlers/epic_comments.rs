use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Deserialize;

use crate::actions::comments::author_may_change_trash;
use crate::actions::epic_comments::{
    EpicCommentView, NewEpicComment, create_epic_comment, edit_epic_comment, epic_comments, find_epic_comment,
    find_epic_comment_any, set_epic_comment_deleted_at,
};
use crate::actions::epics::find_epic_in_project;
use crate::http::handlers::epics::EpicParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{MemberPolicy, User};

#[derive(Deserialize)]
pub struct EpicCommentParams {
    slug: SlugParam,
    project_id: Uuid,
    epic_id: Uuid,
    comment_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(EpicParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
    }): Params<EpicParams>,
) -> laravel::Result<Json<Vec<EpicCommentView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let epic = find_epic_in_project(workspace.id, project_id, epic_id).await?;

    Ok(Json(epic_comments(workspace.id, epic.id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(EpicParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
    }): Params<EpicParams>,
    Valid(input): Valid<NewEpicComment>,
) -> laravel::Result<Created<EpicCommentView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let comment = create_epic_comment(workspace.id, user.id, project_id, epic_id, input).await?;

    Ok(Created(comment))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(EpicCommentParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
        comment_id,
    }): Params<EpicCommentParams>,
    Valid(input): Valid<NewEpicComment>,
) -> laravel::Result<Json<EpicCommentView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let epic = find_epic_in_project(workspace.id, project_id, epic_id).await?;
    let comment = find_epic_comment(workspace.id, epic.id, comment_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if comment.author_id != user.id {
        return Err(laravel::abort(403));
    }

    Ok(Json(edit_epic_comment(workspace.id, comment.id, &input.body).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    params: Params<EpicCommentParams>,
) -> laravel::Result<NoContent> {
    set_trashed(user, params, Some(laravel::now().into())).await?;

    Ok(NoContent)
}

pub async fn restore(
    Authenticated(user): Authenticated<User>,
    params: Params<EpicCommentParams>,
) -> laravel::Result<NoContent> {
    set_trashed(user, params, None).await?;

    Ok(NoContent)
}

async fn set_trashed(
    user: User,
    Params(EpicCommentParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
        comment_id,
    }): Params<EpicCommentParams>,
    deleted_at: Option<Timestamp>,
) -> laravel::Result<()> {
    let (workspace, membership) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let epic = find_epic_in_project(workspace.id, project_id, epic_id).await?;
    let comment = find_epic_comment_any(workspace.id, epic.id, comment_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if !author_may_change_trash(comment.author_id, comment.deleted_by, user.id) {
        user.authorize(MemberPolicy::manage, &membership).await?;
    }
    let deleted_by = deleted_at.map(|_| user.id);

    set_epic_comment_deleted_at(workspace.id, comment.id, deleted_at, deleted_by).await
}
