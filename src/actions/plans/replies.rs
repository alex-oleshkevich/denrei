mod merge;
mod rows;
mod screens;

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::future::Future;

use laravel::db::{self, Json, Transaction};
use laravel::model::{create, update};
use laravel::prelude::ToSpan;
use laravel::str::Uuid;
use laravel::time::{Dates, Timestamp};
use laravel::validation::invalid;
use serde::Serialize;
use serde_json::{Map, Value};

use self::merge::{folded, is_same_content, rebased, without_reply};
use self::rows::ItemUndo;
use self::screens::take_back_screens;
use crate::actions::agent_sessions::MemberRef;
use crate::actions::members::lock_workspace;
use crate::actions::plans::items::shown_blockers;
use crate::actions::plans::{find_plan, plan_rows};
use crate::actions::projects::ProjectScope;
use crate::models::{Epic, Plan, PlanChange, PlanChanges, User};
use crate::sync::{Action, Change, record_change};

pub const CHANGE_RETENTION_DAYS: i64 = 30;
const MAX_CHANGES_BYTES: usize = 8 * 1024 * 1024;
pub(crate) const MAX_SNAPSHOT_BYTES: i64 = 4 * 1024 * 1024;
const MAX_LISTED_REPLIES: i64 = 200;
const MAX_KEPT_NAMES: usize = 3;
const MAX_NAME_CHARS: usize = 60;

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

/// Where a tool call comes from, which decides whose changes it makes.
#[derive(Clone, Copy)]
pub enum Origin {
    /// An assistant of this server, which knows the prompt that it answers.
    Prompt {
        plan_id: Option<Uuid>,
        session_plan_id: Option<Uuid>,
        prompt_entry_id: Uuid,
        plan_project_id: Option<Uuid>,
    },
    /// All sessions of an agent on a runner share one token, so its running chat of the plan stands for the call.
    Runner,
    /// A terminal or a key, which answers no chat.
    Outside,
}

#[derive(Clone, Copy)]
pub struct Author {
    pub workspace_id: Uuid,
    pub agent_id: Uuid,
    pub origin: Origin,
}

pub(super) async fn running_prompt(author: &Author, plan_id: Uuid) -> laravel::Result<Option<Uuid>> {
    let Author {
        workspace_id,
        agent_id,
        origin,
    } = *author;
    match origin {
        Origin::Prompt {
            plan_id: own_plan_id,
            prompt_entry_id,
            ..
        } => return Ok((own_plan_id == Some(plan_id)).then_some(prompt_entry_id)),
        Origin::Outside => return Ok(None),
        Origin::Runner => {}
    }

    db::query!(
        "SELECT e.id FROM agent_sessions s JOIN session_entries e ON e.workspace_id = s.workspace_id AND e.session_id = s.id \
         WHERE s.workspace_id = {workspace_id} AND s.plan_id = {plan_id} AND s.agent_id = {agent_id} \
         AND s.closed_at IS NULL AND s.status IN ('running', 'asking') AND e.kind = 'prompt' AND e.sent_at IS NOT NULL \
         ORDER BY e.sent_at DESC, e.id DESC LIMIT 1"
    )
    .scalar::<Uuid>()
    .await
}

