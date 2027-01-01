use std::collections::{HashMap, HashSet};

use laravel::db::{self, Transaction, col};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::activity::{field_changes, record_activity};
use crate::actions::agent_sessions::start_delegated_session;
use crate::actions::epics::{epic_changes, epic_write_changes};
use crate::actions::files::claim_body_files;
use crate::actions::links::{LinkSource, link_page_titles, write_links};
use crate::actions::members::lock_workspace;
use crate::actions::projects::{ProjectScope, find_project, find_project_by_key};
use crate::actions::pull_requests::delete_orphaned_pull_requests;
use crate::actions::relations::related_issue_changes;
use crate::actions::releases::{release_change, release_scope_activity};
use crate::actions::trash::TRASH_RETENTION_DAYS;
use crate::models::{
    App, Epic, Issue, IssueApp, IssueLabel, IssueRelation, IssueType, Label, Project, Release, ReleaseStage,
    ReleaseStatus, Status, StatusCategory, User, UserKind, WorkspaceMember,
};
use crate::rules::{NoHiddenCharacters, strip_hidden_characters};
use crate::sync::{Action, Change, record_change};

const OPEN_CATEGORIES: &[&str] = &["backlog", "unstarted", "started"];
const UNSTARTED_CATEGORIES: &[&str] = &["backlog", "unstarted"];

pub(crate) fn is_open() -> db::Condition {
    in_categories(OPEN_CATEGORIES)
}

pub(crate) fn is_ready() -> db::Condition {
    in_categories(UNSTARTED_CATEGORIES) & !open_blocker(&ProjectScope::All)
}

pub(crate) fn is_blocked(scope: &ProjectScope) -> db::Condition {
    is_open() & open_blocker(scope)
}

fn open_blocker(scope: &ProjectScope) -> db::Condition {
    let categories = OPEN_CATEGORIES.join(",");
    let (is_all, project_ids) = scope.sql_args();
    db::raw!(
        "EXISTS (SELECT 1 FROM issue_relations r JOIN issues b ON b.id = r.issue_id JOIN statuses s ON s.id = b.status_id
                 WHERE r.related_issue_id = issues.id AND r.kind = 'blocks' AND b.workspace_id = issues.workspace_id
                   AND b.deleted_at IS NULL AND s.category = ANY(string_to_array({categories}, ','))
                   AND ({is_all} OR b.project_id = ANY(string_to_array({project_ids}, ',')::uuid[])))"
    )
    .into()
}

fn in_categories(categories: &[&str]) -> db::Condition {
    let categories = categories.join(",");
    db::raw!("EXISTS (SELECT 1 FROM statuses s WHERE s.id = issues.status_id AND s.category = ANY(string_to_array({categories}, ',')))")
        .into()
}

#[laravel::input]
pub struct LateFix {
    #[validate(max_length(500))]
    pub reason: Option<String>,
}

