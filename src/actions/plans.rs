pub mod board;
mod carried;
pub mod create;
pub mod draw;
pub mod facts;
pub mod grill;
pub mod items;
pub mod note;
mod placement;
pub mod replies;
pub mod scratchpad;
pub mod write;

use std::collections::{HashMap, HashSet};

use laravel::db::{self, Transaction};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{Sometimes, invalid};
use serde::Serialize;

use crate::actions::agent_sessions::{MemberRef, NewSession, start_session};
use crate::actions::members::lock_workspace;
use crate::actions::mockups::move_plan_mockups;
use crate::actions::projects::{ProjectScope, ProjectView, ensure_project, find_project, projects_by_id};
use crate::models::{
    AgentSession, Epic, Hue, Issue, IssueRelation, Plan, PlanItem, PlanItemKind, Project, RelationKind, Status,
    StatusCategory, User,
};
use crate::rules::{NoHiddenCharacters, strip_hidden_characters};
use crate::sync::{Action, Change, record_change};

const MAX_LISTED_PLANS: u64 = 500;
const PROMPT_TITLE_CHARS: usize = 60;
const UNTITLED: &str = "New plan";

#[derive(Serialize)]
pub struct PlanSummary {
    plan_id: Uuid,
    title: String,
    project: Option<ProjectView>,
    owner: MemberRef,
    is_created: bool,
    updated_at: Timestamp,
}

#[derive(Serialize)]
pub struct PlanView {
    #[serde(flatten)]
    summary: PlanSummary,
    session_id: Option<Uuid>,
    epics: Vec<PlanEpicView>,
    issues: Vec<PlanIssueView>,
}

#[derive(Serialize)]
struct PlanEpicView {
    plan_item_id: Uuid,
    title: String,
    description: String,
    epic: Option<LinkedEpic>,
}

#[derive(Serialize)]
struct LinkedEpic {
    epic_id: Uuid,
    project_key: String,
    hue: Hue,
}

#[derive(Serialize)]
struct PlanIssueView {
    plan_item_id: Uuid,
    epic_item_id: Uuid,
    title: String,
    description: String,
    criteria: Vec<String>,
    is_later: bool,
    blocked_by: Vec<Uuid>,
    issue: Option<LinkedIssue>,
}

#[derive(Clone, Serialize)]
struct LinkedIssue {
    issue_id: Uuid,
    key: String,
    status: LinkedStatus,
    #[serde(skip)]
    project_id: Uuid,
    #[serde(skip)]
    title: String,
    #[serde(skip)]
    is_trashed: bool,
}

#[derive(Clone, Serialize)]
struct LinkedStatus {
    name: String,
    category: StatusCategory,
}

/// A plan the key may not see answers like one that does not exist.
pub async fn find_plan(
    workspace_id: Uuid,
    plan_id: Uuid,
    scope: &ProjectScope,
    is_trashed: bool,
) -> laravel::Result<Plan> {
    Plan::first_where(Plan::workspace_id.eq(workspace_id) & Plan::id.eq(plan_id))
        .await?
        .filter(|plan| plan.deleted_at.is_some() == is_trashed && scope.allows_home(plan.project_id))
        .ok_or_else(|| laravel::abort(404))
}

/// Epics, drafts and blocker arrows, the trashed rows too, in outline order.
async fn plan_rows(plan: &Plan) -> laravel::Result<Vec<PlanItem>> {
    PlanItem::query()
        .filter(
            PlanItem::workspace_id.eq(plan.workspace_id)
                & PlanItem::plan_id.eq(plan.id)
                & PlanItem::kind.is_in([PlanItemKind::Epic, PlanItemKind::Draft, PlanItemKind::Arrow]),
        )
        .order_by(PlanItem::sort_order.asc())
        .order_by(PlanItem::created_at.asc())
        .order_by(PlanItem::id.asc())
        .get()
        .await
}