/// Everything of a plan that an agent can write, with only the screens and project components asked for.
async fn snapshot(plan_id: Uuid, mockup_ids: &[Uuid]) -> laravel::Result<Rows> {
    let mockup_ids = mockup_ids.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",");
    let bytes = db::query!("SELECT (COALESCE((SELECT SUM(octet_length(body::text)) FROM plan_items WHERE plan_id = {plan_id}), 0) + COALESCE((SELECT SUM(COALESCE(octet_length(parts::text), 0)) FROM mockups WHERE id = ANY(string_to_array({mockup_ids}, ',')::uuid[])), 0))::bigint")
        .scalar::<i64>().await?.unwrap_or_default();
    if bytes > MAX_SNAPSHOT_BYTES {
        return Err(laravel::abort_with(409, "The plan is too large to record this change."));
    }
    let text = db::query!(
        "SELECT jsonb_strip_nulls(jsonb_build_object( \
             'plan', (SELECT jsonb_build_object('title', title) FROM plans WHERE id = {plan_id}), \
             'items', (SELECT jsonb_object_agg(id, to_jsonb(i) - 'updated_at') FROM plan_items i WHERE plan_id = {plan_id}), \
             'screens', (SELECT jsonb_object_agg(m.id, jsonb_build_object( \
                     'kind', m.kind, 'name', m.name, 'device', m.device, 'parts', m.parts, 'html', md5(m.html), \
                     'created_at', m.created_at, 'deleted_at', m.deleted_at, \
                     'approved', (SELECT max(number) FROM mockup_versions WHERE mockup_id = m.id AND approved_at IS NOT NULL), \
                     'comments', (SELECT NULLIF(count(*), 0) FROM mockup_comments WHERE mockup_id = m.id AND deleted_at IS NULL))) \
                 FROM mockups m JOIN plans p ON p.id = {plan_id} AND p.workspace_id = m.workspace_id \
                 WHERE m.id = ANY(string_to_array({mockup_ids}, ',')::uuid[]) \
                   AND (m.plan_id = p.id OR (m.kind = 'component' AND m.project_id IS NOT DISTINCT FROM p.project_id)))))::text"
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

fn record(changes: &mut PlanChanges, before: &Rows, after: &Rows) {
    let keys: BTreeSet<&String> = before.keys().chain(after.keys()).collect();
    for key in keys {
        let was = before.get(key).unwrap_or(&Value::Null);
        let is = after.get(key).unwrap_or(&Value::Null);
        if was == is {
            continue;
        }
        let (first, last) = changes.rows.get(key).map_or((was, was), |(first, last)| (first, last));
        // Only its place changed since the reply added it.
        let last = if first.is_null() && is_same_content(last, was) {
            was
        } else {
            last
        };
        let mut is_taken = false;
        let entry = folded(first, last, was, is, &mut is_taken);
        if is_taken {
            changes.kept.insert(key.clone());
        }
        if entry.0 == entry.1 {
            changes.rows.remove(key);
        } else {
            changes.rows.insert(key.clone(), entry);
        }
    }
}

fn replies_change(plan_id: Uuid) -> Change {
    Change {
        model: "plan_changes",
        id: plan_id,
        action: Action::Update,
    }
}

async fn save_changes(
    tx: &mut Transaction<'_>,
    author: &Author,
    plan_id: Uuid,
    before: Rows,
    after: Rows,
) -> laravel::Result<()> {
    let workspace_id = author.workspace_id;
    let prompt_entry_id = running_prompt(author, plan_id).await?;
    let row = match prompt_entry_id {
        Some(prompt_entry_id) => {
            PlanChange::first_where(
                PlanChange::workspace_id.eq(workspace_id) & PlanChange::prompt_entry_id.eq(prompt_entry_id),
            )
            .await?
        }
        None => None,
    };
    // A reply that was undone and still went on starts again, so Undo takes back the rest.
    let recorded = row
        .as_ref()
        .filter(|row| row.undone_at.is_none())
        .map(|row| row.changes.0.clone())
        .unwrap_or_default();
    let mut changes = recorded.clone();
    record(&mut changes, &before, &after);
    if changes == recorded {
        return Ok(());
    }
    changes.agent_id = Some(author.agent_id);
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
                prompt_entry_id,
                changes: Json(changes),
            })
            .await?;
        }
    }
    record_change(tx, workspace_id, &[replies_change(plan_id)]).await?;

    Ok(())
}

