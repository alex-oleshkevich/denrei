use std::collections::BTreeMap;

use laravel::db;
use laravel::model::update;
use laravel::str::{Uuid, uuid};
use laravel::validation::{Sometimes, Validate, invalid};
use rmcp::schemars;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use crate::actions::members::lock_workspace;
use crate::actions::plans::facts::{FactChange, NewFact, insert_fact, set_fact_trashed, update_fact};
use crate::actions::plans::grill::ask_round;
use crate::actions::plans::items::{NewItemKind, NewPlanItem, PlanItemChange, insert_item, trash_item, update_item};
use crate::actions::plans::{PlanRename, find_plan, save, save_content};
use crate::actions::projects::ProjectScope;
use crate::models::{AnswerOption, Plan, PlanItem, PlanItemKind};
use crate::sync::Action;

/// For each list of a call.
pub const MAX_ENTRIES: usize = 200;
const MAX_NAME_CHARS: usize = 64;
/// Clears the existing epic of a draft epic.
const NONE: &str = "none";

/// The short names a caller gives to what it adds, so other entries of the same call can use them.
#[derive(Default)]
pub struct Names(BTreeMap<String, Uuid>);

impl Names {
    /// An id is one that exists; anything else names something new.
    pub fn is_new(id: &str) -> bool {
        id.parse::<Uuid>().is_err()
    }

    pub fn add(&mut self, name: &str) -> laravel::Result<()> {
        if Self::is_new(name)
            && (name.is_empty()
                || name.chars().count() > MAX_NAME_CHARS
                || self.0.insert(name.to_owned(), uuid()).is_some())
        {
            invalid!(id => "Give each new item its own name of at most 64 characters.");
        }

        Ok(())
    }

    pub fn id(&self, reference: &str) -> laravel::Result<Uuid> {
        let Some(id) = self.0.get(reference).copied().or_else(|| reference.parse().ok()) else {
            let shown: String = reference.chars().take(MAX_NAME_CHARS).collect();
            invalid!(id => format!("Nothing is called '{shown}'."));
        };

        Ok(id)
    }

    pub fn added(&self) -> &BTreeMap<String, Uuid> {
        &self.0
    }
}

/// A word of a closed set, such as a kind; `message` says which words there are.
pub fn word<T: DeserializeOwned>(text: &str, message: &'static str) -> laravel::Result<T> {
    let Ok(value) = serde_json::from_value(json!(text)) else {
        invalid!(value => message);
    };

    Ok(value)
}

