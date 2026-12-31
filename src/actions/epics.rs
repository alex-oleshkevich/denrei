use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use laravel::validation::{InvalidInput, Sometimes};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::actions::activity::{Subject, field_changes, record_subject_activity};
use crate::actions::issues::{ensure_active_member, ensure_user_kind};
use crate::actions::links::{LinkSource, write_links};
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::models::{Epic, Hue, Issue, StatusCategory, UserKind};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change, trash_action};

const EPICS_PER_PROJECT: i64 = 200;
pub(super) const OPEN_ISSUE_CATEGORIES: [StatusCategory; 3] = [
    StatusCategory::Backlog,
    StatusCategory::Unstarted,
    StatusCategory::Started,
];

#[derive(Clone, Copy, Default, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum EpicTrash {
    #[default]
    Live,
    Include,
    Only,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum EpicState {
    Planned,
    InProgress,
    Done,
}

pub struct IssueCounts {
    pub total: i64,
    pub open: i64,
    pub started: i64,
    pub completed: i64,
}

pub fn epic_state(counts: &IssueCounts) -> EpicState {
    if counts.total > 0 && counts.open == 0 {
        return EpicState::Done;
    }
    if counts.started + counts.completed > 0 {
        return EpicState::InProgress;
    }
    EpicState::Planned
}

#[derive(db::FromRow)]
struct EpicRow {
    epic_id: Uuid,
    project_id: Uuid,
    project_key: String,
    title: String,
    description: String,
    lead_id: Option<Uuid>,
    start_date: Option<Date>,
    target_date: Option<Date>,
    hue: Hue,
    created_at: Timestamp,
    updated_at: Timestamp,
    deleted_at: Option<Timestamp>,
    issue_count: i64,
    open_count: i64,
    started_count: i64,
    completed_count: i64,
    backlog_count: i64,
    unstarted_count: i64,
    canceled_count: i64,
    duplicate_count: i64,
}

#[derive(Serialize)]
pub struct CategoryCounts {
    backlog: i64,
    unstarted: i64,
    started: i64,
    completed: i64,
    canceled: i64,
    duplicate: i64,
}

#[derive(Serialize)]
pub struct EpicView {
    pub epic_id: Uuid,
    project_id: Uuid,
    #[serde(skip)]
    project_key: String,
    title: String,
    description: String,
    lead_id: Option<Uuid>,
    start_date: Option<Date>,
    target_date: Option<Date>,
    hue: Hue,
    state: EpicState,
    counted_issues: i64,
    completed_issues: i64,
    category_counts: CategoryCounts,
    created_at: Timestamp,
    updated_at: Timestamp,
    deleted_at: Option<Timestamp>,
}

impl From<EpicRow> for EpicView {
    fn from(row: EpicRow) -> Self {
        let counts = IssueCounts {
            total: row.issue_count,
            open: row.open_count,
            started: row.started_count,
            completed: row.completed_count,
        };

        Self {
            epic_id: row.epic_id,
            project_id: row.project_id,
            project_key: row.project_key,
            title: row.title,
            description: row.description,
            lead_id: row.lead_id,
            start_date: row.start_date,
            target_date: row.target_date,
            hue: row.hue,
            state: epic_state(&counts),
            counted_issues: row.open_count + row.completed_count,
            completed_issues: row.completed_count,
            category_counts: CategoryCounts {
                backlog: row.backlog_count,
                unstarted: row.unstarted_count,
                started: row.started_count,
                completed: row.completed_count,
                canceled: row.canceled_count,
                duplicate: row.duplicate_count,
            },
            created_at: row.created_at,
            updated_at: row.updated_at,
            deleted_at: row.deleted_at,
        }
    }
}

#[derive(Serialize)]
pub struct EpicSummary {
    pub(crate) epic_id: Uuid,
    project_key: String,
    title: String,
    state: EpicState,
    done_count: i64,
    total_count: i64,
}

