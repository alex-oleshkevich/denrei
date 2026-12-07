use laravel::db;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::Deserialize;

use crate::actions::labels::{LabelView, find_label};
use crate::actions::members::lock_workspace;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;
use crate::sync::{Action, Change, record_change};

#[laravel::input]
#[validate(authenticated)]
pub struct LabelMerge {
    into_label_id: Uuid,
}

#[derive(db::FromRow)]
struct AffectedId {
    id: Uuid,
}

#[derive(Deserialize)]
pub struct LabelMergeParams {
    slug: SlugParam,
    label_id: Uuid,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(LabelMergeParams {
        slug: SlugParam(slug),
        label_id,
    }): Params<LabelMergeParams>,
    Valid(input): Valid<LabelMerge>,
) -> laravel::Result<Json<LabelView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let target = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let source = find_label(workspace.id, label_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let target = find_label(workspace.id, input.into_label_id).await?;
        let Some(target) = target.filter(|target| {
            target.id != source.id
                && target.archived_at.is_none()
                && (target.project_id.is_none() || target.project_id == source.project_id)
        }) else {
            return Err(InvalidInput::new()
                .with(
                    "into_label_id",
                    "Choose another active label from the workspace or the same project.",
                )
                .into());
        };

        let (workspace_id, source_id, target_id, actor_id) = (workspace.id, source.id, target.id, user.id);
        let now: Timestamp = laravel::now().into();
        let affected = db::query!(
            tx,
            "UPDATE issues SET updated_at = {now} WHERE id IN (SELECT issue_id FROM issue_labels WHERE label_id = {source_id}) RETURNING id"
        )
        .update_returning_all_as::<AffectedId>()
        .await?;
        let removed = db::query!(
            tx,
            "INSERT INTO activity (id, workspace_id, issue_id, actor_id, kind, data, created_at) SELECT gen_random_uuid(), {workspace_id}, issue_id, {actor_id}, 'label.removed', jsonb_build_object('label_id', {source_id}::uuid), {now} FROM issue_labels WHERE label_id = {source_id} RETURNING id"
        )
        .insert_returning_all_as::<AffectedId>()
        .await?;
        let added = db::query!(
            tx,
            "INSERT INTO activity (id, workspace_id, issue_id, actor_id, kind, data, created_at) SELECT gen_random_uuid(), {workspace_id}, issue_id, {actor_id}, 'label.added', jsonb_build_object('label_id', {target_id}::uuid), {now} FROM issue_labels WHERE label_id = {source_id} AND issue_id NOT IN (SELECT issue_id FROM issue_labels WHERE label_id = {target_id}) RETURNING id"
        )
        .insert_returning_all_as::<AffectedId>()
        .await?;
        db::query!(
            tx,
            "INSERT INTO issue_labels (issue_id, label_id) SELECT issue_id, {target_id} FROM issue_labels WHERE label_id = {source_id} ON CONFLICT DO NOTHING"
        )
        .statement()
        .await?;
        db::query!(tx, "DELETE FROM labels WHERE id = {source_id}")
            .statement()
            .await?;

        let mut changes = vec![Change {
            model: "labels",
            id: source_id,
            action: Action::Delete,
        }];
        changes.extend(affected.iter().map(|row| Change {
            model: "issues",
            id: row.id,
            action: Action::Update,
        }));
        changes.extend(removed.iter().chain(&added).map(|row| Change {
            model: "activity",
            id: row.id,
            action: Action::Insert,
        }));
        record_change(tx, workspace_id, &changes).await?;

        Ok(LabelView::from(&target))
    })
    .await?;

    Ok(Json(target))
}
