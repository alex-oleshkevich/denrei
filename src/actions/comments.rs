use std::collections::{BTreeMap, HashMap};

use laravel::db::{self, Condition};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::Serialize;
use serde_json::json;

use crate::actions::activity::{Subject, record_activity, record_subject_activity};
use crate::actions::agent_sessions::continue_mentioned_sessions;
use crate::actions::files::{FileView, claim_comment_files};
use crate::actions::issues::find_live_issue_in_project;
use crate::actions::links::{LinkSource, link_page_titles, write_links};
use crate::actions::members::lock_workspace;
use crate::actions::projects::ProjectScope;
use crate::actions::releases::find_release;
use crate::models::{AcceptanceCriterion, Comment, CommentReaction, File, Issue};
use crate::sync::{Action, Change, record_change, trash_action};

const MAX_BODY_CHARS: usize = 100_000;
const COMMENTS_PER_SUBJECT: u64 = 1000;

#[derive(Clone, Copy)]
pub enum CommentSubject {
    Issue(Uuid),
    Release(Uuid),
}

impl CommentSubject {
    pub fn filter(self) -> Condition {
        match self {
            Self::Issue(issue_id) => Comment::issue_id.eq(issue_id),
            Self::Release(release_id) => Comment::release_id.eq(release_id),
        }
    }
}

pub async fn find_live_subject(
    workspace_id: Uuid,
    project_id: Uuid,
    subject: CommentSubject,
) -> laravel::Result<Option<Issue>> {
    match subject {
        CommentSubject::Issue(issue_id) => Ok(Some(
            find_live_issue_in_project(workspace_id, project_id, issue_id).await?,
        )),
        CommentSubject::Release(release_id) => {
            if find_release(workspace_id, project_id, release_id)
                .await?
                .deleted_at
                .is_some()
            {
                return Err(laravel::abort(404));
            }

            Ok(None)
        }
    }
}

async fn comment_activity(comment: &Comment, actor_id: Uuid, kind: &str) -> laravel::Result<Option<Change>> {
    let data = json!({ "comment_id": comment.id, "parent_id": comment.parent_id });
    if let Some(release_id) = comment.release_id {
        let subject = Subject::Release(release_id);
        return Ok(Some(
            record_subject_activity(comment.workspace_id, subject, actor_id, kind, data).await?,
        ));
    }
    let Some(issue_id) = comment.issue_id else {
        return Ok(None);
    };

    record_activity(comment.workspace_id, issue_id, actor_id, None, kind, data, None).await
}

#[derive(Serialize)]
pub struct CommentView {
    comment_id: Uuid,
    issue_id: Option<Uuid>,
    release_id: Option<Uuid>,
    parent_id: Option<Uuid>,
    author_id: Uuid,
    body: String,
    reactions: BTreeMap<String, Vec<Uuid>>,
    files: Vec<FileView>,
    created_at: Timestamp,
    updated_at: Timestamp,
}

pub async fn find_comment_any(
    workspace_id: Uuid,
    subject: CommentSubject,
    comment_id: Uuid,
) -> laravel::Result<Option<Comment>> {
    Comment::first_where(Comment::workspace_id.eq(workspace_id) & subject.filter() & Comment::id.eq(comment_id)).await
}

