use std::collections::HashMap;

use laravel::db;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use laravel::validation::{Sometimes, Validate};
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::{Deserialize, Serialize};
use serde_json::json;

use super::criteria::new_criteria;
use super::epics::parse_hue;
use super::references::linked_references;
use super::{
    CALLER, CLEAR, Caller, Denrei, ToolError, ToolResult, clearable, invalid, issue_keyed, issue_keyed_or_trashed,
    label_ids, non_empty, not_found, page_limit, parse_enum, parse_id, parse_member, parse_priority, parse_type, pick,
    present, project_named, reply, resolve_titles, split_page, status_id,
};
use crate::actions::apps::app_rows;
use crate::actions::comments::{CommentSubject, subject_comments};
use crate::actions::criteria::{CriteriaChanges, change_criteria, criteria_view, ensure_criteria_passed};
use crate::actions::environments::issue_environments;
use crate::actions::epics::{EpicTrash, project_epics};
use crate::actions::issues::{
    IssueChange, IssueSummary, NewIssue, create_issue, find_issue, issue_summaries, issue_summary, project_statuses,
    release_filter, set_deleted_at, update_issue,
};
use crate::actions::labels::{ensure_label_cap, set_issue_labels, usable_labels};
use crate::actions::members::{MemberView, member_views};
use crate::actions::mockups::links::issue_mockups;
use crate::actions::projects::{ProjectChange, ProjectScope, ProjectView, list_projects, update_project};
use crate::actions::relations::{contains_pattern, relations_view};
use crate::actions::release_statuses::{ReleaseStatusView, release_status_rows};
use crate::actions::search::{TextMatch, has_text, issue_text_query, text_matches};
use crate::models::{App, Issue, Label, Project, Status, UserKind};

const OPEN_CATEGORIES: &[&str] = &["backlog", "unstarted", "started"];
const UNSTARTED_CATEGORIES: &[&str] = &["backlog", "unstarted"];
const MAX_APP_NAME_LENGTH: usize = 64;

fn open_blocker() -> db::Condition {
    let categories = OPEN_CATEGORIES.join(",");

    db::raw!(
        "EXISTS (SELECT 1 FROM issue_relations r JOIN issues b ON b.id = r.issue_id JOIN statuses s ON s.id = b.status_id WHERE r.related_issue_id = issues.id AND r.kind = 'blocks' AND b.deleted_at IS NULL AND s.category = ANY(string_to_array({categories}, ',')))"
    )
    .into()
}

fn is_open() -> db::Condition {
    in_categories(OPEN_CATEGORIES)
}

fn is_unstarted() -> db::Condition {
    in_categories(UNSTARTED_CATEGORIES)
}

fn in_categories(categories: &[&str]) -> db::Condition {
    let categories = categories.join(",");

    db::raw!("EXISTS (SELECT 1 FROM statuses s WHERE s.id = issues.status_id AND s.category = ANY(string_to_array({categories}, ',')))")
        .into()
}

fn matches_query(query: &str) -> db::Condition {
    let pattern = contains_pattern(query);

    db::raw!(
        "(issues.title ILIKE {pattern} OR EXISTS (SELECT 1 FROM projects p WHERE p.id = issues.project_id AND p.key || '-' || issues.number ILIKE {pattern}))"
    )
    .into()
}

#[derive(Serialize)]
struct ListedIssue {
    #[serde(flatten)]
    summary: IssueSummary,
    text_match: Option<TextMatch>,
}

fn parse_updated_since(text: &str) -> Result<Timestamp, ToolError> {
    text.parse::<Timestamp>()
        .ok()
        .or_else(|| text.parse::<Date>().ok()?.in_tz("UTC").ok().map(|day| day.timestamp()))
        .ok_or_else(|| invalid("updated_since must be an RFC 3339 time or a YYYY-MM-DD date."))
}

