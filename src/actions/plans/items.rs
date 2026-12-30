use std::collections::{HashMap, HashSet};

use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{Sometimes, Validate, invalid};
use serde::{Deserialize, Serialize};

use crate::actions::criteria::CRITERIA_PER_ISSUE;
use crate::actions::epics::find_epic_in_project;
use crate::actions::members::lock_workspace;
use crate::actions::plans::{PlanView, blockers_of, find_plan, linked_issues, move_plan, plan_rows, plan_view, save};
use crate::actions::projects::ProjectScope;
use crate::models::{Epic, Issue, Plan, PlanItem, PlanItemBody, PlanItemKind};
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

#[derive(Clone, Debug, Deserialize, Validate)]
#[serde(deny_unknown_fields)]
pub struct CriterionEdit {
    /// The text the person saw; without one the criterion is new.
    pub was: Option<String>,
    /// The new text; without one the criterion goes.
    pub text: Option<String>,
}

/// What one person adds and removes, so blockers that someone else set meanwhile stay.
#[derive(Clone, Debug, Deserialize, Validate)]
#[serde(deny_unknown_fields)]
pub struct BlockersEdit {
    pub add: Vec<Uuid>,
    pub remove: Vec<Uuid>,
}

#[derive(Clone, Debug, Deserialize, Validate)]
#[serde(deny_unknown_fields)]
pub struct KnownItem {
    pub title: String,
    pub description: Option<String>,
    pub criteria: Vec<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct PlanItemRemoval {
    /// What Undo or Redo knew of the item. One that says or holds something else by now stays.
    pub known: Option<KnownItem>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct PlanItemChange {
    #[validate(required, max_length(255), NoHiddenCharacters)]
    pub title: Sometimes<String>,
    #[validate(max_length(100000))]
    pub description: Sometimes<Option<String>>,
    pub criteria: Sometimes<Vec<String>>,
    pub criterion: Option<CriterionEdit>,
    pub is_later: Sometimes<bool>,
    /// Replaces the whole list.
    pub blocked_by: Sometimes<Vec<Uuid>>,
    pub blockers: Option<BlockersEdit>,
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
    let mut peers: Vec<f64> = rows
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
    peers.sort_by(f64::total_cmp);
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

/// An edit names the text the person saw, so a list that changed since never sends it to another criterion.
fn edited_criteria(criteria: &[String], edit: &CriterionEdit) -> laravel::Result<Vec<String>> {
    let mut criteria = criteria.to_vec();
    let Some(was) = &edit.was else {
        criteria.extend(edit.text.clone());
        return Ok(criteria);
    };
    let Some(at) = criteria.iter().position(|text| text.trim() == was.trim()) else {
        invalid!(criteria => "Someone changed or removed this criterion. Nothing was overwritten.");
    };
    match &edit.text {
        Some(text) => criteria[at] = text.clone(),
        None => {
            criteria.remove(at);
        }
    }

    Ok(criteria)
}

async fn issue_key(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<String> {
    let issue = linked_issues(workspace_id, vec![issue_id]).await?.remove(&issue_id);

    Ok(issue.map_or_else(String::new, |issue| issue.key))
}

/// A row with a real issue or epic shows that thing, so a change here would reach nothing.
async fn ensure_not_created(workspace_id: Uuid, row: &PlanItem) -> laravel::Result<()> {
    if let Some(issue_id) = row.issue_id {
        let key = issue_key(workspace_id, issue_id).await?;
        invalid!(title => format!("{key} was created from this issue. Edit {key} instead."));
    }
    if let Some(epic_id) = row.epic_id {
        let title = Epic::query()
            .filter(Epic::workspace_id.eq(workspace_id) & Epic::id.eq(epic_id))
            .value(Epic::title)
            .await?
            .unwrap_or_default();
        invalid!(title => format!("This is the epic “{title}” now. Edit the epic instead."));
    }

    Ok(())
}

/// The blockers of each issue as the plan shows them.
pub(super) async fn shown_blockers(rows: &[PlanItem]) -> laravel::Result<HashMap<Uuid, Vec<Uuid>>> {
    let live: Vec<&PlanItem> = rows.iter().filter(|row| row.deleted_at.is_none()).collect();
    let issue_ids: Vec<Uuid> = live.iter().filter_map(|row| row.issue_id).collect();
    let live_issue_ids: HashSet<Uuid> = if issue_ids.is_empty() {
        HashSet::new()
    } else {
        Issue::query()
            .filter(Issue::id.is_in(issue_ids) & Issue::deleted_at.is_null())
            .pluck(Issue::id)
            .await?
            .into_iter()
            .collect()
    };

    blockers_of(&live, &live_issue_ids).await
}

async fn edited_blockers(rows: &[PlanItem], item_id: Uuid, edit: &BlockersEdit) -> laravel::Result<Vec<Uuid>> {
    let mut blockers = shown_blockers(rows).await?.remove(&item_id).unwrap_or_default();
    blockers.retain(|id| !edit.remove.contains(id));
    blockers.extend(&edit.add);

    Ok(blockers)
}

/// The issue itself and everything that waits for it, so none of these can be its blocker.
/// `links` are pairs of a blocker and the issue it blocks.
pub(super) fn waiting_for(links: &[(Uuid, Uuid)], item_id: Uuid) -> HashSet<Uuid> {
    let mut waiting = vec![item_id];
    let mut seen = HashSet::from([item_id]);
    let mut next = 0;
    while let Some(&id) = waiting.get(next) {
        next += 1;
        for &(_, to_id) in links.iter().filter(|(from_id, _)| *from_id == id) {
            if seen.insert(to_id) {
                waiting.push(to_id);
            }
        }
    }

    seen
}

/// `links` are pairs of a blocker and the issue it blocks.
fn ensure_no_cycle(rows: &[PlanItem], links: &[(Uuid, Uuid)], item_id: Uuid, added: &[Uuid]) -> laravel::Result<()> {
    let seen = waiting_for(links, item_id);
    if let Some(blocker) = added.iter().find(|id| seen.contains(id)) {
        let title = |id: Uuid| rows.iter().find(|row| row.id == id).map_or("", |row| &row.body.title);
        invalid!(blocked_by => format!("“{}” already waits for “{}”", title(*blocker), title(item_id)));
    }

    Ok(())
}

/// Blockers are arrows from the blocker to the blocked draft. Between two created issues their relation
/// counts, which changes on the issues.
async fn set_blockers(
    plan: &Plan,
    rows: &mut Vec<PlanItem>,
    item: &PlanItem,
    blockers: &[Uuid],
) -> laravel::Result<()> {
    let item_id = item.id;
    let mut wanted = blockers.to_vec();
    wanted.sort_unstable();
    wanted.dedup();
    let is_draft = |id: &Uuid| live_row(rows, *id, PlanItemKind::Draft).is_some();
    if wanted.len() > MAX_BLOCKERS || !wanted.iter().all(is_draft) {
        invalid!(blocked_by => "Choose at most 50 draft issues of this plan.");
    }

    let created: HashSet<Uuid> = rows
        .iter()
        .filter(|row| row.issue_id.is_some())
        .map(|row| row.id)
        .collect();
    let is_real = |from_id: Uuid, to_id: Uuid| created.contains(&from_id) && created.contains(&to_id);
    let shown = shown_blockers(rows).await?;
    let real_of = |ids: &[Uuid]| -> HashSet<Uuid> { ids.iter().copied().filter(|id| is_real(*id, item_id)).collect() };
    if real_of(&wanted) != real_of(shown.get(&item_id).map(Vec::as_slice).unwrap_or_default()) {
        ensure_not_created(plan.workspace_id, item).await?;
    }
    wanted.retain(|id| !is_real(*id, item_id));

    // An arrow of the board can also lead to a note, and that blocks nothing.
    let drafts: HashSet<Uuid> = rows
        .iter()
        .filter(|row| row.kind == PlanItemKind::Draft)
        .map(|row| row.id)
        .collect();
    let arrows: Vec<(&PlanItem, Uuid, Uuid)> = rows
        .iter()
        .filter(|row| row.kind == PlanItemKind::Arrow)
        .filter_map(|row| Some((row, row.from_id?, row.to_id?)))
        .filter(|(_, from_id, to_id)| drafts.contains(from_id) && drafts.contains(to_id) && !is_real(*from_id, *to_id))
        .collect();
    let current: Vec<(Uuid, Uuid)> = arrows
        .iter()
        .filter(|(arrow, _, to_id)| *to_id == item_id && arrow.deleted_at.is_none())
        .map(|(arrow, from_id, _)| (arrow.id, *from_id))
        .collect();
    let added: Vec<Uuid> = wanted
        .iter()
        .copied()
        .filter(|id| current.iter().all(|(_, from_id)| from_id != id))
        .collect();
    let links: Vec<(Uuid, Uuid)> = arrows
        .iter()
        .map(|(_, from_id, to_id)| (*from_id, *to_id))
        .chain(
            shown
                .iter()
                .flat_map(|(to_id, blockers)| blockers.iter().map(move |from_id| (*from_id, *to_id))),
        )
        .collect();
    ensure_no_cycle(rows, &links, item_id, &added)?;

    // A blocker in the trash stays, so restoring it brings the link back.
    let removed: Vec<Uuid> = current
        .iter()
        .filter(|(_, from_id)| is_draft(from_id) && !wanted.contains(from_id))
        .map(|(arrow_id, _)| *arrow_id)
        .collect();
    if added.is_empty() && removed.is_empty() {
        return Ok(());
    }

    PlanItem::query()
        .filter(PlanItem::id.is_in(removed.clone()))
        .delete()
        .await?;
    rows.retain(|row| !removed.contains(&row.id));
    for from_id in added {
        let arrow = create!(PlanItem {
            workspace_id: plan.workspace_id,
            plan_id: plan.id,
            kind: PlanItemKind::Arrow,
            body: db::Json(PlanItemBody::default()),
            from_id: Some(from_id),
            to_id: Some(item_id),
        })
        .await?;
        rows.push(arrow);
    }

    Ok(())
}

/// Gives issues more blockers, for a caller that holds the workspace lock and calls `save` itself.
/// `links` are pairs of a blocker and the issue it blocks. Answers with all blockers of each of these issues.
pub(super) async fn add_blockers(plan: &Plan, links: &[(Uuid, Uuid)]) -> laravel::Result<HashMap<Uuid, Vec<Uuid>>> {
    let mut blocked: HashMap<Uuid, Vec<Uuid>> = HashMap::new();
    if links.is_empty() {
        return Ok(blocked);
    }
    let mut rows = plan_rows(plan).await?;
    let mut shown = shown_blockers(&rows).await?;
    for &(from_id, to_id) in links {
        blocked
            .entry(to_id)
            .or_insert_with(|| shown.remove(&to_id).unwrap_or_default())
            .push(from_id);
    }
    for (&item_id, blockers) in &blocked {
        let item = live_outline_row(&rows, item_id)?.clone();
        set_blockers(plan, &mut rows, &item, blockers).await?;
    }

    Ok(blocked)
}

/// A person picks the epic of a row; what Create made is only taken back by Undo.
/// Answers with the project of the picked epic, which the plan has to move to.
async fn pick_epic(
    plan: &Plan,
    rows: &mut [PlanItem],
    item: &PlanItem,
    epic_id: Option<Uuid>,
    scope: &ProjectScope,
) -> laravel::Result<Option<Uuid>> {
    if item.body.made_at.is_some() {
        invalid!(epic_id => "Undo Create before you pick another epic.");
    }
    let Some(epic_id) = epic_id else {
        return Ok(None);
    };
    let holder = rows
        .iter_mut()
        .find(|row| row.id != item.id && row.epic_id == Some(epic_id));
    if holder.as_ref().is_some_and(|row| row.deleted_at.is_none()) {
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
    // A removed row still holds the epic under the unique index, so it lets go.
    if let Some(holder) = holder {
        update!(holder { epic_id: None::<Uuid> }).await?;
    }

    Ok(Some(epic.project_id))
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
        let mut rows = plan_rows(&plan).await?;
        insert_item(&plan, &input, &mut rows).await?;
        save(tx, &mut plan, Action::Update).await?;

        plan_view(plan).await
    })
    .await
}

/// The write of `add_item`, for a caller that holds the workspace lock and calls `save` itself.
/// `rows` are the outline rows of the plan, and stay what the database has.
pub(super) async fn insert_item(plan: &Plan, input: &NewPlanItem, rows: &mut Vec<PlanItem>) -> laravel::Result<()> {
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
            ensure_live_epic(rows, epic_item_id)?;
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
    let sort_order = Some(order_at(rows, &item, None));
    update!(item { sort_order }).await?;
    rows.push(item);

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
        let mut rows = plan_rows(&plan).await?;
        if let Some(project_id) = change_row(&plan, &mut rows, item_id, &change, scope).await? {
            move_plan(tx, &mut plan, project_id).await?;
        }
        save(tx, &mut plan, Action::Update).await?;

        plan_view(plan).await
    })
    .await
}

/// The write of `change_item`, for a caller that holds the workspace lock and calls `save` itself.
/// `rows` are the outline rows of the plan, and stay what the database has. A picked epic answers with its
/// project, which the caller moves the plan to.
pub(super) async fn change_row(
    plan: &Plan,
    rows: &mut Vec<PlanItem>,
    item_id: Uuid,
    change: &PlanItemChange,
    scope: &ProjectScope,
) -> laravel::Result<Option<Uuid>> {
    let mut item = live_outline_row(rows, item_id)?.clone();
    let is_draft = item.kind == PlanItemKind::Draft;
    let list = (item.epic_item_id, item.body.is_later);
    let was_epic_item_id = item.epic_item_id;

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
        if let Some(edit) = &change.criterion {
            body.criteria = checked_criteria(&edited_criteria(&body.criteria, edit)?)?;
        }
        if let Some(is_later) = change.is_later.present() {
            body.is_later = *is_later;
        }
        if let Some(epic_item_id) = change.epic_item_id.present() {
            ensure_live_epic(rows, *epic_item_id)?;
            item.epic_item_id = Some(*epic_item_id);
        }
    }
    ensure_body_fits(&body)?;