async fn plan_summaries(workspace_id: Uuid, plans: Vec<Plan>) -> laravel::Result<Vec<PlanSummary>> {
    let project_ids: Vec<Uuid> = plans.iter().filter_map(|plan| plan.project_id).collect();
    let projects = projects_by_id(workspace_id, project_ids).await?;
    let owners: HashMap<Uuid, String> = User::query()
        .filter(User::id.is_in(plans.iter().map(|plan| plan.created_by).collect::<Vec<_>>()))
        .get()
        .await?
        .into_iter()
        .map(|user| (user.id, user.name))
        .collect();
    let created: HashSet<Uuid> = PlanItem::query()
        .filter(
            PlanItem::plan_id.is_in(plans.iter().map(|plan| plan.id).collect::<Vec<_>>())
                & PlanItem::issue_id.is_not_null(),
        )
        .distinct()
        .pluck(PlanItem::plan_id)
        .await?
        .into_iter()
        .collect();

    Ok(plans
        .into_iter()
        .map(|plan| PlanSummary {
            plan_id: plan.id,
            title: plan.title,
            project: plan.project_id.and_then(|id| projects.get(&id)).map(ProjectView::from),
            owner: MemberRef {
                user_id: plan.created_by,
                name: owners.get(&plan.created_by).cloned().unwrap_or_default(),
            },
            is_created: created.contains(&plan.id),
            updated_at: plan.updated_at,
        })
        .collect())
}

pub async fn list_plans(workspace_id: Uuid, scope: &ProjectScope) -> laravel::Result<Vec<PlanSummary>> {
    let plans = Plan::query()
        .filter(Plan::workspace_id.eq(workspace_id) & Plan::deleted_at.is_null())
        .filter(scope.project_ids().map(|ids| Plan::project_id.is_in(ids)))
        .order_by(Plan::updated_at.desc())
        .order_by(Plan::id.desc())
        .limit(MAX_LISTED_PLANS)
        .get()
        .await?;

    plan_summaries(workspace_id, plans).await
}

async fn linked_epics(rows: &[PlanItem]) -> laravel::Result<HashMap<Uuid, Epic>> {
    let ids: Vec<Uuid> = rows.iter().filter_map(|row| row.epic_id).collect();
    let epics = Epic::query().filter(Epic::id.is_in(ids)).get().await?;

    Ok(epics.into_iter().map(|epic| (epic.id, epic)).collect())
}

async fn linked_issues(workspace_id: Uuid, ids: Vec<Uuid>) -> laravel::Result<HashMap<Uuid, LinkedIssue>> {
    let issues = Issue::query()
        .filter(Issue::workspace_id.eq(workspace_id) & Issue::id.is_in(ids))
        .get()
        .await?;
    let statuses: HashMap<Uuid, Status> = Status::query()
        .filter(Status::id.is_in(issues.iter().map(|issue| issue.status_id).collect::<Vec<_>>()))
        .get()
        .await?
        .into_iter()
        .map(|status| (status.id, status))
        .collect();
    let projects: HashMap<Uuid, Project> =
        projects_by_id(workspace_id, issues.iter().map(|issue| issue.project_id).collect()).await?;

    Ok(issues
        .into_iter()
        .filter_map(|issue| {
            let status = statuses.get(&issue.status_id)?;
            let project = projects.get(&issue.project_id)?;
            let linked = LinkedIssue {
                issue_id: issue.id,
                key: format!("{}-{}", project.key, issue.number),
                status: LinkedStatus {
                    name: status.name.clone(),
                    category: status.category,
                },
                project_id: issue.project_id,
                title: issue.title,
                is_trashed: issue.deleted_at.is_some(),
            };

            Some((issue.id, linked))
        })
        .collect())
}