async fn label_filters(
    caller: &Caller,
    projects: &[Project],
    names: Option<&[String]>,
) -> Result<Vec<db::Condition>, ToolError> {
    let Some(names) = names else {
        return Ok(Vec::new());
    };
    ensure_label_cap("labels", names)?;
    let project_ids: Vec<Uuid> = projects.iter().map(|project| project.id).collect();
    let labels = Label::query()
        .filter(
            Label::workspace_id.eq(caller.workspace_id)
                & (Label::project_id.is_null() | Label::project_id.is_in(project_ids))
                & Label::archived_at.is_null()
                & Label::deleted_at.is_null(),
        )
        .order_by(Label::name.asc())
        .get()
        .await?;

    names
        .iter()
        .map(|name| {
            let matching: Vec<Uuid> = labels
                .iter()
                .filter(|label| label.name.eq_ignore_ascii_case(name))
                .map(|label| label.id)
                .collect();
            if matching.is_empty() {
                pick(&labels, name, "label", |label: &Label| &label.name)?;
            }
            let labeled = db::table("issue_labels")
                .select(["issue_id"])
                .filter(db::col("label_id").is_in(matching));

            Ok(Issue::id.is_in(labeled))
        })
        .collect()
}

fn parse_epic(text: Option<&str>) -> Result<Option<Option<Uuid>>, ToolError> {
    clearable(text, |text| parse_id("epic", text))
}

fn app_names(names: &[String]) -> Result<Vec<&str>, ToolError> {
    names
        .iter()
        .map(|name| {
            let name = name.trim();
            if name.is_empty() || name.contains('\0') || name.chars().count() > MAX_APP_NAME_LENGTH {
                return Err(invalid(format!(
                    "App names must be 1 to {MAX_APP_NAME_LENGTH} characters."
                )));
            }
            Ok(name)
        })
        .collect()
}

#[derive(db::FromRow)]
struct AppMatch {
    app_id: Option<Uuid>,
}

async fn app_ids(workspace_id: Uuid, project_id: Uuid, names: &[String]) -> Result<Vec<Uuid>, ToolError> {
    let names = db::Json(app_names(names)?);
    let apps = db::query!(
        "SELECT a.id AS app_id
           FROM jsonb_array_elements_text({names}::jsonb) AS wanted(name)
           LEFT JOIN apps a ON a.workspace_id = {workspace_id} AND a.project_id = {project_id}
                            AND lower(a.name) = lower(wanted.name)"
    )
    .select_as::<AppMatch>()
    .await?;

    apps.into_iter()
        .map(|app| {
            app.app_id
                .ok_or_else(|| invalid("Every app must belong to this project."))
        })
        .collect()
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(untagged)]
enum AppFilter {
    Name(String),
    Names(Vec<String>),
}

async fn app_filter(projects: &[Project], filter: &AppFilter) -> Result<db::Condition, ToolError> {
    let names = match filter {
        AppFilter::Name(name) if name == CLEAR => {
            return Ok(db::raw!("NOT EXISTS (SELECT 1 FROM issue_apps ia WHERE ia.issue_id = issues.id)").into());
        }
        AppFilter::Name(name) => std::slice::from_ref(name),
        AppFilter::Names(names) => names.as_slice(),
    };
    let names = app_names(names)?;
    let project_ids: Vec<Uuid> = projects.iter().map(|project| project.id).collect();
    let apps = App::query().filter(App::project_id.is_in(project_ids)).get().await?;
    for name in &names {
        // pick() folds ASCII only, while app names match in any letter case.
        if !apps.iter().any(|app| app.name.to_lowercase() == name.to_lowercase()) {
            pick(&apps, name, "app", |app: &App| &app.name)?;
        }
    }
    let names = db::Json(names);

    Ok(db::raw!(
        "NOT EXISTS (
           SELECT 1 FROM jsonb_array_elements_text({names}::jsonb) AS wanted(name)
           WHERE NOT EXISTS (
             SELECT 1 FROM issue_apps ia JOIN apps a ON a.id = ia.app_id
             WHERE ia.issue_id = issues.id AND a.project_id = issues.project_id
               AND a.workspace_id = issues.workspace_id AND lower(a.name) = lower(wanted.name)
           )
         )"
    )
    .into())
}