    let position = change.position.present().copied();
    let is_body_changed = serde_json::to_value(&body)? != serde_json::to_value(&item.body.0)?;
    // An epic may still move among the others: its place belongs to the plan.
    let is_rewritten = if is_draft {
        is_body_changed || item.epic_item_id != was_epic_item_id || position.is_some()
    } else {
        body.title != item.body.title || body.description != item.body.description
    };
    if is_rewritten {
        ensure_not_created(plan.workspace_id, &item).await?;
    }
    let blockers = match &change.blockers {
        Some(edit) => Some(edited_blockers(rows, item_id, edit).await?),
        None => change.blocked_by.present().cloned(),
    };
    if is_draft && let Some(blockers) = blockers {
        set_blockers(plan, rows, &item, &blockers).await?;
    }

    let mut project_id = None;
    let epic_id = match change.epic_id.present() {
        Some(epic_id) if !is_draft && *epic_id != item.epic_id => {
            project_id = pick_epic(plan, rows, &item, *epic_id, scope).await?;
            *epic_id
        }
        _ => item.epic_id,
    };
    let is_moved = position.is_some() || (item.epic_item_id, body.is_later) != list;
    item.body = db::Json(body);
    let sort_order = if is_moved {
        Some(order_at(rows, &item, position))
    } else {
        item.sort_order
    };