/// The blockers of each draft. Once both ends are issues, their relation says it and the arrow no longer counts.
async fn blockers_of(live: &[&PlanItem], live_issue_ids: &HashSet<Uuid>) -> laravel::Result<HashMap<Uuid, Vec<Uuid>>> {
    let drafts = || live.iter().filter(|row| row.kind == PlanItemKind::Draft);
    let draft_ids: HashSet<Uuid> = drafts().map(|row| row.id).collect();
    let created: HashMap<Uuid, Uuid> = drafts().filter_map(|row| Some((row.id, row.issue_id?))).collect();

    let mut blockers: HashMap<Uuid, Vec<Uuid>> = HashMap::new();
    for arrow in live.iter().filter(|row| row.kind == PlanItemKind::Arrow) {
        if let (Some(from_id), Some(to_id)) = (arrow.from_id, arrow.to_id)
            && draft_ids.contains(&from_id)
            && !(created.contains_key(&from_id) && created.contains_key(&to_id))
        {
            blockers.entry(to_id).or_default().push(from_id);
        }
    }

    let rows_of: HashMap<Uuid, Uuid> = created
        .into_iter()
        .filter(|(_, issue_id)| live_issue_ids.contains(issue_id))
        .map(|(row_id, issue_id)| (issue_id, row_id))
        .collect();
    if rows_of.is_empty() {
        return Ok(blockers);
    }
    let issue_ids: Vec<Uuid> = rows_of.keys().copied().collect();
    let relations = IssueRelation::query()
        .filter(
            IssueRelation::kind.eq(RelationKind::Blocks)
                & IssueRelation::issue_id.is_in(issue_ids.clone())
                & IssueRelation::related_issue_id.is_in(issue_ids),
        )
        .order_by(IssueRelation::created_at.asc())
        .get()
        .await?;
    for relation in relations {
        if let (Some(&from_id), Some(&to_id)) =
            (rows_of.get(&relation.issue_id), rows_of.get(&relation.related_issue_id))
        {
            blockers.entry(to_id).or_default().push(from_id);
        }
    }

    Ok(blockers)
}

pub async fn plan_view(plan: Plan) -> laravel::Result<PlanView> {
    let workspace_id = plan.workspace_id;
    let rows = plan_rows(&plan).await?;
    let epics = linked_epics(&rows).await?;
    let issues = linked_issues(workspace_id, rows.iter().filter_map(|row| row.issue_id).collect()).await?;
    let projects = projects_by_id(workspace_id, epics.values().map(|epic| epic.project_id).collect()).await?;
    let session_id = AgentSession::query()
        .filter(AgentSession::workspace_id.eq(workspace_id) & AgentSession::plan_id.eq(plan.id))
        .order_by(AgentSession::started_at.desc())
        .value(AgentSession::id)
        .await?;

    let live: Vec<&PlanItem> = rows.iter().filter(|row| row.deleted_at.is_none()).collect();
    let epic_item_ids: HashSet<Uuid> = live
        .iter()
        .filter(|row| row.kind == PlanItemKind::Epic)
        .map(|row| row.id)
        .collect();
    let live_issue_ids = issues
        .values()
        .filter(|issue| !issue.is_trashed)
        .map(|issue| issue.issue_id)
        .collect();
    let mut blockers = blockers_of(&live, &live_issue_ids).await?;

    let epic_views = live
        .iter()
        .filter(|row| row.kind == PlanItemKind::Epic)
        .map(|row| {
            let epic = row.epic_id.and_then(|epic_id| epics.get(&epic_id));

            PlanEpicView {
                plan_item_id: row.id,
                // A linked epic shows its own text; the row keeps the draft's for when the link goes.
                title: epic.map_or(&row.body.title, |epic| &epic.title).clone(),
                description: epic.map_or(&row.body.description, |epic| &epic.description).clone(),
                epic: epic.and_then(|epic| {
                    Some(LinkedEpic {
                        epic_id: epic.id,
                        project_key: projects.get(&epic.project_id)?.key.clone(),
                        hue: epic.hue,
                    })
                }),
            }
        })
        .collect();
    // A draft whose epic was purged has no place in the outline.
    let issue_views = live
        .iter()
        .filter(|row| row.kind == PlanItemKind::Draft)
        .filter_map(|row| {
            let epic_item_id = row.epic_item_id.filter(|id| epic_item_ids.contains(id))?;

            let issue = row.issue_id.and_then(|id| issues.get(&id).cloned());

            Some(PlanIssueView {
                plan_item_id: row.id,
                epic_item_id,
                title: issue.as_ref().map_or(&row.body.title, |issue| &issue.title).clone(),
                description: row.body.description.clone(),
                criteria: row.body.criteria.clone(),
                is_later: row.body.is_later,
                blocked_by: blockers.remove(&row.id).unwrap_or_default(),
                issue,
            })
        })
        .collect();
    let summary = plan_summaries(workspace_id, vec![plan]).await?.remove(0);

    Ok(PlanView {
        summary,
        session_id,
        epics: epic_views,
        issues: issue_views,
    })
}

