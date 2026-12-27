//! Undo of one agent reply: what a plan was before and after it, merged back field by field.

use std::collections::{BTreeMap, BTreeSet};
use std::future::Future;

use laravel::db::{self, Json};
use laravel::model::{create, update};
use laravel::prelude::ToSpan;
use laravel::str::Uuid;
use laravel::time::{Dates, Timestamp};
use laravel::validation::invalid;
use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::actions::members::lock_workspace;
use crate::actions::mockups::parts;
use crate::actions::plans::find_plan;
use crate::actions::projects::ProjectScope;
use crate::models::{Parts, Plan, PlanChange, PlanChanges};
use crate::sync::{Action, Change, record_change};

pub const CHANGE_RETENTION_DAYS: i64 = 30;
const MAX_CHANGES_BYTES: usize = 8 * 1024 * 1024;
const MAX_LISTED_REPLIES: u64 = 500;
const MAX_KEPT_NAMES: usize = 3;
const MAX_NAME_CHARS: usize = 60;
/// Moving an item is no reason to keep what the agent added.
const PLACE_FIELDS: [&str; 6] = ["x", "y", "w", "h", "z", "sort_order"];
const LINK_FIELDS: [&str; 4] = ["epic_item_id", "frame_id", "from_id", "to_id"];

type Rows = BTreeMap<String, Value>;

#[derive(Default, Serialize)]
pub struct UndoneReply {
    /// Some of what a person changed since, which stays.
    kept: Vec<String>,
    has_kept_changes: bool,
    has_kept_created: bool,
}

impl UndoneReply {
    fn keep(&mut self, row: &Value) {
        self.has_kept_changes = true;
        let text = [
            &row["name"],
            &row["body"]["title"],
            &row["body"]["fact"]["text"],
            &row["body"]["board"]["text"],
        ]
        .into_iter()
        .find_map(|value| value.as_str().filter(|text| !text.is_empty()));
        if let Some(text) = text {
            let name: String = text.chars().take(MAX_NAME_CHARS).collect();
            if self.kept.len() < MAX_KEPT_NAMES && !self.kept.contains(&name) {
                self.kept.push(name);
            }
        }
    }
}

fn cutoff() -> Timestamp {
    laravel::now().minus(CHANGE_RETENTION_DAYS.days()).into()
}

async fn running_prompt(workspace_id: Uuid, agent_id: Uuid, plan_id: Uuid) -> laravel::Result<Option<Uuid>> {
    db::query!(
        "SELECT e.id FROM agent_sessions s JOIN session_entries e ON e.workspace_id = s.workspace_id AND e.session_id = s.id \
         WHERE s.workspace_id = {workspace_id} AND s.plan_id = {plan_id} AND s.agent_id = {agent_id} \
         AND s.closed_at IS NULL AND s.status IN ('running', 'asking') AND e.kind = 'prompt' AND e.sent_at IS NOT NULL \
         ORDER BY e.sent_at DESC, e.id DESC LIMIT 1"
    )
    .scalar::<Uuid>()
    .await
}

/// Everything of a plan that an agent can write, with only the screens asked for.
async fn snapshot(plan_id: Uuid, screen_ids: &[Uuid]) -> laravel::Result<Rows> {
    let screen_ids = screen_ids.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",");
    let text = db::query!(
        "SELECT jsonb_strip_nulls(jsonb_build_object( \
             'plan', (SELECT jsonb_build_object('title', title, 'project_id', project_id) FROM plans WHERE id = {plan_id}), \
             'items', (SELECT jsonb_object_agg(id, to_jsonb(i) - 'updated_at') FROM plan_items i WHERE plan_id = {plan_id}), \
             'screens', (SELECT jsonb_object_agg(id, jsonb_build_object('name', name, 'parts', parts, 'deleted_at', deleted_at)) \
                 FROM mockups WHERE plan_id = {plan_id} AND id = ANY(string_to_array({screen_ids}, ',')::uuid[]))))::text"
    )
    .scalar::<String>()
    .await?
    .unwrap_or_default();
    let mut found: Map<String, Value> = serde_json::from_str(&text)?;

    let mut rows = Rows::new();
    rows.extend(found.remove("plan").map(|plan| ("plan".to_owned(), plan)));
    for (group, prefix) in [("items", "item:"), ("screens", "screen:")] {
        if let Some(Value::Object(entries)) = found.remove(group) {
            rows.extend(entries.into_iter().map(|(id, row)| (format!("{prefix}{id}"), row)));
        }
    }

    Ok(rows)
}

