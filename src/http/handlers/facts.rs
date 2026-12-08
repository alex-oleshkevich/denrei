use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use crate::actions::facts::{
    FACTS_PER_PROJECT, FactChange, FactFilter, FactView, NewFact, create_fact, delete_fact, list_facts, update_fact,
};
use crate::actions::projects::find_project;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[derive(Deserialize)]
pub struct ProjectParams {
    slug: SlugParam,
    project_id: Uuid,
}

#[derive(Deserialize)]
pub struct FactParams {
    slug: SlugParam,
    project_id: Uuid,
    fact_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
) -> laravel::Result<Json<Vec<FactView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let project = find_project(workspace.id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let filter = FactFilter {
        kind: None,
        is_pinned_only: false,
        query: None,
        include_superseded: true,
        limit: FACTS_PER_PROJECT,
    };

    Ok(Json(list_facts(workspace.id, project.id, &filter).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(ProjectParams {
        slug: SlugParam(slug),
        project_id,
    }): Params<ProjectParams>,
    Valid(input): Valid<NewFact>,
) -> laravel::Result<Created<FactView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Created(create_fact(workspace.id, user.id, project_id, input).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(FactParams {
        slug: SlugParam(slug),
        project_id,
        fact_id,
    }): Params<FactParams>,
    Valid(change): Valid<FactChange>,
) -> laravel::Result<Json<FactView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(update_fact(workspace.id, project_id, fact_id, change).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(FactParams {
        slug: SlugParam(slug),
        project_id,
        fact_id,
    }): Params<FactParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    delete_fact(workspace.id, project_id, fact_id).await?;

    Ok(NoContent)
}