pub async fn find_comment(
    workspace_id: Uuid,
    subject: CommentSubject,
    comment_id: Uuid,
) -> laravel::Result<Option<Comment>> {
    Comment::first_where(
        Comment::workspace_id.eq(workspace_id)
            & subject.filter()
            & Comment::id.eq(comment_id)
            & Comment::deleted_at.is_null(),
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
            release_id: comment.release_id,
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

pub async fn subject_comments(
    workspace_id: Uuid,
    subject: CommentSubject,
    limit: u64,
) -> laravel::Result<Vec<CommentView>> {
    let mut comments = Comment::query()
        .filter(Comment::workspace_id.eq(workspace_id) & subject.filter() & Comment::deleted_at.is_null())
        .order_by(Comment::created_at.desc())
        .order_by(Comment::id.desc())
        .limit(limit.min(COMMENTS_PER_SUBJECT))
        .get()
        .await?;
    comments.reverse();

    comment_views(&comments).await
}

pub async fn comment_view(comment: Comment) -> laravel::Result<CommentView> {
    let mut views = comment_views(&[comment]).await?;

    Ok(views.remove(0))
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewComment {
    #[validate(required)]
    pub body: String,
    pub parent_id: Option<Uuid>,
    pub file_ids: Option<Vec<Uuid>>,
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

pub async fn create_comment(
    workspace_id: Uuid,
    user_id: Uuid,
    project_id: Uuid,
    subject: CommentSubject,
    input: NewComment,
    scope: &ProjectScope,
) -> laravel::Result<CommentView> {
    let body = checked_body(&input.body)?;
    let mut file_ids = input.file_ids.unwrap_or_default();
    file_ids.sort();
    file_ids.dedup();

    let comment = db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let issue = find_live_subject(workspace_id, project_id, subject).await?;
        if let Some(parent_id) = input.parent_id {
            let parent = find_comment(workspace_id, subject, parent_id).await?;
            if parent.is_none_or(|parent| parent.parent_id.is_some()) {
                let message = match subject {
                    CommentSubject::Issue(_) => "Reply to a top-level comment of this issue.",
                    CommentSubject::Release(_) => "Reply to a top-level comment of this release.",
                };

                return Err(InvalidInput::new().with("parent_id", message).into());
            }
        }

        let body = link_page_titles(workspace_id, body, scope, "body").await?;
        let (issue_id, release_id) = match subject {
            CommentSubject::Issue(issue_id) => (Some(issue_id), None),
            CommentSubject::Release(release_id) => (None, Some(release_id)),
        };
        let comment = create!(Comment {
            workspace_id: workspace_id,
            issue_id,
            release_id,
            parent_id: input.parent_id,
            author_id: user_id,
            body: body.as_str(),
        })
        .await?;
        claim_comment_files(workspace_id, user_id, &comment, &file_ids).await?;
        let mut changes = vec![Change {
            model: "comments",
            id: comment.id,
            action: Action::Insert,
        }];
        changes.extend(comment_activity(&comment, user_id, "comment.created").await?);
        if let Some(issue) = &issue {
            write_links(workspace_id, LinkSource::Comment(comment.id), &comment.body).await?;
            changes.extend(continue_mentioned_sessions(workspace_id, user_id, issue, &comment.body).await?);
        }
        record_change(tx, workspace_id, &changes).await?;

        Ok(comment)
    })
    .await?;

    comment_view(comment).await
}

#[laravel::input]
#[validate(authenticated)]
pub struct EditedComment {
    #[validate(required)]
    pub body: String,
}

pub async fn edit_comment(
    workspace_id: Uuid,
    actor_id: Uuid,
    comment_id: Uuid,
    body: &str,
    scope: &ProjectScope,
) -> laravel::Result<CommentView> {
    let body = checked_body(body)?;

    let comment = db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut comment = Comment::first_where(
            Comment::workspace_id.eq(workspace_id) & Comment::id.eq(comment_id) & Comment::deleted_at.is_null(),
        )
        .await?
        .ok_or_else(|| laravel::abort(404))?;
        let body = link_page_titles(workspace_id, body, scope, "body").await?;
        let is_changed = body != comment.body;
        update!(comment { body }).await?;
        if comment.release_id.is_none() {
            write_links(workspace_id, LinkSource::Comment(comment.id), &comment.body).await?;
        }
        let mut changes = vec![Change {
            model: "comments",
            id: comment.id,
            action: Action::Update,
        }];
        if is_changed {
            changes.extend(comment_activity(&comment, actor_id, "comment.edited").await?);
        }
        record_change(tx, workspace_id, &changes).await?;

        Ok(comment)
    })
    .await?;

    comment_view(comment).await
}

pub fn author_may_change_trash(author_id: Uuid, deleted_by: Option<Uuid>, user_id: Uuid) -> bool {
    author_id == user_id && deleted_by.is_none_or(|trashed_by| trashed_by == user_id)
}

pub async fn set_comment_deleted_at(
    workspace_id: Uuid,
    comment_id: Uuid,
    deleted_at: Option<Timestamp>,
    actor: Uuid,
    manager: bool,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let comment = Comment::first_where(Comment::workspace_id.eq(workspace_id) & Comment::id.eq(comment_id))
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if !manager && !author_may_change_trash(comment.author_id, comment.deleted_by, actor) {
            return Err(laravel::abort(403));
        }
        if comment.deleted_at.is_some() == deleted_at.is_some() {
            return Ok(());
        }
        if deleted_at.is_none()
            && let Some(parent_id) = comment.parent_id
            && Comment::find_or_fail(parent_id).await?.deleted_at.is_some()
        {
            return Err(laravel::abort_with(
                409,
                "Restore the comment that this one replies to first.",
            ));
        }

        let replies_of_comment = Comment::parent_id.eq(comment.id);
        let replies = match comment.deleted_at {
            None => replies_of_comment & Comment::deleted_at.is_null(),
            Some(trashed_at) => replies_of_comment & Comment::deleted_at.eq(trashed_at),
        };
        let mut changed_ids = Comment::query().filter(replies).pluck(Comment::id).await?;
        changed_ids.push(comment.id);
        Comment::query()
            .filter(Comment::id.is_in(&changed_ids))
            .update()
            .deleted_at(deleted_at)
            .deleted_by(deleted_at.map(|_| actor))
            .await?;
        // Clients drop a row on a delete and the live loader skips trashed rows, so a trash is a delete and a restore an insert.
        let is_trashed = deleted_at.is_some();
        let action = trash_action(is_trashed);
        let mut changes: Vec<Change> = changed_ids
            .iter()
            .map(|&id| Change {
                model: "comments",
                id,
                action,
            })
            .collect();
        let kind = if is_trashed {
            "comment.deleted"
        } else {
            "comment.restored"
        };
        changes.extend(comment_activity(&comment, actor, kind).await?);
        // The criteria view hides trashed evidence, so open pages load it again.
        if let Some(issue_id) = comment.issue_id
            && AcceptanceCriterion::query()
                .filter(
                    AcceptanceCriterion::workspace_id.eq(workspace_id)
                        & AcceptanceCriterion::evidence_comment_id.is_in(&changed_ids),
                )
                .exists()
                .await?
        {
            changes.push(Change {
                model: "acceptance_criteria",
                id: issue_id,
                action: Action::Update,
            });
        }
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}
