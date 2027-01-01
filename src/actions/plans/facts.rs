use std::collections::{HashMap, HashSet};

use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{Sometimes, invalid};
use serde::Serialize;

use crate::actions::members::lock_workspace;
use crate::actions::plans::{find_plan, save_content};
use crate::actions::projects::ProjectScope;
use crate::models::{FactBody, FactKind, FactSource, Plan, PlanItem, PlanItemBody, PlanItemKind, SessionEntry, User};
use crate::rules::{NoHiddenCharacters, is_hidden};

/// The trashed ones count too, so deleting and adding again stays bounded.
const MAX_FACTS_PER_PLAN: usize = 500;
const MODEL: &str = "plan_facts";
const MAX_QUESTION_ISSUES: usize = 50;
const MAX_URL_CHARS: usize = 2048;
const SOURCE_TITLE_CHARS: usize = 60;

#[laravel::input]
#[validate(authenticated)]
pub struct NewFact {
    #[validate(required)]
    pub plan_item_id: Uuid,
    #[validate(required)]
    pub kind: FactKind,
    #[validate(required, max_length(1000), NoHiddenCharacters)]
    pub text: String,
    pub source: Option<FactSource>,
    pub issue_item_ids: Option<Vec<Uuid>>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct FactChange {
    pub kind: Sometimes<FactKind>,
    #[validate(required, max_length(1000), NoHiddenCharacters)]
    pub text: Sometimes<String>,
    pub is_pinned: Sometimes<bool>,
    pub source: Option<FactSource>,
    pub issue_item_ids: Sometimes<Vec<Uuid>>,
}

#[derive(Serialize)]
pub struct FactView {
    plan_item_id: Uuid,
    kind: FactKind,
    text: String,
    is_pinned: bool,
    source: Option<SourceView>,
    /// For a question: the draft issues it blocks.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    issue_item_ids: Vec<Uuid>,
    is_saved_as_memory: bool,
    created_at: Timestamp,
}

#[derive(Serialize)]
#[serde(untagged)]
enum SourceView {
    Message {
        entry_id: Uuid,
        session_id: Uuid,
        label: String,
    },
    Page {
        url: String,
        title: String,
    },
}

/// The drafts a question names, which must be drafts of this plan.
async fn checked_issue_items(plan: &Plan, issue_item_ids: &[Uuid]) -> laravel::Result<Vec<Uuid>> {
    let wanted: HashSet<Uuid> = issue_item_ids.iter().copied().collect();
    let found = PlanItem::query()
        .filter(
            PlanItem::workspace_id.eq(plan.workspace_id)
                & PlanItem::plan_id.eq(plan.id)
                & PlanItem::kind.eq(PlanItemKind::Draft)
                & PlanItem::deleted_at.is_null()
                & PlanItem::id.is_in(wanted.iter().copied().collect::<Vec<_>>()),
        )
        .count()
        .await?;
    if wanted.len() > MAX_QUESTION_ISSUES || found != wanted.len() as u64 {
        invalid!(issue_item_ids => "Choose at most 50 draft issues of this plan.");
    }

    Ok(wanted.into_iter().collect())
}

/// A message of this plan's chat, or a web page. The address is text from outside.
async fn checked_source(plan: &Plan, source: &FactSource) -> laravel::Result<FactSource> {
    match (source.entry_id, &source.url) {
        (Some(entry_id), None) => {
            let found = db::query!(
                "SELECT 1 FROM session_entries e JOIN agent_sessions s ON s.id = e.session_id AND s.workspace_id = e.workspace_id \
                 LEFT JOIN session_entries p ON e.kind = 'reply' AND p.id = (e.body ->> 'prompt_entry_id')::uuid
                    AND p.workspace_id = e.workspace_id AND p.session_id = e.session_id AND p.kind = 'prompt'
                 CROSS JOIN LATERAL (
                    SELECT CASE WHEN e.kind = 'reply' AND jsonb_exists(e.body, 'prompt_entry_id') THEN p.body ELSE e.body END AS body
                 ) snapshot
                 WHERE e.workspace_id = {plan.workspace_id} AND e.id = {entry_id} AND e.kind IN ('prompt', 'reply')
                 AND snapshot.body IS NOT NULL AND
                 CASE
                    WHEN snapshot.body ->> 'attached_plan_id' IS NOT NULL THEN snapshot.body ->> 'attached_plan_id'
                    WHEN jsonb_exists(snapshot.body, 'context_plan_id') THEN snapshot.body ->> 'context_plan_id'
                    WHEN snapshot.body ->> 'page_id' IS NOT NULL THEN NULL
                    ELSE s.plan_id::text
                 END = {plan.id}::uuid::text"
            )
            .scalar::<i32>()
            .await?;
            if found.is_none() {
                invalid!(source => "Choose a message of this plan's chat.");
            }
        }
        (None, Some(url)) => {
            let is_web = ["http://", "https://"].iter().any(|scheme| url.starts_with(scheme));
            let is_plain = url
                .chars()
                .all(|character| !character.is_whitespace() && !is_hidden(character));
            if !is_web || !is_plain || url.chars().count() > MAX_URL_CHARS {
                invalid!(source => "Give an http or https address of at most 2048 characters.");
            }
        }
        _ => invalid!(source => "Give a message of the chat or a web address."),
    }

    Ok(source.clone())
}

/// The session of each chat message, and what its chip says: who wrote it and how it starts.
async fn chat_messages(workspace_id: Uuid, entry_ids: Vec<Uuid>) -> laravel::Result<HashMap<Uuid, (Uuid, String)>> {
    if entry_ids.is_empty() {
        return Ok(HashMap::new());
    }
    let entries = SessionEntry::query()
        .filter(SessionEntry::workspace_id.eq(workspace_id) & SessionEntry::id.is_in(entry_ids))
        .get()
        .await?;
    let authors: HashMap<Uuid, String> = User::query()
        .filter(User::id.is_in(entries.iter().filter_map(|entry| entry.author_id).collect::<Vec<_>>()))
        .get()
        .await?
        .into_iter()
        .map(|user| (user.id, user.name))
        .collect();

    Ok(entries
        .into_iter()
        .map(|entry| {
            let author = entry
                .author_id
                .and_then(|id| authors.get(&id))
                .map_or("Agent", String::as_str);
            let words: Vec<&str> = entry.body["text"]
                .as_str()
                .unwrap_or_default()
                .split_whitespace()
                .collect();
            let start: String = words.join(" ").chars().take(SOURCE_TITLE_CHARS).collect();

            (entry.id, (entry.session_id, format!("{author}: {start}")))
        })
        .collect())
}

/// A source whose message is gone is left out.
fn source_view(source: FactSource, messages: &HashMap<Uuid, (Uuid, String)>) -> Option<SourceView> {
    if let Some(entry_id) = source.entry_id {
        let (session_id, label) = messages.get(&entry_id)?.clone();
        return Some(SourceView::Message {
            entry_id,
            session_id,
            label,
        });
    }
    let url = source.url?;
    let address = url.split_once("://").map_or(url.as_str(), |(_, address)| address);
    let title = address.trim_end_matches('/').chars().take(SOURCE_TITLE_CHARS).collect();

    Some(SourceView::Page { url, title })
}

pub(super) async fn fact_rows(plan: &Plan) -> laravel::Result<Vec<PlanItem>> {
    PlanItem::query()
        .filter(
            PlanItem::workspace_id.eq(plan.workspace_id)
                & PlanItem::plan_id.eq(plan.id)
                & PlanItem::kind.eq(PlanItemKind::Fact),
        )
        .order_by(PlanItem::created_at.asc())
        .order_by(PlanItem::id.asc())
        .get()
        .await
}

pub async fn facts_view(plan: &Plan, scope: &ProjectScope) -> laravel::Result<Vec<FactView>> {
    let facts: Vec<(Uuid, Timestamp, FactBody)> = fact_rows(plan)
        .await?
        .into_iter()
        .filter(|row| row.deleted_at.is_none())
        .filter_map(|row| Some((row.id, row.created_at, row.body.0.fact?)))
        .collect();
    let entry_ids: Vec<Uuid> = facts
        .iter()
        .filter_map(|(_, _, fact)| fact.source.as_ref()?.entry_id)
        .collect();
    let mut messages = chat_messages(plan.workspace_id, entry_ids).await?;
    // A project-limited key reads no chat, whose agent reaches further than the key does.
    if matches!(scope, ProjectScope::Only(_)) {
        for (_, label) in messages.values_mut() {
            "Chat message".clone_into(label);
        }
    }

    Ok(facts
        .into_iter()
        .map(|(plan_item_id, created_at, fact)| FactView {
            plan_item_id,
            kind: fact.kind,
            text: fact.text,
            is_pinned: fact.is_pinned,
            source: fact.source.and_then(|source| source_view(source, &messages)),
            issue_item_ids: fact.issue_item_ids,
            is_saved_as_memory: fact.memory.is_some(),
            created_at,
        })
        .collect())
}

pub async fn add_fact(
    workspace_id: Uuid,
    plan_id: Uuid,
    input: NewFact,
    scope: &ProjectScope,
) -> laravel::Result<Vec<FactView>> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let mut rows = fact_rows(&plan).await?;
        insert_fact(&plan, &input, &mut rows).await?;
        save_content(tx, &mut plan, MODEL).await?;