impl LateFix {
    fn plain_reason(&self) -> Option<String> {
        let words: Vec<&str> = self.reason.as_deref()?.split_whitespace().collect();
        Some(strip_hidden_characters(&words.join(" "))).filter(|reason| !reason.is_empty())
    }
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewIssue {
    #[validate(required, max_length(255), NoHiddenCharacters)]
    pub title: String,
    #[validate(max_length(100000))]
    pub description: Option<String>,
    pub r#type: IssueType,
    pub status_id: Option<Uuid>,
    #[validate(min_value(0), max_value(4))]
    pub priority: Option<i16>,
    pub assignee_id: Option<Uuid>,
    pub delegate_id: Option<Uuid>,
    pub reporter_id: Option<Uuid>,
    pub parent_id: Option<Uuid>,
    pub epic_id: Sometimes<Option<Uuid>>,
    pub release_id: Sometimes<Option<Uuid>>,
    pub late_fix: Option<LateFix>,
    pub app_ids: Option<Vec<Uuid>>,
}

#[laravel::input]
#[derive(Default)]
#[validate(authenticated)]
pub struct IssueChange {
    #[validate(required, max_length(255), NoHiddenCharacters)]
    pub title: Sometimes<String>,
    #[validate(max_length(100000))]
    pub description: Sometimes<Option<String>>,
    pub r#type: Sometimes<IssueType>,
    pub status_id: Sometimes<Uuid>,
    #[validate(min_value(0), max_value(4))]
    pub priority: Sometimes<i16>,
    pub assignee_id: Sometimes<Option<Uuid>>,
    pub delegate_id: Sometimes<Option<Uuid>>,
    pub reporter_id: Sometimes<Uuid>,
    pub parent_id: Sometimes<Option<Uuid>>,
    pub epic_id: Sometimes<Option<Uuid>>,
    pub release_id: Sometimes<Option<Uuid>>,
    pub late_fix: Option<LateFix>,
    pub app_ids: Sometimes<Vec<Uuid>>,
}

#[derive(Serialize)]
pub struct IssueView {
    pub issue_id: Uuid,
    project_id: Uuid,
    number: i32,
    r#type: IssueType,
    title: String,
    description: String,
    status_id: Uuid,
    priority: i16,
    assignee_id: Option<Uuid>,
    delegate_id: Option<Uuid>,
    reporter_id: Uuid,
    parent_id: Option<Uuid>,
    epic_id: Option<Uuid>,
    release_id: Option<Uuid>,
    app_ids: Vec<Uuid>,
    pub label_ids: Vec<Uuid>,
    created_at: Timestamp,
    updated_at: Timestamp,
    deleted_at: Option<Timestamp>,
}

impl IssueView {
    fn new(issue: &Issue, label_ids: Vec<Uuid>, release_id: Option<Uuid>, app_ids: Vec<Uuid>) -> Self {
        Self {
            issue_id: issue.id,
            project_id: issue.project_id,
            number: issue.number,
            r#type: issue.r#type,
            title: issue.title.clone(),
            description: issue.description.clone(),
            status_id: issue.status_id,
            priority: issue.priority,
            assignee_id: issue.assignee_id,
            delegate_id: issue.delegate_id,
            reporter_id: issue.reporter_id,
            parent_id: issue.parent_id,
            epic_id: issue.epic_id,
            release_id,
            app_ids,
            label_ids,
            created_at: issue.created_at,
            updated_at: issue.updated_at,
            deleted_at: issue.deleted_at,
        }
    }
}

async fn issue_label_ids(issue_ids: Vec<Uuid>) -> laravel::Result<HashMap<Uuid, Vec<Uuid>>> {
    let live_label_ids = db::table("labels").select(["id"]).filter(col("deleted_at").is_null());
    let rows = IssueLabel::query()
        .filter(IssueLabel::issue_id.is_in(issue_ids) & IssueLabel::label_id.is_in(live_label_ids))
        .order_by(IssueLabel::label_id.asc())
        .get()
        .await?;
    let mut by_issue: HashMap<Uuid, Vec<Uuid>> = HashMap::new();
    for row in rows {
        by_issue.entry(row.issue_id).or_default().push(row.label_id);
    }
    Ok(by_issue)
}

pub async fn issue_views(issues: &[Issue]) -> laravel::Result<Vec<IssueView>> {
    let issue_ids: Vec<Uuid> = issues.iter().map(|issue| issue.id).collect();
    let epic_ids: Vec<Uuid> = issues.iter().filter_map(|issue| issue.epic_id).collect();
    let trashed_epic_ids: Vec<Uuid> = Epic::query()
        .filter(Epic::id.is_in(epic_ids) & Epic::deleted_at.is_not_null())
        .pluck(Epic::id)
        .await?;
    let parent_ids: Vec<Uuid> = issues.iter().filter_map(|issue| issue.parent_id).collect();
    let trashed_parent_ids: Vec<Uuid> = Issue::query()
        .filter(Issue::id.is_in(parent_ids) & Issue::deleted_at.is_not_null())
        .pluck(Issue::id)
        .await?;
    let mut by_issue = issue_label_ids(issue_ids.clone()).await?;

    let release_ids: Vec<Uuid> = issues.iter().filter_map(|issue| issue.release_id).collect();
    let trashed_releases: HashSet<Uuid> = Release::query()
        .filter(Release::id.is_in(release_ids) & Release::deleted_at.is_not_null())
        .pluck(Release::id)
        .await?
        .into_iter()
        .collect();
    let app_rows = IssueApp::query()
        .filter(IssueApp::issue_id.is_in(issue_ids))
        .order_by(IssueApp::app_id.asc())
        .get()
        .await?;
    let mut apps_by_issue: HashMap<Uuid, Vec<Uuid>> = HashMap::new();
    for row in app_rows {
        apps_by_issue.entry(row.issue_id).or_default().push(row.app_id);
    }

    Ok(issues
        .iter()
        .map(|issue| {
            let mut view = IssueView::new(
                issue,
                by_issue.remove(&issue.id).unwrap_or_default(),
                issue.release_id.filter(|id| !trashed_releases.contains(id)),
                apps_by_issue.remove(&issue.id).unwrap_or_default(),
            );
            if issue.epic_id.is_some_and(|epic_id| trashed_epic_ids.contains(&epic_id)) {
                view.epic_id = None;
            }
            if issue
                .parent_id
                .is_some_and(|parent_id| trashed_parent_ids.contains(&parent_id))
            {
                view.parent_id = None;
            }

            view
        })
        .collect())
}

pub async fn issue_view(issue: &Issue) -> laravel::Result<IssueView> {
    let mut views = issue_views(std::slice::from_ref(issue)).await?;

    Ok(views.remove(0))
}

#[derive(Serialize)]
pub struct Person {
    pub user_id: Uuid,
    pub name: String,
}

pub const PRIORITY_NAMES: [&str; 5] = ["none", "urgent", "high", "medium", "low"];

#[derive(Serialize)]
pub struct EpicRef {
    pub epic_id: Uuid,
    pub title: String,
}

#[derive(Clone, db::FromRow, Serialize)]
pub struct ReleaseRef {
    pub release_id: Uuid,
    pub version: String,
    pub name: Option<String>,
    #[serde(skip)]
    project_id: Uuid,
}

#[derive(db::FromRow)]
struct IssueApps {
    issue_id: Uuid,
    names: db::Json<Vec<String>>,
}

#[derive(Serialize)]
pub struct IssueSummary {
    pub key: String,
    pub title: String,
    pub r#type: IssueType,
    pub status: String,
    pub priority: &'static str,
    pub assignee: Option<Person>,
    pub delegate: Option<Person>,
    pub labels: Vec<String>,
    pub epic: Option<EpicRef>,
    pub release: Option<ReleaseRef>,
    pub apps: Vec<String>,
    pub parent: Option<String>,
    pub updated_at: Timestamp,
    pub deleted_at: Option<Timestamp>,
}

fn priority_name(priority: i16) -> &'static str {
    usize::try_from(priority)
        .ok()
        .and_then(|index| PRIORITY_NAMES.get(index).copied())
        .unwrap_or(PRIORITY_NAMES[0])
}

async fn issue_release_refs(
    workspace_id: Uuid,
    issues: &[Issue],
) -> laravel::Result<HashMap<(Uuid, Uuid), ReleaseRef>> {
    let release_ids = db::Json(issues.iter().filter_map(|issue| issue.release_id).collect::<Vec<_>>());
    let rows = db::query!(
        "SELECT id AS release_id, project_id, version, name FROM releases
         WHERE workspace_id = {workspace_id} AND deleted_at IS NULL
           AND id IN (SELECT value::uuid FROM jsonb_array_elements_text({release_ids}::jsonb))"
    )
    .select_as::<ReleaseRef>()
    .await?;
    Ok(rows
        .into_iter()
        .map(|release| ((release.project_id, release.release_id), release))
        .collect())
}

