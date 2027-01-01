use std::cmp::Reverse;

use laravel::db;
use laravel::http::Created;
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};

use crate::actions::environments::{IssueEnvironment, issue_environments};
use crate::actions::epics::find_epic_in_project;
use crate::actions::issue_agents::{IssueAgent, issue_agents};
use crate::actions::issue_spend::{IssueSpend, issue_spend, project_spend};
use crate::actions::issues::{
    IssueChange, IssueView, NewIssue, StatusView, create_issue, find_issue_by_key, is_blocked, issue_view, issue_views,
    project_statuses, release_filter, set_deleted_at, update_issue,
};
use crate::actions::mockups::links::{IssueMockup, issue_mockups};
use crate::actions::projects::{ProjectScope, find_project};
use crate::actions::pull_requests::{IssuePullRequest, IssuePullRequests, project_pull_requests, pull_requests_view};
use crate::actions::relations::{LightIssue, search_issues};
use crate::http::handlers::projects::ProjectParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::http::principal::ByPerson;
use crate::models::{Issue, User};

const ISSUES_PER_PROJECT: u64 = 1000;

#[derive(Deserialize)]
pub struct IssueParams {
    pub slug: SlugParam,
    pub project_id: Uuid,
    pub issue_id: Uuid,
}

#[derive(Deserialize)]
pub struct KeyParams {
    slug: SlugParam,
    key: String,
}

#[derive(Clone, Copy, Default, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum IssueTrash {
    #[default]
    Live,
    Only,
}

#[laravel::query]
pub struct IssueFilters {
    release_id: Option<Uuid>,
    epic_id: Option<Uuid>,
    focus_issue_id: Option<Uuid>,
    #[default]
    blocked: bool,
    #[default]
    trashed: IssueTrash,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
    Query(filters): Query<IssueFilters>,
    projects: ProjectScope,
) -> laravel::Result<Json<Vec<IssueView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if !projects.allows(project_id) {
        return Err(laravel::abort(404));
    }
    let project = find_project(workspace.id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let (trash_filter, order) = match filters.trashed {
        IssueTrash::Live => (Issue::deleted_at.is_null(), Issue::number.desc()),
        IssueTrash::Only => (Issue::deleted_at.is_not_null(), Issue::deleted_at.desc()),
    };
    let mut scope = Issue::project_id.eq(project.id) & trash_filter;
    if let Some(release_id) = filters.release_id {
        scope &= release_filter(Some(release_id));
    }
    if let Some(epic_id) = filters.epic_id {
        find_epic_in_project(workspace.id, project.id, epic_id).await?;
        scope &= Issue::epic_id.eq(epic_id);
    }
    if filters.blocked {
        scope &= Issue::deleted_at.is_null() & is_blocked(&projects);
    }

    let mut query = Issue::query().filter(scope);
    if let Some(issue_id) = filters.focus_issue_id {
        query = query.order_by(db::raw!("issues.id <> {issue_id}"));
    }
    let mut issues = query.order_by(order).limit(ISSUES_PER_PROJECT).get().await?;
    if let Some(issue_id) = filters.focus_issue_id
        && issues.first().is_some_and(|issue| issue.id == issue_id)
    {
        match filters.trashed {
            IssueTrash::Live => issues.sort_unstable_by_key(|issue| Reverse(issue.number)),
            IssueTrash::Only => issues.sort_unstable_by_key(|issue| Reverse(issue.deleted_at)),
        }
    }

    Ok(Json(issue_views(&issues).await?))
}

#[laravel::query]
pub struct IssueSearch {
    #[default]
    q: String,
}

pub async fn search(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(search): Query<IssueSearch>,
) -> laravel::Result<Json<Vec<LightIssue>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(search_issues(workspace.id, &search.q).await?))
}

pub async fn statuses(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
) -> laravel::Result<Json<Vec<StatusView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let project = find_project(workspace.id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let statuses = project_statuses(project.id).await?;

    Ok(Json(statuses.iter().map(StatusView::from).collect()))
}

pub async fn project_pull_request_marks(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
) -> laravel::Result<Json<Vec<IssuePullRequest>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let project = find_project(workspace.id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let issue_limit = ISSUES_PER_PROJECT.cast_signed();

    Ok(Json(
        project_pull_requests(workspace.id, project.id, issue_limit).await?,
    ))
}

pub async fn project_spend_marks(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
) -> laravel::Result<Json<Vec<IssueSpend>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let project = find_project(workspace.id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(project_spend(workspace.id, project.id, ISSUES_PER_PROJECT).await?))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<KeyParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<IssueView>> {
    let issue = issue_by_key(user.id, params, &scope).await?;
    Ok(Json(issue_view(&issue).await?))
}

pub async fn pull_requests(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<KeyParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<IssuePullRequests>> {
    let issue = issue_by_key(user.id, params, &scope).await?;
    Ok(Json(pull_requests_view(issue.workspace_id, issue.id).await?))
}

pub async fn environments(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<KeyParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<IssueEnvironment>>> {
    let issue = issue_by_key(user.id, params, &scope).await?;
    Ok(Json(issue_environments(issue.workspace_id, issue.id, &scope).await?))
}

pub async fn agents(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<KeyParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<IssueAgent>>> {
    let issue = issue_by_key(user.id, params, &scope).await?;
    Ok(Json(issue_agents(issue.workspace_id, &issue).await?))
}

pub async fn spend(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<KeyParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Option<IssueSpend>>> {
    let issue = issue_by_key(user.id, params, &scope).await?;
    Ok(Json(issue_spend(issue.workspace_id, issue.id).await?))
}

pub async fn mockups(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<KeyParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<IssueMockup>>> {
    let issue = issue_by_key(user.id, params, &scope).await?;
    Ok(Json(issue_mockups(issue.workspace_id, issue.id, &scope).await?))
}

async fn issue_by_key(
    user_id: Uuid,
    KeyParams {
        slug: SlugParam(slug),
        key,
    }: KeyParams,
    scope: &ProjectScope,
) -> laravel::Result<Issue> {
    let (workspace, _) = active_membership(&slug, user_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    find_issue_by_key(workspace.id, &key)
        .await?
        .filter(|issue| issue.workspace_id == workspace.id && scope.allows(issue.project_id))
        .ok_or_else(|| laravel::abort(404))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
    scope: ProjectScope,
    ByPerson(by_person): ByPerson,
    Valid(mut input): Valid<NewIssue>,
) -> laravel::Result<Created<IssueView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    if !by_person {
        input.late_fix = None;
    }
    let issue = create_issue(workspace.id, user.id, project_id, input, &scope).await?;

    Ok(Created(issue))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    scope: ProjectScope,
    ByPerson(by_person): ByPerson,
    Valid(mut change): Valid<IssueChange>,
) -> laravel::Result<Json<IssueView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    if !by_person {
        change.late_fix = None;
    }
    let issue = update_issue(workspace.id, user.id, project_id, issue_id, change, &scope).await?;

    Ok(Json(issue))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    ByPerson(by_person): ByPerson,
) -> laravel::Result<Json<IssueView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(
        set_deleted_at(
            workspace.id,
            user.id,
            project_id,
            issue_id,
            Some(laravel::now().into()),
            by_person,
        )
        .await?,
    ))
}
