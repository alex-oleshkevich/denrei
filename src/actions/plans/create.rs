use std::collections::{HashMap, HashSet};

use laravel::db;
use laravel::model::update;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{Sometimes, invalid};
use serde::Serialize;

use crate::actions::agent_memories::{NewMemory, create_memory, delete_memory};
use crate::actions::criteria::{CriteriaChanges, NewCriterion, change_criteria};
use crate::actions::epics::{NewEpic, create_epic, set_epic_deleted_at};
use crate::actions::issues::{NewIssue, create_issue, set_deleted_at};
use crate::actions::members::lock_workspace;
use crate::actions::mockups::links::link_issue_mockups;
use crate::actions::plans::carried::{epic_description, flow_of, issue_description};
use crate::actions::plans::facts::fact_rows;
use crate::actions::plans::{PlanView, find_plan, linked_issues, move_plan, plan_rows, plan_view, save};
use crate::actions::projects::{ProjectScope, find_project};
use crate::actions::relations::{RequestedKind, add_relation};
use crate::models::{
    AcceptanceCriterion, Activity, AgentMemory, AgentMemoryKind, Epic, FactKind, Hue, Issue, IssueType, Plan, PlanItem,
    PlanItemKind, SavedMemory,
};
use crate::sync::Action;

const HUES: [Hue; 9] = [
    Hue::Blue,
    Hue::Teal,
    Hue::Green,
    Hue::Amber,
    Hue::Orange,
    Hue::Red,
    Hue::Pink,
    Hue::Purple,
    Hue::Indigo,
];
const KEPT_NAME_CHARS: usize = 60;

pub struct CreateChoices {
    pub project_id: Uuid,
    pub release_id: Option<Uuid>,
    /// The decisions that become project memories.
    pub memory_fact_ids: Vec<Uuid>,
}

#[derive(Serialize)]
pub struct CreatedPlan {
    #[serde(flatten)]
    plan: PlanView,
    /// What this press made, for Undo to name; nothing when it made nothing.
    batch: Option<i64>,
}

#[derive(Serialize)]
pub struct UndoneCreate {
    #[serde(flatten)]
    plan: PlanView,
    /// What stays because somebody worked on it since Create.
    kept: Vec<String>,
}

struct CreateRun<'a> {
    workspace_id: Uuid,
    user_id: Uuid,
    project_id: Uuid,
    release_id: Option<Uuid>,
    scope: &'a ProjectScope,
}