fn field<'a>(value: &'a Value, name: &str) -> &'a Value {
    value.get(name).unwrap_or(&Value::Null)
}

fn field_names(values: &[&Value]) -> BTreeSet<String> {
    values
        .iter()
        .filter_map(|value| value.as_object())
        .flat_map(|fields| fields.keys().cloned())
        .collect()
}

/// For each field the agent touched: the oldest value before and the newest after.
fn folded(first: &Value, last: &Value, before: &Value, after: &Value) -> (Value, Value) {
    if before == after {
        return (first.clone(), last.clone());
    }
    if [first, last, before, after].iter().all(|value| value.is_object()) {
        let (mut oldest, mut newest) = (Map::new(), Map::new());
        for name in field_names(&[first, last, before, after]) {
            let (old, new) = folded(
                field(first, &name),
                field(last, &name),
                field(before, &name),
                field(after, &name),
            );
            if !old.is_null() {
                oldest.insert(name.clone(), old);
            }
            if !new.is_null() {
                newest.insert(name, new);
            }
        }

        return (Value::Object(oldest), Value::Object(newest));
    }
    let oldest = if first == last { before } else { first };

    (oldest.clone(), after.clone())
}

/// What `now` is without the reply; a field that changed since stays and sets `is_kept`.
fn without_reply(now: &Value, before: &Value, after: &Value, is_kept: &mut bool) -> Value {
    if before == after || now == before {
        return now.clone();
    }
    if now == after {
        return before.clone();
    }
    if [now, before, after].iter().all(|value| value.is_object()) {
        let fields = field_names(&[now, before, after]).into_iter().filter_map(|name| {
            let value = without_reply(field(now, &name), field(before, &name), field(after, &name), is_kept);

            (!value.is_null()).then_some((name, value))
        });

        return Value::Object(fields.collect());
    }
    *is_kept = true;

    now.clone()
}

fn record(changes: &mut PlanChanges, before: &Rows, after: &Rows) {
    let keys: BTreeSet<&String> = before.keys().chain(after.keys()).collect();
    for key in keys {
        let was = before.get(key).unwrap_or(&Value::Null);
        let is = after.get(key).unwrap_or(&Value::Null);
        if was == is {
            continue;
        }
        let (first, last) = changes.get(key).map_or((was, was), |(first, last)| (first, last));
        let entry = folded(first, last, was, is);
        if entry.0 == entry.1 {
            changes.remove(key);
        } else {
            changes.insert(key.clone(), entry);
        }
    }
}

async fn save_changes(
    workspace_id: Uuid,
    plan_id: Uuid,
    prompt_entry_id: Uuid,
    before: Rows,
    after: Rows,
) -> laravel::Result<()> {
    let row = PlanChange::first_where(
        PlanChange::workspace_id.eq(workspace_id) & PlanChange::prompt_entry_id.eq(prompt_entry_id),
    )
    .await?;
    // A reply that was undone while the agent still worked starts again, so Undo takes back the rest.
    let mut changes = row
        .as_ref()
        .filter(|row| row.undone_at.is_none())
        .map(|row| row.changes.0.clone())
        .unwrap_or_default();
    let recorded = changes.clone();
    record(&mut changes, &before, &after);
    if changes == recorded {
        return Ok(());
    }
    if serde_json::to_vec(&changes)?.len() > MAX_CHANGES_BYTES {
        invalid!(items => "This reply changes too much to be undone. Ask the person to send another message.");
    }

    match row {
        Some(mut row) => {
            update!(row {
                changes: Json(changes),
                undone_at: None::<Timestamp>,
            })
            .await?;
        }
        None => {
            create!(PlanChange {
                workspace_id,
                plan_id,
                prompt_entry_id: Some(prompt_entry_id),
                changes: Json(changes),
            })
            .await?;
        }
    }

    Ok(())
}

fn replies_change(plan_id: Uuid) -> Change {
    Change {
        model: "plan_changes",
        id: plan_id,
        action: Action::Update,
    }
}

