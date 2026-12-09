use laravel::http::NoContent;
use laravel::prelude::*;

use crate::actions::pages::{PageSummary, favorite_pages, set_favorite};
use crate::http::handlers::pages::PageParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<PageSummary>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(favorite_pages(workspace.id, user.id).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(PageParams {
        slug: SlugParam(slug),
        page_id,
    }): Params<PageParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    set_favorite(workspace.id, user.id, page_id, true).await?;

    Ok(NoContent)
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(PageParams {
        slug: SlugParam(slug),
        page_id,
    }): Params<PageParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    set_favorite(workspace.id, user.id, page_id, false).await?;

    Ok(NoContent)
}
