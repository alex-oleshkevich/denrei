use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use crate::actions::issues::find_issue_in_project;
use crate::actions::projects::ProjectScope;
use crate::actions::references::{
    NewReference, ReferenceChange, ReferenceView, ReferencesView, attach_reference, change_reference, references_view,
    remove_reference,
};
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[derive(Deserialize)]
pub struct ReferenceParams {
    slug: SlugParam,
    project_id: Uuid,
    issue_id: Uuid,
    reference_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
) -> laravel::Result<Json<ReferencesView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let issue = find_issue_in_project(workspace.id, project_id, issue_id).await?;

    Ok(Json(references_view(workspace.id, issue.id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    scope: ProjectScope,
    Valid(input): Valid<NewReference>,
) -> laravel::Result<Created<ReferenceView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let reference = attach_reference(workspace.id, user.id, project_id, issue_id, input, None, &scope).await?;

    Ok(Created(ReferenceView::from(&reference)))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(ReferenceParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        reference_id,
    }): Params<ReferenceParams>,
    scope: ProjectScope,
    Valid(change): Valid<ReferenceChange>,
) -> laravel::Result<Json<ReferenceView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let reference = change_reference(
        workspace.id,
        user.id,
        project_id,
        issue_id,
        reference_id,
        change,
        &scope,
    )
    .await?;

    Ok(Json(ReferenceView::from(&reference)))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(ReferenceParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        reference_id,
    }): Params<ReferenceParams>,
    scope: ProjectScope,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    remove_reference(workspace.id, user.id, project_id, issue_id, reference_id, &scope).await?;

    Ok(NoContent)
}
