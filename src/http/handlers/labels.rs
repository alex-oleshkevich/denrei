use laravel::db;
use laravel::http::Created;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::Sometimes;
use serde::{Deserialize, Serialize};

use crate::actions::labels::{
    LABELS_PER_WORKSPACE, LabelView, NewLabel, create_label, ensure_name_is_free, find_label,
};
use crate::actions::members::lock_workspace;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{Hue, Label, User};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

#[laravel::input]
#[validate(authenticated)]
pub struct LabelChange {
    #[validate(required, max_length(64), NoHiddenCharacters)]
    name: Sometimes<String>,
    hue: Sometimes<Hue>,
    #[validate(max_length(64), NoHiddenCharacters)]
    group_name: Sometimes<Option<String>>,
    #[validate(max_length(1000))]
    description: Sometimes<Option<String>>,
    archived: Sometimes<bool>,
}

#[derive(Deserialize)]
pub struct LabelParams {
    pub(crate) slug: SlugParam,
    pub(crate) label_id: Uuid,
}

#[derive(Serialize, db::FromRow)]
pub struct LabelCount {
    label_id: Uuid,
    issue_count: i64,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<LabelView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let labels = Label::query()
        .filter(Label::workspace_id.eq(workspace.id) & Label::deleted_at.is_null())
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
) -> laravel::Result<Created<LabelView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Created(create_label(workspace.id, input).await?))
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

    let label = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let mut label = find_label(workspace.id, label_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let name = change.name.present().unwrap_or(&label.name).clone();
        let hue = change.hue.present().copied().unwrap_or(label.hue);
        let group_name = match &change.group_name {
            Sometimes::Present(group_name) => group_name.clone(),
            Sometimes::Missing => label.group_name.clone(),
        };
        let description = match &change.description {
            Sometimes::Present(description) => description.clone().unwrap_or_default(),
            Sometimes::Missing => label.description.clone(),
        };
        let archived_at = match change.archived.present() {
            Some(true) => label.archived_at.or_else(|| Some(laravel::now().into())),
            Some(false) => None,
            None => label.archived_at,
        };

        let is_change = name != label.name
            || hue != label.hue
            || group_name != label.group_name
            || description != label.description
            || archived_at.is_some() != label.archived_at.is_some();
        if is_change {
            if name != label.name {
                ensure_name_is_free(tx, workspace.id, label.project_id, &name, Some(label.id)).await?;
            }
            update!(label {
                name,
                hue,
                group_name,
                description,
                archived_at
            })
            .await?;
            let changes = [Change {
                model: "labels",
                id: label.id,
                action: Action::Update,
            }];
            record_change(tx, workspace.id, &changes).await?;
        }

        Ok(LabelView::from(&label))
    })
    .await?;

    Ok(Json(label))
}
