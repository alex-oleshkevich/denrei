use std::collections::BTreeSet;

use laravel::db;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde_json::{Value, json};

use super::merge::{is_same_content, without_reply};
use super::{Rows, UndoneReply};
use crate::actions::plans::items::waiting_for;

const LINK_FIELDS: [&str; 4] = ["epic_item_id", "frame_id", "from_id", "to_id"];

/// A blocker and the draft it blocks.
type Edge = (Uuid, Uuid);

fn joined<'a>(ids: impl IntoIterator<Item = &'a String>) -> String {
    ids.into_iter().map(String::as_str).collect::<Vec<_>>().join(",")
}

/// The rows of the plan to write and to delete so that the reply is gone from them.
pub(super) struct ItemUndo {
    now: Rows,
    rows: Rows,
    written: BTreeSet<String>,
    deleted: BTreeSet<String>,
    /// What Create made, and the epics that hold it.
    created: BTreeSet<String>,
}

impl ItemUndo {
    pub(super) fn new(now: &Rows) -> Self {
        let now: Rows = now
            .iter()
            .filter_map(|(key, row)| Some((key.strip_prefix("item:")?.to_owned(), row.clone())))
            .collect();
        let mut created = BTreeSet::new();
        for (item_id, row) in &now {
            if !row["issue_id"].is_null() || !row["body"]["made_at"].is_null() {
                created.insert(item_id.clone());
                created.extend(row["epic_item_id"].as_str().map(str::to_owned));
            }
        }

        Self {
            rows: now.clone(),
            now,
            written: BTreeSet::new(),
            deleted: BTreeSet::new(),
            created,
        }
    }

    pub(super) fn row(&self, item_id: &str) -> Option<&Value> {
        self.rows.get(item_id)
    }