/// Runs `write` and, when the caller is the agent of a running chat of the plan, adds what it changed to that reply.
pub async fn recorded<T>(
    workspace_id: Uuid,
    agent_id: Uuid,
    plan_id: Uuid,
    screen_id: Option<Uuid>,
    write: impl Future<Output = laravel::Result<T>>,
) -> laravel::Result<T> {
    // The write nests two more transactions; on the stack that overflows a worker thread of a debug build.
    let write = Box::pin(write);
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let Some(prompt_entry_id) = running_prompt(workspace_id, agent_id, plan_id).await? else {
            return write.await;
        };

        let mut screen_ids: Vec<Uuid> = screen_id.into_iter().collect();
        let before = snapshot(plan_id, &screen_ids).await?;
        let reply = write.await?;
        let mut after = snapshot(plan_id, &screen_ids).await?;
        // A screen that the write made is known only by its new place on the board.
        let made: Vec<Uuid> = after
            .iter()
            .filter(|(key, _)| !before.contains_key(*key))
            .filter_map(|(_, row)| row["mockup_id"].as_str()?.parse().ok())
            .collect();
        if !made.is_empty() {
            screen_ids.extend(made);
            after = snapshot(plan_id, &screen_ids).await?;
        }

        save_changes(workspace_id, plan_id, prompt_entry_id, before, after).await?;
        record_change(tx, workspace_id, &[replies_change(plan_id)]).await?;

        Ok(reply)
    })
    .await
}

fn undoable(plan_id: Uuid) -> laravel::db::Condition {
    PlanChange::plan_id.eq(plan_id) & PlanChange::undone_at.is_null() & PlanChange::created_at.gt(cutoff())
}

/// The prompts whose reply can be undone.
pub async fn undoable_replies(plan: &Plan) -> laravel::Result<Vec<Uuid>> {
    Ok(PlanChange::query()
        .filter(undoable(plan.id) & PlanChange::workspace_id.eq(plan.workspace_id))
        .order_by(PlanChange::created_at.desc())
        .limit(MAX_LISTED_REPLIES)
        .pluck(PlanChange::prompt_entry_id)
        .await?
        .into_iter()
        .flatten()
        .collect())
}

/// The rows of the plan to write and to delete so that the reply is gone from them.
struct ItemUndo {
    rows: BTreeMap<String, Value>,
    written: BTreeSet<String>,
    deleted: BTreeSet<String>,
}

impl ItemUndo {
    fn new(now: &Rows) -> Self {
        let rows = now
            .iter()
            .filter_map(|(key, row)| Some((key.strip_prefix("item:")?.to_owned(), row.clone())))
            .collect();

        Self {
            rows,
            written: BTreeSet::new(),
            deleted: BTreeSet::new(),
        }
    }

    fn take_back(&mut self, item_id: &str, before: &Value, after: &Value, reply: &mut UndoneReply) {
        let now = self.rows.get(item_id).cloned().unwrap_or_default();
        let is_created = !now["issue_id"].is_null() || !now["body"]["made_at"].is_null();
        if now.is_null() {
            if after.is_null() {
                self.rows.insert(item_id.to_owned(), before.clone());
                self.written.insert(item_id.to_owned());
            } else if !before.is_null() {
                reply.keep(after);
            }
        } else if is_created {
            reply.has_kept_created = true;
        } else if before.is_null() {
            // The row of a screen stays; its mockup goes to the trash.
            if now["kind"] == "screen" {
                return;
            }
            let content = |row: &Value| {
                let mut row = row.clone();
                if let Some(fields) = row.as_object_mut() {
                    fields.retain(|name, _| !PLACE_FIELDS.contains(&name.as_str()));
                }

                row
            };
            if content(&now) == content(after) {
                self.deleted.insert(item_id.to_owned());
            } else {
                reply.keep(&now);
            }
        } else {
            let mut is_kept = false;
            let restored = without_reply(&now, before, after, &mut is_kept);
            if is_kept {
                reply.keep(&now);
            }
            if restored != now {
                self.rows.insert(item_id.to_owned(), restored);
                self.written.insert(item_id.to_owned());
            }
        }
    }