    // Most entries of an agent change nothing here, such as the ones that the same call has just added.
    let is_unchanged = !is_body_changed
        && item.epic_item_id == was_epic_item_id
        && epic_id == item.epic_id
        && sort_order == item.sort_order;
    if !is_unchanged && let Some(row) = rows.iter_mut().find(|row| row.id == item_id) {
        let (body, epic_item_id) = (item.body.clone(), item.epic_item_id);
        update!(row {
            body,
            epic_item_id,
            epic_id,
            sort_order,
        })
        .await?;
    }

    Ok(project_id)
}

fn is_as_known(rows: &[PlanItem], item: &PlanItem, known: &KnownItem) -> bool {
    let body = &item.body;
    // The text of a request arrives trimmed.
    let is_same = |a: &str, b: &str| a.trim() == b.trim();
    let has_drafts = rows
        .iter()
        .any(|row| row.epic_item_id == Some(item.id) && row.deleted_at.is_none());

    !has_drafts
        && item.issue_id.is_none()
        && item.epic_id.is_none()
        && is_same(&body.title, &known.title)
        && is_same(&body.description, known.description.as_deref().unwrap_or_default())
        && body.criteria.len() == known.criteria.len()
        && body.criteria.iter().zip(&known.criteria).all(|(a, b)| is_same(a, b))
}