    pub(super) fn take_back(&mut self, item_id: &str, before: &Value, after: &Value, reply: &mut UndoneReply) {
        let now = self.now.get(item_id).cloned().unwrap_or_default();
        let row = if now.is_null() { before } else { &now };
        let is_blocker_of_created = ["from_id", "to_id"]
            .iter()
            .all(|end| row[*end].as_str().is_some_and(|id| self.created.contains(id)));
        if self.created.contains(item_id) || is_blocker_of_created {
            reply.has_kept_created = true;
        } else if now.is_null() {
            if after.is_null() {
                self.rows.insert(item_id.to_owned(), before.clone());
                self.written.insert(item_id.to_owned());
            } else if !before.is_null() {
                reply.keep(after);
            }
        } else if before.is_null() {
            // The row of a screen stays; its mockup goes to the trash.
            if now["kind"] == "screen" {
                return;
            }
            if is_same_content(&now, after) {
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

    /// Holds what comes back to the rules of a normal edit. `epic_ids` are the epics that the plan may link, and
    /// `shown` the blockers that it shows now.
    pub(super) fn mend(&mut self, epic_ids: &BTreeSet<String>, shown: &[Edge], reply: &mut UndoneReply) {
        self.keep_depended_on(reply);
        self.mend_arrows(shown, reply);
        self.mend_parents(reply);
        self.mend_epics(epic_ids, reply);
        // A row that stays as it is can hang on something that was to go.
        self.keep_depended_on(reply);
    }

    /// The epics that rows get back.
    pub(super) fn restored_epic_ids(&self) -> Vec<Uuid> {
        self.written
            .iter()
            .filter_map(|item_id| self.rows[item_id]["epic_id"].as_str()?.parse().ok())
            .collect()
    }

    fn is_there(&self, item_id: &str) -> bool {
        self.rows.contains_key(item_id) && !self.deleted.contains(item_id)
    }

    fn is_gone(&self, id: &Value) -> bool {
        id.as_str().is_some_and(|id| !self.is_there(id))
    }

    fn is_live_epic(&self, id: &Value) -> bool {
        id.as_str()
            .and_then(|id| self.rows.get(id))
            .is_some_and(|row| row["kind"] == "epic" && row["deleted_at"].is_null())
    }

    /// The row stays as it is now.
    fn leave(&mut self, item_id: &str) {
        self.written.remove(item_id);
        match self.now.get(item_id) {
            Some(row) => self.rows.insert(item_id.to_owned(), row.clone()),
            None => self.rows.remove(item_id),
        };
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

    /// The blocker that an arrow stands for; an arrow of the board can also lead to a note.
    fn blocker(&self, arrow: &Value) -> Option<Edge> {
        let draft = |end: &str| {
            let id = arrow[end].as_str()?;

            (arrow["kind"] == "arrow" && self.rows.get(id)?["kind"] == "draft").then(|| id.parse::<Uuid>().ok())?
        };

        Some((draft("from_id")?, draft("to_id")?))
    }

    /// Between two created issues their relation counts, and not the arrow.
    fn is_real(&self, (from_id, to_id): &Edge) -> bool {
        self.created.contains(&from_id.to_string()) && self.created.contains(&to_id.to_string())
    }

    fn mend_arrows(&mut self, shown: &[Edge], reply: &mut UndoneReply) {
        let restored: Vec<String> = self
            .written
            .iter()
            .filter(|item_id| self.rows[*item_id]["kind"] == "arrow")
            .cloned()
            .collect();
        let mut blockers: Vec<Edge> = self
            .rows
            .iter()
            .filter(|(item_id, _)| self.is_there(item_id) && !self.written.contains(*item_id))
            .filter_map(|(_, row)| self.blocker(row))
            .filter(|blocker| !self.is_real(blocker))
            .chain(shown.iter().copied().filter(|blocker| self.is_real(blocker)))
            .collect();

        for item_id in restored {
            let arrow = self.rows[&item_id].clone();
            if self.is_gone(&arrow["from_id"]) || self.is_gone(&arrow["to_id"]) {
                reply.keep(&arrow);
                self.leave(&item_id);
                continue;
            }
            let Some(blocker) = self.blocker(&arrow) else {
                continue;
            };
            if blockers.contains(&blocker) {
                self.leave(&item_id);
            } else if waiting_for(&blockers, blocker.1).contains(&blocker.0) {
                reply.keep(&self.rows[&blocker.1.to_string()]);
                self.leave(&item_id);
            } else {
                blockers.push(blocker);
            }
        }
    }

    fn mend_parents(&mut self, reply: &mut UndoneReply) {
        for item_id in self.written.clone() {
            let row = self.rows[&item_id].clone();
            let parent = &row["epic_item_id"];
            let is_homeless = !parent.is_null() && (self.is_gone(parent) || !self.is_live_epic(parent));
            if is_homeless && row["deleted_at"].is_null() {
                reply.keep(&row);
                let current = self.now.get(&item_id).map(|row| row["epic_item_id"].clone());
                match current.filter(|parent| self.is_live_epic(parent)) {
                    Some(parent) => self.set_link(&item_id, "epic_item_id", parent),
                    None => {
                        self.leave(&item_id);
                        continue;
                    }
                }
            } else if is_homeless && self.is_gone(parent) {
                self.set_link(&item_id, "epic_item_id", Value::Null);
            }
            for name in ["frame_id", "page_id"] {
                if self.is_gone(&row[name]) {
                    self.set_link(&item_id, name, Value::Null);
                }
            }
        }
    }

    fn set_link(&mut self, item_id: &str, name: &str, target: Value) {
        if let Some(row) = self.rows.get_mut(item_id) {
            row[name] = target;
        }
    }

    fn current_epic(&self, item_id: &str) -> Value {
        self.now
            .get(item_id)
            .map(|row| row["epic_id"].clone())
            .unwrap_or_default()
    }

    /// Only one row of a plan holds an epic, and a row in the trash counts too.
    fn mend_epics(&mut self, epic_ids: &BTreeSet<String>, reply: &mut UndoneReply) {
        loop {
            let refused = self.written.iter().find(|item_id| {
                let wanted = &self.rows[*item_id]["epic_id"];
                let is_allowed = wanted.as_str().is_none_or(|epic_id| epic_ids.contains(epic_id));
                let is_held = || {
                    self.rows.iter().any(|(other_id, row)| {
                        other_id != *item_id && self.is_there(other_id) && row["epic_id"] == *wanted
                    })
                };

                !wanted.is_null() && *wanted != self.current_epic(item_id) && (!is_allowed || is_held())
            });
            let Some(item_id) = refused.cloned() else {
                return;
            };
            reply.keep(&self.rows[&item_id]);
            let current = self.current_epic(&item_id);
            self.set_link(&item_id, "epic_id", current);
        }
    }

    pub(super) async fn save(self, plan_id: Uuid) -> laravel::Result<()> {
        if !self.deleted.is_empty() {
            let deleted = joined(&self.deleted);
            db::query!(
                "DELETE FROM plan_items WHERE plan_id = {plan_id} AND id = ANY(string_to_array({deleted}, ',')::uuid[])"
            )
            .statement()
            .await?;
        }
        if self.written.is_empty() {
            return Ok(());
        }

        // Every row lets go of its epic first, so two rows can take each other's.
        let written = joined(&self.written);
        db::query!(
            "UPDATE plan_items SET epic_id = NULL \
             WHERE plan_id = {plan_id} AND id = ANY(string_to_array({written}, ',')::uuid[])"
        )
        .statement()
        .await?;

        let updated_at: Timestamp = laravel::now().into();
        let mut rows: Vec<Value> = self
            .written
            .iter()
            .filter_map(|item_id| self.rows.get(item_id).cloned())
            .collect();
        for row in &mut rows {
            row["updated_at"] = json!(updated_at);
        }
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
