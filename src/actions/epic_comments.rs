use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::Serialize;
use serde_json::json;

use crate::actions::activity::{Subject, record_subject_activity};
use crate::actions::comments::author_may_change_trash;
use crate::actions::epics::find_epic_in_project;
use crate::actions::members::lock_workspace;
use crate::models::EpicComment;
use crate::sync::{Action, Change, record_change, trash_action};

const MAX_BODY_CHARS: usize = 100_000;
const COMMENTS_PER_EPIC: u64 = 500;

async fn comment_activity(comment: &EpicComment, actor_id: Uuid, kind: &str) -> laravel::Result<Change> {
    let subject = Subject::Epic(comment.epic_id);
    let data = json!({ "comment_id": comment.id, "parent_id": null });

    record_subject_activity(comment.workspace_id, subject, actor_id, kind, data).await
}

#[derive(Serialize)]
pub struct EpicCommentView {
    comment_id: Uuid,
    epic_id: Uuid,
    author_id: Uuid,
    body: String,
    created_at: Timestamp,
    updated_at: Timestamp,
}

impl From<EpicComment> for EpicCommentView {
    fn from(comment: EpicComment) -> Self {
        Self {
            comment_id: comment.id,
            epic_id: comment.epic_id,
            author_id: comment.author_id,
            body: comment.body,
            created_at: comment.created_at,
            updated_at: comment.updated_at,
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewEpicComment {
    #[validate(required)]
    pub body: String,
}

pub async fn find_epic_comment_any(
    workspace_id: Uuid,
    epic_id: Uuid,
    comment_id: Uuid,
) -> laravel::Result<Option<EpicComment>> {
    EpicComment::first_where(
        EpicComment::workspace_id.eq(workspace_id) & EpicComment::epic_id.eq(epic_id) & EpicComment::id.eq(comment_id),
    )
    .await
}

pub async fn find_epic_comment(
    workspace_id: Uuid,
    epic_id: Uuid,
    comment_id: Uuid,
) -> laravel::Result<Option<EpicComment>> {
    EpicComment::first_where(
        EpicComment::workspace_id.eq(workspace_id)
            & EpicComment::epic_id.eq(epic_id)
            & EpicComment::id.eq(comment_id)
            & EpicComment::deleted_at.is_null(),
    )
    .await
}

pub async fn epic_comments(workspace_id: Uuid, epic_id: Uuid) -> laravel::Result<Vec<EpicCommentView>> {
    let mut comments = EpicComment::query()
        .filter(
            EpicComment::workspace_id.eq(workspace_id)
                & EpicComment::epic_id.eq(epic_id)
                & EpicComment::deleted_at.is_null(),
        )
        .order_by(EpicComment::created_at.desc())
        .order_by(EpicComment::id.desc())
        .limit(COMMENTS_PER_EPIC)
        .get()
        .await?;
    comments.reverse();

    Ok(comments.into_iter().map(EpicCommentView::from).collect())
}

fn checked_body(body: &str) -> laravel::Result<&str> {
    let body = body.trim();
    if body.is_empty() || body.chars().count() > MAX_BODY_CHARS {
        return Err(InvalidInput::new()
            .with("body", "The comment must be 1 to 100,000 characters.")
            .into());
    }

    Ok(body)
}

pub async fn create_epic_comment(
    workspace_id: Uuid,
    user_id: Uuid,
    project_id: Uuid,
    epic_id: Uuid,
    input: NewEpicComment,
) -> laravel::Result<EpicCommentView> {
    let body = checked_body(&input.body)?;

    let comment = db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let epic = find_epic_in_project(workspace_id, project_id, epic_id).await?;
        let comment = create!(EpicComment {
            workspace_id: workspace_id,
            epic_id: epic.id,
            author_id: user_id,
            body: body,
        })
        .await?;
        let changes = [
            Change {
                model: "epic_comments",
                id: comment.id,
                action: Action::Insert,
            },
            comment_activity(&comment, user_id, "comment.created").await?,
        ];
        record_change(tx, workspace_id, &changes).await?;

        Ok(comment)
    })
    .await?;

    Ok(comment.into())
}

pub async fn edit_epic_comment(
    workspace_id: Uuid,
    actor_id: Uuid,
    comment_id: Uuid,
    body: &str,
) -> laravel::Result<EpicCommentView> {
    let body = checked_body(body)?;

    let comment = db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut comment = EpicComment::first_where(
            EpicComment::workspace_id.eq(workspace_id)
                & EpicComment::id.eq(comment_id)
                & EpicComment::deleted_at.is_null(),
        )
        .await?
        .ok_or_else(|| laravel::abort(404))?;
        let is_changed = body != comment.body;
        update!(comment { body }).await?;
        let mut changes = vec![Change {
            model: "epic_comments",
            id: comment.id,
            action: Action::Update,
        }];
        if is_changed {
            changes.push(comment_activity(&comment, actor_id, "comment.edited").await?);
        }
        record_change(tx, workspace_id, &changes).await?;

        Ok(comment)
    })
    .await?;

    Ok(comment.into())
}

pub async fn set_epic_comment_deleted_at(
    workspace_id: Uuid,
    comment_id: Uuid,
    deleted_at: Option<Timestamp>,
    actor: Uuid,
    manager: bool,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut comment =
            EpicComment::first_where(EpicComment::workspace_id.eq(workspace_id) & EpicComment::id.eq(comment_id))
                .await?
                .ok_or_else(|| laravel::abort(404))?;
        if !manager && !author_may_change_trash(comment.author_id, comment.deleted_by, actor) {
            return Err(laravel::abort(403));
        }
        if comment.deleted_at.is_some() == deleted_at.is_some() {
            return Ok(());
        }

        let deleted_by = deleted_at.map(|_| actor);
        update!(comment { deleted_at, deleted_by }).await?;
        // Clients drop a row on a delete and the live loader skips trashed rows, so a trash is a delete and a restore an insert.
        let is_trashed = deleted_at.is_some();
        let kind = if is_trashed {
            "comment.deleted"
        } else {
            "comment.restored"
        };
        let changes = [
            Change {
                model: "epic_comments",
                id: comment.id,
                action: trash_action(is_trashed),
            },
            comment_activity(&comment, actor, kind).await?,
        ];
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}