    /// An added item that something of a person now hangs on stays, or that would go with it.
    fn keep_depended_on(&mut self, reply: &mut UndoneReply) {
        loop {
            let needed: Vec<String> = self
                .rows
                .iter()
                .filter(|(item_id, _)| !self.deleted.contains(*item_id))
                .flat_map(|(_, row)| LINK_FIELDS.iter().filter_map(|name| row[*name].as_str()))
                .filter(|target| self.deleted.contains(*target))
                .map(str::to_owned)
                .collect();
            if needed.is_empty() {
                return;
            }
            for item_id in needed {
                self.deleted.remove(&item_id);
                reply.keep(&self.rows[&item_id]);
            }
        }
    }

    /// What comes back may name what a person removed since.
    fn mend_links(&mut self, reply: &mut UndoneReply) {
        let present: BTreeSet<String> = self
            .rows
            .keys()
            .filter(|item_id| !self.deleted.contains(*item_id))
            .cloned()
            .collect();
        let held: BTreeSet<String> = self
            .rows
            .iter()
            .filter(|(item_id, _)| !self.written.contains(*item_id))
            .filter_map(|(_, row)| row["epic_id"].as_str().map(str::to_owned))
            .collect();
        let is_gone = |id: &Value| id.as_str().is_some_and(|id| !present.contains(id));

        let written: Vec<String> = self.written.iter().cloned().collect();
        for item_id in written {
            let Some(row) = self.rows.get_mut(&item_id).and_then(Value::as_object_mut) else {
                continue;
            };
            if ["from_id", "to_id"]
                .iter()
                .any(|end| row.get(*end).is_some_and(is_gone))
            {
                self.written.remove(&item_id);
                reply.has_kept_changes = true;
                continue;
            }
            for name in ["epic_item_id", "frame_id", "page_id"] {
                if row.get(name).is_some_and(is_gone) {
                    row.remove(name);
                }
            }
            if row
                .get("epic_id")
                .and_then(Value::as_str)
                .is_some_and(|id| held.contains(id))
            {
                row.remove("epic_id");
                reply.has_kept_changes = true;
            }
        }
    }

    async fn save(self, plan_id: Uuid) -> laravel::Result<()> {
        let deleted: Vec<Uuid> = self.deleted.iter().filter_map(|id| id.parse().ok()).collect();
        if !deleted.is_empty() {
            let deleted = deleted.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",");
            db::query!(
                "DELETE FROM plan_items WHERE plan_id = {plan_id} AND id = ANY(string_to_array({deleted}, ',')::uuid[])"
            )
            .statement()
            .await?;
        }

        let updated_at: Timestamp = laravel::now().into();
        let mut rows: Vec<Value> = self
            .written
            .iter()
            .filter_map(|item_id| self.rows.get(item_id).cloned())
            .collect();
        if rows.is_empty() {
            return Ok(());
        }
        for row in &mut rows {
            row["updated_at"] = json!(updated_at);
        }
        // A row that lets go of an epic is written before the one that takes it back.
        rows.sort_by_key(|row| !row["epic_id"].is_null());
        let rows = serde_json::to_string(&rows)?;
        db::query!(
            "INSERT INTO plan_items SELECT * FROM jsonb_populate_recordset(NULL::plan_items, {rows}::jsonb) \
             ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body, sort_order = EXCLUDED.sort_order, \
             epic_item_id = EXCLUDED.epic_item_id, epic_id = EXCLUDED.epic_id, x = EXCLUDED.x, y = EXCLUDED.y, \
             w = EXCLUDED.w, h = EXCLUDED.h, z = EXCLUDED.z, page_id = EXCLUDED.page_id, \
             frame_id = EXCLUDED.frame_id, from_id = EXCLUDED.from_id, to_id = EXCLUDED.to_id, \
             deleted_at = EXCLUDED.deleted_at, updated_at = EXCLUDED.updated_at \
             WHERE plan_items.plan_id = EXCLUDED.plan_id"
        )
        .statement()
        .await?;

        Ok(())
    }
}