async fn issue_app_names(workspace_id: Uuid, issue_ids: Vec<Uuid>) -> laravel::Result<HashMap<Uuid, Vec<String>>> {
    let issue_ids = db::Json(issue_ids);
    let rows = db::query!(
        "SELECT ia.issue_id, jsonb_agg(a.name ORDER BY a.name, a.id) AS names
         FROM issue_apps ia
         JOIN issues i ON i.id = ia.issue_id
         JOIN apps a ON a.id = ia.app_id AND a.workspace_id = i.workspace_id AND a.project_id = i.project_id
         WHERE i.workspace_id = {workspace_id}
           AND ia.issue_id IN (SELECT value::uuid FROM jsonb_array_elements_text({issue_ids}::jsonb))
         GROUP BY ia.issue_id"
    )
    .select_as::<IssueApps>()
    .await?;
    Ok(rows.into_iter().map(|row| (row.issue_id, row.names.0)).collect())
}

async fn issue_label_names(issue_ids: Vec<Uuid>) -> laravel::Result<HashMap<Uuid, Vec<String>>> {
    let labels_by_issue = issue_label_ids(issue_ids).await?;
    let label_ids: Vec<Uuid> = labels_by_issue.values().flatten().copied().collect();
    let labels: HashMap<Uuid, String> = Label::query()
        .filter(Label::id.is_in(label_ids))
        .get()
        .await?
        .into_iter()
        .map(|label| (label.id, label.name))
        .collect();
    Ok(labels_by_issue
        .into_iter()
        .map(|(issue_id, ids)| (issue_id, ids.iter().filter_map(|id| labels.get(id).cloned()).collect()))
        .collect())
}

pub async fn issue_summaries(issues: &[Issue]) -> laravel::Result<Vec<IssueSummary>> {
    let Some(first) = issues.first() else {
        return Ok(Vec::new());
    };
    let issue_ids: Vec<Uuid> = issues.iter().map(|issue| issue.id).collect();
    let mut labels_by_issue = issue_label_names(issue_ids.clone()).await?;
    let mut apps_by_issue = issue_app_names(first.workspace_id, issue_ids).await?;
    let releases = issue_release_refs(first.workspace_id, issues).await?;
    let project_ids: Vec<Uuid> = issues.iter().map(|issue| issue.project_id).collect();
    let status_ids: Vec<Uuid> = issues.iter().map(|issue| issue.status_id).collect();
    let user_ids: Vec<Uuid> = issues
        .iter()
        .flat_map(|issue| [issue.assignee_id, issue.delegate_id].into_iter().flatten())
        .collect();
    let epic_ids: Vec<Uuid> = issues.iter().filter_map(|issue| issue.epic_id).collect();
    let parent_ids: Vec<Uuid> = issues.iter().filter_map(|issue| issue.parent_id).collect();

    let parents: HashMap<Uuid, (Uuid, i32)> = Issue::query()
        .filter(Issue::id.is_in(parent_ids) & Issue::deleted_at.is_null())
        .get()
        .await?
        .into_iter()
        .map(|parent| (parent.id, (parent.project_id, parent.number)))
        .collect();
    let project_ids: Vec<Uuid> = project_ids
        .into_iter()
        .chain(parents.values().map(|(project_id, _)| *project_id))
        .collect();
    let projects: HashMap<Uuid, String> = Project::query()
        .filter(Project::id.is_in(project_ids))
        .get()
        .await?
        .into_iter()
        .map(|project| (project.id, project.key))
        .collect();
    let epics: HashMap<Uuid, String> = Epic::query()
        .filter(Epic::id.is_in(epic_ids) & Epic::deleted_at.is_null())
        .get()
        .await?
        .into_iter()
        .map(|epic| (epic.id, epic.title))
        .collect();
    let statuses: HashMap<Uuid, String> = Status::query()
        .filter(Status::id.is_in(status_ids))
        .get()
        .await?
        .into_iter()
        .map(|status| (status.id, status.name))
        .collect();
    let people: HashMap<Uuid, String> = User::query()
        .filter(User::id.is_in(user_ids))
        .get()
        .await?
        .into_iter()
        .map(|user| (user.id, user.name))
        .collect();
    let person = |user_id: Option<Uuid>| {
        user_id.and_then(|user_id| {
            people.get(&user_id).map(|name| Person {
                user_id,
                name: name.clone(),
            })
        })
    };

    Ok(issues
        .iter()
        .map(|issue| IssueSummary {
            key: format!(
                "{}-{}",
                projects.get(&issue.project_id).map_or("", String::as_str),
                issue.number
            ),
            title: issue.title.clone(),
            r#type: issue.r#type,
            status: statuses.get(&issue.status_id).cloned().unwrap_or_default(),
            priority: priority_name(issue.priority),
            assignee: person(issue.assignee_id),
            delegate: person(issue.delegate_id),
            labels: labels_by_issue.remove(&issue.id).unwrap_or_default(),
            epic: issue.epic_id.and_then(|epic_id| {
                epics.get(&epic_id).map(|title| EpicRef {
                    epic_id,
                    title: title.clone(),
                })
            }),
            release: issue
                .release_id
                .and_then(|id| releases.get(&(issue.project_id, id)))
                .cloned(),
            apps: apps_by_issue.remove(&issue.id).unwrap_or_default(),
            parent: issue.parent_id.and_then(|parent_id| {
                parents.get(&parent_id).map(|(project_id, number)| {
                    format!("{}-{number}", projects.get(project_id).map_or("", String::as_str))
                })
            }),
            updated_at: issue.updated_at,
            deleted_at: issue.deleted_at,
        })
        .collect())
}

pub async fn issue_summary(issue: &Issue) -> laravel::Result<IssueSummary> {
    Ok(issue_summaries(std::slice::from_ref(issue)).await?.remove(0))
}

#[derive(Serialize)]
pub struct StatusView {
    status_id: Uuid,
    project_id: Uuid,
    name: String,
    category: StatusCategory,
    sort_order: f64,
}

impl From<&Status> for StatusView {
    fn from(status: &Status) -> Self {
        Self {
            status_id: status.id,
            project_id: status.project_id,
            name: status.name.clone(),
            category: status.category,
            sort_order: status.sort_order,
        }
    }
}