impl From<EpicView> for EpicSummary {
    fn from(epic: EpicView) -> Self {
        Self {
            epic_id: epic.epic_id,
            project_key: epic.project_key,
            title: epic.title,
            state: epic.state,
            done_count: epic.completed_issues,
            total_count: epic.counted_issues,
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewEpic {
    #[validate(required, max_length(255), NoHiddenCharacters)]
    pub title: String,
    #[validate(max_length(100000))]
    pub description: Option<String>,
    pub lead_id: Option<Uuid>,
    pub start_date: Option<Date>,
    pub target_date: Option<Date>,
    pub hue: Hue,
}

#[laravel::input]
#[validate(authenticated)]
pub struct EpicChange {
    #[validate(required, max_length(255), NoHiddenCharacters)]
    pub title: Sometimes<String>,
    #[validate(max_length(100000))]
    pub description: Sometimes<Option<String>>,
    pub lead_id: Sometimes<Option<Uuid>>,
    pub start_date: Sometimes<Option<Date>>,
    pub target_date: Sometimes<Option<Date>>,
    pub hue: Sometimes<Hue>,
}

pub(super) fn joined_ids(ids: &[Uuid]) -> String {
    ids.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",")
}

async fn epic_rows(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    epic_ids: Option<&[Uuid]>,
    trash: EpicTrash,
) -> laravel::Result<Vec<EpicRow>> {
    let limit = EPICS_PER_PROJECT;
    let epic_ids = epic_ids.map(joined_ids);
    let is_live = trash != EpicTrash::Only;
    let is_trashed = trash != EpicTrash::Live;
    let is_trash_only = trash == EpicTrash::Only;

    db::query!(
        "SELECT e.id AS epic_id, e.project_id, p.key AS project_key, e.title, e.description, e.lead_id, e.start_date, e.target_date, e.hue, \
                e.created_at, e.updated_at, e.deleted_at, \
                count(i.id) AS issue_count, \
                count(i.id) FILTER (WHERE s.category IN ({...OPEN_ISSUE_CATEGORIES})) AS open_count, \
                count(i.id) FILTER (WHERE s.category = 'started') AS started_count, \
                count(i.id) FILTER (WHERE s.category = 'completed') AS completed_count, \
                count(i.id) FILTER (WHERE s.category = 'backlog') AS backlog_count, \
                count(i.id) FILTER (WHERE s.category = 'unstarted') AS unstarted_count, \
                count(i.id) FILTER (WHERE s.category = 'canceled') AS canceled_count, \
                count(i.id) FILTER (WHERE s.category = 'duplicate') AS duplicate_count \
         FROM epics e \
         JOIN projects p ON p.id = e.project_id \
         LEFT JOIN issues i ON i.epic_id = e.id AND i.deleted_at IS NULL \
         LEFT JOIN statuses s ON s.id = i.status_id \
         WHERE e.workspace_id = {workspace_id} \
           AND (({is_live} AND e.deleted_at IS NULL) OR ({is_trashed} AND e.deleted_at IS NOT NULL)) \
           AND ({project_id}::uuid IS NULL OR e.project_id = {project_id}) \
           AND ({epic_ids}::text IS NULL OR e.id = ANY(string_to_array({epic_ids}, ',')::uuid[])) \
         GROUP BY e.id, p.key \
         ORDER BY CASE WHEN {is_trash_only} THEN e.deleted_at END DESC, e.target_date NULLS LAST, e.title, e.id \
         LIMIT {limit}"
    )
    .select_as::<EpicRow>()
    .await
}

pub async fn project_epics(workspace_id: Uuid, project_id: Uuid, trash: EpicTrash) -> laravel::Result<Vec<EpicView>> {
    let rows = epic_rows(workspace_id, Some(project_id), None, trash).await?;

    Ok(rows.into_iter().map(EpicView::from).collect())
}

pub async fn live_epics(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    epic_ids: Option<&[Uuid]>,
) -> laravel::Result<Vec<EpicSummary>> {
    if epic_ids.is_some_and(<[Uuid]>::is_empty) {
        return Ok(Vec::new());
    }

    let rows = epic_rows(workspace_id, project_id, epic_ids, EpicTrash::Live).await?;

    Ok(rows.into_iter().map(EpicView::from).map(EpicSummary::from).collect())
}

pub async fn epic_view(workspace_id: Uuid, epic_id: Uuid) -> laravel::Result<Option<EpicView>> {
    let rows = epic_rows(workspace_id, None, Some(&[epic_id]), EpicTrash::Live).await?;

    Ok(rows.into_iter().next().map(EpicView::from))
}

pub async fn epic_views(workspace_id: Uuid, epic_ids: &[Uuid]) -> laravel::Result<Vec<EpicView>> {
    let mut rows = epic_rows(workspace_id, None, Some(epic_ids), EpicTrash::Include).await?;
    rows.sort_by_key(|row| epic_ids.iter().position(|id| *id == row.epic_id));

    Ok(rows.into_iter().map(EpicView::from).collect())
}

pub async fn find_epic_in_project(workspace_id: Uuid, project_id: Uuid, epic_id: Uuid) -> laravel::Result<Epic> {
    Epic::first_where(
        Epic::workspace_id.eq(workspace_id)
            & Epic::project_id.eq(project_id)
            & Epic::id.eq(epic_id)
            & Epic::deleted_at.is_null(),
    )
    .await?
    .ok_or_else(|| laravel::abort(404))
}

async fn ensure_lead_is_a_member(workspace_id: Uuid, lead_id: Uuid) -> laravel::Result<()> {
    ensure_active_member(workspace_id, lead_id, "lead_id").await?;
    ensure_user_kind(lead_id, UserKind::Human, "lead_id").await
}

fn ensure_dates_are_in_order(start_date: Option<Date>, target_date: Option<Date>) -> laravel::Result<()> {
    if start_date
        .zip(target_date)
        .is_some_and(|(start, target)| target < start)
    {
        return Err(InvalidInput::new()
            .with("target_date", "The target date cannot be before the start date.")
            .into());
    }

    Ok(())
}

pub async fn create_epic(
    workspace_id: Uuid,
    user_id: Uuid,
    project_id: Uuid,
    input: NewEpic,
) -> laravel::Result<EpicView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project = find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if let Some(lead_id) = input.lead_id {
            ensure_lead_is_a_member(workspace_id, lead_id).await?;
        }
        ensure_dates_are_in_order(input.start_date, input.target_date)?;

        let epic = create!(Epic {
            workspace_id: workspace_id,
            project_id: project.id,
            title: input.title.as_str(),
            description: input.description.as_deref().unwrap_or_default(),
            lead_id: input.lead_id,
            start_date: input.start_date,
            target_date: input.target_date,
            hue: input.hue,
        })
        .await?;
        write_links(workspace_id, LinkSource::Epic(epic.id), &epic.description).await?;
        let mut changes = vec![Change {
            model: "epics",
            id: epic.id,
            action: Action::Insert,
        }];
        changes.push(
            record_subject_activity(workspace_id, Subject::Epic(epic.id), user_id, "epic.created", json!({})).await?,
        );
        record_change(tx, workspace_id, &changes).await?;

        epic_view(workspace_id, epic.id)
            .await?
            .ok_or_else(|| laravel::abort(404))
    })
    .await
}

