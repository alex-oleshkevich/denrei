use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::InvalidInput;

use crate::actions::links::{LINKS_PER_BODY, LinkTarget, link_targets, search_link_targets};
use crate::actions::projects::ProjectScope;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[laravel::query]
pub struct LinkTargetIds {
    #[default]
    ids: String,
}

#[laravel::query]
pub struct LinkTargetSearch {
    #[default]
    q: String,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(query): Query<LinkTargetIds>,
) -> laravel::Result<Json<Vec<LinkTarget>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let ids = parse_ids(&query.ids)?;

    Ok(Json(link_targets(workspace.id, &ids).await?))
}

pub async fn search(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(search): Query<LinkTargetSearch>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<LinkTarget>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(search_link_targets(workspace.id, &search.q, &scope).await?))
}

fn parse_ids(ids: &str) -> laravel::Result<Vec<Uuid>> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }

    let parts: Vec<&str> = ids.split(',').take(LINKS_PER_BODY + 1).collect();
    if parts.len() > LINKS_PER_BODY {
        return Err(InvalidInput::new()
            .with("ids", "Ask for at most 200 ids at a time.")
            .into());
    }

    parts
        .into_iter()
        .map(|part| {
            Uuid::parse_str(part)
                .map_err(|_| laravel::Error::from(InvalidInput::new().with("ids", "Every id must be a UUID.")))
        })
        .collect()
}
