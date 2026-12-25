use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;
use serde_json::{Value, json};

use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::models::{Release, ReleaseStage, ReleaseStatus};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

const STATUSES_PER_PROJECT: usize = 30;

#[derive(Serialize)]
pub struct ReleaseStatusView {
    pub status_id: Uuid,
    project_id: Uuid,
    pub name: String,
    pub category: ReleaseStage,
    sort_order: f64,
}

impl ReleaseStatusView {
    pub fn label(&self) -> Value {
        json!({ "name": self.name, "category": self.category })
    }
}

impl From<ReleaseStatus> for ReleaseStatusView {
    fn from(status: ReleaseStatus) -> Self {
        Self {
            status_id: status.id,
            project_id: status.project_id,
            name: status.name,
            category: status.category,
            sort_order: status.sort_order,
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewReleaseStatus {
    #[validate(required, max_length(32), NoHiddenCharacters)]
    pub name: String,
    pub category: ReleaseStage,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ReleaseStatusChange {
    #[validate(required, max_length(32), NoHiddenCharacters)]
    pub name: Sometimes<String>,
    #[validate(min_value(0))]
    pub position: Sometimes<i32>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ReleaseStatusRemoval {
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

pub fn name_is_taken<'a>(name: &str, mut others: impl Iterator<Item = &'a str>) -> bool {
    // Per character, as Postgres lower() in the unique index; str::to_lowercase treats a final sigma differently.
    let fold = |text: &str| text.chars().flat_map(char::to_lowercase).collect::<String>();
    let name = fold(name);
    others.any(|other| fold(other) == name)
}

pub fn insert_at_position<T>(group: &mut Vec<T>, item: T, position: i32) -> usize {
    let index = usize::try_from(position).unwrap_or(0).min(group.len());
    group.insert(index, item);
    index
}

pub fn is_last_in_category<C: PartialEq>(categories: impl Iterator<Item = C>, category: C) -> bool {
    categories.filter(|other| *other == category).count() <= 1
}

fn ensure_name_is_free(name: &str, others: &[ReleaseStatus]) -> laravel::Result<()> {
    if name_is_taken(name, others.iter().map(|status| status.name.as_str())) {
        return Err(InvalidInput::new()
            .with("name", "A release status with this name already exists.")
            .into());
    }

    Ok(())
}

async fn status_models(project_id: Uuid) -> laravel::Result<Vec<ReleaseStatus>> {
    let mut statuses = ReleaseStatus::query()
        .filter(ReleaseStatus::project_id.eq(project_id))
        .order_by(ReleaseStatus::sort_order.asc())
        .order_by(ReleaseStatus::id.asc())
        .get()
        .await?;
    statuses.sort_by_key(|status| status.category as u8);

    Ok(statuses)
}

pub async fn release_status_rows(project_id: Uuid) -> laravel::Result<Vec<ReleaseStatusView>> {
    let statuses = status_models(project_id).await?;

    Ok(statuses.into_iter().map(ReleaseStatusView::from).collect())
}

pub async fn release_status_view(workspace_id: Uuid, status_id: Uuid) -> laravel::Result<Option<ReleaseStatusView>> {
    let Some(status) = ReleaseStatus::first_where(ReleaseStatus::id.eq(status_id)).await? else {
        return Ok(None);
    };
    let project = find_project(workspace_id, status.project_id).await?;

    Ok(project.map(|_| status.into()))
}

pub fn first_status(statuses: &[ReleaseStatusView], category: ReleaseStage) -> laravel::Result<&ReleaseStatusView> {
    statuses
        .iter()
        .find(|status| status.category == category)
        .ok_or_else(|| laravel::Error::msg("the project has no release status of this category"))
}

// The lock comes first, so two writes cannot both pass the same count.
async fn locked_statuses(workspace_id: Uuid, project_id: Uuid) -> laravel::Result<Vec<ReleaseStatus>> {
    lock_workspace(workspace_id).await?;
    find_project(workspace_id, project_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    status_models(project_id).await
}

fn status_change(status_id: Uuid, action: Action) -> Change {
    Change {
        model: "release_statuses",
        id: status_id,
        action,
    }
}

pub async fn create_release_status(
    workspace_id: Uuid,
    project_id: Uuid,
    input: NewReleaseStatus,
) -> laravel::Result<ReleaseStatusView> {
    db::transaction(async |tx| {
        let statuses = locked_statuses(workspace_id, project_id).await?;
        let category = input.category;
        if matches!(category, ReleaseStage::Released | ReleaseStage::Canceled) {
            return Err(InvalidInput::new()
                .with("category", "Add a status to planning or stabilizing.")
                .into());
        }
        if statuses.len() >= STATUSES_PER_PROJECT {
            return Err(InvalidInput::new()
                .with("name", "A project can have at most 30 release statuses.")
                .into());
        }
        ensure_name_is_free(&input.name, &statuses)?;

        let last = statuses.iter().rfind(|status| status.category == category);
        let status = create!(ReleaseStatus {
            project_id,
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

pub async fn update_release_status(
    workspace_id: Uuid,
    project_id: Uuid,
    status_id: Uuid,
    change: ReleaseStatusChange,
) -> laravel::Result<ReleaseStatusView> {
    db::transaction(async |tx| {
        let mut statuses = locked_statuses(workspace_id, project_id).await?;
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

pub async fn delete_release_status(
    workspace_id: Uuid,
    project_id: Uuid,
    status_id: Uuid,
    actor_id: Uuid,
    move_to: Option<Uuid>,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        let mut statuses = locked_statuses(workspace_id, project_id).await?;
        let index = statuses
            .iter()
            .position(|status| status.id == status_id)
            .ok_or_else(|| laravel::abort(404))?;
        let is_last = is_last_in_category(statuses.iter().map(|status| status.category), statuses[index].category);
        let status = ReleaseStatusView::from(statuses.remove(index));
        let refusal = match status.category {
            ReleaseStage::Released | ReleaseStage::Canceled => Some("Released and Canceled cannot be deleted."),
            ReleaseStage::Planning | ReleaseStage::Stabilizing if is_last => {
                Some("A category needs at least one status.")
            }
            ReleaseStage::Planning | ReleaseStage::Stabilizing => None,
        };
        if let Some(refusal) = refusal {
            return Err(InvalidInput::new().with("status_id", refusal).into());
        }

        let mut changes = vec![status_change(status_id, Action::Delete)];
        if let Some(move_to) = move_to {
            let target = statuses
                .into_iter()
                .find(|other| other.id == move_to && other.category == status.category)
                .ok_or_else(|| InvalidInput::new().with("move_to", "Choose another status of the same category."))?;
            let target = ReleaseStatusView::from(target);
            let data = json!({ "field": "status", "from": status.label(), "to": target.label() });
            let now: Timestamp = laravel::now().into();
            let logged = db::query!(
                tx,
                "INSERT INTO activity (id, workspace_id, release_id, actor_id, kind, data, created_at)
                 SELECT gen_random_uuid(), {workspace_id}, id, {actor_id}, 'release.changed', {data}::jsonb, {now}
                 FROM releases
                 WHERE workspace_id = {workspace_id} AND project_id = {project_id} AND status_id = {status_id}
                 RETURNING id"
            )
            .insert_returning_all_as::<ActivityId>()
            .await?;
            let moved = db::query!(
                tx,
                "UPDATE releases SET status_id = {move_to}, updated_at = {now}
                 WHERE workspace_id = {workspace_id} AND project_id = {project_id} AND status_id = {status_id}
                 RETURNING id, deleted_at"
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
        } else if Release::query()
            .filter(
                Release::workspace_id.eq(workspace_id)
                    & Release::project_id.eq(project_id)
                    & Release::status_id.eq(status_id),
            )
            .count()
            .await?
            > 0
        {
            return Err(InvalidInput::new()
                .with("move_to", "Releases use this status. Choose a status to move them to.")
                .into());
        }

        ReleaseStatus::query()
            .filter(ReleaseStatus::project_id.eq(project_id) & ReleaseStatus::id.eq(status_id))
            .delete()
            .await?;
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}
