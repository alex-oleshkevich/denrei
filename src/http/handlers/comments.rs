use laravel::db;
use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use crate::actions::comments::{CommentView, NewComment, comment_views, create_comment, find_comment};
use crate::actions::issues::{find_issue_in_project, find_live_issue_in_project};
use crate::actions::members::lock_workspace;
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{Comment, MemberPolicy, User};
use crate::sync::{Action, Change, record_change};

const COMMENTS_PER_ISSUE: u64 = 1000;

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

    let mut comments = Comment::query()
        .filter(Comment::workspace_id.eq(workspace.id) & Comment::issue_id.eq(issue.id))
        .order_by(Comment::created_at.desc())
        .order_by(Comment::id.desc())
        .limit(COMMENTS_PER_ISSUE)
        .get()
        .await?;
    comments.reverse();

    Ok(Json(comment_views(&comments).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    Valid(input): Valid<NewComment>,
) -> laravel::Result<Created<CommentView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let comment = create_comment(workspace.id, user.id, project_id, issue_id, input).await?;

    Ok(Created(comment))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(CommentParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        comment_id,
    }): Params<CommentParams>,
) -> laravel::Result<NoContent> {
    let (workspace, membership) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;
        let comment = find_comment(workspace.id, issue.id, comment_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if comment.author_id != user.id {
            user.authorize(MemberPolicy::manage, &membership).await?;
        }

        let mut deleted = Comment::query()
            .filter(Comment::parent_id.eq(comment.id))
            .pluck(Comment::id)
            .await?;
        deleted.push(comment.id);
        Comment::query().filter(Comment::id.eq(comment.id)).delete().await?;
        let changes: Vec<Change> = deleted
            .into_iter()
            .map(|id| Change {
                model: "comments",
                id,
                action: Action::Delete,
            })
            .collect();
        record_change(tx, workspace.id, &changes).await?;

        Ok(())
    })
    .await?;

    Ok(NoContent)
}
