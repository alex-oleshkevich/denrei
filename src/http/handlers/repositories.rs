use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::ValidRequest;
use serde::Deserialize;

use crate::actions::projects::{ProjectView, find_project};
use crate::actions::repositories::{
    AvailableRepository, RepositoryLink, available_repositories, link_repository, unlink_repository,
};
use crate::http::handlers::projects::ProjectParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::http::principal::Principal;
use crate::models::{MemberPolicy, User, Workspace};

#[derive(Deserialize)]
pub struct RepositoryParams {
    slug: SlugParam,
    project_id: Uuid,
    repository_id: Uuid,
}

pub async fn available(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
    request: Request,
) -> laravel::Result<Json<Vec<AvailableRepository>>> {
    let workspace = managed_workspace(&slug, &user, &request).await?;
    find_project(workspace.id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(available_repositories(workspace.id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
    input: ValidRequest<RepositoryLink>,
) -> laravel::Result<Created<ProjectView>> {
    let (link, request) = input.into_parts();
    let workspace = managed_workspace(&slug, &user, &request).await?;
    find_project(workspace.id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Created(link_repository(workspace.id, project_id, &link).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(RepositoryParams {
        slug: SlugParam(slug),
        project_id,
        repository_id,
    }): Params<RepositoryParams>,
    request: Request,
) -> laravel::Result<NoContent> {
    let workspace = managed_workspace(&slug, &user, &request).await?;

    unlink_repository(workspace.id, project_id, repository_id).await?;

    Ok(NoContent)
}

async fn managed_workspace(slug: &str, user: &User, request: &Request) -> laravel::Result<Workspace> {
    let (workspace, membership) = active_membership(slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    // An agent may hold an owner's key: choosing which code agents get needs a person's session.
    if request.extension::<Principal>().is_some() {
        return Err(laravel::abort(403));
    }
    user.authorize(MemberPolicy::manage, &membership).await?;

    Ok(workspace)
}
