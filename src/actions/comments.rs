use std::collections::{BTreeMap, HashMap};

use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::actions::files::FileView;
use crate::models::{Comment, CommentReaction, File};

#[derive(Serialize)]
pub struct CommentView {
    comment_id: Uuid,
    issue_id: Uuid,
    parent_id: Option<Uuid>,
    author_id: Uuid,
    body: String,
    reactions: BTreeMap<String, Vec<Uuid>>,
    files: Vec<FileView>,
    created_at: Timestamp,
    updated_at: Timestamp,
}

pub async fn find_comment(workspace_id: Uuid, issue_id: Uuid, comment_id: Uuid) -> laravel::Result<Option<Comment>> {
    Comment::first_where(
        Comment::workspace_id.eq(workspace_id) & Comment::issue_id.eq(issue_id) & Comment::id.eq(comment_id),
    )
    .await
}

pub async fn comment_views(comments: &[Comment]) -> laravel::Result<Vec<CommentView>> {
    let comment_ids: Vec<Uuid> = comments.iter().map(|comment| comment.id).collect();
    let reactions = CommentReaction::query()
        .filter(CommentReaction::comment_id.is_in(&comment_ids))
        .order_by(CommentReaction::created_at.asc())
        .order_by(CommentReaction::user_id.asc())
        .get()
        .await?;
    let mut by_comment: HashMap<Uuid, BTreeMap<String, Vec<Uuid>>> = HashMap::new();
    for reaction in reactions {
        by_comment
            .entry(reaction.comment_id)
            .or_default()
            .entry(reaction.emoji)
            .or_default()
            .push(reaction.user_id);
    }

    let files = File::query()
        .filter(File::comment_id.is_in(comment_ids) & File::deleted_at.is_null())
        .order_by(File::created_at.asc())
        .order_by(File::id.asc())
        .get()
        .await?;
    let mut files_by_comment: HashMap<Uuid, Vec<FileView>> = HashMap::new();
    for file in &files {
        if let Some(comment_id) = file.comment_id {
            files_by_comment
                .entry(comment_id)
                .or_default()
                .push(FileView::from(file));
        }
    }

    Ok(comments
        .iter()
        .map(|comment| CommentView {
            comment_id: comment.id,
            issue_id: comment.issue_id,
            parent_id: comment.parent_id,
            author_id: comment.author_id,
            body: comment.body.clone(),
            reactions: by_comment.remove(&comment.id).unwrap_or_default(),
            files: files_by_comment.remove(&comment.id).unwrap_or_default(),
            created_at: comment.created_at,
            updated_at: comment.updated_at,
        })
        .collect())
}

pub async fn comment_view(comment: Comment) -> laravel::Result<CommentView> {
    let mut views = comment_views(&[comment]).await?;

    Ok(views.remove(0))
}
