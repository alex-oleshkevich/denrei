use std::collections::HashSet;

use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{Sometimes, invalid};
use serde::{Deserialize, Serialize};

use crate::actions::criteria::CRITERIA_PER_ISSUE;
use crate::actions::epics::find_epic_in_project;
use crate::actions::members::lock_workspace;
use crate::actions::plans::{PlanView, find_plan, plan_rows, plan_view, save};
use crate::actions::projects::ProjectScope;
use crate::models::{Epic, Plan, PlanItem, PlanItemBody, PlanItemKind};
use crate::rules::{NoHiddenCharacters, is_hidden};
use crate::sync::Action;

const MAX_ITEMS_PER_PLAN: usize = 500;
const MAX_BLOCKERS: usize = 50;
const MAX_CRITERION_CHARS: usize = 500;
// Under the column's 256 KB, which Postgres measures with a little more spacing.
const MAX_BODY_BYTES: usize = 250_000;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum NewItemKind {
    Epic,
    /// A draft issue; the API names it as the person sees it.
    Issue,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewPlanItem {
    #[validate(required)]
    pub kind: NewItemKind,
    #[validate(required)]
    pub plan_item_id: Uuid,
    #[validate(required, max_length(255), NoHiddenCharacters)]
    pub title: String,
    pub epic_item_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct PlanItemChange {
    #[validate(required, max_length(255), NoHiddenCharacters)]
    pub title: Sometimes<String>,
    #[validate(max_length(100000))]
    pub description: Sometimes<Option<String>>,
    pub criteria: Sometimes<Vec<String>>,
    pub is_later: Sometimes<bool>,
    pub blocked_by: Sometimes<Vec<Uuid>>,
    pub epic_item_id: Sometimes<Uuid>,
    /// For a draft epic: the existing epic Create adds its issues to.
    pub epic_id: Sometimes<Option<Uuid>>,
    #[validate(min_value(0))]
    pub position: Sometimes<i32>,
}

fn live_row(rows: &[PlanItem], item_id: Uuid, kind: PlanItemKind) -> Option<&PlanItem> {
    rows.iter()
        .find(|row| row.id == item_id && row.kind == kind && row.deleted_at.is_none())
}

fn live_outline_row(rows: &[PlanItem], item_id: Uuid) -> laravel::Result<&PlanItem> {
    rows.iter()
        .find(|row| row.id == item_id && row.kind != PlanItemKind::Arrow && row.deleted_at.is_none())
        .ok_or_else(|| laravel::abort(404))
}

fn ensure_live_epic(rows: &[PlanItem], epic_item_id: Uuid) -> laravel::Result<()> {
    if live_row(rows, epic_item_id, PlanItemKind::Epic).is_none() {
        invalid!(epic_item_id => "Choose an epic of this plan.");
    }

    Ok(())
}

/// The place of an item at `position` among the others of its list, or at the end.
fn order_at(rows: &[PlanItem], item: &PlanItem, position: Option<i32>) -> f64 {
    let peers: Vec<f64> = rows
        .iter()
        .filter(|row| {
            row.id != item.id
                && row.deleted_at.is_none()
                && row.kind == item.kind
                && row.epic_item_id == item.epic_item_id
                && row.body.is_later == item.body.is_later
        })
        .filter_map(|row| row.sort_order)
        .collect();
    let index = position.map_or(peers.len(), |position| {
        usize::try_from(position).unwrap_or_default().min(peers.len())
    });

    match (index.checked_sub(1).map(|before| peers[before]), peers.get(index)) {
        (Some(before), Some(after)) => f64::midpoint(before, *after),
        (Some(before), None) => before + 1.0,
        (None, Some(after)) => after - 1.0,
        (None, None) => 0.0,
    }
}

fn ensure_body_fits(body: &PlanItemBody) -> laravel::Result<()> {
    if serde_json::to_vec(body)?.len() > MAX_BODY_BYTES {
        invalid!(description => "The text of this item is too long.");
    }

    Ok(())
}

fn checked_criteria(criteria: &[String]) -> laravel::Result<Vec<String>> {
    let is_valid = |text: &String| {
        !text.trim().is_empty() && text.chars().count() <= MAX_CRITERION_CHARS && !text.chars().any(is_hidden)
    };
    if criteria.len() > CRITERIA_PER_ISSUE || !criteria.iter().all(is_valid) {
        invalid!(criteria => "Send at most 50 criteria of 1 to 500 characters each.");
    }

    Ok(criteria.to_vec())
}

/// Blockers are arrows from the blocker to the blocked draft.
async fn set_blockers(plan: &Plan, rows: &[PlanItem], item_id: Uuid, blockers: &[Uuid]) -> laravel::Result<()> {
    let mut wanted = blockers.to_vec();
    wanted.sort_unstable();
    wanted.dedup();
    let is_draft = |id: &Uuid| live_row(rows, *id, PlanItemKind::Draft).is_some();
    if wanted.len() > MAX_BLOCKERS || !wanted.iter().all(is_draft) {
        invalid!(blocked_by => "Choose at most 50 draft issues of this plan.");
    }

    // An arrow of the board can also lead to a note, and that blocks nothing.
    let drafts: HashSet<Uuid> = rows
        .iter()
        .filter(|row| row.kind == PlanItemKind::Draft)
        .map(|row| row.id)
        .collect();
    let is_end = |id: Option<Uuid>| id.is_some_and(|id| drafts.contains(&id));
    let arrows = || {
        rows.iter()
            .filter(|row| row.kind == PlanItemKind::Arrow && is_end(row.from_id) && is_end(row.to_id))
    };
    let current: Vec<(Uuid, Uuid)> = arrows()
        .filter(|arrow| arrow.to_id == Some(item_id) && arrow.deleted_at.is_none())
        .filter_map(|arrow| Some((arrow.id, arrow.from_id?)))
        .collect();
    let added: Vec<Uuid> = wanted
        .iter()
        .copied()
        .filter(|id| current.iter().all(|(_, from_id)| from_id != id))
        .collect();

    // The issue itself and everything that waits for it, so none of these can be its blocker.
    let mut waiting = vec![item_id];
    let mut seen = HashSet::from([item_id]);
    let mut next = 0;
    while let Some(&id) = waiting.get(next) {
        next += 1;
        for to_id in arrows()
            .filter(|arrow| arrow.from_id == Some(id))
            .filter_map(|arrow| arrow.to_id)
        {
            if seen.insert(to_id) {
                waiting.push(to_id);
            }
        }
    }
    if let Some(blocker) = added.iter().find(|id| seen.contains(id)) {
        let title = |id: Uuid| rows.iter().find(|row| row.id == id).map_or("", |row| &row.body.title);
        invalid!(blocked_by => format!("“{}” already waits for “{}”", title(*blocker), title(item_id)));
    }

    // A blocker in the trash stays, so restoring it brings the link back.
    let removed: Vec<Uuid> = current
        .iter()
        .filter(|(_, from_id)| is_draft(from_id) && !wanted.contains(from_id))
        .map(|(arrow_id, _)| *arrow_id)
        .collect();
    PlanItem::query().filter(PlanItem::id.is_in(removed)).delete().await?;
    for from_id in added {
        create!(PlanItem {
            workspace_id: plan.workspace_id,
            plan_id: plan.id,
            kind: PlanItemKind::Arrow,
            body: db::Json(PlanItemBody::default()),
            from_id: Some(from_id),
            to_id: Some(item_id),
        })
        .await?;
    }

    Ok(())
}

/// A person picks the epic of a row; what Create made is only taken back by Undo.
async fn pick_epic(
    plan: &mut Plan,
    rows: &[PlanItem],
    item: &PlanItem,
    epic_id: Option<Uuid>,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    if item.body.made_at.is_some() {
        invalid!(epic_id => "Undo Create before you pick another epic.");
    }
    let Some(epic_id) = epic_id else {
        return Ok(());
    };
    let holder = rows
        .iter()
        .find(|row| row.id != item.id && row.epic_id == Some(epic_id));
    if holder.is_some_and(|row| row.deleted_at.is_none()) {
        invalid!(epic_id => "This plan already uses that epic.");
    }
    let epic = Epic::first_where(Epic::workspace_id.eq(plan.workspace_id) & Epic::id.eq(epic_id))
        .await?
        .filter(|epic| scope.allows(epic.project_id))
        .ok_or_else(|| laravel::abort(404))?;
    let epic = find_epic_in_project(plan.workspace_id, epic.project_id, epic.id).await?;
    if plan.project_id.is_some_and(|project_id| project_id != epic.project_id) {
        invalid!(epic_id => "Choose an epic of the plan's project.");
    }
    let project_id = Some(epic.project_id);
    update!(plan { project_id }).await?;
    // A removed row still holds the epic under the unique index, so it lets go.
    if let Some(holder) = holder {
        let mut holder = holder.clone();
        update!(holder { epic_id: None::<Uuid> }).await?;
    }

    Ok(())
}

pub async fn add_item(
    workspace_id: Uuid,
    plan_id: Uuid,
    input: NewPlanItem,
    scope: &ProjectScope,
) -> laravel::Result<PlanView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        insert_item(&plan, &input).await?;
        save(tx, &mut plan, Action::Update).await?;

        plan_view(plan).await
    })
    .await
}

