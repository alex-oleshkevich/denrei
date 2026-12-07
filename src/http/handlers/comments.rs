use laravel::db;
use laravel::http::{Created, NoContent};
use laravel::model::create;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::InvalidInput;
use serde::Deserialize;

use crate::actions::comments::{CommentView, comment_view, comment_views, find_comment};
use crate::actions::files::claim_comment_files;
use crate::actions::issues::{find_issue_in_project, find_live_issue_in_project};
use crate::actions::members::lock_workspace;
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{Comment, MemberPolicy, User};
use crate::sync::{Action, Change, record_change};

const COMMENTS_PER_ISSUE: u64 = 1000;
const MAX_BODY_CHARS: usize = 100_000;

#[laravel::input]
#[validate(authenticated)]
pub struct NewComment {
    #[validate(required)]
    body: String,
    parent_id: Option<Uuid>,
    file_ids: Option<Vec<Uuid>>,
}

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
    let body = input.body.trim();
    if body.is_empty() || body.chars().count() > MAX_BODY_CHARS {
        return Err(InvalidInput::new()
            .with("body", "The comment must be 1 to 100000 characters.")
            .into());
    }
    let mut file_ids = input.file_ids.unwrap_or_default();
    file_ids.sort();
    file_ids.dedup();

    let comment = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;
        if let Some(parent_id) = input.parent_id {
            let parent = find_comment(workspace.id, issue.id, parent_id).await?;
            if parent.is_none_or(|parent| parent.parent_id.is_some()) {
                return Err(InvalidInput::new()
                    .with("parent_id", "Reply to a top-level comment of this issue.")
                    .into());
            }
        }

        let comment = create!(Comment {
            workspace_id: workspace.id,
            issue_id: issue.id,
            parent_id: input.parent_id,
            author_id: user.id,
            body,
        })
        .await?;
        claim_comment_files(workspace.id, user.id, &comment, &file_ids).await?;
        let changes = [Change {
            model: "comments",
            id: comment.id,
            action: Action::Insert,
        }];
        record_change(tx, workspace.id, &changes).await?;

        Ok(comment)
    })
    .await?;

    Ok(Created(comment_view(comment).await?))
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
