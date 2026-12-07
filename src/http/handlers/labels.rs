use laravel::db;
use laravel::http::Created;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Deserialize;

use crate::actions::labels::{LabelView, ensure_name_is_free, find_label};
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{Hue, Label, User};
use crate::sync::{Action, Change, record_change};

const LABELS_PER_WORKSPACE: u64 = 1000;

#[laravel::input]
#[validate(authenticated)]
pub struct NewLabel {
    #[validate(required, max_length(64))]
    name: String,
    hue: Hue,
    #[validate(max_length(64))]
    group_name: Option<String>,
    #[validate(max_length(1000))]
    description: Option<String>,
    project_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct LabelChange {
    #[validate(required, max_length(64))]
    name: Sometimes<String>,
    hue: Sometimes<Hue>,
    #[validate(max_length(64))]
    group_name: Sometimes<Option<String>>,
    #[validate(max_length(1000))]
    description: Sometimes<Option<String>>,
    archived: Sometimes<bool>,
}

#[derive(Deserialize)]
pub struct LabelParams {
    slug: SlugParam,
    label_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<LabelView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let labels = Label::query()
        .filter(Label::workspace_id.eq(workspace.id))
        .order_by(Label::name.asc())
        .order_by(Label::id.asc())
        .limit(LABELS_PER_WORKSPACE)
        .get()
        .await?;

    Ok(Json(labels.iter().map(LabelView::from).collect()))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewLabel>,
) -> laravel::Result<Created<LabelView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let label = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        if let Some(project_id) = input.project_id
            && find_project(workspace.id, project_id).await?.is_none()
        {
            return Err(InvalidInput::new()
                .with("project_id", "This project is not in the workspace.")
                .into());
        }
        ensure_name_is_free(tx, workspace.id, input.project_id, &input.name, None).await?;
        if Label::query()
            .filter(Label::workspace_id.eq(workspace.id))
            .count()
            .await?
            >= LABELS_PER_WORKSPACE
        {
            return Err(InvalidInput::new()
                .with("name", "This workspace has reached its label limit.")
                .into());
        }

        let label = create!(Label {
            workspace_id: workspace.id,
            project_id: input.project_id,
            name: input.name.as_str(),
            hue: input.hue,
            group_name: input.group_name.as_deref(),
            description: input.description.as_deref().unwrap_or_default(),
        })
        .await?;
        let changes = [Change {
            model: "labels",
            id: label.id,
            action: Action::Insert,
        }];
        record_change(tx, workspace.id, &changes).await?;

        Ok(LabelView::from(&label))
    })
    .await?;

    Ok(Created(label))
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