/// An epic takes its drafts along, stamped with the same time so restore brings back exactly those.
/// The plan that it answers with still has an item that stays because of `known`.
pub async fn remove_item(
    workspace_id: Uuid,
    plan_id: Uuid,
    item_id: Uuid,
    known: Option<KnownItem>,
    scope: &ProjectScope,
) -> laravel::Result<PlanView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let mut rows = plan_rows(&plan).await?;
        if let Some(known) = &known
            && !live_outline_row(&rows, item_id).is_ok_and(|item| is_as_known(&rows, item, known))
        {
            return plan_view(plan).await;
        }
        trash_item(&plan, &mut rows, item_id).await?;
        save(tx, &mut plan, Action::Update).await?;

        plan_view(plan).await
    })
    .await
}

/// The write of `remove_item`, for a caller that holds the workspace lock and calls `save` itself.
pub(super) async fn trash_item(plan: &Plan, rows: &mut [PlanItem], item_id: Uuid) -> laravel::Result<()> {
    let item = live_outline_row(rows, item_id)?;
    let ids: Vec<Uuid> = rows
        .iter()
        .filter(|row| row.deleted_at.is_none() && (row.id == item.id || row.epic_item_id == Some(item.id)))
        .map(|row| row.id)
        .collect();
    let issue_ids: Vec<Uuid> = rows
        .iter()
        .filter(|row| ids.contains(&row.id))
        .filter_map(|row| row.issue_id)
        .collect();
    let live_issue_id = Issue::query()
        .filter(Issue::id.is_in(issue_ids) & Issue::deleted_at.is_null())
        .value(Issue::id)
        .await?;
    if let Some(issue_id) = live_issue_id {
        let key = issue_key(plan.workspace_id, issue_id).await?;
        invalid!(title => format!("{key} was created from this plan. Delete {key} first."));
    }

    let deleted_at: Option<Timestamp> = Some(laravel::now().into());
    PlanItem::query()
        .filter(PlanItem::id.is_in(ids.clone()))
        .update()
        .deleted_at(deleted_at)
        .await?;
    for row in rows.iter_mut().filter(|row| ids.contains(&row.id)) {
        row.deleted_at = deleted_at;
    }

    Ok(())
}

