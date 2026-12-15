use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Deserialize;

use crate::actions::comments::{
    CommentView, EditedComment, NewComment, author_may_change_trash, create_comment, edit_comment, find_comment,
    find_comment_any, issue_comments, set_comment_deleted_at,
};
use crate::actions::issues::{find_issue_in_project, find_live_issue_in_project};
use crate::actions::projects::ProjectScope;
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{MemberPolicy, User};

#[derive(Deserialize)]
pub struct CommentParams {
    slug: SlugParam,
    project_id: Uuid,
    issue_id: Uuid,
    comment_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
) -> laravel::Result<Json<Vec<CommentView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let issue = find_issue_in_project(workspace.id, project_id, issue_id).await?;

    Ok(Json(issue_comments(workspace.id, issue.id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    scope: ProjectScope,
    Valid(input): Valid<NewComment>,
) -> laravel::Result<Created<CommentView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let comment = create_comment(workspace.id, user.id, project_id, issue_id, input, &scope).await?;

    Ok(Created(comment))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(CommentParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        comment_id,
    }): Params<CommentParams>,
    scope: ProjectScope,
    Valid(input): Valid<EditedComment>,
) -> laravel::Result<Json<CommentView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;
    let comment = find_comment(workspace.id, issue.id, comment_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if comment.author_id != user.id {
        return Err(laravel::abort(403));
    }

    Ok(Json(edit_comment(workspace.id, comment.id, &input.body, &scope).await?))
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
        comment_id,
    }): Params<CommentParams>,
    deleted_at: Option<Timestamp>,
) -> laravel::Result<()> {
    let (workspace, membership) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;
    let comment = find_comment_any(workspace.id, issue.id, comment_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if !author_may_change_trash(comment.author_id, comment.deleted_by, user.id) {
        user.authorize(MemberPolicy::manage, &membership).await?;
    }
    let deleted_by = deleted_at.map(|_| user.id);

    set_comment_deleted_at(workspace.id, comment.id, deleted_at, deleted_by).await
}
