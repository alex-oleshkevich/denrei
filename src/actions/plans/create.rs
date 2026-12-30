use std::collections::{HashMap, HashSet};

use laravel::db;
use laravel::model::update;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{Sometimes, invalid};

use crate::actions::criteria::{CriteriaChanges, NewCriterion, change_criteria};
use crate::actions::epics::{NewEpic, create_epic, set_epic_deleted_at};
use crate::actions::issues::{NewIssue, create_issue, set_deleted_at};
use crate::actions::members::lock_workspace;
use crate::actions::plans::{PlanView, find_plan, plan_rows, plan_view, save};
use crate::actions::projects::{ProjectScope, find_project};
use crate::actions::relations::{RequestedKind, add_relation};
use crate::models::{Epic, Hue, Issue, IssueType, Plan, PlanItem, PlanItemKind};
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

struct CreateRun<'a> {
    workspace_id: Uuid,
    user_id: Uuid,
    project_id: Uuid,
    release_id: Option<Uuid>,
    scope: &'a ProjectScope,
    made_at: i64,
}

impl CreateRun<'_> {
    async fn epic(&self, row: &PlanItem, used_hues: &mut Vec<Hue>) -> laravel::Result<Uuid> {
        let hue = HUES
            .into_iter()
            .min_by_key(|hue| used_hues.iter().filter(|used| *used == hue).count())
            .unwrap_or(Hue::Blue);
        used_hues.push(hue);
        let input = NewEpic {
            title: row.body.title.clone(),
            description: Some(row.body.description.clone()),
            lead_id: None,
            start_date: None,
            target_date: None,
            hue,
        };

        Ok(create_epic(self.workspace_id, self.user_id, self.project_id, input)
            .await?
            .epic_id)
    }

    async fn issue(&self, row: &PlanItem, epic_id: Uuid) -> laravel::Result<Uuid> {
        let input = NewIssue {
            title: row.body.title.clone(),
            description: Some(row.body.description.clone()),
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

pub async fn create_from_plan(
    workspace_id: Uuid,
    user_id: Uuid,
    plan_id: Uuid,
    project_id: Uuid,
    release_id: Option<Uuid>,
    scope: &ProjectScope,
) -> laravel::Result<PlanView> {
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

        let is_new_draft = |row: &PlanItem| {
            row.kind == PlanItemKind::Draft && row.deleted_at.is_none() && row.issue_id.is_none() && !row.body.is_later
        };
        let run = CreateRun {
            workspace_id,
            user_id,
            project_id,
            release_id,
            scope,
            made_at: Timestamp::from(laravel::now()).as_microsecond(),
        };
        let mut used_hues: Vec<Hue> = Epic::query()
            .filter(Epic::project_id.eq(project_id) & Epic::deleted_at.is_null())
            .pluck(Epic::hue)
            .await?;
        let mut made: HashMap<Uuid, Uuid> = HashMap::new();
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
                    let epic_id = run.epic(epic_row, &mut used_hues).await?;
                    let mut body = epic_row.body.clone();
                    body.0.made_at = Some(run.made_at);
                    let mut row = epic_row.clone();
                    update!(row {
                        body,
                        epic_id: Some(epic_id),
                    })
                    .await?;
                    epic_id
                }
            };
            for draft in drafts {
                made.insert(draft.id, run.issue(draft, epic_id).await?);
            }
        }
        if made.is_empty() {
            return plan_view(plan).await;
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
        for row in &mut rows {
            if let Some(&issue_id) = made.get(&row.id) {
                let mut body = row.body.clone();
                body.0.made_at = Some(run.made_at);
                update!(row {
                    body,
                    issue_id: Some(issue_id),
                })
                .await?;
            }
        }
        update!(plan {
            project_id: Some(project_id)
        })
        .await?;
        save(tx, &mut plan, Action::Update).await?;

        plan_view(plan).await
    })
    .await
}

/// Takes back what the last press of Create made, and nothing a person picked or added.
pub async fn undo_create(
    workspace_id: Uuid,
    user_id: Uuid,
    plan_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<PlanView> {
    db::transaction(async |tx| {
        let mut plan = lock_plan(workspace_id, plan_id, scope).await?;
        let rows = plan_rows(&plan).await?;
        let Some(last) = rows.iter().filter_map(|row| row.body.made_at).max() else {
            return plan_view(plan).await;
        };
        let (mut drafts, mut epic_rows): (Vec<PlanItem>, Vec<PlanItem>) = rows
            .into_iter()
            .filter(|row| row.body.made_at == Some(last))
            .partition(|row| row.kind == PlanItemKind::Draft);
        let trashed_at = || Some(Timestamp::from(laravel::now()));

        let issues = Issue::query()
            .filter(
                Issue::workspace_id.eq(workspace_id)
                    & Issue::id.is_in(drafts.iter().filter_map(|row| row.issue_id).collect::<Vec<_>>()),
            )
            .get()
            .await?;
        for issue in issues {
            set_deleted_at(workspace_id, user_id, issue.project_id, issue.id, trashed_at(), true).await?;
        }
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
            let mut epic_id = row.epic_id;
            if let Some(made_id) = epic_id {
                let has_other_issues = Issue::query()
                    .filter(Issue::epic_id.eq(made_id) & Issue::deleted_at.is_null())
                    .exists()
                    .await?;
                // An epic that got other issues stays, and stays linked so a later Create fills it.
                if !has_other_issues {
                    let epic = Epic::find_or_fail(made_id).await?;
                    set_epic_deleted_at(workspace_id, user_id, epic.project_id, epic.id, trashed_at()).await?;
                    epic_id = None;
                }
            }
            let mut body = row.body.clone();
            body.0.made_at = None;
            update!(row { body, epic_id }).await?;
        }
        save(tx, &mut plan, Action::Update).await?;

        plan_view(plan).await
    })
    .await
}