impl CreateRun<'_> {
    async fn epic(&self, row: &PlanItem, description: String, used_hues: &mut Vec<Hue>) -> laravel::Result<Uuid> {
        let hue = HUES
            .into_iter()
            .min_by_key(|hue| used_hues.iter().filter(|used| *used == hue).count())
            .unwrap_or(Hue::Blue);
        used_hues.push(hue);
        let input = NewEpic {
            title: row.body.title.clone(),
            description: Some(description),
            lead_id: None,
            start_date: None,
            target_date: None,
            hue,
        };

        Ok(create_epic(self.workspace_id, self.user_id, self.project_id, input)
            .await?
            .epic_id)
    }

    async fn issue(&self, row: &PlanItem, description: String, epic_id: Uuid) -> laravel::Result<Uuid> {
        let input = NewIssue {
            title: row.body.title.clone(),
            description: Some(description),
            r#type: IssueType::Task,
            status_id: None,
            priority: None,
            assignee_id: None,
            delegate_id: None,
            reporter_id: None,
            parent_id: None,
            epic_id: Sometimes::Present(Some(epic_id)),
            release_id: self
                .release_id
                .map_or(Sometimes::Missing, |id| Sometimes::Present(Some(id))),
            late_fix: None,
            app_ids: None,
        };
        let issue_id = create_issue(self.workspace_id, self.user_id, self.project_id, input, self.scope)
            .await?
            .issue_id;
        if !row.body.criteria.is_empty() {
            let add = row
                .body
                .criteria
                .iter()
                .map(|text| NewCriterion {
                    text: text.clone(),
                    status: None,
                    position: None,
                    evidence_url: None,
                    evidence_reference_id: None,
                    evidence_note: None,
                })
                .collect();
            let changes = CriteriaChanges {
                add,
                ..CriteriaChanges::default()
            };
            change_criteria(self.workspace_id, self.user_id, self.project_id, issue_id, changes).await?;
        }

        Ok(issue_id)
    }

    /// Turns each arrow with a new end into a blocker. A blocker without an issue, or in the trash, is left out.
    async fn relations(&self, rows: &[PlanItem], made: &HashMap<Uuid, Uuid>) -> laravel::Result<()> {
        let issue_ids: HashMap<Uuid, Uuid> = rows
            .iter()
            .filter(|row| row.kind == PlanItemKind::Draft && row.deleted_at.is_none())
            .filter_map(|row| Some((row.id, made.get(&row.id).copied().or(row.issue_id)?)))
            .collect();
        let trashed: HashSet<Uuid> = Issue::query()
            .filter(Issue::id.is_in(issue_ids.values().copied().collect::<Vec<_>>()) & Issue::deleted_at.is_not_null())
            .pluck(Issue::id)
            .await?
            .into_iter()
            .collect();
        for arrow in rows.iter().filter(|row| row.deleted_at.is_none()) {
            let (Some(from_id), Some(to_id)) = (arrow.from_id, arrow.to_id) else {
                continue;
            };
            let (Some(&blocker), Some(&blocked)) = (issue_ids.get(&from_id), issue_ids.get(&to_id)) else {
                continue;
            };
            let is_new = made.contains_key(&from_id) || made.contains_key(&to_id);
            if !is_new || trashed.contains(&blocker) || trashed.contains(&blocked) {
                continue;
            }
            add_relation(
                self.workspace_id,
                self.user_id,
                self.project_id,
                blocked,
                RequestedKind::BlockedBy,
                blocker,
                self.scope,
            )
            .await?;
        }

        Ok(())
    }

    /// The ticked decisions as project memories: the fact row and its new memory.
    async fn memories(&self, facts: &[PlanItem], fact_ids: &[Uuid]) -> laravel::Result<HashMap<Uuid, Uuid>> {
        let mut memories = HashMap::new();
        for row in facts.iter().filter(|row| fact_ids.contains(&row.id)) {
            let Some(fact) = row
                .body
                .fact
                .as_ref()
                .filter(|fact| fact.kind == FactKind::Decision && fact.memory.is_none())
            else {
                continue;
            };
            let input = NewMemory {
                text: fact.text.clone(),
                kind: AgentMemoryKind::Decision,
                is_pinned: None,
                supersedes_memory_id: None,
                source_issue_id: None,
                source_comment_id: None,
                source_epic_id: None,
            };
            let memory = create_memory(self.workspace_id, self.user_id, self.project_id, input).await?;
            memories.insert(row.id, memory.memory_id);
        }

        Ok(memories)
    }
}

/// One transaction with the plan row locked, so a second press waits and then finds everything made.
async fn lock_plan(workspace_id: Uuid, plan_id: Uuid, scope: &ProjectScope) -> laravel::Result<Plan> {
    lock_workspace(workspace_id).await?;
    Plan::query()
        .filter(Plan::id.eq(plan_id))
        .lock_for_update()
        .first()
        .await?;

    find_plan(workspace_id, plan_id, scope, false).await
}

/// Each row names the issue or epic it became, and the batch.
async fn name_made(
    rows: &mut [PlanItem],
    made: &HashMap<Uuid, Uuid>,
    made_epics: &HashMap<Uuid, Uuid>,
    filled: &HashSet<Uuid>,
    batch: i64,
) -> laravel::Result<()> {
    for row in rows {
        let mut body = row.body.clone();
        if let Some(&issue_id) = made.get(&row.id) {
            body.0.made_at = Some(batch);
            update!(row {
                body,
                issue_id: Some(issue_id),
            })
            .await?;
        } else if let Some(&epic_id) = made_epics.get(&row.id) {
            body.0.made_at = Some(batch);
            update!(row {
                body,
                epic_id: Some(epic_id),
            })
            .await?;
        } else if filled.contains(&row.id) && body.0.made_at.is_none() {
            body.0.made_at = Some(batch);
            body.0.is_picked = true;
            update!(row { body }).await?;
        }
    }

    Ok(())
}

