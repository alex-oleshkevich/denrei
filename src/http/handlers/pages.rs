use laravel::http::{Created, NoContent, Response, StatusCode};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;

use crate::actions::links::{LinkedFrom, linked_from};
use crate::actions::pages::{
    NewPage, PageChange, PageConflict, PageDetail, PageSummary, PageWrite, create_page, delete_page_forever,
    discard_page, duplicate_page, find_page, page_detail, page_summaries, restore_page, search_pages, trash_page,
    update_page,
};
use crate::actions::projects::ProjectScope;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[derive(Deserialize)]
pub struct PageParams {
    pub slug: SlugParam,
    pub page_id: Uuid,
}

#[laravel::query]
pub struct PageListFilters {
    project_id: Option<Uuid>,
    #[default]
    trashed: bool,
}

#[laravel::query]
pub struct PageParts {
    /// An open editor holds the text already.
    #[default]
    skip_body: bool,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(filters): Query<PageListFilters>,
) -> laravel::Result<Json<Vec<PageSummary>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(
        page_summaries(workspace.id, filters.project_id, filters.trashed).await?,
    ))
}

#[laravel::query]
pub struct PageSearch {
    #[default]
    q: String,
}

pub async fn search(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(search): Query<PageSearch>,
    scope: ProjectScope,
) -> laravel::Result<Json<Vec<PageSummary>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(search_pages(workspace.id, &search.q, None, &scope).await?))
}

pub async fn linked(
    Authenticated(user): Authenticated<User>,
    Params(PageParams {
        slug: SlugParam(slug),
        page_id,
    }): Params<PageParams>,
    scope: ProjectScope,
) -> laravel::Result<Json<LinkedFrom>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let page = find_page(workspace.id, page_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(linked_from(workspace.id, page.id, &scope).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    scope: ProjectScope,
    Valid(input): Valid<NewPage>,
) -> laravel::Result<Created<PageDetail>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let is_blank = input.title.is_none() && input.body.is_none() && input.icon.is_none();
    let page = create_page(workspace.id, user.id, input, is_blank, &scope).await?;

    Ok(Created(page_detail(workspace.id, &page).await?))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(PageParams {
        slug: SlugParam(slug),
        page_id,
    }): Params<PageParams>,
    Query(parts): Query<PageParts>,
) -> laravel::Result<Json<PageDetail>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let page = find_page(workspace.id, page_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let mut detail = page_detail(workspace.id, &page).await?;
    if parts.skip_body && page.deleted_at.is_none() {
        detail.body = None;
    }

    Ok(Json(detail))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(PageParams {
        slug: SlugParam(slug),
        page_id,
    }): Params<PageParams>,
    scope: ProjectScope,
    Valid(change): Valid<PageChange>,
) -> laravel::Result<Response> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    match update_page(workspace.id, user.id, page_id, change, &[], &scope).await? {
        PageWrite::Saved(page) => Ok(Json(page_detail(workspace.id, &page).await?).into_response()),
        PageWrite::Conflict(page) => Ok((StatusCode::CONFLICT, Json(PageConflict::from(page))).into_response()),
    }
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
    trash_page(workspace.id, user.id, page_id).await?;

    Ok(NoContent)
}

pub async fn restore(
    Authenticated(user): Authenticated<User>,
    Params(PageParams {
        slug: SlugParam(slug),
        page_id,
    }): Params<PageParams>,
) -> laravel::Result<Json<PageDetail>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let page = restore_page(workspace.id, user.id, page_id).await?;

    Ok(Json(page_detail(workspace.id, &page).await?))
}

pub async fn duplicate(
    Authenticated(user): Authenticated<User>,
    Params(PageParams {
        slug: SlugParam(slug),
        page_id,
    }): Params<PageParams>,
    scope: ProjectScope,
) -> laravel::Result<Created<PageDetail>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let page = duplicate_page(workspace.id, user.id, page_id, &scope).await?;

    Ok(Created(page_detail(workspace.id, &page).await?))
}

pub async fn forever(
    Authenticated(user): Authenticated<User>,
    Params(PageParams {
        slug: SlugParam(slug),
        page_id,
    }): Params<PageParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    delete_page_forever(workspace.id, page_id).await?;

    Ok(NoContent)
}

pub async fn discard(
    Authenticated(user): Authenticated<User>,
    Params(PageParams {
        slug: SlugParam(slug),
        page_id,
    }): Params<PageParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    discard_page(workspace.id, user.id, page_id).await?;

    Ok(NoContent)
}
