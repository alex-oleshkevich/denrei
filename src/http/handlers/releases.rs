use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::civil::Date;
use serde::Deserialize;

use super::apps::workspace_id;
use super::projects::ProjectParams;
use super::workspaces::SlugParam;
use crate::actions::projects::find_project;
use crate::actions::release_versions::VersionBump;
use crate::actions::releases::{
    NewRelease, RELEASE_LIMIT, ReleaseActivityView, ReleaseChange, ReleaseDetail, ReleaseSuggestion, ReleaseTrash,
    ReleaseView, ReleaseWrite, ShipRelease, create_release, find_release, release_activity_views, release_detail,
    release_rows, set_release_deleted_at, ship_release, suggest_release, update_release,
};
use crate::http::principal::ByPerson;
use crate::models::{Activity, User};

const RELEASE_ACTIVITY_LIMIT: u64 = 500;

#[derive(Deserialize)]
pub struct ReleaseParams {
    slug: SlugParam,
    project_id: Uuid,
    release_id: Uuid,
}

#[laravel::query]
pub struct ReleaseFilters {
    version: Option<String>,
    #[default]
    trashed: ReleaseTrash,
}

#[laravel::query]
pub struct SuggestionParams {
    bump: Option<VersionBump>,
    target_date: Option<Date>,
    release_id: Option<Uuid>,
}

pub async fn suggestion(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
    Query(input): Query<SuggestionParams>,
) -> laravel::Result<Json<ReleaseSuggestion>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let project = find_project(workspace_id, params.project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    Ok(Json(
        suggest_release(&project, input.release_id, input.target_date, input.bump).await?,
    ))
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
    Query(filters): Query<ReleaseFilters>,
) -> laravel::Result<Json<Vec<ReleaseView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    find_project(workspace_id, params.project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    Ok(Json(
        release_rows(
            workspace_id,
            Some(params.project_id),
            None,
            filters.version.as_deref(),
            filters.trashed,
            RELEASE_LIMIT,
            0,
        )
        .await?,
    ))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ReleaseParams>,
) -> laravel::Result<Json<ReleaseDetail>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let release = find_release(workspace_id, params.project_id, params.release_id).await?;
    Ok(Json(release_detail(release).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ProjectParams>,
    Valid(input): Valid<NewRelease>,
) -> laravel::Result<Created<ReleaseWrite>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Created(
        create_release(workspace_id, params.project_id, user.id, input).await?,
    ))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ReleaseParams>,
    ByPerson(by_person): ByPerson,
    Valid(change): Valid<ReleaseChange>,
) -> laravel::Result<Json<ReleaseWrite>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let (project_id, release_id) = (params.project_id, params.release_id);
    Ok(Json(
        update_release(workspace_id, project_id, release_id, user.id, change, by_person).await?,
    ))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ReleaseParams>,
) -> laravel::Result<NoContent> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    set_release_deleted_at(
        workspace_id,
        params.project_id,
        params.release_id,
        user.id,
        Some(laravel::now().into()),
    )
    .await?;
    Ok(NoContent)
}

pub async fn ship(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ReleaseParams>,
    Valid(input): Valid<ShipRelease>,
) -> laravel::Result<Json<ReleaseDetail>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Json(
        ship_release(workspace_id, params.project_id, params.release_id, user.id, input).await?,
    ))
}

pub async fn restore(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ReleaseParams>,
) -> laravel::Result<Json<ReleaseDetail>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    Ok(Json(
        set_release_deleted_at(workspace_id, params.project_id, params.release_id, user.id, None).await?,
    ))
}

pub async fn activity(
    Authenticated(user): Authenticated<User>,
    Params(params): Params<ReleaseParams>,
) -> laravel::Result<Json<Vec<ReleaseActivityView>>> {
    let workspace_id = workspace_id(&params.slug, user.id).await?;
    let release = find_release(workspace_id, params.project_id, params.release_id).await?;
    let mut activity = Activity::query()
        .filter(
            Activity::workspace_id.eq(workspace_id)
                & Activity::release_id.eq(release.id)
                & !Activity::kind.starts_with("comment."),
        )
        .order_by(Activity::created_at.desc())
        .order_by(Activity::id.desc())
        .limit(RELEASE_ACTIVITY_LIMIT)
        .get()
        .await?;
    activity.reverse();
    Ok(Json(release_activity_views(&release, &activity).await?))
}