/// Each saved decision names its memory and the batch that made it.
async fn name_memories(facts: &mut [PlanItem], memories: &HashMap<Uuid, Uuid>, batch: i64) -> laravel::Result<()> {
    for row in facts {
        let Some(&memory_id) = memories.get(&row.id) else {
            continue;
        };
        let mut body = row.body.clone();
        if let Some(fact) = &mut body.0.fact {
            fact.memory = Some(SavedMemory { memory_id, batch });
        }
        update!(row { body }).await?;
    }

    Ok(())
}

pub async fn create_from_plan(
    workspace_id: Uuid,
    user_id: Uuid,
    plan_id: Uuid,
    choices: CreateChoices,
    scope: &ProjectScope,
) -> laravel::Result<CreatedPlan> {
    let project_id = choices.project_id;

    db::transaction(async |tx| {
        let mut plan = lock_plan(workspace_id, plan_id, scope).await?;
        if !scope.allows(project_id) || find_project(workspace_id, project_id).await?.is_none() {
            invalid!(project_id => "The project does not exist in this workspace.");
        }
        let mut rows = plan_rows(&plan).await?;
        // What exists already stays in its project: made issues and linked epics.
        let has_project = rows
            .iter()
            .any(|row| row.issue_id.is_some() || (row.epic_id.is_some() && row.deleted_at.is_none()));
        if has_project && plan.project_id != Some(project_id) {
            invalid!(project_id => "This plan's epics and issues are in another project.");
        }

        let is_draft = |row: &PlanItem| row.kind == PlanItemKind::Draft && row.deleted_at.is_none();
        let is_new_draft = |row: &PlanItem| is_draft(row) && row.issue_id.is_none() && !row.body.is_later;
        let draft_ids: HashSet<Uuid> = rows.iter().filter(|row| is_draft(row)).map(|row| row.id).collect();
        let mut facts = fact_rows(&plan).await?;
        facts.retain(|row| row.deleted_at.is_none());
        let flow = flow_of(&plan).await?;
        let run = CreateRun {
            workspace_id,
            user_id,
            project_id,
            release_id: choices.release_id,
            scope,
        };
        let mut used_hues: Vec<Hue> = Epic::query()
            .filter(Epic::project_id.eq(project_id) & Epic::deleted_at.is_null())
            .pluck(Epic::hue)
            .await?;

        let mut made: HashMap<Uuid, Uuid> = HashMap::new();
        let mut made_epics: HashMap<Uuid, Uuid> = HashMap::new();
        let mut filled: HashSet<Uuid> = HashSet::new();
        for epic_row in rows
            .iter()
            .filter(|row| row.kind == PlanItemKind::Epic && row.deleted_at.is_none())
        {
            let drafts: Vec<&PlanItem> = rows
                .iter()
                .filter(|row| row.epic_item_id == Some(epic_row.id) && is_new_draft(row))
                .collect();
            if drafts.is_empty() {
                continue;
            }
            let epic_id = match epic_row.epic_id {
                Some(epic_id) => epic_id,
                None => {
                    let description =
                        epic_description(&epic_row.body.description, &facts, &draft_ids, flow.as_deref())?;
                    let epic_id = run.epic(epic_row, description, &mut used_hues).await?;
                    made_epics.insert(epic_row.id, epic_id);
                    epic_id
                }
            };
            // Create leaves the text of an epic that exists, so its issues ask the general questions.
            let takes_general_questions = epic_row.epic_id.is_some();
            for draft in drafts {
                let description = issue_description(draft, &facts, &draft_ids, takes_general_questions)?;
                let issue_id = run.issue(draft, description, epic_id).await?;
                link_issue_mockups(tx, workspace_id, issue_id, &draft.body.mockup_ids).await?;
                made.insert(draft.id, issue_id);
            }
            filled.insert(epic_row.id);
        }
        if made.is_empty() {
            let plan = plan_view(plan).await?;
            return Ok(CreatedPlan { plan, batch: None });
        }

        // A removed row keeps its link for Undo, but not to an epic of a project the plan leaves.
        if plan.project_id != Some(project_id) {
            PlanItem::query()
                .filter(PlanItem::plan_id.eq(plan.id) & PlanItem::deleted_at.is_not_null())
                .update()
                .epic_id(None::<Uuid>)
                .await?;
        }
        run.relations(&rows, &made).await?;
        move_plan(tx, &mut plan, project_id).await?;
        let memories = run.memories(&facts, &choices.memory_fact_ids).await?;

        // Taken after every write, so whatever happens to these issues from now on has a later time.
        let batch = Timestamp::from(laravel::now()).as_microsecond();
        name_made(&mut rows, &made, &made_epics, &filled, batch).await?;
        name_memories(&mut facts, &memories, batch).await?;
        save(tx, &mut plan, Action::Update).await?;

        let plan = plan_view(plan).await?;
        Ok(CreatedPlan {
            plan,
            batch: Some(batch),
        })
    })
    .await
}

