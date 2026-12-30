use std::collections::{BTreeSet, HashMap, HashSet};

use laravel::str::Uuid;
use serde_json::{Map, Value, json};

use super::{BoardChange, BoardItemInput, BoardItemKind, is_shown, kinds_after, stored_item};
use crate::models::{PlanItem, PlanItemKind};

// A number that went to the browser and back can differ in its last digits.
const SAME_NUMBER: f64 = 0.001;

/// A board change after it met what others did since the browser last read the board.
pub(super) struct Settled {
    pub(super) upsert: Vec<BoardItemInput>,
    pub(super) gone: HashSet<Uuid>,
    /// What was left because someone changed it.
    pub(super) kept: HashSet<Uuid>,
}

fn is_same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => match (a.as_f64(), b.as_f64()) {
            (Some(a), Some(b)) => (a - b).abs() < SAME_NUMBER,
            _ => a == b,
        },
        (Value::Array(a), Value::Array(b)) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| is_same(a, b)),
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len() && a.iter().all(|(name, a)| b.get(name).is_some_and(|b| is_same(a, b)))
        }
        // The text of a request arrives trimmed.
        (Value::String(a), Value::String(b)) => a.trim() == b.trim(),
        _ => a == b,
    }
}

/// A field that the browser did not change stays as it is now. Undo also leaves one that someone changed since.
fn merged(item: &Value, was: &Value, now: &Value, is_undo: bool, is_kept: &mut bool) -> Value {
    let names: BTreeSet<&String> = [item, was, now]
        .into_iter()
        .filter_map(Value::as_object)
        .flat_map(Map::keys)
        .collect();
    let mut fields = Map::new();
    for name in names {
        let (item, was, now) = (&item[name], &was[name], &now[name]);
        let value = if name == "body" {
            merged(item, was, now, is_undo, is_kept)
        } else if is_same(item, was) {
            now.clone()
        } else if is_undo && !is_same(now, was) && !is_same(now, item) {
            *is_kept = true;
            now.clone()
        } else {
            item.clone()
        };
        fields.insert(name.clone(), value);
    }

    Value::Object(fields)
}

/// What an item says and ties together, without its place.
fn content(item: &BoardItemInput) -> Value {
    json!({
        "body": item.body,
        "file_id": item.file_id,
        "from_id": item.from_id,
        "to_id": item.to_id,
    })
}

/// What an item becomes, or nothing when it stays gone, and whether something of someone else was kept.
fn settled_item(
    item: BoardItemInput,
    was: Option<&BoardItemInput>,
    now: Option<BoardItemInput>,
    is_undo: bool,
) -> laravel::Result<(Option<BoardItemInput>, bool)> {
    let Some(now) = now else {
        // New words bring a deleted item back, a move does not. A draft without a place is not deleted.
        let stays_gone = was.is_some_and(|was| {
            is_undo || (item.kind != BoardItemKind::Issue && is_same(&content(&item), &content(was)))
        });

        return Ok(if stays_gone { (None, true) } else { (Some(item), false) });
    };
    let was = match was {
        Some(was) => was.clone(),
        // Undo finds it here already, without the page and the frame that went with it.
        None if is_undo => BoardItemInput {
            page_id: None,
            frame_id: None,
            ..item.clone()
        },
        None => return Ok((Some(item), false)),
    };

    let mut is_kept = false;
    let value = merged(
        &serde_json::to_value(&item)?,
        &serde_json::to_value(&was)?,
        &serde_json::to_value(&now)?,
        is_undo,
        &mut is_kept,
    );

    Ok((Some(serde_json::from_value(value)?), is_kept))
}

/// What a deletion takes along: the items of a page, and the arrows of a deleted item.
fn take_along(gone: &mut HashSet<Uuid>, others: &[&PlanItem], by_id: &HashMap<Uuid, &PlanItem>) {
    let kind_of = |id: &Uuid| by_id.get(id).map(|row| row.kind);
    let pages: HashSet<Uuid> = gone
        .iter()
        .copied()
        .filter(|id| kind_of(id) == Some(PlanItemKind::Page))
        .collect();
    gone.extend(
        others
            .iter()
            .filter(|row| row.kind != PlanItemKind::Draft && row.page_id.is_some_and(|id| pages.contains(&id)))
            .map(|row| row.id),
    );

    let deleted: HashSet<Uuid> = gone
        .iter()
        .copied()
        .filter(|id| !matches!(kind_of(id), Some(PlanItemKind::Draft | PlanItemKind::Screen)))
        .collect();
    gone.extend(
        others
            .iter()
            .filter(|row| [row.from_id, row.to_id].iter().flatten().any(|id| deleted.contains(id)))
            .map(|row| row.id),
    );
}