async fn take_back_screen(
    plan_id: Uuid,
    screen_id: &str,
    now: &Value,
    before: &Value,
    after: &Value,
    reply: &mut UndoneReply,
) -> laravel::Result<()> {
    let Ok(screen_id) = screen_id.parse::<Uuid>() else {
        return Ok(());
    };
    if now.is_null() {
        return Ok(());
    }
    if before.is_null() {
        if now == after {
            db::query!("UPDATE mockups SET deleted_at = now(), updated_at = now() WHERE id = {screen_id} AND plan_id = {plan_id}")
                .statement()
                .await?;
        } else if now["deleted_at"].is_null() {
            reply.keep(now);
        }

        return Ok(());
    }

    let mut is_kept = false;
    let restored = without_reply(now, before, after, &mut is_kept);
    if is_kept {
        reply.keep(now);
    }
    if restored["parts"] == now["parts"] {
        return Ok(());
    }
    // A part that a person added may hang on one that the reply added.
    let is_valid =
        serde_json::from_value::<Parts>(restored["parts"].clone()).is_ok_and(|value| parts::validate(&value).is_ok());
    if !is_valid {
        reply.keep(now);

        return Ok(());
    }
    let value = restored["parts"].to_string();
    db::query!(
        "UPDATE mockups SET parts = {value}::jsonb, revision = revision + 1, updated_at = now() \
         WHERE id = {screen_id} AND plan_id = {plan_id}"
    )
    .statement()
    .await?;

    Ok(())
}

async fn take_back_plan(
    plan: &mut Plan,
    now: &Value,
    before: &Value,
    after: &Value,
    reply: &mut UndoneReply,
) -> laravel::Result<()> {
    let mut is_kept = false;
    let restored = without_reply(now, before, after, &mut is_kept);
    reply.has_kept_changes |= is_kept;
    let title = restored["title"]
        .as_str()
        .map_or_else(|| plan.title.clone(), str::to_owned);
    // A project that Create used stays with what it made.
    let project_id = if reply.has_kept_created {
        plan.project_id
    } else {
        restored["project_id"].as_str().and_then(|id| id.parse().ok())
    };
    update!(plan {
        title,
        project_id,
        updated_at: laravel::now(),
    })
    .await?;

    Ok(())
}

pub async fn undo_reply(
    workspace_id: Uuid,
    plan_id: Uuid,
    prompt_entry_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<UndoneReply> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let mut row = PlanChange::first_where(
            undoable(plan.id)
                & PlanChange::workspace_id.eq(workspace_id)
                & PlanChange::prompt_entry_id.eq(prompt_entry_id),
        )
        .await?
        .ok_or_else(|| laravel::abort(404))?;
        let changes = row.changes.0.clone();
        let screen_ids: Vec<Uuid> = changes
            .keys()
            .filter_map(|key| key.strip_prefix("screen:")?.parse().ok())
            .collect();
        let now = snapshot(plan.id, &screen_ids).await?;

        let mut reply = UndoneReply::default();
        let mut items = ItemUndo::new(&now);
        for (key, (before, after)) in &changes {
            if let Some(item_id) = key.strip_prefix("item:") {
                items.take_back(item_id, before, after, &mut reply);
            }
        }
        items.keep_depended_on(&mut reply);
        items.mend_links(&mut reply);
        items.save(plan.id).await?;
        for (key, (before, after)) in &changes {
            if let Some(screen_id) = key.strip_prefix("screen:") {
                let current = now.get(key).unwrap_or(&Value::Null);
                take_back_screen(plan.id, screen_id, current, before, after, &mut reply).await?;
            }
        }
        let (before, after) = changes.get("plan").cloned().unwrap_or_default();
        let current = now.get("plan").cloned().unwrap_or_default();
        take_back_plan(&mut plan, &current, &before, &after, &mut reply).await?;
        let undone_at: Option<Timestamp> = Some(laravel::now().into());
        update!(row { undone_at }).await?;

        let mut synced: Vec<Change> = ["plans", "plan_items", "plan_facts"]
            .into_iter()
            .map(|model| Change {
                model,
                id: plan.id,
                action: Action::Update,
            })
            .collect();
        synced.extend(screen_ids.into_iter().map(|id| Change {
            model: "mockups",
            id,
            action: Action::Update,
        }));
        synced.push(replies_change(plan.id));
        record_change(tx, workspace_id, &synced).await?;

        Ok(reply)
    })
    .await
}

pub async fn purge_plan_changes() -> laravel::Result<()> {
    PlanChange::query()
        .filter(PlanChange::created_at.lt(cutoff()))
        .delete()
        .await?;

    Ok(())
}