/// The issues that somebody changed, commented on or added to since.
async fn changed_issues(issue_ids: Vec<Uuid>, since: Timestamp) -> laravel::Result<HashSet<Uuid>> {
    let active = Activity::query()
        .filter(Activity::issue_id.is_in(issue_ids.clone()) & Activity::created_at.gt(since))
        .pluck(Activity::issue_id)
        .await?;
    // Reordering criteria writes no activity.
    let reordered = AcceptanceCriterion::query()
        .filter(AcceptanceCriterion::issue_id.is_in(issue_ids.clone()) & AcceptanceCriterion::updated_at.gt(since))
        .pluck(AcceptanceCriterion::issue_id)
        .await?;
    // A new sub-issue writes its activity on itself.
    let parents = Issue::query()
        .filter(Issue::parent_id.is_in(issue_ids) & Issue::deleted_at.is_null())
        .pluck(Issue::parent_id)
        .await?;

    Ok(active.into_iter().chain(parents).flatten().chain(reordered).collect())
}

/// An epic that somebody changed, commented on or put other work into since.
async fn is_epic_in_use(epic_id: Uuid, since: Timestamp) -> laravel::Result<bool> {
    let has_issues = Issue::query()
        .filter(Issue::epic_id.eq(epic_id) & Issue::deleted_at.is_null())
        .exists()
        .await?;

    Ok(has_issues
        || Activity::query()
            .filter(Activity::epic_id.eq(epic_id) & Activity::created_at.gt(since))
            .exists()
            .await?)
}

/// Deletes the memories that these decisions made, and returns the names of the ones changed since.
async fn take_back_memories(
    workspace_id: Uuid,
    facts: &mut [PlanItem],
    since: Timestamp,
) -> laravel::Result<Vec<String>> {
    let mut kept = Vec::new();
    for row in facts {
        let mut body = row.body.clone();
        let Some(fact) = &mut body.0.fact else { continue };
        let Some(saved) = fact.memory.take() else { continue };
        let memory =
            AgentMemory::first_where(AgentMemory::workspace_id.eq(workspace_id) & AgentMemory::id.eq(saved.memory_id))
                .await?;
        if let Some(memory) = memory {
            if memory.updated_at > since {
                let text: String = memory.text.chars().take(KEPT_NAME_CHARS).collect();
                kept.push(format!("the memory “{text}”"));
                continue;
            }
            delete_memory(workspace_id, memory.project_id, memory.id).await?;
        }
        update!(row { body }).await?;
    }

    Ok(kept)
}

