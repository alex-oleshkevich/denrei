use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;
use serde_json::json;

use crate::actions::activity::record_activity;
use crate::actions::comments::{CommentSubject, find_comment};
use crate::actions::issues::find_live_issue_in_project;
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::models::{AcceptanceCriterion, Comment, CriterionStatus, Status, StatusCategory};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

pub const CRITERIA_PER_ISSUE: usize = 50;
const NAMED_IN_REFUSAL: usize = 3;
const NAMED_CHARS: usize = 80;

pub fn too_many() -> laravel::Error {
    InvalidInput::new()
        .with("text", "This issue has too many acceptance criteria.")
        .into()
}

#[derive(Serialize)]
pub struct CriterionView {
    criterion_id: Uuid,
    text: String,
    status: CriterionStatus,
    evidence_comment_id: Option<Uuid>,
}

#[derive(Serialize)]
pub struct CriteriaView {
    issue_id: Uuid,
    criteria: Vec<CriterionView>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewCriterion {
    #[validate(required, max_length(500), NoHiddenCharacters)]
    pub text: String,
    pub status: Option<CriterionStatus>,
    #[validate(min_value(0))]
    pub position: Option<i32>,
    pub evidence_comment_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct CriterionChange {
    #[validate(required, max_length(500), NoHiddenCharacters)]
    pub text: Sometimes<String>,
    pub status: Sometimes<CriterionStatus>,
    #[validate(min_value(0))]
    pub position: Sometimes<i32>,
    pub evidence_comment_id: Option<Uuid>,
}

impl CriterionChange {
    pub fn mark(status: CriterionStatus) -> Self {
        Self {
            text: Sometimes::Missing,
            status: Sometimes::Present(status),
            position: Sometimes::Missing,
            evidence_comment_id: None,
        }
    }

    pub fn edit(text: String) -> Self {
        Self {
            text: Sometimes::Present(text),
            status: Sometimes::Missing,
            position: Sometimes::Missing,
            evidence_comment_id: None,
        }
    }
}

#[derive(Default)]
pub struct CriteriaChanges {
    pub add: Vec<NewCriterion>,
    pub change: Vec<(Uuid, CriterionChange)>,
    pub remove: Vec<Uuid>,
}

async fn rows_of(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<Vec<AcceptanceCriterion>> {
    AcceptanceCriterion::query()
        .filter(AcceptanceCriterion::workspace_id.eq(workspace_id) & AcceptanceCriterion::issue_id.eq(issue_id))
        .order_by(AcceptanceCriterion::position.asc())
        .order_by(AcceptanceCriterion::id.asc())
        .limit(CRITERIA_PER_ISSUE as u64)
        .get()
        .await
}

async fn view_of(workspace_id: Uuid, issue_id: Uuid, rows: &[AcceptanceCriterion]) -> laravel::Result<CriteriaView> {
    let linked: Vec<Uuid> = rows.iter().filter_map(|row| row.evidence_comment_id).collect();
    // The link stays in the row, so a restored comment is the evidence again.
    let trashed = if linked.is_empty() {
        Vec::new()
    } else {
        Comment::query()
            .filter(
                Comment::workspace_id.eq(workspace_id) & Comment::id.is_in(linked) & Comment::deleted_at.is_not_null(),
            )
            .pluck(Comment::id)
            .await?
    };

    Ok(CriteriaView {
        issue_id,
        criteria: rows
            .iter()
            .map(|row| CriterionView {
                criterion_id: row.id,
                text: row.text.clone(),
                status: row.status,
                evidence_comment_id: row
                    .evidence_comment_id
                    .filter(|comment_id| !trashed.contains(comment_id)),
            })
            .collect(),
    })
}

pub async fn criteria_view(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<CriteriaView> {
    view_of(workspace_id, issue_id, &rows_of(workspace_id, issue_id).await?).await
}

pub async fn ensure_criteria_passed(
    workspace_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    status_id: Uuid,
) -> laravel::Result<()> {
    // Held until the caller's transaction commits, so no criterion changes between this check and its write.
    lock_workspace(workspace_id).await?;
    let issue = find_live_issue_in_project(workspace_id, project_id, issue_id).await?;
    let project = find_project(workspace_id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if status_id == issue.status_id || !project.require_passed_criteria {
        return Ok(());
    }
    let status = Status::first_where(Status::project_id.eq(project_id) & Status::id.eq(status_id)).await?;
    if !status.is_some_and(|status| status.category == StatusCategory::Completed || status.name == "In Review") {
        return Ok(());
    }

    let unpassed = unpassed_criteria(workspace_id, issue.id).await?;
    if unpassed.is_empty() {
        return Ok(());
    }

    let named: Vec<String> = unpassed
        .iter()
        .take(NAMED_IN_REFUSAL)
        .map(|row| {
            let mut text: String = row.text.chars().take(NAMED_CHARS).collect();
            if text.len() < row.text.len() {
                text.push('…');
            }
            format!("{text:?}")
        })
        .collect();
    let mut named = named.join(", ");
    if unpassed.len() > NAMED_IN_REFUSAL {
        named += &format!(" and {} more", unpassed.len() - NAMED_IN_REFUSAL);
    }

    Err(InvalidInput::new()
        .with(
            "status",
            format!("Criteria not passed: {named}. Check each one, then mark it with criteria_update."),
        )
        .into())
}

pub(crate) async fn unpassed_criteria(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<Vec<AcceptanceCriterion>> {
    let mut rows = rows_of(workspace_id, issue_id).await?;
    rows.retain(|row| row.status != CriterionStatus::Passed);
    Ok(rows)
}

async fn ensure_evidence_allowed(
    workspace_id: Uuid,
    issue_id: Uuid,
    status: CriterionStatus,
    evidence_comment_id: Option<Uuid>,
) -> laravel::Result<()> {
    let Some(comment_id) = evidence_comment_id else {
        return Ok(());
    };
    if status != CriterionStatus::Passed {
        return Err(InvalidInput::new()
            .with("status", "Only a passed criterion takes evidence.")
            .into());
    }
    if find_comment(workspace_id, CommentSubject::Issue(issue_id), comment_id)
        .await?
        .is_none()
    {
        return Err(InvalidInput::new()
            .with("evidence_comment_id", "Choose a comment of this issue.")
            .into());
    }

    Ok(())
}

fn add_evidence(data: &mut serde_json::Value, evidence_comment_id: Option<Uuid>) {
    if let Some(comment_id) = evidence_comment_id {
        data["evidence_comment_id"] = json!(comment_id);
    }
}

async fn mark(
    workspace_id: Uuid,
    row: &mut AcceptanceCriterion,
    status: CriterionStatus,
    sent: Option<Uuid>,
) -> laravel::Result<Option<serde_json::Value>> {
    ensure_evidence_allowed(workspace_id, row.issue_id, status, sent).await?;

    let evidence_comment_id = if status == CriterionStatus::Passed {
        sent.or(row.evidence_comment_id)
    } else {
        None
    };
    if status == row.status && evidence_comment_id == row.evidence_comment_id {
        return Ok(None);
    }

    let mut data = json!({ "criterion_id": row.id, "text": row.text, "from": row.status, "to": status });
    add_evidence(&mut data, evidence_comment_id);
    // One write: the row check ties the status to the evidence.
    update!(row {
        status,
        evidence_comment_id
    })
    .await?;

    Ok(Some(data))
}

async fn create_criterion(
    workspace_id: Uuid,
    issue_id: Uuid,
    position: usize,
    new: NewCriterion,
) -> laravel::Result<AcceptanceCriterion> {
    let status = new.status.unwrap_or(CriterionStatus::Open);
    ensure_evidence_allowed(workspace_id, issue_id, status, new.evidence_comment_id).await?;

    create!(AcceptanceCriterion {
        workspace_id,
        issue_id,
        position: position as i32,
        text: new.text,
        status,
        evidence_comment_id: new.evidence_comment_id,
    })
    .await
}

pub async fn change_criteria(
    workspace_id: Uuid,
    actor_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    changes: CriteriaChanges,
) -> laravel::Result<CriteriaView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let issue = find_live_issue_in_project(workspace_id, project_id, issue_id).await?;
        let rows = rows_of(workspace_id, issue.id).await?;

        let known = |id: &Uuid| rows.iter().any(|row| row.id == *id);
        let changed_and_removed = changes.change.iter().any(|(id, _)| changes.remove.contains(id));
        if changed_and_removed
            || !changes
                .remove
                .iter()
                .chain(changes.change.iter().map(|(id, _)| id))
                .all(known)
        {
            return Err(laravel::abort(404));
        }

        let (gone, mut rows): (Vec<_>, Vec<_>) = rows.into_iter().partition(|row| changes.remove.contains(&row.id));
        if rows.len() + changes.add.len() > CRITERIA_PER_ISSUE {
            return Err(too_many());
        }

        let mut notes: Vec<(&str, serde_json::Value)> = Vec::new();
        let mut wrote = false;

        if !gone.is_empty() {
            AcceptanceCriterion::query()
                .filter(AcceptanceCriterion::id.is_in(gone.iter().map(|row| row.id).collect::<Vec<_>>()))
                .delete()
                .await?;
            wrote = true;
        }
        for row in &gone {
            notes.push(("criterion.removed", json!({ "criterion_id": row.id, "text": row.text })));
        }

        for (id, change) in changes.change {
            let index = rows
                .iter()
                .position(|row| row.id == id)
                .ok_or_else(|| laravel::abort(404))?;
            let row = &mut rows[index];
            let text = change.text.present().filter(|text| **text != row.text).cloned();
            if let Some(text) = text {
                notes.push((
                    "criterion.edited",
                    json!({ "criterion_id": row.id, "from": row.text, "to": text }),
                ));
                update!(row { text }).await?;
                wrote = true;
            }
            let status = change.status.present().copied().unwrap_or(row.status);
            if let Some(data) = mark(workspace_id, row, status, change.evidence_comment_id).await? {
                notes.push(("criterion.marked", data));
                wrote = true;
            }
            if let Some(position) = change.position.present() {
                let row = rows.remove(index);
                rows.insert(usize::try_from(*position).unwrap_or(0).min(rows.len()), row);
            }
        }

        for new in changes.add {
            let position = new.position.map_or(rows.len(), |position| {
                usize::try_from(position).unwrap_or(0).min(rows.len())
            });
            let row = create_criterion(workspace_id, issue.id, position, new).await?;
            let mut data = json!({ "criterion_id": row.id, "text": row.text });
            add_evidence(&mut data, row.evidence_comment_id);
            notes.push(("criterion.added", data));
            rows.insert(position, row);
            wrote = true;
        }

        for (index, row) in rows.iter_mut().enumerate() {
            let position = index as i32;
            if row.position != position {
                update!(row { position }).await?;
                wrote = true;
            }
        }

        if wrote {
            let mut recorded = Vec::new();
            for (kind, data) in notes {
                recorded.extend(record_activity(workspace_id, issue.id, actor_id, None, kind, data, None).await?);
            }
            recorded.push(Change {
                model: "acceptance_criteria",
                id: issue.id,
                action: Action::Update,
            });
            record_change(tx, workspace_id, &recorded).await?;
        }

        view_of(workspace_id, issue.id, &rows).await
    })
    .await
}