/// The write of `add_item`, for a caller that holds the workspace lock and calls `save` itself.
pub(super) async fn insert_item(plan: &Plan, input: &NewPlanItem) -> laravel::Result<()> {
    let rows = plan_rows(plan).await?;
    if rows.iter().filter(|row| row.kind != PlanItemKind::Arrow).count() >= MAX_ITEMS_PER_PLAN {
        invalid!(title => "This plan has too many epics and issues.");
    }
    if PlanItem::query()
        .filter(PlanItem::id.eq(input.plan_item_id))
        .exists()
        .await?
    {
        invalid!(plan_item_id => "This id is already used.");
    }
    let (kind, epic_item_id) = match (input.kind, input.epic_item_id) {
        (NewItemKind::Epic, _) => (PlanItemKind::Epic, None),
        (NewItemKind::Issue, Some(epic_item_id)) => {
            ensure_live_epic(&rows, epic_item_id)?;
            (PlanItemKind::Draft, Some(epic_item_id))
        }
        (NewItemKind::Issue, None) => invalid!(epic_item_id => "Choose an epic of this plan."),
    };
    let body = PlanItemBody {
        title: input.title.clone(),
        ..PlanItemBody::default()
    };
    let mut item = create!(PlanItem {
        id: input.plan_item_id,
        workspace_id: plan.workspace_id,
        plan_id: plan.id,
        kind,
        body: db::Json(body),
        epic_item_id,
    })
    .await?;
    let sort_order = Some(order_at(&rows, &item, None));
    update!(item { sort_order }).await?;

    Ok(())
}