pub async fn project_statuses(project_id: Uuid) -> laravel::Result<Vec<Status>> {
    let mut statuses = Status::query()
        .filter(Status::project_id.eq(project_id))
        .order_by(Status::sort_order.asc())
        .order_by(Status::id.asc())
        .get()
        .await?;

    statuses.sort_by(|a, b| {
        (a.category as u8)
            .cmp(&(b.category as u8))
            .then(a.sort_order.total_cmp(&b.sort_order))
    });

    Ok(statuses)
}

pub async fn find_issue(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<Option<Issue>> {
    Issue::first_where(Issue::workspace_id.eq(workspace_id) & Issue::id.eq(issue_id)).await
}

pub async fn find_issue_in_project(workspace_id: Uuid, project_id: Uuid, issue_id: Uuid) -> laravel::Result<Issue> {
    let project = find_project(workspace_id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    find_issue(workspace_id, issue_id)
        .await?
        .filter(|issue| issue.project_id == project.id)
        .ok_or_else(|| laravel::abort(404))
}

pub async fn find_live_issue_in_project(
    workspace_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
) -> laravel::Result<Issue> {
    Some(find_issue_in_project(workspace_id, project_id, issue_id).await?)
        .filter(|issue| issue.deleted_at.is_none())
        .ok_or_else(|| laravel::abort(404))
}

pub async fn find_issue_by_key(workspace_id: Uuid, key: &str) -> laravel::Result<Option<Issue>> {
    if key.contains('\0') {
        return Ok(None);
    }
    let Some((project_key, number)) = key.rsplit_once('-') else {
        return Ok(None);
    };
    let Ok(number) = number.parse::<i32>() else {
        return Ok(None);
    };
    let Some(project) = find_project_by_key(workspace_id, project_key).await? else {
        return Ok(None);
    };

    Issue::first_where(Issue::project_id.eq(project.id) & Issue::number.eq(number)).await
}

pub async fn ensure_status_in_project(project_id: Uuid, status_id: Uuid) -> laravel::Result<()> {
    let status = Status::first_where(Status::project_id.eq(project_id) & Status::id.eq(status_id)).await?;
    if status.is_none() {
        return Err(InvalidInput::new()
            .with("status_id", "This status does not belong to the project.")
            .into());
    }

    Ok(())
}

pub async fn ensure_active_member(workspace_id: Uuid, user_id: Uuid, field: &str) -> laravel::Result<()> {
    let member = WorkspaceMember::first_where(
        WorkspaceMember::workspace_id.eq(workspace_id)
            & WorkspaceMember::user_id.eq(user_id)
            & WorkspaceMember::removed_at.is_null(),
    )
    .await?;
    if member.is_none() {
        return Err(InvalidInput::new()
            .with(field, "This person is not an active member.")
            .into());
    }

    Ok(())
}

pub async fn ensure_user_kind(user_id: Uuid, kind: UserKind, field: &str) -> laravel::Result<()> {
    let user = User::find(user_id).await?;
    if user.is_none_or(|user| user.kind != kind) {
        let message = match kind {
            UserKind::Human => "Choose a person.",
            UserKind::Agent => "Choose an agent.",
            UserKind::Service => "Choose a service account.",
        };

        return Err(InvalidInput::new().with(field, message).into());
    }

    Ok(())
}

pub async fn ensure_parent_is_valid(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    project_id: Uuid,
    issue_id: Option<Uuid>,
    parent_id: Uuid,
) -> laravel::Result<Issue> {
    let parent = find_issue(workspace_id, parent_id)
        .await?
        .filter(|parent| parent.project_id == project_id && parent.deleted_at.is_none())
        .ok_or_else(|| {
            InvalidInput::new().with(
                "parent_id",
                "The parent must be an issue of this project that is not deleted.",
            )
        })?;

    let Some(issue_id) = issue_id else {
        return Ok(parent);
    };
    let is_cycle = db::query!(
        tx,
        "WITH RECURSIVE ancestors AS (SELECT id, parent_id FROM issues WHERE id = {parent_id} UNION SELECT issues.id, issues.parent_id FROM issues JOIN ancestors ON issues.id = ancestors.parent_id) SELECT count(*) FROM ancestors WHERE id = {issue_id}"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0)
        > 0;
    if is_cycle {
        return Err(InvalidInput::new()
            .with("parent_id", "An issue cannot be under itself or one of its sub-issues.")
            .into());
    }

    Ok(parent)
}

pub async fn take_issue_number(tx: &mut Transaction<'_>, project_id: Uuid) -> laravel::Result<i32> {
    db::query!(
        tx,
        "UPDATE projects SET next_issue_number = next_issue_number + 1 WHERE id = {project_id} RETURNING next_issue_number - 1"
    )
    .scalar::<i32>()
    .await?
    .ok_or_else(|| laravel::Error::msg("the project does not exist"))
}

pub async fn set_deleted_at(
    workspace_id: Uuid,
    actor_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    deleted_at: Option<Timestamp>,
    by_person: bool,
) -> laravel::Result<IssueView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut issue = find_issue_in_project(workspace_id, project_id, issue_id).await?;
        let kind = if deleted_at.is_some() {
            "issue.deleted"
        } else {
            "issue.restored"
        };
        if issue.deleted_at.is_some() == deleted_at.is_some() {
            return issue_view(&issue).await;
        }
        if deleted_at.is_none() && !by_person {
            ensure_token_can_restore(&issue).await?;
        }
        update!(issue { deleted_at }).await?;
        let mut changes = vec![Change {
            model: "issues",
            id: issue.id,
            action: Action::Update,
        }];
        changes.extend(record_activity(workspace_id, issue.id, actor_id, None, kind, json!({}), None).await?);
        changes.extend(locked_scope_activity(&issue, actor_id).await?);
        changes.extend(related_issue_changes(issue.id).await?);
        changes.extend(epic_changes(issue.epic_id, None));
        changes.extend(issue.release_id.map(release_change));
        record_change(tx, workspace_id, &changes).await?;

        issue_view(&issue).await
    })
    .await
}