        facts_view(&plan, scope).await
    })
    .await
}

/// The write of `add_fact`, for a caller that holds the workspace lock and records the change itself.
/// `rows` are the fact rows of the plan, and stay what the database has.
pub(super) async fn insert_fact(plan: &Plan, input: &NewFact, rows: &mut Vec<PlanItem>) -> laravel::Result<()> {
    if rows.len() >= MAX_FACTS_PER_PLAN {
        invalid!(text => "This plan has too many facts.");
    }
    if PlanItem::query()
        .filter(PlanItem::id.eq(input.plan_item_id))
        .exists()
        .await?
    {
        invalid!(plan_item_id => "This id is already used.");
    }
    let source = match &input.source {
        Some(source) => Some(checked_source(plan, source).await?),
        None => None,
    };
    let issue_item_ids = input.issue_item_ids.as_deref().unwrap_or_default();
    let fact = FactBody {
        kind: input.kind,
        text: input.text.clone(),
        is_pinned: false,
        source,
        issue_item_ids: checked_issue_items(plan, issue_item_ids).await?,
        memory: None,
    };
    let row = create!(PlanItem {
        id: input.plan_item_id,
        workspace_id: plan.workspace_id,
        plan_id: plan.id,
        kind: PlanItemKind::Fact,
        body: db::Json(PlanItemBody {
            fact: Some(fact),
            ..PlanItemBody::default()
        }),
    })
    .await?;
    rows.push(row);

    Ok(())
}

