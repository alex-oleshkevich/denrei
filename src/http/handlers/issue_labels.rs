use laravel::db;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde_json::json;

use crate::actions::activity::record_activity;
use crate::actions::issues::{IssueView, find_live_issue_in_project};
use crate::actions::members::lock_workspace;
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{IssueLabel, Label, User};
use crate::sync::{Action, Change, record_change};

const LABELS_PER_ISSUE: usize = 20;

#[laravel::input]
#[validate(authenticated)]
pub struct IssueLabels {
    label_ids: Vec<Uuid>,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    Valid(input): Valid<IssueLabels>,
) -> laravel::Result<Json<IssueView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let mut label_ids = input.label_ids;
    if label_ids.len() > LABELS_PER_ISSUE {
        return Err(InvalidInput::new()
            .with(
                "label_ids",
                format!("An issue can have at most {LABELS_PER_ISSUE} labels."),
            )
            .into());
    }
    label_ids.sort();
    label_ids.dedup();

    let issue = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let mut issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;
        let current: Vec<Uuid> = IssueLabel::query()
            .filter(IssueLabel::issue_id.eq(issue.id))
            .pluck(IssueLabel::label_id)
            .await?;
        let added: Vec<Uuid> = label_ids.iter().filter(|id| !current.contains(id)).copied().collect();
        let removed: Vec<Uuid> = current.iter().filter(|id| !label_ids.contains(id)).copied().collect();

        let usable = Label::query()
            .filter(
                Label::workspace_id.eq(workspace.id)
                    & Label::id.is_in(added.clone())
                    & (Label::project_id.is_null() | Label::project_id.eq(issue.project_id))
                    & Label::archived_at.is_null(),
            )
            .count()
            .await?;
        if usable != added.len() as u64 {
            return Err(InvalidInput::new()
                .with(
                    "label_ids",
                    "Each new label must be active and belong to the workspace or the project.",
                )
                .into());
        }

        let issue_id = issue.id;
        let mut changes = Vec::new();
        for label_id in &added {
            db::query!(
                tx,
                "INSERT INTO issue_labels (issue_id, label_id) VALUES ({issue_id}, {label_id})"
            )
            .statement()
            .await?;
            let data = json!({ "label_id": label_id });
            changes.push(record_activity(workspace.id, issue_id, user.id, "label.added", data).await?);
        }
        for label_id in &removed {
            db::query!(
                tx,
                "DELETE FROM issue_labels WHERE issue_id = {issue_id} AND label_id = {label_id}"
            )
            .statement()
            .await?;
            let data = json!({ "label_id": label_id });
            changes.push(record_activity(workspace.id, issue_id, user.id, "label.removed", data).await?);
        }
        if !changes.is_empty() {
            let updated_at: Timestamp = laravel::now().into();
            update!(issue { updated_at }).await?;
            changes.push(Change {
                model: "issues",
                id: issue_id,
                action: Action::Update,
            });
            record_change(tx, workspace.id, &changes).await?;
        }

        Ok(IssueView::new(&issue, label_ids))
    })
    .await?;

    Ok(Json(issue))
}
