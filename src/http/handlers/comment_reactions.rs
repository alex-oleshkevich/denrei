use laravel::db;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::InvalidInput;
use serde::Deserialize;

use crate::actions::comments::{CommentView, comment_view, find_comment};
use crate::actions::issues::find_live_issue_in_project;
use crate::actions::members::lock_workspace;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;
use crate::sync::{Action, Change, record_change};

const EMOJIS: [&str; 4] = ["👍", "❤️", "🎉", "👀"];

#[derive(Deserialize)]
pub struct ReactionParams {
    slug: SlugParam,
    project_id: Uuid,
    issue_id: Uuid,
    comment_id: Uuid,
    emoji: String,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ReactionParams>,
) -> laravel::Result<Json<CommentView>> {
    change_reaction(user, params, true).await
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ReactionParams>,
) -> laravel::Result<Json<CommentView>> {
    change_reaction(user, params, false).await
}

async fn change_reaction(user: User, params: ReactionParams, is_reacting: bool) -> laravel::Result<Json<CommentView>> {
    let ReactionParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        comment_id,
        emoji,
    } = params;
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if !EMOJIS.contains(&emoji.as_str()) {
        return Err(InvalidInput::new().with("emoji", "This emoji is not allowed.").into());
    }

    let comment = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;
        let comment = find_comment(workspace.id, issue.id, comment_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let user_id = user.id;
        let changed_user_id = if is_reacting {
            db::query!(
                tx,
                "INSERT INTO comment_reactions (comment_id, user_id, emoji, created_at) VALUES ({comment_id}, {user_id}, {emoji}, now()) ON CONFLICT DO NOTHING RETURNING user_id"
            )
            .scalar::<Uuid>()
            .await?
        } else {
            db::query!(
                tx,
                "DELETE FROM comment_reactions WHERE comment_id = {comment_id} AND user_id = {user_id} AND emoji = {emoji} RETURNING user_id"
            )
            .scalar::<Uuid>()
            .await?
        };
        if changed_user_id.is_some() {
            let changes = [Change {
                model: "comments",
                id: comment.id,
                action: Action::Update,
            }];
            record_change(tx, workspace.id, &changes).await?;
        }

        Ok(comment)
    })
    .await?;

    Ok(Json(comment_view(comment).await?))
}