pub(crate) fn plan_change(plan_id: Uuid, action: Action) -> Change {
    Change {
        model: "plans",
        id: plan_id,
        action,
    }
}

/// The last step of every write: the plan counts as changed and open tabs hear about it.
async fn save(tx: &mut Transaction<'_>, plan: &mut Plan, action: Action) -> laravel::Result<()> {
    update!(plan {
        updated_at: laravel::now()
    })
    .await?;
    record_change(tx, plan.workspace_id, &[plan_change(plan.id, action)]).await?;

    Ok(())
}

/// For a project that a person chose: it has to be one they reach, and what exists already stays in its project.
async fn ensure_can_move(
    plan: &Plan,
    rows: &[PlanItem],
    project_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    if !scope.allows(project_id) || find_project(plan.workspace_id, project_id).await?.is_none() {
        invalid!(project_id => "The project does not exist in this workspace.");
    }
    let has_project = rows
        .iter()
        .any(|row| row.issue_id.is_some() || (row.epic_id.is_some() && row.deleted_at.is_none()));
    if has_project && plan.project_id != Some(project_id) {
        invalid!(project_id => "This plan's epics and issues are in another project.");
    }

    Ok(())
}

pub(crate) async fn pin_waiting_prompts(plan: &Plan) -> laravel::Result<()> {
    let workspace_id = plan.workspace_id;
    let plan_id = plan.id;
    let project_id = plan.project_id;
    db::query!(
        "UPDATE session_entries e SET body = e.body || jsonb_build_object('plan_project_id', {project_id}::uuid)
         FROM agent_sessions s
         WHERE s.workspace_id = {workspace_id} AND s.plan_id = {plan_id} AND s.provider_id IS NOT NULL
           AND e.workspace_id = s.workspace_id AND e.session_id = s.id AND e.kind = 'prompt' AND e.sent_at IS NULL
           AND e.body -> 'plan_project_id' IS NULL AND e.body -> 'context_plan_id' IS NULL
           AND e.body -> 'page_id' IS NULL"
    )
    .statement()
    .await?;

    Ok(())
}

/// Runner chats follow the plan's repository. An Assistant keeps its conversation scope.
async fn move_plan(tx: &mut Transaction<'_>, plan: &mut Plan, project_id: Uuid) -> laravel::Result<()> {
    if plan.project_id == Some(project_id) {
        return Ok(());
    }
    pin_waiting_prompts(plan).await?;
    // A removed row keeps its link for Undo, but not to an epic of a project the plan leaves.
    PlanItem::query()
        .filter(PlanItem::plan_id.eq(plan.id) & PlanItem::deleted_at.is_not_null())
        .update()
        .epic_id(None::<Uuid>)
        .await?;
    let mut changes = move_plan_mockups(tx, plan, project_id).await?;
    let session_ids: Vec<Uuid> = AgentSession::query()
        .filter(
            AgentSession::workspace_id.eq(plan.workspace_id)
                & AgentSession::plan_id.eq(plan.id)
                & AgentSession::provider_id.is_null(),
        )
        .pluck(AgentSession::id)
        .await?;
    AgentSession::query()
        .filter(AgentSession::id.is_in(session_ids.clone()))
        .update()
        .project_id(Some(project_id))
        .await?;
    changes.extend(session_ids.into_iter().map(|id| Change {
        model: "agent_sessions",
        id,
        action: Action::Update,
    }));
    update!(plan {
        project_id: Some(project_id)
    })
    .await?;
    record_change(tx, plan.workspace_id, &changes).await?;

    Ok(())
}

/// `save` for a write to one tab of a plan. Only the views of that tab and the list of plans hear about it.
pub(crate) async fn save_content(
    tx: &mut Transaction<'_>,
    plan: &mut Plan,
    model: &'static str,
) -> laravel::Result<i64> {
    update!(plan {
        updated_at: laravel::now()
    })
    .await?;
    let change = Change {
        model,
        id: plan.id,
        action: Action::Update,
    };

    record_change(tx, plan.workspace_id, &[change]).await
}

pub struct NewPlan {
    pub project_id: Option<Uuid>,
    /// The plan's chat starts with it; without one the plan has no session.
    pub session: Option<NewSession>,
}

