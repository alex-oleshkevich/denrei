use laravel::http::NoContent;
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use crate::actions::issues::find_live_issue_in_project;
use crate::actions::projects::ProjectScope;
use crate::actions::relations::{RelationsView, RequestedKind, add_relation, relations_view, remove_relation};
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[derive(Deserialize)]
pub struct RelationParams {
    slug: SlugParam,
    project_id: Uuid,
    issue_id: Uuid,
    kind: RequestedKind,
    other_issue_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<RelationsView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;

    Ok(Json(relations_view(workspace.id, issue.id, &scope).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(RelationParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        kind,
        other_issue_id,
    }): Params<RelationParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<RelationsView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(
        add_relation(
            workspace.id,
            user.id,
            project_id,
            issue_id,
            kind,
            other_issue_id,
            &scope,
        )
        .await?,
    ))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(RelationParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        kind,
        other_issue_id,
    }): Params<RelationParams>,
    scope: ProjectScope,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    remove_relation(
        workspace.id,
        user.id,
        project_id,
        issue_id,
        kind,
        other_issue_id,
        &scope,
    )
    .await?;

    Ok(NoContent)
}