// Trashed and closed releases count too: a token can restore or reopen the release afterwards.
async fn ensure_token_can_restore(issue: &Issue) -> laravel::Result<()> {
    let version = db::query!(
        "SELECT r.version FROM releases r
         WHERE r.id = {issue.release_id} AND r.workspace_id = {issue.workspace_id}
           AND r.stage <> 'planning'
           AND NOT EXISTS (SELECT 1 FROM activity a
                           WHERE a.release_id = r.id AND a.kind = 'release.issues_removed'
                             AND a.created_at >= {issue.deleted_at} AND a.data->'issue_ids' @> to_jsonb({issue.id}::uuid))"
    )
    .scalar::<String>()
    .await?;
    if let Some(version) = version {
        let message = format!("Release {version} is past planning. Only a person can restore this issue into it.");
        return Err(InvalidInput::new().with("release_id", message).into());
    }

    Ok(())
}

async fn locked_scope_activity(issue: &Issue, actor_id: Uuid) -> laravel::Result<Option<Change>> {
    let Some(release_id) = issue.release_id else {
        return Ok(None);
    };
    let is_locked = Release::query()
        .filter(
            Release::id.eq(release_id)
                & Release::workspace_id.eq(issue.workspace_id)
                & Release::project_id.eq(issue.project_id)
                & Release::stage.ne(ReleaseStage::Planning),
        )
        .value(Release::id)
        .await?
        .is_some();
    if !is_locked {
        return Ok(None);
    }
    let (kind, data) = if issue.deleted_at.is_some() {
        ("release.issues_removed", json!({ "to": null, "cause": "trash" }))
    } else {
        let data = json!({ "late": false, "reason": null, "from": null, "cause": "restore" });
        ("release.issues_added", data)
    };

    release_scope_activity(issue.workspace_id, release_id, actor_id, kind, &[issue.id], data)
        .await
        .map(Some)
}

pub async fn purge_deleted_issues() -> laravel::Result<()> {
    let cutoff = laravel::now().minus(TRASH_RETENTION_DAYS.days()).timestamp();
    let mut workspace_ids = Issue::query()
        .filter(Issue::deleted_at.lt(cutoff))
        .pluck(Issue::workspace_id)
        .await?;
    workspace_ids.sort();
    workspace_ids.dedup();

    for workspace_id in workspace_ids {
        db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            let expired = Issue::query()
                .filter(Issue::workspace_id.eq(workspace_id) & Issue::deleted_at.lt(cutoff))
                .get()
                .await?;
            if expired.is_empty() {
                return Ok(());
            }
            let expired_ids: Vec<Uuid> = expired.iter().map(|issue| issue.id).collect();
            let children = Issue::query()
                .filter(Issue::parent_id.is_in(expired_ids.clone()) & Issue::id.is_not_in(expired_ids.clone()))
                .pluck(Issue::id)
                .await?;
            let relations = IssueRelation::query()
                .filter(
                    IssueRelation::issue_id.is_in(expired_ids.clone())
                        | IssueRelation::related_issue_id.is_in(expired_ids.clone()),
                )
                .get()
                .await?;
            let mut related: Vec<Uuid> = relations
                .iter()
                .flat_map(|relation| [relation.issue_id, relation.related_issue_id])
                .filter(|id| !expired_ids.contains(id))
                .collect();
            related.sort();
            related.dedup();
            Issue::query()
                .filter(Issue::workspace_id.eq(workspace_id) & Issue::deleted_at.lt(cutoff))
                .delete()
                .await?;
            delete_orphaned_pull_requests(workspace_id).await?;
            let mut changes: Vec<Change> = expired
                .iter()
                .map(|issue| Change {
                    model: "issues",
                    id: issue.id,
                    action: Action::Delete,
                })
                .collect();
            changes.extend(children.into_iter().map(|id| Change {
                model: "issues",
                id,
                action: Action::Update,
            }));
            changes.extend(related.into_iter().map(|id| Change {
                model: "issue_relations",
                id,
                action: Action::Update,
            }));
            record_change(tx, workspace_id, &changes).await?;

            Ok(())
        })
        .await?;
    }

    Ok(())
}

/// Issues of a live release, or issues without one.
pub fn release_filter(release_id: Option<Uuid>) -> db::Condition {
    let has_release: db::Condition = db::raw!(
        "EXISTS (SELECT 1 FROM releases r WHERE r.id = issues.release_id
                  AND r.workspace_id = issues.workspace_id AND r.deleted_at IS NULL)"
    )
    .into();

    match release_id {
        Some(id) => Issue::release_id.eq(id) & has_release,
        None => !has_release,
    }
}

/// Returns the late fix that lets the issue into a locked release, or `None` for an open one.
async fn ensure_open_release(
    workspace_id: Uuid,
    project_id: Uuid,
    release_id: Uuid,
    late_fix: Option<&LateFix>,
) -> laravel::Result<Option<&LateFix>> {
    let release = Release::first_where(
        Release::id.eq(release_id)
            & Release::workspace_id.eq(workspace_id)
            & Release::project_id.eq(project_id)
            & Release::deleted_at.is_null(),
    )
    .await?
    .ok_or_else(|| InvalidInput::new().with("release_id", "Choose a live release of this project."))?;
    let version = &release.version;
    let message = match release.stage {
        ReleaseStage::Planning => return Ok(None),
        ReleaseStage::Stabilizing if late_fix.is_some() => return Ok(late_fix),
        ReleaseStage::Stabilizing => {
            let status = ReleaseStatus::first_where(ReleaseStatus::id.eq(release.status_id))
                .await?
                .ok_or_else(|| laravel::Error::msg("the release has no status"))?;
            format!(
                "Release {version} is in {}. Only a person can add a late fix.",
                status.name
            )
        }
        ReleaseStage::Released => format!("Release {version} is released."),
        ReleaseStage::Canceled => format!("Release {version} is canceled."),
    };

    Err(InvalidInput::new().with("release_id", message).into())
}

fn addition_data(late_fix: Option<&LateFix>, from: Option<Uuid>) -> Value {
    let reason = late_fix.and_then(LateFix::plain_reason);
    json!({ "late": late_fix.is_some(), "reason": reason, "from": from, "cause": null })
}