pub(crate) async fn insert_draft(
    workspace_id: Uuid,
    user_id: Uuid,
    project_id: Option<Uuid>,
    text: &str,
) -> laravel::Result<Plan> {
    let first_line = text.lines().map(str::trim).find(|line| !line.is_empty());
    let title: String = first_line
        .map(|line| strip_hidden_characters(line).chars().take(PROMPT_TITLE_CHARS).collect())
        .filter(|title: &String| !title.is_empty())
        .unwrap_or_else(|| UNTITLED.to_owned());

    if let Some(project_id) = project_id {
        ensure_project(workspace_id, project_id).await?;
    }

    create!(Plan {
        workspace_id,
        project_id,
        title,
        created_by: user_id,
    })
    .await
}

pub async fn create_plan(workspace_id: Uuid, user_id: Uuid, input: NewPlan) -> laravel::Result<PlanView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let text = input.session.as_ref().map_or("", |session| session.text.as_str());
        let mut plan = insert_draft(workspace_id, user_id, input.project_id, text).await?;
        if let Some(session) = input.session {
            let session = NewSession {
                plan_id: Some(plan.id),
                ..session
            };
            start_session(workspace_id, user_id, session).await?;
        }
        save(tx, &mut plan, Action::Insert).await?;

        plan_view(plan).await
    })
    .await
}

pub async fn start_plan_session(
    workspace_id: Uuid,
    user_id: Uuid,
    plan_id: Uuid,
    session: NewSession,
) -> laravel::Result<PlanView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, &ProjectScope::All, false).await?;
        let has_chat = AgentSession::query()
            .filter(
                AgentSession::workspace_id.eq(workspace_id)
                    & AgentSession::plan_id.eq(plan.id)
                    & AgentSession::closed_at.is_null(),
            )
            .exists()
            .await?;
        if has_chat {
            return Err(laravel::abort_with(409, "This plan already has a chat."));
        }
        let session = NewSession {
            plan_id: Some(plan.id),
            project_id: plan.project_id.or(session.project_id),
            ..session
        };
        start_session(workspace_id, user_id, session).await?;
        save(tx, &mut plan, Action::Update).await?;

        plan_view(plan).await
    })
    .await
}

#[laravel::input]
#[validate(authenticated)]
pub struct PlanUpdate {
    #[validate(required, max_length(255), NoHiddenCharacters)]
    pub title: Sometimes<String>,
    pub project_id: Option<Uuid>,
}

/// An issue added to a plan without a name put it in an epic without a name.
async fn name_unnamed_epics(plan: &Plan, title: &str) -> laravel::Result<()> {
    let is_unnamed =
        |row: &PlanItem| row.kind == PlanItemKind::Epic && row.epic_id.is_none() && row.body.title == UNTITLED;
    for mut row in plan_rows(plan).await?.into_iter().filter(is_unnamed) {
        let mut body = row.body.clone();
        title.clone_into(&mut body.title);
        update!(row { body }).await?;
    }

    Ok(())
}

pub async fn update_plan(
    workspace_id: Uuid,
    plan_id: Uuid,
    input: PlanUpdate,
    scope: &ProjectScope,
) -> laravel::Result<PlanView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        if let Some(project_id) = input.project_id {
            ensure_can_move(&plan, &plan_rows(&plan).await?, project_id, scope).await?;
            move_plan(tx, &mut plan, project_id).await?;
        }
        if let Sometimes::Present(title) = input.title {
            if plan.title == UNTITLED {
                name_unnamed_epics(&plan, &title).await?;
            }
            update!(plan { title }).await?;
        }
        save(tx, &mut plan, Action::Update).await?;

        plan_view(plan).await
    })
    .await
}

pub async fn set_plan_deleted(
    workspace_id: Uuid,
    plan_id: Uuid,
    is_deleted: bool,
    scope: &ProjectScope,
) -> laravel::Result<PlanView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, !is_deleted).await?;
        let deleted_at: Option<Timestamp> = is_deleted.then(|| laravel::now().into());
        update!(plan { deleted_at }).await?;
        let action = if is_deleted { Action::Delete } else { Action::Insert };
        save(tx, &mut plan, action).await?;

        plan_view(plan).await
    })
    .await
}