/// Runs `write` and keeps what it changed, so it can be undone: with the reply of the chat that made the call, or
/// as a change of its own. `mockup_id` is the screen or component that it edits, `made` finds the one that it adds.
pub async fn recorded<T>(
    author: Author,
    plan_id: Uuid,
    mockup_id: Option<Uuid>,
    made: fn(&T) -> Option<Uuid>,
    write: impl Future<Output = laravel::Result<T>>,
) -> laravel::Result<T> {
    // The write nests two more transactions; on the stack that overflows a worker thread of a debug build.
    let write = Box::pin(write);
    db::transaction(async |tx| {
        lock_workspace(author.workspace_id).await?;
        if let Origin::Prompt { plan_project_id, .. } = author.origin {
            let scope = ProjectScope::only_home(plan_project_id);
            find_plan(author.workspace_id, plan_id, &scope, false).await?;
        }
        let mut mockup_ids: Vec<Uuid> = mockup_id.into_iter().collect();
        let before = snapshot(plan_id, &mockup_ids).await?;
        let reply = write.await?;
        mockup_ids.extend(made(&reply));
        let after = snapshot(plan_id, &mockup_ids).await?;
        save_changes(tx, &author, plan_id, before, after).await?;

        Ok(reply)
    })
    .await
}

/// The plan whose chat makes the call, if that plan uses the components of this project.
pub async fn chat_plan(author: &Author, project_id: Option<Uuid>) -> laravel::Result<Option<Uuid>> {
    let Author {
        workspace_id, agent_id, ..
    } = *author;
    match author.origin {
        Origin::Outside => return Ok(None),
        Origin::Prompt { plan_id, .. } => return Ok(plan_id),
        Origin::Runner => {}
    }

    db::query!(
        "SELECT p.id FROM agent_sessions s JOIN plans p ON p.id = s.plan_id AND p.deleted_at IS NULL \
         JOIN session_entries e ON e.workspace_id = s.workspace_id AND e.session_id = s.id \
         WHERE s.workspace_id = {workspace_id} AND s.agent_id = {agent_id} AND s.closed_at IS NULL \
         AND s.status IN ('running', 'asking') AND p.project_id IS NOT DISTINCT FROM {project_id} \
         AND e.kind = 'prompt' AND e.sent_at IS NOT NULL \
         ORDER BY e.sent_at DESC, e.id DESC LIMIT 1"
    )
    .scalar::<Uuid>()
    .await
}

fn undoable(plan_id: Uuid) -> laravel::db::Condition {
    PlanChange::plan_id.eq(plan_id) & PlanChange::undone_at.is_null() & PlanChange::created_at.gt(cutoff())
}

#[derive(db::FromRow)]
struct ReplyRow {
    id: Uuid,
    prompt_entry_id: Option<Uuid>,
    created_at: Timestamp,
    agent_id: Option<String>,
    keys: Option<String>,
}

#[derive(Serialize)]
pub struct PlanReply {
    change_id: Uuid,
    /// The chat message it answers; none for an agent outside the chat.
    prompt_entry_id: Option<Uuid>,
    agent: Option<MemberRef>,
    created_at: Timestamp,
    /// What it changed and the board still shows.
    board_item_ids: Vec<Uuid>,
    has_facts: bool,
}