pub async fn update_epic(
    workspace_id: Uuid,
    user_id: Uuid,
    project_id: Uuid,
    epic_id: Uuid,
    change: EpicChange,
) -> laravel::Result<EpicView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut epic = find_epic_in_project(workspace_id, project_id, epic_id).await?;
        let title = change.title.present().unwrap_or(&epic.title).clone();
        let description = match change.description.present() {
            Some(description) => description.clone().unwrap_or_default(),
            None => epic.description.clone(),
        };
        let is_description_changed = description != epic.description;
        let lead_id = change.lead_id.present().copied().unwrap_or(epic.lead_id);
        let start_date = change.start_date.present().copied().unwrap_or(epic.start_date);
        let target_date = change.target_date.present().copied().unwrap_or(epic.target_date);
        let hue = change.hue.present().copied().unwrap_or(epic.hue);
        if lead_id != epic.lead_id
            && let Some(lead_id) = lead_id
        {
            ensure_lead_is_a_member(workspace_id, lead_id).await?;
        }
        if start_date != epic.start_date || target_date != epic.target_date {
            ensure_dates_are_in_order(start_date, target_date)?;
        }

        let mut edits = field_changes([
            ("title", json!(epic.title), json!(title)),
            ("lead_id", json!(epic.lead_id), json!(lead_id)),
            ("start_date", json!(epic.start_date), json!(start_date)),
            ("target_date", json!(epic.target_date), json!(target_date)),
            ("hue", json!(epic.hue), json!(hue)),
        ]);
        update!(epic {
            title,
            description,
            lead_id,
            start_date,
            target_date,
            hue
        })
        .await?;
        if is_description_changed {
            edits.push(json!({ "field": "description" }));
            write_links(workspace_id, LinkSource::Epic(epic.id), &epic.description).await?;
        }
        let mut changes = vec![Change {
            model: "epics",
            id: epic.id,
            action: Action::Update,
        }];
        for data in edits {
            changes.push(
                record_subject_activity(workspace_id, Subject::Epic(epic.id), user_id, "epic.changed", data).await?,
            );
        }
        record_change(tx, workspace_id, &changes).await?;

        epic_view(workspace_id, epic.id)
            .await?
            .ok_or_else(|| laravel::abort(404))
    })
    .await
}

