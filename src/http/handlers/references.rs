use laravel::db::{self, col};
use laravel::http::{Created, NoContent};
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::Sometimes;
use serde::Deserialize;

use crate::actions::issues::{find_issue_in_project, find_live_issue_in_project};
use crate::actions::members::lock_workspace;
use crate::actions::projects::ProjectScope;
use crate::actions::references::{
    NewReference, ReferenceChange, ReferenceView, ReferencesView, attach_reference, attachment_activity,
    find_reference, issue_change, references_view, remove_reference, targets_within,
};
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;
use crate::sync::{Change, record_change};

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

    let reference = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;
        let mut reference = find_reference(workspace.id, issue.id, reference_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if !targets_within(&scope, reference.id).await? {
            return Err(laravel::abort(404));
        }
        let name = change.name.present().cloned().unwrap_or_else(|| reference.name.clone());
        let summary = match &change.summary {
            Sometimes::Present(summary) => summary.clone().unwrap_or_default(),
            Sometimes::Missing => reference.summary.clone(),
        };
        let is_changed = name != reference.name || summary != reference.summary;
        update!(reference { name, summary }).await?;

        let issue_ids = db::table("reference_targets")
            .filter(col("reference_id").eq(reference.id) & col("issue_id").is_not_null())
            .pluck::<Uuid>("issue_id")
            .await?;
        let mut changes: Vec<Change> = issue_ids.iter().copied().map(issue_change).collect();
        if is_changed {
            for issue_id in issue_ids {
                changes.extend(attachment_activity(&reference, issue_id, user.id, "attachment.changed").await?);
            }
        }
        record_change(tx, workspace.id, &changes).await?;

        Ok(reference)
    })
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
