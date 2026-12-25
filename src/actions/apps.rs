use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use laravel::validation::InvalidInput;
use serde::Serialize;

use crate::actions::deliveries::{DeliveryPreset, create_delivery_statuses};
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::models::{App, AppVersion, NewAppVersion};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

pub const APP_HISTORY_LIMIT: i64 = 500;
pub const VERSION_LENGTH: usize = 64;

#[derive(db::FromRow, Serialize)]
pub struct AppView {
    pub app_id: Uuid,
    pub project_id: Uuid,
    name: String,
    pub live_version: Option<String>,
    live_released_on: Option<Date>,
    created_at: Timestamp,
    updated_at: Timestamp,
}

impl AppView {
    pub(crate) fn default_live_day(&self) -> Date {
        let today = today_utc();

        today.max(self.live_released_on.unwrap_or(today))
    }
}

#[derive(db::FromRow, Serialize)]
pub struct AppHistoryRow {
    app_version_id: Uuid,
    version: String,
    released_on: Date,
    release: Option<String>,
    actor_id: Uuid,
    on_behalf_of: Option<Uuid>,
    created_at: Timestamp,
}

#[laravel::input]
#[validate(authenticated)]
pub struct AppName {
    #[validate(required, max_length(64), NoHiddenCharacters)]
    pub name: String,
    pub delivery_preset: Option<DeliveryPreset>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SetVersion {
    #[validate(required, max_length(64), NoHiddenCharacters)]
    pub version: String,
    pub released_on: Option<Date>,
}

pub(crate) fn today_utc() -> Date {
    laravel::now().date()
}

pub(crate) fn release_day(date: Option<Date>, default: Date) -> laravel::Result<Date> {
    let date = date.unwrap_or(default);
    if date > today_utc().tomorrow()? {
        return Err(InvalidInput::new()
            .with(
                "released_on",
                "The release date cannot be more than one day in the future.",
            )
            .into());
    }

    Ok(date)
}

pub async fn app_rows(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    app_id: Option<Uuid>,
    limit: Option<i64>,
    offset: i64,
) -> laravel::Result<Vec<AppView>> {
    db::query!(
        "SELECT a.id AS app_id, a.project_id, a.name, a.created_at, a.updated_at,
                live.version AS live_version, live.released_on AS live_released_on
         FROM apps a LEFT JOIN LATERAL (
             SELECT version, released_on FROM app_versions
             WHERE app_id = a.id ORDER BY released_on DESC, created_at DESC, id DESC LIMIT 1
         ) live ON true
         WHERE a.workspace_id = {workspace_id}
           AND ({project_id}::uuid IS NULL OR a.project_id = {project_id})
           AND ({app_id}::uuid IS NULL OR a.id = {app_id})
         ORDER BY lower(a.name), a.id LIMIT {limit} OFFSET {offset}"
    )
    .select_as::<AppView>()
    .await
}

pub async fn app_view(workspace_id: Uuid, app_id: Uuid) -> laravel::Result<Option<AppView>> {
    Ok(app_rows(workspace_id, None, Some(app_id), Some(1), 0).await?.pop())
}

pub async fn app_history(
    workspace_id: Uuid,
    project_id: Uuid,
    app_id: Uuid,
    limit: i64,
    offset: i64,
) -> laravel::Result<Vec<AppHistoryRow>> {
    find_app(workspace_id, project_id, app_id).await?;
    db::query!(
        "SELECT v.id AS app_version_id, v.version, v.released_on, v.actor_id, v.on_behalf_of, v.created_at,
                r.version || COALESCE(' · ' || r.name, '') AS release
         FROM app_versions v LEFT JOIN releases r ON r.project_id = v.project_id AND r.id = v.release_id
         WHERE v.project_id = {project_id} AND v.app_id = {app_id}
         ORDER BY v.released_on DESC, v.created_at DESC, v.id DESC LIMIT {limit} OFFSET {offset}"
    )
    .select_as::<AppHistoryRow>()
    .await
}

pub(crate) async fn find_app(workspace_id: Uuid, project_id: Uuid, app_id: Uuid) -> laravel::Result<App> {
    App::first_where(App::workspace_id.eq(workspace_id) & App::project_id.eq(project_id) & App::id.eq(app_id))
        .await?
        .ok_or_else(|| laravel::abort(404))
}

pub async fn save_app(
    workspace_id: Uuid,
    project_id: Uuid,
    app_id: Option<Uuid>,
    input: AppName,
) -> laravel::Result<AppView> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(InvalidInput::new().with("name", "Enter an app name.").into());
    }

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project = find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let app = match app_id {
            Some(app_id) => Some(find_app(workspace_id, project.id, app_id).await?),
            None => None,
        };
        let exists = db::query!(
            "SELECT id FROM apps WHERE project_id = {project_id} AND lower(name) = lower({name})
             AND id IS DISTINCT FROM {app_id}::uuid"
        )
        .scalar::<Uuid>()
        .await?
        .is_some();
        if exists {
            return Err(InvalidInput::new()
                .with("name", "An app already uses this name.")
                .into());
        }

        let (app, action) = if let Some(mut app) = app {
            update!(app { name: name }).await?;
            (app, Action::Update)
        } else {
            let app = create!(App {
                workspace_id,
                project_id,
                name: name
            })
            .await?;
            create_delivery_statuses(project_id, app.id, input.delivery_preset.unwrap_or_default()).await?;
            (app, Action::Insert)
        };
        record_change(
            tx,
            workspace_id,
            &[Change {
                model: "apps",
                id: app.id,
                action,
            }],
        )
        .await?;
        app_view(workspace_id, app.id).await?.ok_or_else(|| laravel::abort(404))
    })
    .await
}

pub async fn set_app_version(
    workspace_id: Uuid,
    project_id: Uuid,
    app_id: Uuid,
    actor_id: Uuid,
    input: SetVersion,
) -> laravel::Result<AppView> {
    let version = input.version.trim();
    if version.is_empty() {
        return Err(InvalidInput::new().with("version", "Enter a version.").into());
    }

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        find_app(workspace_id, project_id, app_id).await?;
        let app = app_view(workspace_id, app_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let released_on = release_day(input.released_on, app.default_live_day())?;
        if app.live_version.as_deref() == Some(version) {
            return Ok(app);
        }

        AppVersion::record(
            tx,
            NewAppVersion {
                project_id,
                app_id,
                version,
                released_on,
                release_id: None,
                actor_id,
                on_behalf_of: None,
            },
        )
        .await?;
        record_change(
            tx,
            workspace_id,
            &[Change {
                model: "apps",
                id: app_id,
                action: Action::Update,
            }],
        )
        .await?;
        app_view(workspace_id, app_id).await?.ok_or_else(|| laravel::abort(404))
    })
    .await
}
