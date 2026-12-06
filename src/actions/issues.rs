use laravel::db::{self, AnyTransaction};
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::Serialize;

use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::models::{Issue, IssueType, Project, Status, StatusCategory, WorkspaceMember};
use crate::sync::{Action, Change, record_change};

const DELETED_ISSUE_RETENTION_DAYS: i64 = 30;

#[derive(Serialize)]
pub struct IssueView {
    issue_id: Uuid,
    project_id: Uuid,
    number: i32,
    r#type: IssueType,
    title: String,
    description: String,
    status_id: Uuid,
    priority: i16,
    assignee_id: Option<Uuid>,
    reporter_id: Uuid,
    created_at: Timestamp,
    updated_at: Timestamp,
    deleted_at: Option<Timestamp>,
}

impl From<&Issue> for IssueView {
    fn from(issue: &Issue) -> Self {
        Self {
            issue_id: issue.id,
            project_id: issue.project_id,
            number: issue.number,
            r#type: issue.r#type,
            title: issue.title.clone(),
            description: issue.description.clone(),
            status_id: issue.status_id,
            priority: issue.priority,
            assignee_id: issue.assignee_id,
            reporter_id: issue.reporter_id,
            created_at: issue.created_at,
            updated_at: issue.updated_at,
            deleted_at: issue.deleted_at,
        }
    }
}

#[derive(Serialize)]
pub struct StatusView {
    status_id: Uuid,
    project_id: Uuid,
    name: String,
    category: StatusCategory,
    sort_order: f64,
}

impl From<&Status> for StatusView {
    fn from(status: &Status) -> Self {
        Self {
            status_id: status.id,
            project_id: status.project_id,
            name: status.name.clone(),
            category: status.category,
            sort_order: status.sort_order,
        }
    }
}

pub async fn find_issue(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<Option<Issue>> {
    Issue::first_where(Issue::workspace_id.eq(workspace_id) & Issue::id.eq(issue_id)).await
}

pub async fn find_issue_by_key(workspace_id: Uuid, key: &str) -> laravel::Result<Option<Issue>> {
    let Some((project_key, number)) = key.rsplit_once('-') else {
        return Ok(None);
    };
    let Ok(number) = number.parse::<i32>() else {
        return Ok(None);
    };
    let project =
        Project::first_where(Project::workspace_id.eq(workspace_id) & Project::key.eq(project_key.to_uppercase()))
            .await?;
    let Some(project) = project else {
        return Ok(None);
    };

    Issue::first_where(Issue::project_id.eq(project.id) & Issue::number.eq(number)).await
}

pub async fn ensure_status_in_project(project_id: Uuid, status_id: Uuid) -> laravel::Result<()> {
    let status = Status::first_where(Status::project_id.eq(project_id) & Status::id.eq(status_id)).await?;
    if status.is_none() {
        return Err(InvalidInput::new()
            .with("status_id", "This status does not belong to the project.")
            .into());
    }

    Ok(())
}

pub async fn ensure_active_member(workspace_id: Uuid, user_id: Uuid, field: &str) -> laravel::Result<()> {
    let member = WorkspaceMember::first_where(
        WorkspaceMember::workspace_id.eq(workspace_id)
            & WorkspaceMember::user_id.eq(user_id)
            & WorkspaceMember::removed_at.is_null(),
    )
    .await?;
    if member.is_none() {
        return Err(InvalidInput::new()
            .with(field, "This person is not an active member.")
            .into());
    }

    Ok(())
}

pub async fn take_issue_number(tx: &mut AnyTransaction<'_>, project_id: Uuid) -> laravel::Result<i32> {
    db::query!(
        tx,
        "UPDATE projects SET next_issue_number = next_issue_number + 1 WHERE id = {project_id} RETURNING next_issue_number - 1"
    )
    .scalar::<i32>()
    .await?
    .ok_or_else(|| laravel::Error::msg("the project does not exist"))
}

pub async fn set_deleted_at(
    workspace_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    deleted_at: Option<Timestamp>,
) -> laravel::Result<IssueView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project = find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let mut issue = find_issue(workspace_id, issue_id)
            .await?
            .filter(|issue| issue.project_id == project.id)
            .ok_or_else(|| laravel::abort(404))?;
        update!(issue { deleted_at }).await?;
        let change = Change {
            model: "issues",
            id: issue.id,
            action: Action::Update,
        };
        record_change(tx, workspace_id, &[change]).await?;

        Ok(IssueView::from(&issue))
    })
    .await
}

pub async fn purge_deleted_issues() -> laravel::Result<()> {
    let cutoff = laravel::now().minus(DELETED_ISSUE_RETENTION_DAYS.days()).timestamp();
    let mut workspace_ids = Issue::query()
        .filter(Issue::deleted_at.lt(cutoff))
        .pluck(Issue::workspace_id)
        .await?;
    workspace_ids.sort();
    workspace_ids.dedup();

    for workspace_id in workspace_ids {
        db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            let expired = Issue::query()
                .filter(Issue::workspace_id.eq(workspace_id) & Issue::deleted_at.lt(cutoff))
                .get()
                .await?;
            if expired.is_empty() {
                return Ok(());
            }
            Issue::query()
                .filter(Issue::workspace_id.eq(workspace_id) & Issue::deleted_at.lt(cutoff))
                .delete()
                .await?;
            let changes: Vec<Change> = expired
                .iter()
                .map(|issue| Change {
                    model: "issues",
                    id: issue.id,
                    action: Action::Delete,
                })
                .collect();
            record_change(tx, workspace_id, &changes).await?;

            Ok(())
        })
        .await?;
    }

    Ok(())
}
