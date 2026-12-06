use laravel::db;
use laravel::http::Created;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::Sometimes;
use serde::Deserialize;

use crate::actions::issues::{
    IssueView, StatusView, ensure_active_member, ensure_status_in_project, find_issue, find_issue_by_key,
    set_deleted_at, take_issue_number,
};
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{Issue, IssueType, Status, StatusCategory, User};
use crate::sync::{Action, Change, record_change};

const ISSUES_PER_PROJECT: u64 = 1000;

#[laravel::input]
#[validate(authenticated)]
pub struct NewIssue {
    #[validate(required, max_length(255))]
    title: String,
    #[validate(max_length(100000))]
    description: Option<String>,
    r#type: IssueType,
    status_id: Option<Uuid>,
    #[validate(min_value(0), max_value(4))]
    priority: Option<i16>,
    assignee_id: Option<Uuid>,
    reporter_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct IssueChange {
    #[validate(required, max_length(255))]
    title: Sometimes<String>,
    #[validate(max_length(100000))]
    description: Sometimes<Option<String>>,
    r#type: Sometimes<IssueType>,
    status_id: Sometimes<Uuid>,
    #[validate(min_value(0), max_value(4))]
    priority: Sometimes<i16>,
    assignee_id: Sometimes<Option<Uuid>>,
    reporter_id: Sometimes<Uuid>,
}

#[derive(Deserialize)]
pub struct ProjectParams {
    slug: SlugParam,
    project_id: Uuid,
}

#[derive(Deserialize)]
pub struct IssueParams {
    pub slug: SlugParam,
    pub project_id: Uuid,
    pub issue_id: Uuid,
}

#[derive(Deserialize)]
pub struct KeyParams {
    slug: SlugParam,
    key: String,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
) -> laravel::Result<Json<Vec<IssueView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let project = find_project(workspace.id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let issues = Issue::query()
        .filter(Issue::project_id.eq(project.id) & Issue::deleted_at.is_null())
        .order_by(Issue::number.desc())
        .limit(ISSUES_PER_PROJECT)
        .get()
        .await?;

    Ok(Json(issues.iter().map(IssueView::from).collect()))
}

pub async fn statuses(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
) -> laravel::Result<Json<Vec<StatusView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let project = find_project(workspace.id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let statuses = Status::query()
        .filter(Status::project_id.eq(project.id))
        .order_by(Status::sort_order.asc())
        .order_by(Status::id.asc())
        .get()
        .await?;

    Ok(Json(statuses.iter().map(StatusView::from).collect()))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(KeyParams {
        slug: SlugParam(slug),
        key,
    }): Params<KeyParams>,
) -> laravel::Result<Json<IssueView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let issue = find_issue_by_key(workspace.id, &key)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(IssueView::from(&issue)))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
    Valid(input): Valid<NewIssue>,
) -> laravel::Result<Created<IssueView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let issue = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let project = find_project(workspace.id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let status_id = match input.status_id {
            Some(status_id) => {
                ensure_status_in_project(project.id, status_id).await?;
                status_id
            }
            None => {
                Status::query()
                    .filter(Status::project_id.eq(project.id) & Status::category.eq(StatusCategory::Backlog))
                    .order_by(Status::sort_order.asc())
                    .order_by(Status::id.asc())
                    .first()
                    .await?
                    .ok_or_else(|| laravel::Error::msg("the project has no backlog status"))?
                    .id
            }
        };
        if let Some(assignee_id) = input.assignee_id {
            ensure_active_member(workspace.id, assignee_id, "assignee_id").await?;
        }
        let reporter_id = input.reporter_id.unwrap_or(user.id);
        ensure_active_member(workspace.id, reporter_id, "reporter_id").await?;

        let number = take_issue_number(tx, project.id).await?;
        let issue = create!(Issue {
            workspace_id: workspace.id,
            project_id: project.id,
            number,
            r#type: input.r#type,
            title: input.title.as_str(),
            description: input.description.as_deref().unwrap_or_default(),
            status_id,
            priority: input.priority.unwrap_or_default(),
            assignee_id: input.assignee_id,
            reporter_id,
        })
        .await?;
        let change = Change {
            model: "issues",
            id: issue.id,
            action: Action::Insert,
        };
        record_change(tx, workspace.id, &[change]).await?;

        Ok(IssueView::from(&issue))
    })
    .await?;

    Ok(Created(issue))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    Valid(change): Valid<IssueChange>,
) -> laravel::Result<Json<IssueView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let issue = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let project = find_project(workspace.id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let mut issue = find_issue(workspace.id, issue_id)
            .await?
            .filter(|issue| issue.project_id == project.id && issue.deleted_at.is_none())
            .ok_or_else(|| laravel::abort(404))?;
        let title = change.title.present().unwrap_or(&issue.title).clone();
        let description = match &change.description {
            Sometimes::Present(description) => description.clone().unwrap_or_default(),
            Sometimes::Missing => issue.description.clone(),
        };
        let r#type = change.r#type.present().copied().unwrap_or(issue.r#type);
        let status_id = change.status_id.present().copied().unwrap_or(issue.status_id);
        let priority = change.priority.present().copied().unwrap_or(issue.priority);
        let assignee_id = match &change.assignee_id {
            Sometimes::Present(assignee_id) => *assignee_id,
            Sometimes::Missing => issue.assignee_id,
        };
        let reporter_id = change.reporter_id.present().copied().unwrap_or(issue.reporter_id);
        if status_id != issue.status_id {
            ensure_status_in_project(issue.project_id, status_id).await?;
        }
        if assignee_id != issue.assignee_id
            && let Some(assignee_id) = assignee_id
        {
            ensure_active_member(workspace.id, assignee_id, "assignee_id").await?;
        }
        if reporter_id != issue.reporter_id {
            ensure_active_member(workspace.id, reporter_id, "reporter_id").await?;
        }
        update!(issue {
            title,
            description,
            r#type,
            status_id,
            priority,
            assignee_id,
            reporter_id
        })
        .await?;
        let change = Change {
            model: "issues",
            id: issue.id,
            action: Action::Update,
        };
        record_change(tx, workspace.id, &[change]).await?;

        Ok(IssueView::from(&issue))
    })
    .await?;

    Ok(Json(issue))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
) -> laravel::Result<Json<IssueView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(
        set_deleted_at(workspace.id, project_id, issue_id, Some(laravel::now().into())).await?,
    ))
}
