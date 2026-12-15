use laravel::db;
use laravel::http::StatusCode;
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};

use crate::actions::labels::{
    LABELS_PER_WORKSPACE, LabelChange, LabelView, NewLabel, create_label, restore_label, trash_label, update_label,
};
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{Label, User};

#[derive(Deserialize)]
pub struct LabelParams {
    pub(crate) slug: SlugParam,
    pub(crate) label_id: Uuid,
}

#[laravel::query]
pub struct LabelListFilters {
    trashed: Option<String>,
}

#[derive(Serialize, db::FromRow)]
pub struct LabelCount {
    label_id: Uuid,
    issue_count: i64,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(filters): Query<LabelListFilters>,
) -> laravel::Result<Json<Vec<LabelView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let labels = Label::query()
        .filter(Label::workspace_id.eq(workspace.id))
        .filter(match filters.trashed.as_deref() {
            Some("only") => Label::deleted_at.is_not_null(),
            _ => Label::deleted_at.is_null(),
        })
        .order_by(Label::name.asc())
        .order_by(Label::id.asc())
        .limit(LABELS_PER_WORKSPACE)
        .get()
        .await?;

    Ok(Json(labels.iter().map(LabelView::from).collect()))
}

pub async fn counts(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<LabelCount>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let workspace_id = workspace.id;

    let counts = db::query!(
        "SELECT il.label_id, count(*) AS issue_count \
         FROM issue_labels il \
         JOIN issues i ON i.id = il.issue_id \
         JOIN labels l ON l.id = il.label_id AND l.deleted_at IS NULL \
         WHERE i.workspace_id = {workspace_id} AND i.deleted_at IS NULL \
         GROUP BY il.label_id"
    )
    .select_as::<LabelCount>()
    .await?;

    Ok(Json(counts))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewLabel>,
) -> laravel::Result<(StatusCode, Json<LabelView>)> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let (label, is_restored) = create_label(workspace.id, input).await?;
    let status = if is_restored {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };

    Ok((status, Json(label)))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(LabelParams {
        slug: SlugParam(slug),
        label_id,
    }): Params<LabelParams>,
    Valid(change): Valid<LabelChange>,
) -> laravel::Result<Json<LabelView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(update_label(workspace.id, label_id, &change).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(LabelParams {
        slug: SlugParam(slug),
        label_id,
    }): Params<LabelParams>,
) -> laravel::Result<Json<LabelView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(trash_label(workspace.id, label_id).await?))
}

pub async fn restore(
    Authenticated(user): Authenticated<User>,
    Params(LabelParams {
        slug: SlugParam(slug),
        label_id,
    }): Params<LabelParams>,
) -> laravel::Result<Json<LabelView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(restore_label(workspace.id, label_id).await?))
}