async fn parse_parent(caller: &Caller, text: Option<&str>) -> Result<Option<Option<Uuid>>, ToolError> {
    match clearable(text, |key| Ok(key.to_owned()))? {
        Some(Some(key)) => Ok(Some(Some(issue_keyed(caller, &key).await?.id))),
        other => Ok(other.map(|_| None)),
    }
}

async fn issue_reply(issue_id: Uuid, caller: &Caller) -> ToolResult {
    let issue = find_issue(caller.workspace_id, issue_id).await?.ok_or_else(not_found)?;
    let summary = issue_summary(&issue).await?;

    reply(json!({ "issue": summary, "description": issue.description }))
}

#[derive(Deserialize, schemars::JsonSchema)]
struct ProjectParams {
    /// The project key, such as ENG.
    project: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct IssueListParams {
    /// A project key.
    project: Option<String>,
    /// A status name.
    status: Option<String>,
    /// A member id, `me` or `none`.
    assignee: Option<String>,
    /// An agent id or `none`.
    delegate: Option<String>,
    /// An epic id or `none`.
    epic: Option<String>,
    /// A release id or `none`.
    release: Option<String>,
    /// An app name, a list of app names the issue must have, or `none`.
    app: Option<AppFilter>,
    /// A parent issue key or `none`.
    parent: Option<String>,
    /// Text in the title, part of the key, or word prefixes in the title, description, or comments.
    /// Uses the first 100 characters and up to 8 alphanumeric terms of at least 2 characters.
    /// All terms must match within the title and description together or within one comment.
    query: Option<String>,
    /// `open`, `ready` (unblocked, by priority) or `blocked`.
    filter: Option<String>,
    /// Label names; the issue has all of them.
    labels: Option<Vec<String>>,
    /// `urgent`, `high`, `medium`, `low` or `none`.
    priority: Option<String>,
    /// `bug` or `task`.
    r#type: Option<String>,
    /// An RFC 3339 time or a `YYYY-MM-DD` date (start of day, UTC).
    updated_since: Option<String>,
    /// `include` lists live and trashed issues; `only` lists trashed ones. Omit it for live issues.
    trashed: Option<String>,
    /// At most 100; default 50.
    limit: Option<u64>,
    /// The `next_cursor` of the previous reply.
    cursor: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct ProjectListParams {
    /// At most 100; default 50.
    limit: Option<u64>,
    /// The `next_cursor` of the previous reply.
    cursor: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct ProjectUpdateParams {
    /// The project key, such as ENG.
    project: String,
    name: Option<String>,
    /// The new key: 2 to 5 capital letters or digits, starting with a letter.
    key: Option<String>,
    /// A color name such as blue.
    hue: Option<String>,
    /// none, semver or calver.
    version_scheme: Option<String>,
    /// Include a date token (YYYY, YY, MM, DD or WW) and PATCH.
    calver_format: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct IssueKeyParams {
    /// The issue key, such as ENG-12.
    key: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct IssueCreateParams {
    /// A project key.
    project: String,
    title: String,
    /// `bug` or `task`.
    r#type: String,
    /// Markdown.
    description: Option<String>,
    /// A status name of the project.
    status: Option<String>,
    /// A member id or `me`.
    assignee: Option<String>,
    /// An agent id.
    delegate: Option<String>,
    /// Label names.
    labels: Option<Vec<String>>,
    /// `urgent`, `high`, `medium`, `low` or `none`.
    priority: Option<String>,
    /// An epic id of the project, or `none`. Omit it for a sub-issue to take its parent's epic.
    epic: Option<String>,
    /// A release id of the project or `none`.
    release: Option<String>,
    /// App names of the project.
    apps: Option<Vec<String>>,
    /// A parent issue key.
    parent: Option<String>,
    /// Acceptance criteria, in order.
    criteria: Option<Vec<String>>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct IssueUpdateParams {
    /// The issue key, such as ENG-12.
    key: String,
    title: Option<String>,
    /// Markdown.
    description: Option<String>,
    /// A status name of the project.
    status: Option<String>,
    /// A member id, `me` or `none`.
    assignee: Option<String>,
    /// An agent id or `none`.
    delegate: Option<String>,
    /// Label names; replaces the issue's labels.
    labels: Option<Vec<String>>,
    /// `bug` or `task`.
    r#type: Option<String>,
    /// `urgent`, `high`, `medium`, `low` or `none`.
    priority: Option<String>,
    /// An epic id of the project, or `none`.
    epic: Option<String>,
    /// A release id of the project or `none`.
    release: Option<String>,
    /// App names; replaces the issue's apps.
    apps: Option<Vec<String>>,
    /// A parent issue key, or `none`.
    parent: Option<String>,
}

#[tool_router(router = issue_router, vis = "pub(super)")]
impl Denrei {
    #[tool(description = "List the projects by key.", annotations(read_only_hint = true))]
    async fn project_list(&self, Parameters(params): Parameters<ProjectListParams>, caller: Caller) -> ToolResult {
        let page = Project::query()
            .with(Project::repositories)
            .filter(Project::workspace_id.eq(caller.workspace_id))
            .filter(caller.projects.project_ids().map(|ids| Project::id.is_in(ids)))
            .order_by(Project::key.asc())
            .order_by(Project::id.asc())
            .cursor_paginate(page_limit(params.limit))
            .cursor(&params.cursor)
            .await?;
        let (projects, next_cursor) = split_page(page, params.cursor.as_deref())?;

        reply(json!({
            "projects": projects.iter().map(ProjectView::from).collect::<Vec<_>>(),
            "next_cursor": next_cursor,
        }))
    }

    #[tool(
        description = "A project's statuses, release statuses, labels, members, epics, apps and version scheme.",
        annotations(read_only_hint = true)
    )]
    async fn project_get(&self, Parameters(params): Parameters<ProjectParams>, caller: Caller) -> ToolResult {
        let project = project_named(&caller, &params.project).await?;
        let statuses = project_statuses(project.id).await?;
        let release_statuses = release_status_rows(project.id).await?;
        let labels = usable_labels(caller.workspace_id, project.id).await?;
        let mut members = member_views(caller.workspace_id).await?;
        if caller.projects != ProjectScope::All {
            members = members.into_iter().map(MemberView::without_email).collect();
        }

        reply(json!({
            "statuses": statuses.iter().map(|status| json!({ "name": status.name, "category": status.category })).collect::<Vec<_>>(),
            "release_statuses": release_statuses.iter().map(ReleaseStatusView::label).collect::<Vec<_>>(),
            "labels": labels.iter().map(|label| &label.name).collect::<Vec<_>>(),
            "members": members,
            "epics": project_epics(caller.workspace_id, project.id, EpicTrash::Live).await?,
            "apps": app_rows(caller.workspace_id, Some(project.id), None, None, 0).await?,
            "version_scheme": project.version_scheme,
            "calver_format": project.calver_format,
        }))
    }

    #[tool(description = "Update a project's name, key, color or version scheme.")]
    async fn project_update(&self, Parameters(params): Parameters<ProjectUpdateParams>, caller: Caller) -> ToolResult {
        let project = project_named(&caller, &params.project).await?;
        let change = ProjectChange {
            name: present(non_empty(params.name)),
            key: present(non_empty(params.key)),
            hue: present(params.hue.as_deref().map(parse_hue).transpose()?),
            close_on_merge: Sometimes::Missing,
            version_scheme: present(
                params
                    .version_scheme
                    .as_deref()
                    .map(|scheme| parse_enum(scheme, "version_scheme must be none, semver or calver."))
                    .transpose()?,
            ),
            calver_format: present(params.calver_format),
            require_passed_criteria: Sometimes::Missing,
            wake_on_ci_errors: Sometimes::Missing,
            wake_on_reviews: Sometimes::Missing,
            assistant_provider_id: Sometimes::Missing,
            assistant_model: Sometimes::Missing,
            assistant_effort: Sometimes::Missing,
        };
        change.validate().await?;
        let view = update_project(caller.workspace_id, project.id, &change).await?;

        reply(json!({ "project": view }))
    }

    #[tool(
        description = "List issues, newest created first; pass next_cursor as cursor for the next page.",
        annotations(read_only_hint = true)
    )]
    async fn issue_list(&self, Parameters(params): Parameters<IssueListParams>, caller: Caller) -> ToolResult {
        let workspace_id = caller.workspace_id;
        let projects = match &params.project {
            Some(key) => vec![project_named(&caller, key).await?],
            None => list_projects(workspace_id, &caller.projects).await?,
        };
        let status_ids = match &params.status {
            Some(name) => {
                let project_ids: Vec<Uuid> = projects.iter().map(|project| project.id).collect();
                let statuses = Status::query()
                    .filter(Status::project_id.is_in(project_ids))
                    .get()
                    .await
                    .map_err(ToolError::from)?;
                let matching: Vec<Uuid> = statuses
                    .iter()
                    .filter(|status| status.name.eq_ignore_ascii_case(name))
                    .map(|status| status.id)
                    .collect();
                if matching.is_empty() {
                    pick(&statuses, name, "status", |status: &Status| &status.name)?;
                }
                Some(matching)
            }
            None => None,
        };
        let assignee_id = parse_member(&caller, "assignee", params.assignee.as_deref())?;
        if params.delegate.as_deref() == Some(CALLER) && caller.user_kind == UserKind::Human {
            return Err(invalid(
                "delegate must be an agent id or none. Only an agent can be me.",
            ));
        }
        let delegate_id = parse_member(&caller, "delegate", params.delegate.as_deref())?;
        let epic_id = parse_epic(params.epic.as_deref())?;
        let release_id = clearable(params.release.as_deref(), |text| parse_id("release", text))?;
        let app = match &params.app {
            Some(filter) => Some(app_filter(&projects, filter).await?),
            None => None,
        };
        let parent_id = parse_parent(&caller, params.parent.as_deref()).await?;
        let is_ready = params.filter.as_deref() == Some("ready");
        let state = match params.filter.as_deref() {
            None => None,
            Some("open") => Some(is_open()),
            Some("ready") => Some(is_unstarted() & !open_blocker()),
            Some("blocked") => Some(is_open() & open_blocker()),
            Some(_) => return Err(invalid("filter must be open, ready or blocked.")),
        };
        let project_ids = (params.project.is_some() || caller.projects != ProjectScope::All)
            .then(|| projects.iter().map(|project| project.id).collect::<Vec<_>>());
        let label_filters = label_filters(&caller, &projects, params.labels.as_deref()).await?;
        let priority = params.priority.as_deref().map(parse_priority).transpose()?;
        let issue_type = params.r#type.as_deref().map(parse_type).transpose()?;
        let updated_since = params.updated_since.as_deref().map(parse_updated_since).transpose()?;
        let trashed = match params.trashed.as_deref() {
            None => Some(Issue::deleted_at.is_null()),
            Some("include") => None,
            Some("only") => Some(Issue::deleted_at.is_not_null()),
            Some(_) => return Err(invalid("trashed must be include or only.")),
        };
        let tsquery = params.query.as_deref().and_then(issue_text_query);
        let text_filter = params.query.as_deref().map(|query| match &tsquery {
            Some(tsquery) => matches_query(query) | has_text(workspace_id, tsquery),
            None => matches_query(query),
        });
        let mut query = db::table("issues")
            .filter(Issue::workspace_id.eq(workspace_id))
            .filter(trashed)
            .filter(priority.map(|priority| Issue::priority.eq(priority)))
            .filter(issue_type.map(|issue_type| Issue::r#type.eq(issue_type)))
            .filter(updated_since.map(|since| Issue::updated_at.ge(since)))
            .filter(label_filters.into_iter().reduce(|all, one| all & one))
            .filter(project_ids.map(|ids| Issue::project_id.is_in(ids)))
            .filter(status_ids.map(|ids| Issue::status_id.is_in(ids)))
            .filter(assignee_id.map(|id| match id {
                Some(id) => Issue::assignee_id.eq(id),
                None => Issue::assignee_id.is_null(),
            }))
            .filter(delegate_id.map(|id| match id {
                Some(id) => Issue::delegate_id.eq(id),
                None => Issue::delegate_id.is_null(),
            }))
            .filter(epic_id.map(|id| match id {
                Some(id) => Issue::epic_id.eq(id),
                None => Issue::epic_id.is_null(),
            }))
            .filter(release_id.map(release_filter))
            .filter(app)
            .filter(parent_id.map(|id| match id {
                Some(id) => Issue::parent_id.eq(id),
                None => Issue::parent_id.is_null(),
            }))
            .filter(text_filter)
            .filter(state);
        if is_ready {
            query = query
                .select((
                    "issues.*",
                    db::raw!("CASE WHEN issues.priority = 0 THEN 5 ELSE issues.priority END").alias("ready_rank"),
                ))
                .order_by("ready_rank");
        }
        let page = query
            .order_by(Issue::id.desc())
            .cursor_paginate::<Issue>(page_limit(params.limit))
            .cursor(&params.cursor)
            .await?;
        let (issues, next_cursor) = split_page(page, params.cursor.as_deref())?;

        let mut matches = match &tsquery {
            Some(tsquery) => {
                let issue_ids: Vec<Uuid> = issues.iter().map(|issue| issue.id).collect();
                text_matches(workspace_id, &issue_ids, tsquery).await?
            }
            None => HashMap::new(),
        };
        let listed: Vec<ListedIssue> = issue_summaries(&issues)
            .await?
            .into_iter()
            .zip(&issues)
            .map(|(summary, issue)| ListedIssue {
                summary,
                text_match: matches.remove(&issue.id),
            })
            .collect();

        reply(json!({ "issues": listed, "next_cursor": next_cursor }))
    }

    #[tool(
        description = "One issue with its description, comments, relations, acceptance criteria, references (attached files and links) and the mockups it is built from: read each one with mockup_get. A file reference has a download_url that lives 60 minutes.",
        annotations(read_only_hint = true)
    )]
    async fn issue_get(&self, Parameters(params): Parameters<IssueKeyParams>, caller: Caller) -> ToolResult {
        let issue = issue_keyed(&caller, &params.key).await?;
        let summary = issue_summary(&issue).await?;
        let is_assistant = matches!(caller.origin, super::Origin::Prompt { .. });
        let mut comments = subject_comments(
            caller.workspace_id,
            CommentSubject::Issue(issue.id),
            if is_assistant { 2 } else { u64::MAX },
        )
        .await?;
        let comments_truncated = is_assistant && comments.len() > 1;
        if comments_truncated {
            comments.remove(0);
        }

        reply(json!({
            "issue": summary,
            "description": issue.description,
            "comments": comments,
            "comments_truncated": comments_truncated,
            "relations": relations_view(caller.workspace_id, issue.id, &caller.projects).await?,
            "criteria": criteria_view(caller.workspace_id, issue.id).await?,
            "references": linked_references(caller.workspace_id, issue.id).await?,
            "environments": issue_environments(caller.workspace_id, issue.id, &caller.projects).await?,
            "mockups": issue_mockups(caller.workspace_id, issue.id, &caller.projects).await?,
        }))
    }

    #[tool(description = "Create an issue.")]
    async fn issue_create(&self, Parameters(params): Parameters<IssueCreateParams>, caller: Caller) -> ToolResult {
        let project = project_named(&caller, &params.project).await?;
        let status_id = status_id(project.id, params.status.as_deref()).await?;
        let labels = label_ids(&caller, project.id, params.labels.as_deref()).await?;
        let apps = match params.apps {
            Some(names) => Some(app_ids(caller.workspace_id, project.id, &names).await?),
            None => None,
        };
        let criteria = new_criteria(params.criteria.unwrap_or_default()).await?;
        let input = NewIssue {
            title: params.title.trim().to_owned(),
            description: resolve_titles(&caller, "description", params.description).await?,
            r#type: parse_type(&params.r#type)?,
            status_id,
            priority: params.priority.as_deref().map(parse_priority).transpose()?,
            assignee_id: parse_member(&caller, "assignee", params.assignee.as_deref())?.flatten(),
            delegate_id: parse_member(&caller, "delegate", params.delegate.as_deref())?.flatten(),
            reporter_id: None,
            parent_id: parse_parent(&caller, params.parent.as_deref()).await?.flatten(),
            epic_id: present(parse_epic(params.epic.as_deref())?),
            release_id: present(clearable(params.release.as_deref(), |text| parse_id("release", text))?),
            late_fix: None,
            app_ids: apps,
        };
        input.validate().await?;

        let created = db::transaction(async |_| {
            let created =
                create_issue(caller.workspace_id, caller.user_id, project.id, input, &caller.projects).await?;
            if let Some(labels) = labels {
                set_issue_labels(
                    caller.workspace_id,
                    caller.user_id,
                    project.id,
                    created.issue_id,
                    labels,
                )
                .await?;
            }
            if !criteria.is_empty() {
                let changes = CriteriaChanges {
                    add: criteria,
                    ..Default::default()
                };
                change_criteria(
                    caller.workspace_id,
                    caller.user_id,
                    project.id,
                    created.issue_id,
                    changes,
                )
                .await?;
            }

            Ok(created)
        })
        .await?;

        issue_reply(created.issue_id, &caller).await
    }

    #[tool(description = "Update an issue; omitted fields stay as they are.")]
    async fn issue_update(&self, Parameters(params): Parameters<IssueUpdateParams>, caller: Caller) -> ToolResult {
        let issue = issue_keyed(&caller, &params.key).await?;
        let status_id = status_id(issue.project_id, params.status.as_deref()).await?;
        let labels = label_ids(&caller, issue.project_id, params.labels.as_deref()).await?;
        let apps = match params.apps {
            Some(names) => Some(app_ids(caller.workspace_id, issue.project_id, &names).await?),
            None => None,
        };
        let change = IssueChange {
            title: present(params.title.map(|title| title.trim().to_owned())),
            description: present(
                resolve_titles(&caller, "description", params.description)
                    .await?
                    .map(Some),
            ),
            r#type: present(params.r#type.as_deref().map(parse_type).transpose()?),
            status_id: present(status_id),
            priority: present(params.priority.as_deref().map(parse_priority).transpose()?),
            assignee_id: present(parse_member(&caller, "assignee", params.assignee.as_deref())?),
            delegate_id: present(parse_member(&caller, "delegate", params.delegate.as_deref())?),
            reporter_id: Sometimes::Missing,
            parent_id: present(parse_parent(&caller, params.parent.as_deref()).await?),
            epic_id: present(parse_epic(params.epic.as_deref())?),
            release_id: present(clearable(params.release.as_deref(), |text| parse_id("release", text))?),
            late_fix: None,
            app_ids: present(apps),
        };
        change.validate().await?;

        db::transaction(async |_| {
            if let Some(status_id) = status_id {
                ensure_criteria_passed(caller.workspace_id, issue.project_id, issue.id, status_id).await?;
            }
            update_issue(
                caller.workspace_id,
                caller.user_id,
                issue.project_id,
                issue.id,
                change,
                &caller.projects,
            )
            .await?;
            if let Some(labels) = labels {
                set_issue_labels(caller.workspace_id, caller.user_id, issue.project_id, issue.id, labels).await?;
            }

            Ok(())
        })
        .await?;

        issue_reply(issue.id, &caller).await
    }

    #[tool(description = "Move an issue to the trash. It stays restorable for 30 days.")]
    async fn issue_delete(&self, Parameters(params): Parameters<IssueKeyParams>, caller: Caller) -> ToolResult {
        let issue = issue_keyed_or_trashed(&caller, &params.key).await?;
        set_deleted_at(
            caller.workspace_id,
            caller.user_id,
            issue.project_id,
            issue.id,
            Some(laravel::now().into()),
            false,
        )
        .await?;

        issue_reply(issue.id, &caller).await
    }

    #[tool(description = "Restore an issue from the trash.")]
    async fn issue_restore(&self, Parameters(params): Parameters<IssueKeyParams>, caller: Caller) -> ToolResult {
        let issue = issue_keyed_or_trashed(&caller, &params.key).await?;
        set_deleted_at(
            caller.workspace_id,
            caller.user_id,
            issue.project_id,
            issue.id,
            None,
            false,
        )
        .await?;

        issue_reply(issue.id, &caller).await
    }
}