pub async fn change_item(
    workspace_id: Uuid,
    plan_id: Uuid,
    item_id: Uuid,
    change: PlanItemChange,
    scope: &ProjectScope,
) -> laravel::Result<PlanView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        update_item(&mut plan, item_id, &change, scope).await?;
        save(tx, &mut plan, Action::Update).await?;

        plan_view(plan).await
    })
    .await
}

/// The write of `change_item`, for a caller that holds the workspace lock and calls `save` itself.
pub(super) async fn update_item(
    plan: &mut Plan,
    item_id: Uuid,
    change: &PlanItemChange,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    let rows = plan_rows(plan).await?;
    let mut item = live_outline_row(&rows, item_id)?.clone();
    let is_draft = item.kind == PlanItemKind::Draft;
    let list = (item.epic_item_id, item.body.is_later);

    let mut body = item.body.0.clone();
    if let Some(title) = change.title.present() {
        body.title = title.clone();
    }
    if let Some(description) = change.description.present() {
        body.description = description.clone().unwrap_or_default();
    }
    if is_draft {
        if let Some(criteria) = change.criteria.present() {
            body.criteria = checked_criteria(criteria)?;
        }
        if let Some(is_later) = change.is_later.present() {
            body.is_later = *is_later;
        }
        if let Some(epic_item_id) = change.epic_item_id.present() {
            ensure_live_epic(&rows, *epic_item_id)?;
            item.epic_item_id = Some(*epic_item_id);
        }
        if let Some(blockers) = change.blocked_by.present() {
            set_blockers(plan, &rows, item.id, blockers).await?;
        }
    }
    ensure_body_fits(&body)?;
    let epic_id = match change.epic_id.present() {
        Some(epic_id) if !is_draft && *epic_id != item.epic_id => {
            pick_epic(plan, &rows, &item, *epic_id, scope).await?;
            *epic_id
        }
        _ => item.epic_id,
    };
    item.body = db::Json(body);

    let position = change.position.present().copied();
    let is_moved = position.is_some() || (item.epic_item_id, item.body.is_later) != list;
    let sort_order = if is_moved {
        Some(order_at(&rows, &item, position))
    } else {
        item.sort_order
    };
    let (body, epic_item_id) = (item.body.clone(), item.epic_item_id);
    let mut row = live_outline_row(&rows, item_id)?.clone();
    update!(row {
        body,
        epic_item_id,
        epic_id,
        sort_order,
    })
    .await?;

    Ok(())
}

