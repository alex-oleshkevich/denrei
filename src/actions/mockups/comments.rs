use std::collections::HashMap;

use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::invalid;
use serde::Serialize;

use super::{MockupView, find_mockup, save, view};
use crate::actions::agent_sessions::MemberRef;
use crate::actions::members::lock_workspace;
use crate::actions::projects::ProjectScope;
use crate::models::{Mockup, MockupComment, User};
use crate::sync::Action;

const MAX_COMMENTS: u64 = 500;

#[derive(Serialize)]
pub struct CommentView {
    comment_id: Uuid,
    part_id: Option<String>,
    x: f64,
    y: f64,
    body: String,
    author: MemberRef,
    is_resolved: bool,
    created_at: Timestamp,
}

pub async fn comments_of(workspace_id: Uuid, mockups: &[Mockup]) -> laravel::Result<HashMap<Uuid, Vec<CommentView>>> {
    let comments = MockupComment::query()
        .filter(
            MockupComment::workspace_id.eq(workspace_id)
                & MockupComment::mockup_id.is_in(mockups.iter().map(|mockup| mockup.id).collect::<Vec<_>>())
                & MockupComment::deleted_at.is_null(),
        )
        .order_by(MockupComment::created_at.asc())
        .order_by(MockupComment::id.asc())
        .get()
        .await?;
    let names: HashMap<Uuid, String> = User::query()
        .filter(User::id.is_in(comments.iter().map(|comment| comment.author_id).collect::<Vec<_>>()))
        .get()
        .await?
        .into_iter()
        .map(|user| (user.id, user.name))
        .collect();

    let mut by_mockup: HashMap<Uuid, Vec<CommentView>> = HashMap::new();
    for comment in comments {
        by_mockup.entry(comment.mockup_id).or_default().push(CommentView {
            comment_id: comment.id,
            part_id: comment.part_id,
            x: comment.x,
            y: comment.y,
            body: comment.body,
            author: MemberRef {
                user_id: comment.author_id,
                name: names.get(&comment.author_id).cloned().unwrap_or_default(),
            },
            is_resolved: comment.resolved_at.is_some(),
            created_at: comment.created_at,
        });
    }

    Ok(by_mockup)
}

pub struct NewComment {
    pub comment_id: Uuid,
    pub part_id: Option<String>,
    pub x: f64,
    pub y: f64,
    pub body: String,
}

pub async fn add_comment(
    workspace_id: Uuid,
    user_id: Uuid,
    mockup_ref: &str,
    input: NewComment,
    scope: &ProjectScope,
) -> laravel::Result<MockupView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut mockup = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        let count = MockupComment::query()
            .filter(MockupComment::mockup_id.eq(mockup.id))
            .count()
            .await?;
        if count >= MAX_COMMENTS {
            invalid!(body => "This screen has too many comments.");
        }
        if MockupComment::query()
            .filter(MockupComment::id.eq(input.comment_id))
            .exists()
            .await?
        {
            invalid!(comment_id => "This id is already used.");
        }
        create!(MockupComment {
            id: input.comment_id,
            workspace_id,
            mockup_id: mockup.id,
            part_id: input.part_id.clone(),
            x: input.x,
            y: input.y,
            body: input.body.clone(),
            author_id: user_id,
        })
        .await?;
        save(tx, &mut [&mut mockup], Action::Update, false, Vec::new()).await?;

        view(mockup).await
    })
    .await
}

pub enum CommentChange {
    Edit {
        body: Option<String>,
        is_resolved: Option<bool>,
    },
    Delete,
    Restore,
}

/// Anyone in the workspace resolves and deletes; only the author changes the text.
pub async fn change_comment(
    workspace_id: Uuid,
    user_id: Uuid,
    mockup_ref: &str,
    comment_id: Uuid,
    change: CommentChange,
    scope: &ProjectScope,
) -> laravel::Result<MockupView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut mockup = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        let is_trashed = matches!(change, CommentChange::Restore);
        let mut comment = MockupComment::first_where(
            MockupComment::workspace_id.eq(workspace_id)
                & MockupComment::mockup_id.eq(mockup.id)
                & MockupComment::id.eq(comment_id),
        )
        .await?
        .filter(|comment| comment.deleted_at.is_some() == is_trashed)
        .ok_or_else(|| laravel::abort(404))?;
        match change {
            CommentChange::Edit { body, is_resolved } => {
                if let Some(body) = body {
                    if comment.author_id != user_id {
                        return Err(laravel::abort(403));
                    }
                    update!(comment { body }).await?;
                }
                if let Some(is_resolved) = is_resolved {
                    let resolved_at: Option<Timestamp> = is_resolved.then(|| laravel::now().into());
                    update!(comment { resolved_at }).await?;
                }
            }
            CommentChange::Delete | CommentChange::Restore => {
                let deleted_at: Option<Timestamp> = (!is_trashed).then(|| laravel::now().into());
                update!(comment { deleted_at }).await?;
            }
        }
        save(tx, &mut [&mut mockup], Action::Update, false, Vec::new()).await?;

        view(mockup).await
    })
    .await
}