/// Undo leaves a page that something is still on, and an item that an arrow is still tied to.
fn keep_needed(settled: &mut Settled, others: &[&PlanItem], by_id: &HashMap<Uuid, &PlanItem>) {
    let holders: Vec<(Uuid, [Option<Uuid>; 3])> = others
        .iter()
        .map(|row| (row.id, [row.page_id, row.from_id, row.to_id]))
        .chain(
            settled
                .upsert
                .iter()
                .map(|item| (item.plan_item_id, [item.page_id, item.from_id, item.to_id])),
        )
        .collect();
    let is_draft = |id: &Uuid| by_id.get(id).is_some_and(|row| row.kind == PlanItemKind::Draft);
    loop {
        let needed: HashSet<Uuid> = holders
            .iter()
            .filter(|(id, _)| !settled.gone.contains(id))
            .flat_map(|(_, needs)| needs.iter().flatten().copied())
            .filter(|id| settled.gone.contains(id) && !is_draft(id))
            .collect();
        if needed.is_empty() {
            return;
        }
        settled.gone.retain(|id| !needed.contains(id));
        settled.kept.extend(needed);
    }
}

/// Items without a page are on the first one, so Undo leaves it while another page stays.
fn keep_first_page(settled: &mut Settled, rows: &[PlanItem]) {
    let pages = || rows.iter().filter(|row| row.kind == PlanItemKind::Page);
    let place = |row: &PlanItem| row.sort_order.unwrap_or_default();
    let first = pages().min_by(|a, b| place(a).total_cmp(&place(b)).then(a.id.cmp(&b.id)));
    let has_other = pages().any(|row| !settled.gone.contains(&row.id));
    if let Some(first) = first.filter(|_| has_other)
        && settled.gone.remove(&first.id)
    {
        settled.kept.insert(first.id);
    }
}

/// A frame or a page that is gone lets go of its items, and an arrow goes with its end.
fn mend(rows: &[PlanItem], was: &HashMap<Uuid, &BoardItemInput>, is_undo: bool, settled: &mut Settled) {
    let after = kinds_after(rows, &settled.upsert, &settled.gone);
    let is_there = |id: &Uuid| after.contains_key(id);
    let kept = &mut settled.kept;
    settled.upsert.retain_mut(|item| {
        if !is_undo && !was.contains_key(&item.plan_item_id) {
            return true;
        }
        item.frame_id = item.frame_id.filter(is_there);
        item.page_id = item.page_id.filter(is_there);
        let has_ends = [item.from_id, item.to_id].iter().flatten().all(is_there);
        if !has_ends {
            kept.insert(item.plan_item_id);
        }

        has_ends
    });
}

/// Meets a change with the board as it is now. Without `was` an item is saved as it was sent.
pub(super) fn settle(
    rows: &[PlanItem],
    live_screens: &HashSet<Uuid>,
    looks: &HashMap<Uuid, String>,
    change: BoardChange,
) -> laravel::Result<Settled> {
    let by_id: HashMap<Uuid, &PlanItem> = rows.iter().map(|row| (row.id, row)).collect();
    let was: HashMap<Uuid, &BoardItemInput> = change.was.iter().map(|item| (item.plan_item_id, item)).collect();
    // A browser adds a screen that it knows no place of to its next change, and the screen may have one by now.
    let placed: HashSet<Uuid> = rows.iter().filter_map(|row| row.mockup_id).collect();
    let is_undo = change.is_undo;
    let now_of = |id: &Uuid| by_id.get(id).copied().filter(|row| is_shown(row, live_screens));
    let mut settled = Settled {
        upsert: Vec::with_capacity(change.upsert.len()),
        gone: HashSet::new(),
        kept: HashSet::new(),
    };

    for item in change.upsert {
        let item_id = item.plan_item_id;
        let row = by_id.get(&item_id);
        if row.is_none() && item.mockup_id.is_some_and(|id| placed.contains(&id)) {
            continue;
        }
        let known = was.get(&item_id).copied();
        if item.kind == BoardItemKind::Issue && row.is_none_or(|row| row.deleted_at.is_some()) {
            if known.is_none() && !is_undo {
                return Err(laravel::abort(404));
            }
            settled.kept.insert(item_id);
            continue;
        }

        let (item, is_kept) = settled_item(item, known, now_of(&item_id).and_then(stored_item), is_undo)?;
        settled.upsert.extend(item);
        if is_kept {
            settled.kept.insert(item_id);
        }
    }

    for row in change.remove.iter().filter_map(now_of) {
        let look = row.mockup_id.and_then(|id| looks.get(&id));
        let is_unchanged = stored_item(row)
            .zip(was.get(&row.id))
            .is_some_and(|(now, was)| is_same(&content(&now), &content(was)) && look == was.look.as_ref());
        if is_undo && !is_unchanged {
            settled.kept.insert(row.id);
        } else {
            settled.gone.insert(row.id);
        }
    }
    let upserted: HashSet<Uuid> = settled.upsert.iter().map(|item| item.plan_item_id).collect();
    let others: Vec<&PlanItem> = rows
        .iter()
        .filter(|row| is_shown(row, live_screens) && !upserted.contains(&row.id))
        .collect();
    if is_undo {
        keep_needed(&mut settled, &others, &by_id);
        keep_first_page(&mut settled, rows);
    } else {
        take_along(&mut settled.gone, &others, &by_id);
    }
    mend(rows, &was, is_undo, &mut settled);

    Ok(settled)
}