/// What agents changed and a person can undo, newest first.
pub async fn undoable_replies(plan: &Plan) -> laravel::Result<Vec<PlanReply>> {
    let (workspace_id, plan_id, cutoff) = (plan.workspace_id, plan.id, cutoff());
    let rows = db::query!(
        "SELECT id, prompt_entry_id, created_at, changes->>'agent_id' AS agent_id, \
             (SELECT string_agg(key, ',') FROM jsonb_object_keys(changes) key) AS keys \
         FROM plan_changes \
         WHERE workspace_id = {workspace_id} AND plan_id = {plan_id} AND undone_at IS NULL AND created_at > {cutoff} \
         ORDER BY created_at DESC LIMIT {MAX_LISTED_REPLIES}"
    )
    .select_as::<ReplyRow>()
    .await?;
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let agent_ids: Vec<Uuid> = rows
        .iter()
        .filter_map(|row| row.agent_id.as_ref()?.parse().ok())
        .collect();
    let agents: HashMap<String, String> = User::query()
        .filter(User::id.is_in(agent_ids))
        .get()
        .await?
        .into_iter()
        .map(|user| (user.id.to_string(), user.name))
        .collect();
    let items = db::query!(
        "SELECT id, kind = 'fact', mockup_id FROM plan_items \
         WHERE plan_id = {plan_id} AND deleted_at IS NULL AND kind NOT IN ('epic', 'page')"
    )
    .select_as::<(Uuid, bool, Option<Uuid>)>()
    .await?;
    let mut shown: HashMap<String, (Uuid, bool)> = HashMap::new();
    for (item_id, is_fact, mockup_id) in items {
        shown.insert(format!("item:{item_id}"), (item_id, is_fact));
        if let Some(mockup_id) = mockup_id {
            shown.insert(format!("screen:{mockup_id}"), (item_id, is_fact));
        }
    }

    Ok(rows
        .into_iter()
        .map(|row| {
            let keys = row.keys.unwrap_or_default();
            let changed: BTreeSet<(Uuid, bool)> = keys.split(',').filter_map(|key| shown.get(key).copied()).collect();

            PlanReply {
                change_id: row.id,
                prompt_entry_id: row.prompt_entry_id,
                agent: row.agent_id.and_then(|agent_id| {
                    Some(MemberRef {
                        name: agents.get(&agent_id)?.clone(),
                        user_id: agent_id.parse().ok()?,
                    })
                }),
                created_at: row.created_at,
                has_facts: changed.iter().any(|(_, is_fact)| *is_fact),
                board_item_ids: changed
                    .into_iter()
                    .filter(|(_, is_fact)| !is_fact)
                    .map(|(item_id, _)| item_id)
                    .collect(),
            }
        })
        .collect())
}

/// Whether the agent still works on the answer to this prompt.
async fn is_running(workspace_id: Uuid, prompt_entry_id: Uuid) -> laravel::Result<bool> {
    let running = db::query!(
        "SELECT EXISTS ( \
             SELECT 1 FROM session_entries e \
             JOIN agent_sessions s ON s.workspace_id = e.workspace_id AND s.id = e.session_id \
             WHERE e.workspace_id = {workspace_id} AND e.id = {prompt_entry_id} AND s.closed_at IS NULL \
             AND s.status = 'running' AND NOT EXISTS ( \
                 SELECT 1 FROM session_entries later WHERE later.workspace_id = e.workspace_id \
                 AND later.session_id = e.session_id AND later.kind = 'prompt' AND later.sent_at > e.sent_at))"
    )
    .scalar::<bool>()
    .await?;

    Ok(running.unwrap_or_default())
}

/// The epics among `epic_ids` that a row of the plan may link.
async fn linkable_epics(plan: &Plan, epic_ids: Vec<Uuid>) -> laravel::Result<BTreeSet<String>> {
    let Some(project_id) = plan.project_id else {
        return Ok(BTreeSet::new());
    };
    let found = Epic::query()
        .filter(
            Epic::workspace_id.eq(plan.workspace_id)
                & Epic::project_id.eq(project_id)
                & Epic::id.is_in(epic_ids)
                & Epic::deleted_at.is_null(),
        )
        .pluck(Epic::id)
        .await?;

    Ok(found.iter().map(Uuid::to_string).collect())
}

