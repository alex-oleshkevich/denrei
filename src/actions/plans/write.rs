use std::collections::BTreeMap;

use laravel::db::{self, Transaction};
use laravel::model::update;
use laravel::str::{Uuid, uuid};
use laravel::validation::{Sometimes, Validate, invalid};
use rmcp::schemars;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use crate::actions::members::lock_workspace;
use crate::actions::plans::facts::{FactChange, NewFact, fact_rows, insert_fact, set_fact_trashed, update_fact};
use crate::actions::plans::grill::ask_round;
use crate::actions::plans::items::{NewItemKind, NewPlanItem, PlanItemChange, change_row, insert_item, trash_item};
use crate::actions::plans::{PlanUpdate, find_plan, move_plan, plan_rows, save, save_content};
use crate::actions::projects::ProjectScope;
use crate::models::{AnswerOption, FactSource, Plan, PlanItem, PlanItemKind};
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
    /// Where it came from: an http or https address, or the id of a message of this plan's chat.
    pub source: Option<String>,
    /// For a question: the draft issues that wait for its answer, by id or by new name. With none it goes to the epic.
    pub issue_item_ids: Option<Vec<String>>,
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

fn fact_source(source: &str) -> FactSource {
    match source.parse() {
        Ok(entry_id) => FactSource {
            entry_id: Some(entry_id),
            url: None,
        },
        Err(_) => FactSource {
            entry_id: None,
            url: Some(source.to_owned()),
        },
    }
}

fn ids_of(names: &Names, references: Option<&Vec<String>>) -> laravel::Result<Option<Vec<Uuid>>> {
    references
        .map(|references| references.iter().map(|id| names.id(id)).collect())
        .transpose()
}

async fn add_item(
    plan: &Plan,
    rows: &mut Vec<PlanItem>,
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

    insert_item(plan, &input, rows).await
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

/// The outline rows and the fact rows of the plan, read once for the whole call and kept up to date.
struct Rows {
    outline: Vec<PlanItem>,
    facts: Vec<PlanItem>,
}

async fn add_entries(plan: &Plan, names: &Names, write: &PlanWrite, rows: &mut Rows) -> laravel::Result<()> {
    for entry in write.epics.iter().filter(|entry| Names::is_new(&entry.id)) {
        let title = entry.title.clone();
        add_item(
            plan,
            &mut rows.outline,
            NewItemKind::Epic,
            names.id(&entry.id)?,
            title,
            None,
        )
        .await?;
    }
    for entry in write.issues.iter().filter(|entry| Names::is_new(&entry.id)) {
        let epic_item_id = entry.epic.as_deref().map(|epic| names.id(epic)).transpose()?;
        add_item(
            plan,
            &mut rows.outline,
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
            source: entry.source.as_deref().map(fact_source),
            issue_item_ids: ids_of(names, entry.issue_item_ids.as_ref())?,
        };
        input.validate().await?;
        insert_fact(plan, &input, &mut rows.facts).await?;
    }

    Ok(())
}

async fn change_epic(
    tx: &mut Transaction<'_>,
    plan: &mut Plan,
    rows: &mut Vec<PlanItem>,
    names: &Names,
    entry: &EpicEntry,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    let existing_epic_id = match entry.existing_epic_id.as_deref() {
        None => None,
        Some(NONE) => Some(None),
        Some(id) => Some(Some(names.id(id)?)),
    };
    let change = PlanItemChange {
        title: present(entry.title.clone()),
        description: present(entry.description.clone().map(Some)),
        criteria: Sometimes::Missing,
        criterion: None,
        is_later: Sometimes::Missing,
        blocked_by: Sometimes::Missing,
        blockers: None,
        epic_item_id: Sometimes::Missing,
        epic_id: present(existing_epic_id),
        position: Sometimes::Missing,
    };
    change.validate().await?;
    if let Some(project_id) = change_row(plan, rows, names.id(&entry.id)?, &change, scope).await? {
        move_plan(tx, plan, project_id).await?;
    }

    Ok(())
}

async fn change_issue(
    plan: &Plan,
    rows: &mut Vec<PlanItem>,
    names: &Names,
    entry: &IssueEntry,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    let blocked_by = ids_of(names, entry.blocked_by.as_ref())?;
    let epic_item_id = entry.epic.as_deref().map(|epic| names.id(epic)).transpose()?;
    let change = PlanItemChange {
        title: present(entry.title.clone()),
        description: present(entry.description.clone().map(Some)),
        criteria: present(entry.criteria.clone()),
        criterion: None,
        is_later: present(entry.later),
        blocked_by: present(blocked_by),
        blockers: None,
        epic_item_id: present(epic_item_id),
        epic_id: Sometimes::Missing,
        position: Sometimes::Missing,
    };
    change.validate().await?;
    change_row(plan, rows, names.id(&entry.id)?, &change, scope).await?;

    Ok(())
}

async fn change_entries(
    tx: &mut Transaction<'_>,
    plan: &mut Plan,
    names: &Names,
    write: &PlanWrite,
    rows: &mut Rows,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    for entry in write.epics.iter().filter(|entry| !entry.remove.unwrap_or_default()) {
        change_epic(tx, plan, &mut rows.outline, names, entry, scope).await?;
    }
    for entry in write.issues.iter().filter(|entry| !entry.remove.unwrap_or_default()) {
        change_issue(plan, &mut rows.outline, names, entry, scope).await?;
    }
    for entry in write.facts.iter().filter(|entry| !entry.remove.unwrap_or_default()) {
        let change = FactChange {
            kind: present(entry.kind.as_deref().map(|kind| word(kind, FACT_KINDS)).transpose()?),
            text: present(entry.text.clone()),
            is_pinned: present(entry.pinned),
            source: entry.source.as_deref().map(fact_source),
            issue_item_ids: present(ids_of(names, entry.issue_item_ids.as_ref())?),
        };
        change.validate().await?;
        update_fact(plan, names.id(&entry.id)?, &change, &mut rows.facts).await?;
    }

    Ok(())
}

/// Issues first, so an epic removed with them in one call still finds them.
async fn remove_entries(plan: &Plan, names: &Names, write: &PlanWrite, rows: &mut Rows) -> laravel::Result<()> {
    let issues = write.issues.iter().filter(|entry| entry.remove.unwrap_or_default());
    let epics = write.epics.iter().filter(|entry| entry.remove.unwrap_or_default());
    for id in issues.map(|entry| &entry.id).chain(epics.map(|entry| &entry.id)) {
        trash_item(plan, &mut rows.outline, names.id(id)?).await?;
    }
    for entry in write.facts.iter().filter(|entry| entry.remove.unwrap_or_default()) {
        set_fact_trashed(names.id(&entry.id)?, true, &mut rows.facts).await?;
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
        let title = Sometimes::Present(title.clone());
        PlanUpdate {
            title,
            project_id: None,
        }
        .validate()
        .await?;
    }

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        if let Some(title) = write.title.clone() {
            update!(plan { title }).await?;
        }
        let mut rows = Rows {
            outline: plan_rows(&plan).await?,
            facts: fact_rows(&plan).await?,
        };
        add_entries(&plan, &names, &write, &mut rows).await?;
        change_entries(tx, &mut plan, &names, &write, &mut rows, scope).await?;
        ask_round(&names, &write.facts, &mut rows.facts).await?;
        remove_entries(&plan, &names, &write, &mut rows).await?;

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
