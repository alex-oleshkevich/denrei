use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;
use serde_json::json;

use crate::actions::apps::find_app;
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::actions::release_statuses::{STATUS_LIMIT, insert_at_position, is_last_in_category, name_is_taken};
use crate::models::{DeliveryCategory, DeliveryStatus};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

#[derive(Serialize)]
pub struct DeliveryStatusView {
    delivery_status_id: Uuid,
    project_id: Uuid,
    app_id: Uuid,
    name: String,
    category: DeliveryCategory,
    sort_order: f64,
}

impl From<DeliveryStatus> for DeliveryStatusView {
    fn from(status: DeliveryStatus) -> Self {
        Self {
            delivery_status_id: status.id,
            project_id: status.project_id,
            app_id: status.app_id,
            name: status.name,
            category: status.category,
            sort_order: status.sort_order,
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewDeliveryStatus {
    #[validate(required, max_length(32), NoHiddenCharacters)]
    pub name: String,
    pub category: DeliveryCategory,
}

#[laravel::input]
#[validate(authenticated)]
pub struct DeliveryStatusChange {
    #[validate(required, max_length(32), NoHiddenCharacters)]
    pub name: Sometimes<String>,
    #[validate(min_value(0))]
    pub position: Sometimes<i32>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct DeliveryStatusRemoval {
    pub move_to: Option<Uuid>,
}

#[derive(db::FromRow)]
struct MovedRelease {
    id: Uuid,
    deleted_at: Option<Timestamp>,
}

#[derive(db::FromRow)]
struct ActivityId {
    id: Uuid,
}

fn ensure_name_is_free(name: &str, others: &[DeliveryStatus]) -> laravel::Result<()> {
    if name_is_taken(name, others.iter().map(|status| status.name.as_str())) {
        return Err(InvalidInput::new()
            .with("name", "A delivery status with this name already exists.")
            .into());
    }

    Ok(())
}

async fn status_models(project_id: Uuid, app_id: Uuid) -> laravel::Result<Vec<DeliveryStatus>> {
    let mut statuses = DeliveryStatus::query()
        .filter(DeliveryStatus::project_id.eq(project_id) & DeliveryStatus::app_id.eq(app_id))
        .order_by(DeliveryStatus::sort_order.asc())
        .order_by(DeliveryStatus::id.asc())
        .get()
        .await?
        .into_iter()
        .collect::<Vec<_>>();
    statuses.sort_by_key(|status| status.category as u8);

    Ok(statuses)
}

pub async fn delivery_status_rows(
    workspace_id: Uuid,
    project_id: Uuid,
    app_id: Uuid,
) -> laravel::Result<Vec<DeliveryStatusView>> {
    find_project(workspace_id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    find_app(workspace_id, project_id, app_id).await?;
    let statuses = status_models(project_id, app_id).await?;

    Ok(statuses.into_iter().map(DeliveryStatusView::from).collect())
}

pub async fn delivery_status_view(workspace_id: Uuid, status_id: Uuid) -> laravel::Result<Option<DeliveryStatusView>> {
    let Some(status) = DeliveryStatus::first_where(DeliveryStatus::id.eq(status_id)).await? else {
        return Ok(None);
    };
    let project = find_project(workspace_id, status.project_id).await?;

    Ok(project.map(|_| status.into()))
}

// The lock comes first, so two writes cannot both pass the same count.
async fn locked_statuses(workspace_id: Uuid, project_id: Uuid, app_id: Uuid) -> laravel::Result<Vec<DeliveryStatus>> {
    lock_workspace(workspace_id).await?;
    find_project(workspace_id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    find_app(workspace_id, project_id, app_id).await?;

    status_models(project_id, app_id).await
}

fn status_change(status_id: Uuid, action: Action) -> Change {
    Change {
        model: "delivery_statuses",
        id: status_id,
        action,
    }
}

pub async fn create_delivery_status(
    workspace_id: Uuid,
    project_id: Uuid,
    app_id: Uuid,
    input: NewDeliveryStatus,
) -> laravel::Result<DeliveryStatusView> {
    db::transaction(async |tx| {
        let statuses = locked_statuses(workspace_id, project_id, app_id).await?;
        let category = input.category;
        if statuses.len() >= STATUS_LIMIT {
            return Err(InvalidInput::new()
                .with("name", "An app can have at most 30 delivery statuses.")
                .into());
        }
        ensure_name_is_free(&input.name, &statuses)?;

        let last = statuses.iter().rfind(|status| status.category == category);
        let status = create!(DeliveryStatus {
            project_id,
            app_id,
            name: input.name.as_str(),
            category,
            sort_order: last.map_or(1.0, |status| status.sort_order + 1.0),
        })
        .await?;
        record_change(tx, workspace_id, &[status_change(status.id, Action::Insert)]).await?;

        Ok(status.into())
    })
    .await
}

pub async fn update_delivery_status(
    workspace_id: Uuid,
    project_id: Uuid,
    app_id: Uuid,
    status_id: Uuid,
    change: DeliveryStatusChange,
) -> laravel::Result<DeliveryStatusView> {
    db::transaction(async |tx| {
        let mut statuses = locked_statuses(workspace_id, project_id, app_id).await?;
        let index = statuses
            .iter()
            .position(|status| status.id == status_id)
            .ok_or_else(|| laravel::abort(404))?;
        let mut status = statuses.remove(index);
        let mut changes = Vec::new();

        if let Some(name) = change.name.present().filter(|name| **name != status.name) {
            ensure_name_is_free(name, &statuses)?;
            update!(status { name: name.as_str() }).await?;
            changes.push(status_change(status_id, Action::Update));
        }

        if let Some(&position) = change.position.present() {
            let category = status.category;
            statuses.retain(|other| other.category == category);
            let index = insert_at_position(&mut statuses, status, position);
            for (order, other) in (1..).zip(statuses.iter_mut()) {
                let sort_order = f64::from(order);
                if other.sort_order != sort_order {
                    update!(other { sort_order }).await?;
                    changes.push(status_change(other.id, Action::Update));
                }
            }
            status = statuses.swap_remove(index);
        }

        if !changes.is_empty() {
            record_change(tx, workspace_id, &changes).await?;
        }

        Ok(status.into())
    })
    .await
}

// Only the status of a release row changes: its link, its time, the live version and the release stay.
pub async fn delete_delivery_status(
    workspace_id: Uuid,
    project_id: Uuid,
    app_id: Uuid,
    status_id: Uuid,
    actor_id: Uuid,
    move_to: Option<Uuid>,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        let mut statuses = locked_statuses(workspace_id, project_id, app_id).await?;
        let index = statuses
            .iter()
            .position(|status| status.id == status_id)
            .ok_or_else(|| laravel::abort(404))?;
        let is_last = is_last_in_category(statuses.iter().map(|status| status.category), statuses[index].category);
        let status = statuses.remove(index);
        if is_last {
            return Err(InvalidInput::new()
                .with("status_id", "A category needs at least one status.")
                .into());
        }

        let mut changes = vec![status_change(status_id, Action::Delete)];
        if let Some(move_to) = move_to {
            let target = statuses
                .into_iter()
                .find(|other| other.id == move_to && other.category == status.category)
                .ok_or_else(|| InvalidInput::new().with("move_to", "Choose another status of the same category."))?;
            let data = json!({ "from": status.name, "to": target.name, "category": target.category });
            let now: Timestamp = laravel::now().into();
            let logged = db::query!(
                tx,
                "INSERT INTO activity (id, workspace_id, release_id, actor_id, kind, data, created_at)
                 SELECT gen_random_uuid(), {workspace_id}, release_id, {actor_id}, 'release.delivery_changed',
                        {data}::jsonb || jsonb_build_object('app_id', app_id, 'version', version, 'url', delivery_url),
                        {now}
                 FROM release_apps
                 WHERE project_id = {project_id} AND app_id = {app_id} AND delivery_status_id = {status_id}
                 RETURNING id"
            )
            .insert_returning_all_as::<ActivityId>()
            .await?;
            let moved = db::query!(
                tx,
                "UPDATE release_apps a SET delivery_status_id = {move_to} FROM releases r
                 WHERE r.id = a.release_id AND a.project_id = {project_id} AND a.app_id = {app_id}
                   AND a.delivery_status_id = {status_id}
                 RETURNING r.id, r.deleted_at"
            )
            .update_returning_all_as::<MovedRelease>()
            .await?;
            changes.extend(
                moved
                    .iter()
                    .filter(|release| release.deleted_at.is_none())
                    .map(|release| Change {
                        model: "releases",
                        id: release.id,
                        action: Action::Update,
                    }),
            );
            changes.extend(logged.iter().map(|row| Change {
                model: "activity",
                id: row.id,
                action: Action::Insert,
            }));
        } else if db::query!(
            "SELECT release_id FROM release_apps
             WHERE project_id = {project_id} AND app_id = {app_id} AND delivery_status_id = {status_id} LIMIT 1"
        )
        .scalar::<Uuid>()
        .await?
        .is_some()
        {
            return Err(InvalidInput::new()
                .with("move_to", "Releases use this status. Choose a status to move them to.")
                .into());
        }

        DeliveryStatus::query()
            .filter(DeliveryStatus::app_id.eq(app_id) & DeliveryStatus::id.eq(status_id))
            .delete()
            .await?;
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}
