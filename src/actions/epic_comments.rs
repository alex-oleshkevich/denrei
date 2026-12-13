use laravel::db;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::Serialize;

use crate::actions::epics::find_epic_in_project;
use crate::actions::members::lock_workspace;
use crate::models::EpicComment;
use crate::sync::{Action, Change, record_change};

const MAX_BODY_CHARS: usize = 100_000;
const COMMENTS_PER_EPIC: u64 = 500;

#[derive(Serialize)]
pub struct EpicCommentView {
    comment_id: Uuid,
    epic_id: Uuid,
    author_id: Uuid,
    body: String,
    created_at: Timestamp,
}

impl From<EpicComment> for EpicCommentView {
    fn from(comment: EpicComment) -> Self {
        Self {
            comment_id: comment.id,
            epic_id: comment.epic_id,
            author_id: comment.author_id,
            body: comment.body,
            created_at: comment.created_at,
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewEpicComment {
    #[validate(required)]
    pub body: String,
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

pub async fn create_epic_comment(
    workspace_id: Uuid,
    user_id: Uuid,
    project_id: Uuid,
    epic_id: Uuid,
    input: NewEpicComment,
) -> laravel::Result<EpicCommentView> {
    let body = input.body.trim();
    if body.is_empty() || body.chars().count() > MAX_BODY_CHARS {
        return Err(InvalidInput::new()
            .with("body", "The comment must be 1 to 100,000 characters.")
            .into());
    }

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
        let changes = [Change {
            model: "epic_comments",
            id: comment.id,
            action: Action::Insert,
        }];
        record_change(tx, workspace_id, &changes).await?;

        Ok(comment)
    })
    .await?;

    Ok(comment.into())
}