async fn take_back_items(
    plan: &Plan,
    now: &Rows,
    changes: &PlanChanges,
    reply: &mut UndoneReply,
) -> laravel::Result<()> {
    let mut items = ItemUndo::new(now);
    for (key, (before, after)) in &changes.rows {
        if let Some(item_id) = key.strip_prefix("item:") {
            items.take_back(item_id, before, after, reply);
        }
    }
    let epic_ids = linkable_epics(plan, items.restored_epic_ids()).await?;
    let shown = shown_blockers(&plan_rows(plan).await?).await?;
    let shown: Vec<(Uuid, Uuid)> = shown
        .into_iter()
        .flat_map(|(to_id, blockers)| blockers.into_iter().map(move |from_id| (from_id, to_id)))
        .collect();
    items.mend(&epic_ids, &shown, reply);
    for key in &changes.kept {
        if let Some(row) = key.strip_prefix("item:").and_then(|item_id| items.row(item_id)) {
            reply.keep(row);
        }
    }

    items.save(plan.id).await
}

/// Only the title: the project stays, because screens, the chat and what Create made follow it.
async fn take_back_title(
    plan: &mut Plan,
    now: &Rows,
    changes: &PlanChanges,
    reply: &mut UndoneReply,
) -> laravel::Result<()> {
    let mut title = plan.title.clone();
    if let (Some(now), Some((before, after))) = (now.get("plan"), changes.rows.get("plan")) {
        let mut is_kept = false;
        let restored = without_reply(&now["title"], &before["title"], &after["title"], &mut is_kept);
        reply.has_kept_changes |= is_kept;
        title = restored.as_str().map_or(title, str::to_owned);
    }
    update!(plan {
        title,
        updated_at: laravel::now(),
    })
    .await?;

    Ok(())
}

/// What a newer reply found is no longer what this one left.
async fn rebase_newer(undone: &PlanChange) -> laravel::Result<()> {
    let newer_ids = PlanChange::query()
        .filter(undoable(undone.plan_id) & PlanChange::created_at.gt(undone.created_at))
        .pluck(PlanChange::id)
        .await?;
    // One at a time: each can hold `MAX_CHANGES_BYTES`.
    for change_id in newer_ids {
        let Some(mut row) = PlanChange::first_where(PlanChange::id.eq(change_id)).await? else {
            continue;
        };
        let mut changes = row.changes.0.clone();
        for (key, (before, after)) in &undone.changes.0.rows {
            if let Some((start, end)) = changes.rows.get_mut(key) {
                *start = rebased(start, end, before, after);
            }
        }
        changes.rows.retain(|_, (start, end)| start != end);
        if changes != row.changes.0 {
            // A reply with nothing left to take back offers no Undo.
            let undone_at: Option<Timestamp> = changes.rows.is_empty().then(|| laravel::now().into());
            update!(row {
                changes: Json(changes),
                undone_at,
            })
            .await?;
        }
    }

    Ok(())
}

pub async fn undo_reply(
    workspace_id: Uuid,
    plan_id: Uuid,
    change_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<UndoneReply> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let mut row = PlanChange::first_where(
            undoable(plan.id) & PlanChange::workspace_id.eq(workspace_id) & PlanChange::id.eq(change_id),
        )
        .await?
        .ok_or_else(|| laravel::abort_with(404, "This change was undone already, or it is too old to undo."))?;
        if let Some(prompt_entry_id) = row.prompt_entry_id
            && is_running(workspace_id, prompt_entry_id).await?
        {
            return Err(laravel::abort_with(409, "The agent is still working on this reply."));
        }
        let changes = row.changes.0.clone();
        let mockup_ids: Vec<Uuid> = changes
            .rows
            .keys()
            .filter_map(|key| key.strip_prefix("screen:")?.parse().ok())
            .collect();
        let now = snapshot(plan.id, &mockup_ids).await?;

        let mut reply = UndoneReply::default();
        take_back_items(&plan, &now, &changes, &mut reply).await?;
        take_back_screens(workspace_id, &now, &changes, &mut reply).await?;
        for key in changes.kept.iter().filter(|key| key.starts_with("screen:")) {
            if let Some(mockup) = now.get(key) {
                reply.keep(mockup);
            }
        }
        take_back_title(&mut plan, &now, &changes, &mut reply).await?;
        rebase_newer(&row).await?;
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
        synced.extend(mockup_ids.into_iter().map(|id| Change {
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