pub async fn change_fact(
    workspace_id: Uuid,
    plan_id: Uuid,
    item_id: Uuid,
    change: FactChange,
    scope: &ProjectScope,
) -> laravel::Result<Vec<FactView>> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let mut rows = fact_rows(&plan).await?;
        update_fact(&plan, item_id, &change, &mut rows).await?;
        save_content(tx, &mut plan, MODEL).await?;

        facts_view(&plan, scope).await
    })
    .await
}

/// The write of `change_fact`, for a caller that holds the workspace lock and records the change itself.
pub(super) async fn update_fact(
    plan: &Plan,
    item_id: Uuid,
    change: &FactChange,
    rows: &mut [PlanItem],
) -> laravel::Result<()> {
    let row = rows
        .iter_mut()
        .find(|row| row.id == item_id && row.deleted_at.is_none())
        .ok_or_else(|| laravel::abort(404))?;
    let mut body = row.body.clone();
    if let Some(fact) = &mut body.0.fact {
        fact.kind = change.kind.present().copied().unwrap_or(fact.kind);
        if let Some(text) = change.text.present() {
            fact.text = text.clone();
        }
        fact.is_pinned = change.is_pinned.present().copied().unwrap_or(fact.is_pinned);
        if let Some(source) = &change.source {
            fact.source = Some(checked_source(plan, source).await?);
        }
        if let Some(issue_item_ids) = change.issue_item_ids.present() {
            fact.issue_item_ids = checked_issue_items(plan, issue_item_ids).await?;
        }
    }
    update!(row { body }).await?;

    Ok(())
}

/// Deletes softly, or brings back what was deleted.
pub async fn set_fact_deleted(
    workspace_id: Uuid,
    plan_id: Uuid,
    item_id: Uuid,
    is_deleted: bool,
    scope: &ProjectScope,
) -> laravel::Result<Vec<FactView>> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let mut rows = fact_rows(&plan).await?;
        if set_fact_trashed(item_id, is_deleted, &mut rows).await? {
            save_content(tx, &mut plan, MODEL).await?;
        }

        facts_view(&plan, scope).await
    })
    .await
}

/// Whether it changed anything.
pub(super) async fn set_fact_trashed(item_id: Uuid, is_deleted: bool, rows: &mut [PlanItem]) -> laravel::Result<bool> {
    let row = rows
        .iter_mut()
        .find(|row| row.id == item_id)
        .ok_or_else(|| laravel::abort(404))?;
    if row.deleted_at.is_some() == is_deleted {
        return Ok(false);
    }
    let deleted_at: Option<Timestamp> = is_deleted.then(|| laravel::now().into());
    update!(row { deleted_at }).await?;

    Ok(true)
}
