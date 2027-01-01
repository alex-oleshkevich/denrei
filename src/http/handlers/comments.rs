use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Deserialize;

use crate::actions::comments::{
    CommentSubject, CommentView, EditedComment, NewComment, create_comment, edit_comment, find_comment,
    find_comment_any, find_live_subject, set_comment_deleted_at, subject_comments,
};
use crate::actions::issues::find_issue_in_project;
use crate::actions::projects::ProjectScope;
use crate::actions::releases::find_release;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{MemberPolicy, User};

#[derive(Deserialize)]
pub struct SubjectParams {
    slug: SlugParam,
    project_id: Uuid,
    issue_id: Option<Uuid>,
    release_id: Option<Uuid>,
}

#[derive(Deserialize)]
pub struct CommentParams {
    slug: SlugParam,
    project_id: Uuid,
    issue_id: Option<Uuid>,
    release_id: Option<Uuid>,
    comment_id: Uuid,
}

pub fn route_subject(issue_id: Option<Uuid>, release_id: Option<Uuid>) -> laravel::Result<CommentSubject> {
    issue_id
        .map(CommentSubject::Issue)
        .or(release_id.map(CommentSubject::Release))
        .ok_or_else(|| laravel::abort(404))
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SubjectParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        release_id,
    }): Params<SubjectParams>,
) -> laravel::Result<Json<Vec<CommentView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let subject = route_subject(issue_id, release_id)?;
    match subject {
        CommentSubject::Issue(issue_id) => {
            find_issue_in_project(workspace.id, project_id, issue_id).await?;
        }
        CommentSubject::Release(release_id) => {
            find_release(workspace.id, project_id, release_id).await?;
        }
    }

    Ok(Json(subject_comments(workspace.id, subject, u64::MAX).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SubjectParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        release_id,
    }): Params<SubjectParams>,
    scope: ProjectScope,
    Valid(input): Valid<NewComment>,
) -> laravel::Result<Created<CommentView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let subject = route_subject(issue_id, release_id)?;
    let comment = create_comment(workspace.id, user.id, project_id, subject, input, &scope).await?;

    Ok(Created(comment))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(CommentParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        release_id,
        comment_id,
    }): Params<CommentParams>,
    scope: ProjectScope,
    Valid(input): Valid<EditedComment>,
) -> laravel::Result<Json<CommentView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let subject = route_subject(issue_id, release_id)?;
    find_live_subject(workspace.id, project_id, subject).await?;
    let comment = find_comment(workspace.id, subject, comment_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if comment.author_id != user.id {
        return Err(laravel::abort(403));
    }

    Ok(Json(
        edit_comment(workspace.id, user.id, comment.id, &input.body, &scope).await?,
    ))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    params: Params<CommentParams>,
) -> laravel::Result<NoContent> {
    set_trashed(user, params, Some(laravel::now().into())).await?;

    Ok(NoContent)
}

pub async fn restore(
    Authenticated(user): Authenticated<User>,
    params: Params<CommentParams>,
) -> laravel::Result<NoContent> {
    set_trashed(user, params, None).await?;

    Ok(NoContent)
}

async fn set_trashed(
    user: User,
    Params(CommentParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        release_id,
        comment_id,
    }): Params<CommentParams>,
    deleted_at: Option<Timestamp>,
) -> laravel::Result<()> {
    let (workspace, membership) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let subject = route_subject(issue_id, release_id)?;
    find_live_subject(workspace.id, project_id, subject).await?;
    let comment = find_comment_any(workspace.id, subject, comment_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    set_comment_deleted_at(
        workspace.id,
        comment.id,
        deleted_at,
        user.id,
        MemberPolicy::manage(&user, &membership),
    )
    .await
}
