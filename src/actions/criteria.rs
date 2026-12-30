use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;
use serde_json::json;

use crate::actions::activity::record_activity;
use crate::actions::issues::find_live_issue_in_project;
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::actions::references::{Target, find_reference};
use crate::models::{AcceptanceCriterion, CriterionStatus, Status, StatusCategory};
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
    evidence_url: Option<String>,
    evidence_reference_id: Option<Uuid>,
    evidence_note: Option<String>,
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
    #[validate(max_length(2048), url)]
    pub evidence_url: Option<String>,
    pub evidence_reference_id: Option<Uuid>,
    #[validate(max_length(500), NoHiddenCharacters)]
    pub evidence_note: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct CriterionChange {
    #[validate(required, max_length(500), NoHiddenCharacters)]
    pub text: Sometimes<String>,
    pub status: Sometimes<CriterionStatus>,
    #[validate(min_value(0))]
    pub position: Sometimes<i32>,
    #[validate(max_length(2048), url)]
    pub evidence_url: Option<String>,
    pub evidence_reference_id: Option<Uuid>,
    #[validate(max_length(500), NoHiddenCharacters)]
    pub evidence_note: Option<String>,
}

impl CriterionChange {
    pub fn mark(status: CriterionStatus) -> Self {
        Self {
            text: Sometimes::Missing,
            status: Sometimes::Present(status),
            position: Sometimes::Missing,
            evidence_url: None,
            evidence_reference_id: None,
            evidence_note: None,
        }
    }

    pub fn edit(text: String) -> Self {
        Self {
            text: Sometimes::Present(text),
            status: Sometimes::Missing,
            position: Sometimes::Missing,
            evidence_url: None,
            evidence_reference_id: None,
            evidence_note: None,
        }
    }
}

#[derive(Clone, Default, PartialEq, Serialize)]
struct Evidence {
    #[serde(skip_serializing_if = "Option::is_none")]
    evidence_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    evidence_reference_id: Option<Uuid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    evidence_note: Option<String>,
}

#[derive(Default)]
pub struct CriteriaChanges {
    pub add: Vec<NewCriterion>,
    pub change: Vec<(Uuid, CriterionChange)>,
    pub remove: Vec<Uuid>,
}

impl From<&AcceptanceCriterion> for CriterionView {
    fn from(row: &AcceptanceCriterion) -> Self {
        Self {
            criterion_id: row.id,
            text: row.text.clone(),
            status: row.status,
            evidence_url: row.evidence_url.clone(),
            evidence_reference_id: row.evidence_reference_id,
            evidence_note: row.evidence_note.clone(),
        }
    }
}

fn view_of(issue_id: Uuid, rows: &[AcceptanceCriterion]) -> CriteriaView {
    CriteriaView {
        issue_id,
        criteria: rows.iter().map(CriterionView::from).collect(),
    }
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

pub async fn criteria_view(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<CriteriaView> {
    Ok(view_of(issue_id, &rows_of(workspace_id, issue_id).await?))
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

    let mut unpassed = rows_of(workspace_id, issue.id).await?;
    unpassed.retain(|row| row.status != CriterionStatus::Passed);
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

impl From<&AcceptanceCriterion> for Evidence {
    fn from(row: &AcceptanceCriterion) -> Self {
        Self {
            evidence_url: row.evidence_url.clone(),
            evidence_reference_id: row.evidence_reference_id,
            evidence_note: row.evidence_note.clone(),
        }
    }
}

async fn ensure_evidence_allowed(
    workspace_id: Uuid,
    issue_id: Uuid,
    status: CriterionStatus,
    evidence: &Evidence,
) -> laravel::Result<()> {
    if *evidence == Evidence::default() {
        return Ok(());
    }
    if status != CriterionStatus::Passed {
        return Err(InvalidInput::new()
            .with("status", "Only a passed criterion takes evidence.")
            .into());
    }
    if evidence.evidence_url.is_some() && evidence.evidence_reference_id.is_some() {
        return Err(InvalidInput::new()
            .with(
                "evidence_url",
                "Send an evidence_url or an evidence_reference_id, not both.",
            )
            .into());
    }
    if let Some(reference_id) = evidence.evidence_reference_id
        && find_reference(workspace_id, Target::Issue(issue_id), reference_id)
            .await?
            .is_none()
    {
        return Err(InvalidInput::new()
            .with("evidence_reference_id", "Choose a reference of this issue.")
            .into());
    }

    Ok(())
}

async fn mark(
    workspace_id: Uuid,
    row: &mut AcceptanceCriterion,
    status: CriterionStatus,
    sent: Evidence,
) -> laravel::Result<Option<serde_json::Value>> {
    ensure_evidence_allowed(workspace_id, row.issue_id, status, &sent).await?;

    let stored = Evidence::from(&*row);
    // New evidence replaces all three fields; a status that is not passed keeps none.
    let evidence = if sent != Evidence::default() || status != CriterionStatus::Passed {
        sent
    } else {
        stored.clone()
    };
    if status == row.status && evidence == stored {
        return Ok(None);
    }

    let mut data = json!(evidence);
    data["criterion_id"] = json!(row.id);
    data["text"] = json!(row.text);
    data["from"] = json!(row.status);
    data["to"] = json!(status);
    // One write: the row checks tie the status to the evidence.
    update!(row {
        status,
        evidence_url: evidence.evidence_url,
        evidence_reference_id: evidence.evidence_reference_id,
        evidence_note: evidence.evidence_note,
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
    let evidence = Evidence {
        evidence_url: new.evidence_url,
        evidence_reference_id: new.evidence_reference_id,
        evidence_note: new.evidence_note,
    };
    ensure_evidence_allowed(workspace_id, issue_id, status, &evidence).await?;

    create!(AcceptanceCriterion {
        workspace_id,
        issue_id,
        position: position as i32,
        text: new.text,
        status,
        evidence_url: evidence.evidence_url,
        evidence_reference_id: evidence.evidence_reference_id,
        evidence_note: evidence.evidence_note,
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
            let sent = Evidence {
                evidence_url: change.evidence_url,
                evidence_reference_id: change.evidence_reference_id,
                evidence_note: change.evidence_note,
            };
            if let Some(data) = mark(workspace_id, row, status, sent).await? {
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
            let mut data = json!(Evidence::from(&row));
            data["criterion_id"] = json!(row.id);
            data["text"] = json!(row.text);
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

        Ok(view_of(issue.id, &rows))
    })
    .await
}
