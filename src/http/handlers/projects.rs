use laravel::db;
use laravel::http::{Created, NoContent};
use laravel::model::create;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::ValidRequest;
use serde::Deserialize;

use crate::actions::members::lock_workspace;
use crate::actions::projects::{
    ProjectChange, ProjectScope, ProjectView, delete_project, ensure_key_is_free, list_projects, update_project,
};
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::http::principal::Principal;
use crate::models::{Hue, MemberPolicy, Project, ReleaseStage, ReleaseStatus, Status, StatusCategory, User};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

const SEEDED_STATUSES: [(&str, StatusCategory, f64); 8] = [
    ("Backlog", StatusCategory::Backlog, 1.0),
    ("Todo", StatusCategory::Unstarted, 1.0),
    ("In Progress", StatusCategory::Started, 1.0),
    ("Testing", StatusCategory::Started, 2.0),
    ("In Review", StatusCategory::Started, 3.0),
    ("Done", StatusCategory::Completed, 1.0),
    ("Canceled", StatusCategory::Canceled, 1.0),
    ("Duplicate", StatusCategory::Duplicate, 1.0),
];

const SEEDED_RELEASE_STATUSES: [(&str, ReleaseStage, f64); 5] = [
    ("Planned", ReleaseStage::Planning, 1.0),
    ("Code freeze", ReleaseStage::Stabilizing, 1.0),
    ("Staging", ReleaseStage::Stabilizing, 2.0),
    ("Released", ReleaseStage::Released, 1.0),
    ("Canceled", ReleaseStage::Canceled, 1.0),
];

#[laravel::input]
#[validate(authenticated)]
pub struct NewProject {
    #[validate(required, max_length(64), NoHiddenCharacters)]
    name: String,
    #[validate(required, regex(r"\A[A-Z][A-Z0-9]{1,4}\z"))]
    key: String,
    hue: Hue,
}

#[derive(Deserialize)]
pub struct ProjectParams {
    pub(crate) slug: SlugParam,
    pub(crate) project_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<ProjectView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let projects = list_projects(workspace.id, &scope).await?;

    Ok(Json(projects.iter().map(ProjectView::from).collect()))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewProject>,
) -> laravel::Result<Created<ProjectView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let project = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        ensure_key_is_free(workspace.id, &input.key, None).await?;
        let mut project = create!(Project {
            workspace_id: workspace.id,
            key: input.key.as_str(),
            name: input.name.as_str(),
            hue: input.hue,
        })
        .await?;
        for (name, category, sort_order) in SEEDED_STATUSES {
            create!(Status {
                project_id: project.id,
                name,
                category,
                sort_order,
            })
            .await?;
        }
        for (name, category, sort_order) in SEEDED_RELEASE_STATUSES {
            create!(ReleaseStatus {
                project_id: project.id,
                name,
                category,
                sort_order,
            })
            .await?;
        }
        let change = Change {
            model: "projects",
            id: project.id,
            action: Action::Insert,
        };
        record_change(tx, workspace.id, &[change]).await?;
        project.load(Project::repositories).await?;

        Ok(ProjectView::from(&project))
    })
    .await?;

    Ok(Created(project))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
    input: ValidRequest<ProjectChange>,
) -> laravel::Result<Json<ProjectView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let (change, request) = input.into_parts();
    // An agent holding a key must not switch on its own unattended runs, or switch off its criteria gate.
    let changes_agent_limits = change.wake_on_ci_errors.present().is_some()
        || change.wake_on_reviews.present().is_some()
        || change.require_passed_criteria.present().is_some();
    if changes_agent_limits && request.extension::<Principal>().is_some() {
        return Err(laravel::abort(403));
    }

    Ok(Json(update_project(workspace.id, project_id, &change).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
    request: Request,
) -> laravel::Result<NoContent> {
    let (workspace, membership) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    // An owner's key in an agent's hands must not wipe a project: deletes need a person's session.
    if request.extension::<Principal>().is_some() {
        return Err(laravel::abort(403));
    }
    user.authorize(MemberPolicy::manage, &membership).await?;

    delete_project(workspace.id, project_id).await?;

    Ok(NoContent)
}