async fn ensure_can_leave_release(issue: &Issue, release_id: Uuid) -> laravel::Result<()> {
    let release = Release::first_where(
        Release::id.eq(release_id)
            & Release::workspace_id.eq(issue.workspace_id)
            & Release::project_id.eq(issue.project_id)
            & Release::deleted_at.is_null()
            & Release::stage.is_in([
                ReleaseStage::Stabilizing,
                ReleaseStage::Released,
                ReleaseStage::Canceled,
            ]),
    )
    .await?;
    if let Some(release) = release {
        let is_finished = Status::query()
            .filter(
                Status::id.eq(issue.status_id)
                    & Status::project_id.eq(issue.project_id)
                    & Status::category.is_in([
                        StatusCategory::Completed,
                        StatusCategory::Canceled,
                        StatusCategory::Duplicate,
                    ]),
            )
            .first()
            .await?
            .is_some();
        if is_finished {
            let stage = match release.stage {
                ReleaseStage::Released => "released",
                ReleaseStage::Canceled => "canceled",
                ReleaseStage::Planning | ReleaseStage::Stabilizing => "locked",
            };
            return Err(InvalidInput::new()
                .with(
                    "release_id",
                    format!("A finished issue cannot leave release {} ({stage}).", release.version),
                )
                .into());
        }
    }

    Ok(())
}

async fn replace_issue_apps(
    tx: &mut Transaction<'_>,
    issue: &Issue,
    mut app_ids: Vec<Uuid>,
) -> laravel::Result<(Vec<Uuid>, Vec<Uuid>)> {
    app_ids.sort_unstable();
    app_ids.dedup();
    let issue_id = issue.id;
    let previous = IssueApp::query()
        .filter(IssueApp::issue_id.eq(issue_id))
        .order_by(IssueApp::app_id.asc())
        .pluck(IssueApp::app_id)
        .await?;
    if previous != app_ids {
        let valid = App::query()
            .filter(
                App::workspace_id.eq(issue.workspace_id)
                    & App::project_id.eq(issue.project_id)
                    & App::id.is_in(app_ids.clone()),
            )
            .pluck(App::id)
            .await?;
        if valid.len() != app_ids.len() {
            return Err(InvalidInput::new()
                .with("app_ids", "Choose apps of this project.")
                .into());
        }

        IssueApp::query()
            .filter(IssueApp::issue_id.eq(issue_id))
            .delete()
            .await?;
        let ids = db::Json(&app_ids);
        db::query!(
            tx,
            "INSERT INTO issue_apps (issue_id, app_id)
             SELECT {issue_id}, value::uuid FROM jsonb_array_elements_text({ids}::jsonb)"
        )
        .statement()
        .await?;
    }

    Ok((previous, app_ids))
}

#[derive(db::FromRow)]
struct MovedSubIssue {
    issue_id: Uuid,
    activity_id: Uuid,
    previous_release_id: Option<Uuid>,
}

async fn move_sub_issues(
    tx: &mut Transaction<'_>,
    parent: &Issue,
    release_id: Uuid,
    user_id: Uuid,
) -> laravel::Result<Vec<MovedSubIssue>> {
    let updated_at: Timestamp = laravel::now().into();
    db::query!(
        tx,
        "WITH RECURSIVE descendants AS (
            SELECT id, release_id FROM issues
            WHERE parent_id = {parent.id} AND workspace_id = {parent.workspace_id} AND project_id = {parent.project_id}
            UNION ALL
            SELECT child.id, child.release_id FROM issues child
            JOIN descendants ON child.parent_id = descendants.id
            WHERE child.workspace_id = {parent.workspace_id} AND child.project_id = {parent.project_id}
         ), moved AS (
            UPDATE issues SET release_id = {release_id}, updated_at = {updated_at}
            FROM descendants, statuses
            WHERE issues.id = descendants.id AND statuses.id = issues.status_id
              AND statuses.category IN ('backlog', 'unstarted', 'started') AND issues.deleted_at IS NULL
              AND (descendants.release_id IS NULL OR descendants.release_id = {parent.release_id}
                   OR EXISTS (SELECT 1 FROM releases r
                              WHERE r.id = descendants.release_id AND r.deleted_at IS NOT NULL))
              AND descendants.release_id IS DISTINCT FROM {release_id}
            RETURNING issues.id, descendants.release_id AS previous_release_id
         )
         INSERT INTO activity (id, workspace_id, issue_id, actor_id, kind, data, created_at)
         SELECT gen_random_uuid(), {parent.workspace_id}, id, {user_id}, 'issue.changed',
                jsonb_build_object('field', 'release_id', 'from', previous_release_id, 'to', {release_id}::uuid),
                {updated_at}
         FROM moved
         RETURNING issue_id, id AS activity_id, (data->>'from')::uuid AS previous_release_id"
    )
    .insert_returning_all_as::<MovedSubIssue>()
    .await
}

async fn new_issue_epic(
    project_id: Uuid,
    epic_id: Sometimes<Option<Uuid>>,
    parent: Option<&Issue>,
) -> laravel::Result<Option<Uuid>> {
    match epic_id {
        Sometimes::Present(epic_id) => Ok(epic_id),
        Sometimes::Missing => match parent.and_then(|parent| parent.epic_id) {
            Some(epic_id) => {
                Epic::query()
                    .filter(Epic::id.eq(epic_id) & Epic::project_id.eq(project_id) & Epic::deleted_at.is_null())
                    .value(Epic::id)
                    .await
            }
            None => Ok(None),
        },
    }
}

async fn new_issue_release(
    workspace_id: Uuid,
    project_id: Uuid,
    release_id: Sometimes<Option<Uuid>>,
    late_fix: Option<&LateFix>,
    parent: Option<Issue>,
) -> laravel::Result<(Option<Uuid>, Option<&LateFix>)> {
    match release_id {
        Sometimes::Present(release_id) => {
            let late_fix = match release_id {
                Some(release_id) => ensure_open_release(workspace_id, project_id, release_id, late_fix).await?,
                None => None,
            };
            Ok((release_id, late_fix))
        }
        Sometimes::Missing => match parent.and_then(|parent| parent.release_id) {
            Some(release_id) => {
                let inherited = Release::query()
                    .filter(
                        Release::id.eq(release_id)
                            & Release::project_id.eq(project_id)
                            & Release::workspace_id.eq(workspace_id)
                            & Release::deleted_at.is_null()
                            & Release::stage.eq(ReleaseStage::Planning),
                    )
                    .value(Release::id)
                    .await?;
                Ok((inherited, None))
            }
            None => Ok((None, None)),
        },
    }
}

