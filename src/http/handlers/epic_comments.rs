use laravel::db;
use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use crate::actions::epic_comments::{
    EpicCommentView, NewEpicComment, create_epic_comment, epic_comments, find_epic_comment,
};
use crate::actions::epics::find_epic_in_project;
use crate::actions::members::lock_workspace;
use crate::http::handlers::epics::EpicParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{EpicComment, MemberPolicy, User};
use crate::sync::{Action, Change, record_change};

#[derive(Deserialize)]
pub struct EpicCommentParams {
    slug: SlugParam,
    project_id: Uuid,
    epic_id: Uuid,
    comment_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(EpicParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
    }): Params<EpicParams>,
) -> laravel::Result<Json<Vec<EpicCommentView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let epic = find_epic_in_project(workspace.id, project_id, epic_id).await?;

    Ok(Json(epic_comments(workspace.id, epic.id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(EpicParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
    }): Params<EpicParams>,
    Valid(input): Valid<NewEpicComment>,
) -> laravel::Result<Created<EpicCommentView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let comment = create_epic_comment(workspace.id, user.id, project_id, epic_id, input).await?;

    Ok(Created(comment))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(EpicCommentParams {
        slug: SlugParam(slug),
        project_id,
        epic_id,
        comment_id,
    }): Params<EpicCommentParams>,
) -> laravel::Result<NoContent> {
    let (workspace, membership) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let epic = find_epic_in_project(workspace.id, project_id, epic_id).await?;
        let comment = find_epic_comment(workspace.id, epic.id, comment_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if comment.author_id != user.id {
            user.authorize(MemberPolicy::manage, &membership).await?;
        }

        EpicComment::query()
            .filter(EpicComment::id.eq(comment.id))
            .delete()
            .await?;
        let changes = [Change {
            model: "epic_comments",
            id: comment.id,
            action: Action::Delete,
        }];
        record_change(tx, workspace.id, &changes).await?;

        Ok(())
    })
    .await?;

    Ok(NoContent)
}
