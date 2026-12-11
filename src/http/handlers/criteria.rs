use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use crate::actions::criteria::{CriteriaChanges, CriteriaView, CriterionChange, NewCriterion};
use crate::actions::criteria::{change_criteria, criteria_view};
use crate::actions::issues::find_issue_in_project;
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[derive(Deserialize)]
pub struct CriterionParams {
    slug: SlugParam,
    project_id: Uuid,
    issue_id: Uuid,
    criterion_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
) -> laravel::Result<Json<CriteriaView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let issue = find_issue_in_project(workspace.id, project_id, issue_id).await?;

    Ok(Json(criteria_view(workspace.id, issue.id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    Valid(input): Valid<NewCriterion>,
) -> laravel::Result<Created<CriteriaView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let changes = CriteriaChanges {
        add: vec![input],
        ..Default::default()
    };

    Ok(Created(
        change_criteria(workspace.id, user.id, project_id, issue_id, changes).await?,
    ))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(CriterionParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        criterion_id,
    }): Params<CriterionParams>,
    Valid(change): Valid<CriterionChange>,
) -> laravel::Result<Json<CriteriaView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let changes = CriteriaChanges {
        change: vec![(criterion_id, change)],
        ..Default::default()
    };

    Ok(Json(
        change_criteria(workspace.id, user.id, project_id, issue_id, changes).await?,
    ))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(CriterionParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        criterion_id,
    }): Params<CriterionParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let changes = CriteriaChanges {
        remove: vec![criterion_id],
        ..Default::default()
    };
    change_criteria(workspace.id, user.id, project_id, issue_id, changes).await?;

    Ok(NoContent)
}