async fn change_issue_release_and_apps(
    tx: &mut Transaction<'_>,
    issue: &Issue,
    user_id: Uuid,
    release_id: Option<Uuid>,
    change: IssueChange,
) -> laravel::Result<Vec<Change>> {
    let workspace_id = issue.workspace_id;
    let mut changes = Vec::new();
    if release_id != issue.release_id {
        let mut affected_releases: HashSet<_> = issue.release_id.into_iter().chain(release_id).collect();
        if let Some(previous_id) = issue.release_id {
            ensure_can_leave_release(issue, previous_id).await?;
        }
        let mut joined_ids = vec![issue.id];
        let mut left_ids = vec![issue.id];
        if let Some(release_id) = release_id {
            let late_fix =
                ensure_open_release(workspace_id, issue.project_id, release_id, change.late_fix.as_ref()).await?;
            for sub_issue in move_sub_issues(tx, issue, release_id, user_id).await? {
                joined_ids.push(sub_issue.issue_id);
                if sub_issue.previous_release_id == issue.release_id {
                    left_ids.push(sub_issue.issue_id);
                }
                affected_releases.extend(sub_issue.previous_release_id);
                changes.push(Change {
                    model: "issues",
                    id: sub_issue.issue_id,
                    action: Action::Update,
                });
                changes.push(Change {
                    model: "activity",
                    id: sub_issue.activity_id,
                    action: Action::Insert,
                });
            }
            let data = addition_data(late_fix, issue.release_id);
            let kind = "release.issues_added";
            changes.push(release_scope_activity(workspace_id, release_id, user_id, kind, &joined_ids, data).await?);
        }
        if let Some(previous_id) = issue.release_id {
            let data = json!({ "to": release_id, "cause": null });
            let kind = "release.issues_removed";
            changes.push(release_scope_activity(workspace_id, previous_id, user_id, kind, &left_ids, data).await?);
        }
        let data = json!({ "field": "release_id", "from": issue.release_id, "to": release_id });
        changes.extend(record_activity(workspace_id, issue.id, user_id, None, "issue.changed", data, None).await?);
        changes.extend(affected_releases.into_iter().map(release_change));
    } else if change
        .status_id
        .present()
        .is_some_and(|status_id| *status_id != issue.status_id)
    {
        changes.extend(release_id.map(release_change));
    }
    if let Sometimes::Present(app_ids) = change.app_ids {
        let (previous, app_ids) = replace_issue_apps(tx, issue, app_ids).await?;
        if previous != app_ids {
            let data = json!({ "field": "app_ids", "from": previous, "to": app_ids });
            changes.extend(record_activity(workspace_id, issue.id, user_id, None, "issue.changed", data, None).await?);
        }
    }

    Ok(changes)
}

async fn sync_issue_body(workspace_id: Uuid, user_id: Uuid, issue: &Issue) -> laravel::Result<()> {
    claim_body_files(workspace_id, user_id, issue).await?;
    write_links(workspace_id, LinkSource::Issue(issue.id), &issue.description).await
}

pub async fn create_issue(
    workspace_id: Uuid,
    user_id: Uuid,
    project_id: Uuid,
    input: NewIssue,
    scope: &ProjectScope,
) -> laravel::Result<IssueView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project = find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let status_id = match input.status_id {
            Some(status_id) => {
                ensure_status_in_project(project.id, status_id).await?;
                status_id
            }
            None => {
                Status::query()
                    .filter(Status::project_id.eq(project.id) & Status::category.eq(StatusCategory::Backlog))
                    .order_by(Status::sort_order.asc())
                    .order_by(Status::id.asc())
                    .first()
                    .await?
                    .ok_or_else(|| laravel::Error::msg("the project has no backlog status"))?
                    .id
            }
        };
        let assignee_id = input.assignee_id.or(input.delegate_id.map(|_| user_id));
        if let Some(assignee_id) = assignee_id {
            ensure_active_member(workspace_id, assignee_id, "assignee_id").await?;
            ensure_user_kind(assignee_id, UserKind::Human, "assignee_id").await?;
        }
        if let Some(delegate_id) = input.delegate_id {
            ensure_active_member(workspace_id, delegate_id, "delegate_id").await?;
            ensure_user_kind(delegate_id, UserKind::Agent, "delegate_id").await?;
        }
        let reporter_id = input.reporter_id.unwrap_or(user_id);
        ensure_active_member(workspace_id, reporter_id, "reporter_id").await?;

        let parent = match input.parent_id {
            Some(parent_id) => Some(ensure_parent_is_valid(tx, workspace_id, project.id, None, parent_id).await?),
            None => None,
        };
        let epic_id = new_issue_epic(project.id, input.epic_id, parent.as_ref()).await?;
        let epic_updates = epic_write_changes(project.id, None, epic_id, false).await?;
        let (release_id, late_fix) = new_issue_release(
            workspace_id,
            project.id,
            input.release_id,
            input.late_fix.as_ref(),
            parent,
        )
        .await?;

        let number = take_issue_number(tx, project.id).await?;
        let description = link_page_titles(
            workspace_id,
            input.description.as_deref().unwrap_or_default(),
            scope,
            "description",
        )
        .await?;
        let issue = create!(Issue {
            workspace_id: workspace_id,
            project_id: project.id,
            number,
            r#type: input.r#type,
            title: input.title.as_str(),
            description: description.as_str(),
            status_id,
            priority: input.priority.unwrap_or_default(),
            assignee_id,
            delegate_id: input.delegate_id,
            reporter_id,
            parent_id: input.parent_id,
            epic_id,
            release_id,
        })
        .await?;
        if let Some(app_ids) = input.app_ids {
            replace_issue_apps(tx, &issue, app_ids).await?;
        }
        sync_issue_body(workspace_id, user_id, &issue).await?;
        let mut changes = vec![Change {
            model: "issues",
            id: issue.id,
            action: Action::Insert,
        }];
        changes.extend(record_activity(workspace_id, issue.id, user_id, None, "issue.created", json!({}), None).await?);
        if let Some(release_id) = release_id {
            let data = addition_data(late_fix, None);
            let kind = "release.issues_added";
            changes.push(release_scope_activity(workspace_id, release_id, user_id, kind, &[issue.id], data).await?);
            changes.push(release_change(release_id));
        }
        changes.extend(epic_updates);
        changes.extend(start_delegated_session(tx, workspace_id, user_id, issue.delegate_id, &issue).await?);
        record_change(tx, workspace_id, &changes).await?;

        issue_view(&issue).await
    })
    .await
}