/// An epic takes its drafts along, stamped with the same time so restore brings back exactly those.
pub async fn remove_item(
    workspace_id: Uuid,
    plan_id: Uuid,
    item_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<PlanView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        trash_item(&plan, item_id).await?;
        save(tx, &mut plan, Action::Update).await?;

        plan_view(plan).await
    })
    .await
}

/// The write of `remove_item`, for a caller that holds the workspace lock and calls `save` itself.
pub(super) async fn trash_item(plan: &Plan, item_id: Uuid) -> laravel::Result<()> {
    let rows = plan_rows(plan).await?;
    let item = live_outline_row(&rows, item_id)?;
    let ids: Vec<Uuid> = rows
        .iter()
        .filter(|row| row.deleted_at.is_none() && (row.id == item.id || row.epic_item_id == Some(item.id)))
        .map(|row| row.id)
        .collect();
    let deleted_at: Option<Timestamp> = Some(laravel::now().into());
    PlanItem::query()
        .filter(PlanItem::id.is_in(ids))
        .update()
        .deleted_at(deleted_at)
        .await?;

    Ok(())
}

pub async fn restore_item(
    workspace_id: Uuid,
    plan_id: Uuid,
    item_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<PlanView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let rows = plan_rows(&plan).await?;
        let item = rows
            .iter()
            .find(|row| row.id == item_id && row.kind != PlanItemKind::Arrow)
            .ok_or_else(|| laravel::abort(404))?;
        let Some(deleted_at) = item.deleted_at else {
            return plan_view(plan).await;
        };
        if let Some(epic_item_id) = item.epic_item_id {
            ensure_live_epic(&rows, epic_item_id)?;
        }
        let ids: Vec<Uuid> = rows
            .iter()
            .filter(|row| {
                row.id == item.id || (row.epic_item_id == Some(item.id) && row.deleted_at == Some(deleted_at))
            })
            .map(|row| row.id)
            .collect();
        PlanItem::query()
            .filter(PlanItem::id.is_in(ids))
            .update()
            .deleted_at(None::<Timestamp>)
            .await?;
        save(tx, &mut plan, Action::Update).await?;

        plan_view(plan).await
    })
    .await
}