pub async fn set_epic_deleted_at(
    workspace_id: Uuid,
    actor_id: Uuid,
    project_id: Uuid,
    epic_id: Uuid,
    deleted_at: Option<Timestamp>,
) -> laravel::Result<EpicView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut epic = Epic::first_where(
            Epic::workspace_id.eq(workspace_id) & Epic::project_id.eq(project_id) & Epic::id.eq(epic_id),
        )
        .await?
        .ok_or_else(|| laravel::abort(404))?;
        let is_change = epic.deleted_at.is_some() != deleted_at.is_some();
        if is_change {
            update!(epic { deleted_at }).await?;
            let kind = if deleted_at.is_some() {
                "epic.deleted"
            } else {
                "epic.restored"
            };
            let issue_ids: Vec<Uuid> = Issue::query()
                .filter(Issue::epic_id.eq(epic.id))
                .pluck(Issue::id)
                .await?;
            // Clients drop a row on a delete and the live loader skips trashed epics, so a trash is a delete and a restore an insert.
            let mut changes = vec![Change {
                model: "epics",
                id: epic.id,
                action: trash_action(deleted_at.is_some()),
            }];
            changes
                .push(record_subject_activity(workspace_id, Subject::Epic(epic.id), actor_id, kind, json!({})).await?);
            changes.extend(issue_ids.into_iter().map(|id| Change {
                model: "issues",
                id,
                action: Action::Update,
            }));
            record_change(tx, workspace_id, &changes).await?;
        }

        let rows = epic_rows(workspace_id, None, Some(&[epic.id]), EpicTrash::Include).await?;

        rows.into_iter()
            .next()
            .map(EpicView::from)
            .ok_or_else(|| laravel::abort(404))
    })
    .await
}

pub async fn ensure_epic_in_project(project_id: Uuid, epic_id: Uuid) -> laravel::Result<()> {
    let epic =
        Epic::first_where(Epic::project_id.eq(project_id) & Epic::id.eq(epic_id) & Epic::deleted_at.is_null()).await?;
    if epic.is_none() {
        return Err(InvalidInput::new()
            .with("epic_id", "This epic does not belong to the project.")
            .into());
    }

    Ok(())
}

pub async fn epic_write_changes(
    project_id: Uuid,
    before: Option<Uuid>,
    after: Option<Uuid>,
    is_status_changed: bool,
) -> laravel::Result<Vec<Change>> {
    if after != before
        && let Some(after) = after
    {
        ensure_epic_in_project(project_id, after).await?;
    }
    if after == before && !is_status_changed {
        return Ok(Vec::new());
    }

    Ok(epic_changes(before, after))
}

pub fn epic_changes(before: Option<Uuid>, after: Option<Uuid>) -> Vec<Change> {
    let mut epic_ids: Vec<Uuid> = before.into_iter().chain(after).collect();
    epic_ids.dedup();

    epic_ids
        .into_iter()
        .map(|id| Change {
            model: "epics",
            id,
            action: Action::Update,
        })
        .collect()
}