/// Checks only the people an update newly sets, so someone who has since left stays on the issue.
async fn ensure_new_people(
    issue: &Issue,
    assignee_id: Option<Uuid>,
    new_delegate_id: Option<Uuid>,
    reporter_id: Uuid,
) -> laravel::Result<()> {
    let workspace_id = issue.workspace_id;
    if assignee_id != issue.assignee_id
        && let Some(assignee_id) = assignee_id
    {
        ensure_active_member(workspace_id, assignee_id, "assignee_id").await?;
        ensure_user_kind(assignee_id, UserKind::Human, "assignee_id").await?;
    }
    if let Some(delegate_id) = new_delegate_id {
        ensure_active_member(workspace_id, delegate_id, "delegate_id").await?;
        ensure_user_kind(delegate_id, UserKind::Agent, "delegate_id").await?;
    }
    if reporter_id != issue.reporter_id {
        ensure_active_member(workspace_id, reporter_id, "reporter_id").await?;
    }

    Ok(())
}

pub async fn update_issue(
    workspace_id: Uuid,
    user_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    change: IssueChange,
    scope: &ProjectScope,
) -> laravel::Result<IssueView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut issue = find_live_issue_in_project(workspace_id, project_id, issue_id).await?;
        let title = change.title.present().unwrap_or(&issue.title).clone();
        let description = match &change.description {
            Sometimes::Present(description) => {
                let text = description.as_deref().unwrap_or_default();
                link_page_titles(workspace_id, text, scope, "description").await?
            }
            Sometimes::Missing => issue.description.clone(),
        };
        let r#type = change.r#type.present().copied().unwrap_or(issue.r#type);
        let status_id = change.status_id.present().copied().unwrap_or(issue.status_id);
        let priority = change.priority.present().copied().unwrap_or(issue.priority);
        let assignee_id = change.assignee_id.present().copied().unwrap_or(issue.assignee_id);
        let delegate_id = change.delegate_id.present().copied().unwrap_or(issue.delegate_id);
        let new_delegate_id = delegate_id.filter(|id| Some(*id) != issue.delegate_id);
        let assignee_id = if new_delegate_id.is_some() {
            assignee_id.or(Some(user_id))
        } else {
            assignee_id
        };
        let reporter_id = change.reporter_id.present().copied().unwrap_or(issue.reporter_id);
        if status_id != issue.status_id {
            ensure_status_in_project(issue.project_id, status_id).await?;
        }
        ensure_new_people(&issue, assignee_id, new_delegate_id, reporter_id).await?;
        let parent_id = change.parent_id.present().copied().unwrap_or(issue.parent_id);
        if parent_id != issue.parent_id
            && let Some(parent_id) = parent_id
        {
            ensure_parent_is_valid(tx, workspace_id, issue.project_id, Some(issue.id), parent_id).await?;
        }
        let epic_id = change.epic_id.present().copied().unwrap_or(issue.epic_id);
        let epic_updates =
            epic_write_changes(issue.project_id, issue.epic_id, epic_id, status_id != issue.status_id).await?;
        let release_id = change.release_id.present().copied().unwrap_or(issue.release_id);
        let mut changes = change_issue_release_and_apps(tx, &issue, user_id, release_id, change).await?;
        let is_description_changed = description != issue.description;
        let is_shown_in_relations_changed = title != issue.title || status_id != issue.status_id;
        let mut edits = field_changes([
            ("title", json!(issue.title), json!(title)),
            ("type", json!(issue.r#type), json!(r#type)),
            ("status_id", json!(issue.status_id), json!(status_id)),
            ("priority", json!(issue.priority), json!(priority)),
            ("assignee_id", json!(issue.assignee_id), json!(assignee_id)),
            ("delegate_id", json!(issue.delegate_id), json!(delegate_id)),
            ("reporter_id", json!(issue.reporter_id), json!(reporter_id)),
            ("parent_id", json!(issue.parent_id), json!(parent_id)),
            ("epic_id", json!(issue.epic_id), json!(epic_id)),
        ]);
        if edits.is_empty() && changes.is_empty() && !is_description_changed {
            return issue_view(&issue).await;
        }
        update!(issue {
            title,
            description,
            r#type,
            status_id,
            priority,
            assignee_id,
            delegate_id,
            reporter_id,
            parent_id,
            epic_id,
            release_id,
        })
        .await?;
        if is_description_changed {
            sync_issue_body(workspace_id, user_id, &issue).await?;
            edits.push(json!({ "field": "description" }));
        }
        changes.push(Change {
            model: "issues",
            id: issue.id,
            action: Action::Update,
        });
        for data in edits {
            changes.extend(record_activity(workspace_id, issue.id, user_id, None, "issue.changed", data, None).await?);
        }
        if is_shown_in_relations_changed {
            changes.extend(related_issue_changes(issue.id).await?);
        }
        changes.extend(epic_updates);
        changes.extend(start_delegated_session(tx, workspace_id, user_id, new_delegate_id, &issue).await?);
        record_change(tx, workspace_id, &changes).await?;

        issue_view(&issue).await
    })
    .await
}