/// Takes back what one press of Create made. What somebody worked on since stays, linked and named.
pub async fn undo_create(
    workspace_id: Uuid,
    user_id: Uuid,
    plan_id: Uuid,
    batch: i64,
    scope: &ProjectScope,
) -> laravel::Result<UndoneCreate> {
    db::transaction(async |tx| {
        let mut plan = lock_plan(workspace_id, plan_id, scope).await?;
        let rows = plan_rows(&plan).await?;
        let (mut drafts, mut epic_rows): (Vec<PlanItem>, Vec<PlanItem>) = rows
            .iter()
            .filter(|row| row.body.made_at == Some(batch))
            .cloned()
            .partition(|row| row.kind == PlanItemKind::Draft);
        let mut facts = fact_rows(&plan).await?;
        facts.retain(|row| {
            let memory = row.body.fact.as_ref().and_then(|fact| fact.memory);
            memory.is_some_and(|memory| memory.batch == batch)
        });
        let mut kept = Vec::new();
        if drafts.is_empty() && epic_rows.is_empty() && facts.is_empty() {
            let plan = plan_view(plan).await?;
            return Ok(UndoneCreate { plan, kept });
        }
        let since = Timestamp::from_microsecond(batch)?;
        let trashed_at = || Some(Timestamp::from(laravel::now()));

        let issue_ids: Vec<Uuid> = drafts.iter().filter_map(|row| row.issue_id).collect();
        let changed = changed_issues(issue_ids.clone(), since).await?;
        let issues = Issue::query()
            .filter(Issue::workspace_id.eq(workspace_id) & Issue::id.is_in(issue_ids))
            .get()
            .await?;
        let mut kept_issue_ids = Vec::new();
        for issue in issues.into_iter().filter(|issue| issue.deleted_at.is_none()) {
            if changed.contains(&issue.id) {
                kept_issue_ids.push(issue.id);
                continue;
            }
            set_deleted_at(workspace_id, user_id, issue.project_id, issue.id, trashed_at(), true).await?;
        }
        let linked = linked_issues(workspace_id, kept_issue_ids.clone()).await?;
        kept.extend(
            kept_issue_ids
                .iter()
                .filter_map(|id| linked.get(id))
                .map(|issue| issue.key.clone()),
        );

        let is_kept = |row: &PlanItem| row.issue_id.is_some_and(|id| kept_issue_ids.contains(&id));
        drafts.retain(|row| !is_kept(row));
        let undone: HashSet<Uuid> = drafts.iter().map(|row| row.id).collect();
        // The sections that still hold a created issue after this.
        let sections_with_issues: HashSet<Uuid> = rows
            .iter()
            .filter(|row| row.issue_id.is_some() && !undone.contains(&row.id))
            .filter_map(|row| row.epic_item_id)
            .collect();
        for row in &mut drafts {
            let mut body = row.body.clone();
            body.0.made_at = None;
            update!(row {
                body,
                issue_id: None::<Uuid>,
            })
            .await?;
        }

        for row in &mut epic_rows {
            let mut body = row.body.clone();
            let mut epic_id = row.epic_id;
            if body.0.is_picked {
                if sections_with_issues.contains(&row.id) {
                    continue;
                }
                body.0.is_picked = false;
            } else if let Some(made_id) = epic_id {
                let epic = Epic::find_or_fail(made_id).await?;
                if epic.deleted_at.is_none() {
                    // It stays linked, so a later Create fills it.
                    if is_epic_in_use(epic.id, since).await? {
                        let title: String = epic.title.chars().take(KEPT_NAME_CHARS).collect();
                        kept.push(format!("the epic “{title}”"));
                        continue;
                    }
                    set_epic_deleted_at(workspace_id, user_id, epic.project_id, epic.id, trashed_at()).await?;
                }
                epic_id = None;
            }
            body.0.made_at = None;
            update!(row { body, epic_id }).await?;
        }

        kept.extend(take_back_memories(workspace_id, &mut facts, since).await?);
        save(tx, &mut plan, Action::Update).await?;

        let plan = plan_view(plan).await?;
        Ok(UndoneCreate { plan, kept })
    })
    .await
}