/// Before an epic is purged: its drafts that are not created move to a new draft epic with its title, or
/// they would hang on a row that goes with the epic.
pub(crate) async fn keep_drafts_of_epics(workspace_id: Uuid, epic_ids: &[Uuid]) -> laravel::Result<Vec<Uuid>> {
    let sections = PlanItem::query()
        .filter(PlanItem::workspace_id.eq(workspace_id) & PlanItem::epic_id.is_in(epic_ids))
        .get()
        .await?;

    let mut plan_ids = Vec::new();
    for section in sections {
        let drafts: Vec<Uuid> = PlanItem::query()
            .filter(PlanItem::epic_item_id.eq(section.id) & PlanItem::issue_id.is_null())
            .pluck(PlanItem::id)
            .await?;
        let Some(epic_id) = section.epic_id.filter(|_| !drafts.is_empty()) else {
            continue;
        };
        let title = Epic::query()
            .filter(Epic::id.eq(epic_id))
            .value(Epic::title)
            .await?
            .unwrap_or_default();
        let new_section = create!(PlanItem {
            workspace_id,
            plan_id: section.plan_id,
            kind: PlanItemKind::Epic,
            body: db::Json(PlanItemBody {
                title,
                ..PlanItemBody::default()
            }),
            sort_order: section.sort_order,
            deleted_at: section.deleted_at,
        })
        .await?;
        PlanItem::query()
            .filter(PlanItem::id.is_in(drafts))
            .update()
            .epic_item_id(Some(new_section.id))
            .await?;
        plan_ids.push(section.plan_id);
    }

    Ok(plan_ids)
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