fn present<T>(value: Option<T>) -> Sometimes<T> {
    value.map_or(Sometimes::Missing, Sometimes::Present)
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct EpicEntry {
    /// The id of a draft epic to change or remove, or a new name of your choice to add one.
    pub id: String,
    /// Needed to add one.
    pub title: Option<String>,
    pub description: Option<String>,
    /// The id of an epic that exists, which gets the issues of this draft epic; `none` to clear.
    pub existing_epic_id: Option<String>,
    pub remove: Option<bool>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct IssueEntry {
    /// The id of a draft issue to change or remove, or a new name of your choice to add one.
    pub id: String,
    /// The draft epic of the issue, by id or by its new name; needed to add one.
    pub epic: Option<String>,
    /// Needed to add one.
    pub title: Option<String>,
    pub description: Option<String>,
    /// Replaces all criteria.
    pub criteria: Option<Vec<String>>,
    /// Later issues are not created.
    pub later: Option<bool>,
    /// Replaces all blockers: draft issues, by id or by new name.
    pub blocked_by: Option<Vec<String>>,
    pub remove: Option<bool>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FactEntry {
    /// The id of a fact to change or remove, or a new name of your choice to add one.
    pub id: String,
    /// decision, constraint, user, metric, risk or question; needed to add one.
    pub kind: Option<String>,
    /// Needed to add one.
    pub text: Option<String>,
    pub pinned: Option<bool>,
    /// For a question: 2 to 4 answers that the person chooses from. The questions with options of one call are a round
    /// of at most five, which replaces the round before it.
    pub options: Option<Vec<AnswerOption>>,
    /// For a question with options: the one you recommend, counted from 0.
    pub recommended: Option<usize>,
    pub remove: Option<bool>,
}

#[derive(Default)]
pub struct PlanWrite {
    pub title: Option<String>,
    pub epics: Vec<EpicEntry>,
    pub issues: Vec<IssueEntry>,
    pub facts: Vec<FactEntry>,
}

const FACT_KINDS: &str = "kind must be decision, constraint, user, metric, risk or question.";

async fn add_item(
    plan: &Plan,
    kind: NewItemKind,
    plan_item_id: Uuid,
    title: Option<String>,
    epic_item_id: Option<Uuid>,
) -> laravel::Result<()> {
    let input = NewPlanItem {
        kind,
        plan_item_id,
        title: title.unwrap_or_default(),
        epic_item_id,
    };
    input.validate().await?;

    insert_item(plan, &input).await
}

/// The ids that the plan has now, by what they are.
async fn live_ids(plan_id: Uuid) -> laravel::Result<Value> {
    let rows = PlanItem::query()
        .filter(
            PlanItem::plan_id.eq(plan_id)
                & PlanItem::kind.is_in([PlanItemKind::Epic, PlanItemKind::Draft, PlanItemKind::Fact])
                & PlanItem::deleted_at.is_null(),
        )
        .order_by(PlanItem::sort_order.asc())
        .order_by(PlanItem::created_at.asc())
        .order_by(PlanItem::id.asc())
        .get()
        .await?;
    let of =
        |kind: PlanItemKind| -> Vec<Uuid> { rows.iter().filter(|row| row.kind == kind).map(|row| row.id).collect() };

    Ok(json!({
        "epics": of(PlanItemKind::Epic),
        "issues": of(PlanItemKind::Draft),
        "facts": of(PlanItemKind::Fact),
    }))
}

async fn add_entries(plan: &Plan, names: &Names, write: &PlanWrite) -> laravel::Result<()> {
    for entry in write.epics.iter().filter(|entry| Names::is_new(&entry.id)) {
        add_item(plan, NewItemKind::Epic, names.id(&entry.id)?, entry.title.clone(), None).await?;
    }
    for entry in write.issues.iter().filter(|entry| Names::is_new(&entry.id)) {
        let epic_item_id = entry.epic.as_deref().map(|epic| names.id(epic)).transpose()?;
        add_item(
            plan,
            NewItemKind::Issue,
            names.id(&entry.id)?,
            entry.title.clone(),
            epic_item_id,
        )
        .await?;
    }
    for entry in write.facts.iter().filter(|entry| Names::is_new(&entry.id)) {
        let Some(kind) = &entry.kind else {
            invalid!(kind => FACT_KINDS);
        };
        let input = NewFact {
            plan_item_id: names.id(&entry.id)?,
            kind: word(kind, FACT_KINDS)?,
            text: entry.text.clone().unwrap_or_default(),
        };
        input.validate().await?;
        insert_fact(plan, &input).await?;
    }

    Ok(())
}

async fn change_epic(plan: &mut Plan, names: &Names, entry: &EpicEntry, scope: &ProjectScope) -> laravel::Result<()> {
    let existing_epic_id = match entry.existing_epic_id.as_deref() {
        None => None,
        Some(NONE) => Some(None),
        Some(id) => Some(Some(names.id(id)?)),
    };
    let change = PlanItemChange {
        title: present(entry.title.clone()),
        description: present(entry.description.clone().map(Some)),
        criteria: Sometimes::Missing,
        is_later: Sometimes::Missing,
        blocked_by: Sometimes::Missing,
        epic_item_id: Sometimes::Missing,
        epic_id: present(existing_epic_id),
        position: Sometimes::Missing,
    };
    change.validate().await?;

    update_item(plan, names.id(&entry.id)?, &change, scope).await
}

async fn change_issue(plan: &mut Plan, names: &Names, entry: &IssueEntry, scope: &ProjectScope) -> laravel::Result<()> {
    let blocked_by = entry
        .blocked_by
        .as_ref()
        .map(|blockers| {
            blockers
                .iter()
                .map(|id| names.id(id))
                .collect::<laravel::Result<Vec<_>>>()
        })
        .transpose()?;
    let epic_item_id = entry.epic.as_deref().map(|epic| names.id(epic)).transpose()?;
    let change = PlanItemChange {
        title: present(entry.title.clone()),
        description: present(entry.description.clone().map(Some)),
        criteria: present(entry.criteria.clone()),
        is_later: present(entry.later),
        blocked_by: present(blocked_by),
        epic_item_id: present(epic_item_id),
        epic_id: Sometimes::Missing,
        position: Sometimes::Missing,
    };
    change.validate().await?;

    update_item(plan, names.id(&entry.id)?, &change, scope).await
}

async fn change_entries(
    plan: &mut Plan,
    names: &Names,
    write: &PlanWrite,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    for entry in write.epics.iter().filter(|entry| !entry.remove.unwrap_or_default()) {
        change_epic(plan, names, entry, scope).await?;
    }
    for entry in write.issues.iter().filter(|entry| !entry.remove.unwrap_or_default()) {
        change_issue(plan, names, entry, scope).await?;
    }
    for entry in write.facts.iter().filter(|entry| !entry.remove.unwrap_or_default()) {
        let change = FactChange {
            kind: present(entry.kind.as_deref().map(|kind| word(kind, FACT_KINDS)).transpose()?),
            text: present(entry.text.clone()),
            is_pinned: present(entry.pinned),
        };
        change.validate().await?;
        update_fact(plan, names.id(&entry.id)?, &change).await?;
    }

    Ok(())
}

/// Issues first, so an epic removed with them in one call still finds them.
async fn remove_entries(plan: &Plan, names: &Names, write: &PlanWrite) -> laravel::Result<()> {
    let issues = write.issues.iter().filter(|entry| entry.remove.unwrap_or_default());
    let epics = write.epics.iter().filter(|entry| entry.remove.unwrap_or_default());
    for id in issues.map(|entry| &entry.id).chain(epics.map(|entry| &entry.id)) {
        trash_item(plan, names.id(id)?).await?;
    }
    for entry in write.facts.iter().filter(|entry| entry.remove.unwrap_or_default()) {
        set_fact_trashed(plan, names.id(&entry.id)?, true).await?;
    }

    Ok(())
}

/// Adds first, then changes, then removals, so entries can name each other in any order. All or nothing.
pub async fn write_plan(
    workspace_id: Uuid,
    plan_id: Uuid,
    write: PlanWrite,
    scope: &ProjectScope,
) -> laravel::Result<Value> {
    if [write.epics.len(), write.issues.len(), write.facts.len()]
        .iter()
        .any(|count| *count > MAX_ENTRIES)
    {
        invalid!(issues => "Send at most 200 epics, 200 issues and 200 facts at once.");
    }
    let mut names = Names::default();
    let ids = write.epics.iter().map(|entry| &entry.id);
    let ids = ids.chain(write.issues.iter().map(|entry| &entry.id));
    for id in ids.chain(write.facts.iter().map(|entry| &entry.id)) {
        names.add(id)?;
    }

    if let Some(title) = &write.title {
        PlanRename { title: title.clone() }.validate().await?;
    }

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        if let Some(title) = write.title.clone() {
            update!(plan { title }).await?;
        }
        add_entries(&plan, &names, &write).await?;
        change_entries(&mut plan, &names, &write, scope).await?;
        ask_round(&plan, &names, &write.facts).await?;
        remove_entries(&plan, &names, &write).await?;

        if !write.facts.is_empty() {
            save_content(tx, &mut plan, "plan_facts").await?;
        }
        if write.title.is_some() || !write.epics.is_empty() || !write.issues.is_empty() {
            save(tx, &mut plan, Action::Update).await?;
        }
        let mut reply = live_ids(plan.id).await?;
        reply["ids"] = json!(names.added());

        Ok(reply)
    })
    .await
}
