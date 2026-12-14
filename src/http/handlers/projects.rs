use laravel::db;
use laravel::http::{Created, NoContent};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::Sometimes;
use serde::Deserialize;

use crate::actions::members::lock_workspace;
use crate::actions::projects::{
    ProjectScope, ProjectView, delete_project, ensure_key_is_free, find_project, list_projects,
};
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::http::principal::Principal;
use crate::models::{Hue, MemberPolicy, Project, Status, StatusCategory, User};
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

#[laravel::input]
#[validate(authenticated)]
pub struct NewProject {
    #[validate(required, max_length(64))]
    name: String,
    #[validate(required, regex(r"\A[A-Z][A-Z0-9]{1,4}\z"))]
    key: String,
    hue: Hue,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ProjectChange {
    #[validate(required, max_length(64))]
    name: Sometimes<String>,
    #[validate(required, regex(r"\A[A-Z][A-Z0-9]{1,4}\z"))]
    key: Sometimes<String>,
    hue: Sometimes<Hue>,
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
        let project = create!(Project {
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
        let change = Change {
            model: "projects",
            id: project.id,
            action: Action::Insert,
        };
        record_change(tx, workspace.id, &[change]).await?;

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
    Valid(change): Valid<ProjectChange>,
) -> laravel::Result<Json<ProjectView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let project = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let mut project = find_project(workspace.id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let key = change.key.present().unwrap_or(&project.key).clone();
        let name = change.name.present().unwrap_or(&project.name).clone();
        let hue = change.hue.present().copied().unwrap_or(project.hue);
        ensure_key_is_free(workspace.id, &key, Some(project.id)).await?;
        update!(project { name, key, hue }).await?;
        let change = Change {
            model: "projects",
            id: project.id,
            action: Action::Update,
        };
        record_change(tx, workspace.id, &[change]).await?;

        Ok(ProjectView::from(&project))
    })
    .await?;

    Ok(Json(project))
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
