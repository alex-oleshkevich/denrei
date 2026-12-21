use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use laravel::validation::{InvalidInput, Sometimes};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::apps::{VERSION_LENGTH, release_day, today_utc};
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::models::{Activity, App, AppVersion, Issue, NewAppVersion, Release, ReleaseStage};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change, trash_action};

pub const RELEASE_LIMIT: i64 = 500;
const APPS_PER_RELEASE: usize = 500;

#[derive(Clone, Copy, Default, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum ReleaseTrash {
    #[default]
    Live,
    Include,
    Only,
}

#[derive(db::FromRow, Serialize)]
pub struct ReleaseView {
    release_id: Uuid,
    project_id: Uuid,
    version: String,
    name: Option<String>,
    stage: ReleaseStage,
    target_date: Option<Date>,
    released_on: Option<Date>,
    apps: db::Json<Vec<ReleaseApp>>,
    created_at: Timestamp,
    updated_at: Timestamp,
    deleted_at: Option<Timestamp>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
pub struct ReleaseApp {
    pub app_id: Uuid,
    pub version: String,
}

#[derive(Serialize)]
pub struct ReleaseDetail {
    release: ReleaseWithNotes,
    readiness: Option<()>,
    epics: Vec<()>,
    issues: Vec<()>,
}

#[derive(Serialize)]
struct ReleaseWithNotes {
    #[serde(flatten)]
    view: ReleaseView,
    notes: String,
    release_notes: String,
}

#[laravel::input]
#[validate(authenticated)]
#[derive(Clone, rmcp::schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
pub struct ReleaseAppInput {
    pub app_id: String,
    pub version: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewRelease {
    #[validate(max_length(64), NoHiddenCharacters)]
    pub version: Option<String>,
    #[validate(max_length(255), NoHiddenCharacters)]
    pub name: Option<String>,
    pub target_date: Option<Date>,
    #[validate(max_length(100000))]
    pub notes: Option<String>,
    #[validate(max_length(100000))]
    pub release_notes: Option<String>,
    pub apps: Option<Vec<ReleaseAppInput>>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ReleaseChange {
    #[validate(max_length(64), NoHiddenCharacters)]
    pub version: Sometimes<String>,
    #[validate(max_length(255), NoHiddenCharacters)]
    pub name: Sometimes<Option<String>>,
    pub target_date: Sometimes<Option<Date>>,
    #[validate(max_length(100000))]
    pub notes: Sometimes<Option<String>>,
    #[validate(max_length(100000))]
    pub release_notes: Sometimes<Option<String>>,
    pub apps: Sometimes<Vec<ReleaseAppInput>>,
    pub stage: Sometimes<ReleaseStage>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ShipRelease {
    pub released_on: Option<Date>,
}

pub async fn release_rows(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    release_id: Option<Uuid>,
    version: Option<&str>,
    trash: ReleaseTrash,
    limit: i64,
    offset: i64,
) -> laravel::Result<Vec<ReleaseView>> {
    let is_live = trash != ReleaseTrash::Only;
    let is_trashed = trash != ReleaseTrash::Live;
    db::query!(
        "SELECT r.id AS release_id, r.project_id, r.version, r.name, r.stage, r.target_date, r.released_on,
                r.created_at, r.updated_at, r.deleted_at,
                COALESCE((SELECT jsonb_agg(jsonb_build_object('app_id', app_id, 'version', version) ORDER BY app_id)
                          FROM release_apps WHERE release_id = r.id), '[]'::jsonb) AS apps
         FROM releases r
         WHERE r.workspace_id = {workspace_id}
           AND ({project_id}::uuid IS NULL OR r.project_id = {project_id})
           AND ({release_id}::uuid IS NULL OR r.id = {release_id})
           AND (({is_live} AND r.deleted_at IS NULL) OR ({is_trashed} AND r.deleted_at IS NOT NULL))
           AND ({version}::text IS NULL OR
                (lower(r.version) = lower({version}) AND r.stage <> 'canceled' AND r.deleted_at IS NULL))
         ORDER BY (r.stage = 'released'),
                  CASE WHEN r.stage <> 'released' THEN r.target_date END NULLS LAST,
                  CASE WHEN r.stage = 'released' THEN r.released_on END DESC NULLS LAST,
                  r.created_at, r.id
         LIMIT {limit} OFFSET {offset}"
    )
    .select_as::<ReleaseView>()
    .await
}

pub async fn release_view(workspace_id: Uuid, release_id: Uuid) -> laravel::Result<Option<ReleaseView>> {
    Ok(
        release_rows(workspace_id, None, Some(release_id), None, ReleaseTrash::Live, 1, 0)
            .await?
            .pop(),
    )
}

pub async fn find_release(workspace_id: Uuid, project_id: Uuid, release_id: Uuid) -> laravel::Result<Release> {
    Release::first_where(
        Release::workspace_id.eq(workspace_id) & Release::project_id.eq(project_id) & Release::id.eq(release_id),
    )
    .await?
    .ok_or_else(|| laravel::abort(404))
}

pub async fn release_detail(release: Release) -> laravel::Result<ReleaseDetail> {
    let view = release_rows(
        release.workspace_id,
        Some(release.project_id),
        Some(release.id),
        None,
        ReleaseTrash::Include,
        1,
        0,
    )
    .await?
    .pop()
    .ok_or_else(|| laravel::abort(404))?;
    Ok(ReleaseDetail {
        release: ReleaseWithNotes {
            view,
            notes: release.notes,
            release_notes: release.release_notes,
        },
        readiness: None,
        epics: Vec::new(),
        issues: Vec::new(),
    })
}

async fn ensure_version_is_free(project_id: Uuid, release_id: Option<Uuid>, version: &str) -> laravel::Result<()> {
    let existing = db::query!(
        "SELECT id FROM releases WHERE project_id = {project_id} AND lower(version) = lower({version})
         AND stage <> 'canceled' AND deleted_at IS NULL AND id IS DISTINCT FROM {release_id}::uuid"
    )
    .scalar::<Uuid>()
    .await?;
    if existing.is_some() {
        return Err(laravel::abort_with(
            409,
            format!("Version {version} is already used by another release."),
        ));
    }

    Ok(())
}

fn release_version(version: &str, field: &str) -> laravel::Result<String> {
    let version = version.trim();
    if version.is_empty() || version.chars().count() > VERSION_LENGTH || version.contains('\0') {
        return Err(InvalidInput::new()
            .with(field, "Enter a version from 1 to 64 characters.")
            .into());
    }
    Ok(version.to_owned())
}

async fn checked_apps(project_id: Uuid, input: &[ReleaseAppInput], version: &str) -> laravel::Result<Vec<ReleaseApp>> {
    if input.len() > APPS_PER_RELEASE {
        return Err(InvalidInput::new()
            .with("apps", "A release can include at most 500 apps.")
            .into());
    }
    let mut apps = Vec::with_capacity(input.len());
    for app in input {
        let app_id = app
            .app_id
            .parse::<Uuid>()
            .map_err(|_| InvalidInput::new().with("apps", "Each app must have a valid ID."))?;
        apps.push(ReleaseApp {
            app_id,
            version: release_version(app.version.as_deref().unwrap_or(version), "apps")?,
        });
    }
    apps.sort_by_key(|app| app.app_id);
    if !apps.is_empty() {
        let ids = apps.iter().map(|app| app.app_id).collect::<Vec<_>>();
        let count = App::query()
            .filter(App::project_id.eq(project_id) & App::id.is_in(&ids))
            .count()
            .await?;
        if count as usize != apps.len() {
            return Err(InvalidInput::new()
                .with("apps", "Each app must belong to this project and appear only once.")
                .into());
        }
    }
    Ok(apps)
}

async fn replace_apps(release: &Release, apps: &[ReleaseApp]) -> laravel::Result<()> {
    db::query!("DELETE FROM release_apps WHERE project_id = {release.project_id} AND release_id = {release.id}")
        .statement()
        .await?;
    let apps = db::Json(apps);
    db::query!(
        "INSERT INTO release_apps (project_id, release_id, app_id, version)
         SELECT {release.project_id}, {release.id}, app_id, version
         FROM jsonb_to_recordset({apps}::jsonb) AS app(app_id uuid, version text)"
    )
    .statement()
    .await?;
    Ok(())
}

async fn release_activity(release: &Release, actor_id: Uuid, kind: &str, data: Value) -> laravel::Result<Change> {
    let activity = create!(Activity {
        workspace_id: release.workspace_id,
        release_id: release.id,
        actor_id,
        kind,
        data
    })
    .await?;
    Ok(Change {
        model: "activity",
        id: activity.id,
        action: Action::Insert,
    })
}

fn optional_name(name: Option<&str>) -> Option<String> {
    name.map(str::trim).filter(|name| !name.is_empty()).map(str::to_owned)
}

pub async fn create_release(
    workspace_id: Uuid,
    project_id: Uuid,
    actor_id: Uuid,
    input: NewRelease,
) -> laravel::Result<ReleaseDetail> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let version = release_version(input.version.as_deref().unwrap_or_default(), "version")?;
        ensure_version_is_free(project_id, None, &version).await?;
        let apps = checked_apps(project_id, input.apps.as_deref().unwrap_or_default(), &version).await?;
        let release = create!(Release {
            workspace_id,
            project_id,
            version: version.as_str(),
            name: optional_name(input.name.as_deref()),
            stage: ReleaseStage::Planned,
            target_date: input.target_date,
            released_on: None,
            notes: input.notes.unwrap_or_default(),
            release_notes: input.release_notes.unwrap_or_default(),
            deleted_at: None
        })
        .await?;
        if !apps.is_empty() {
            replace_apps(&release, &apps).await?;
        }
        let activity = release_activity(&release, actor_id, "release.created", json!({})).await?;
        record_change(
            tx,
            workspace_id,
            &[
                Change {
                    model: "releases",
                    id: release.id,
                    action: Action::Insert,
                },
                activity,
            ],
        )
        .await?;
        release_detail(release).await
    })
    .await
}

pub async fn update_release(
    workspace_id: Uuid,
    project_id: Uuid,
    release_id: Uuid,
    actor_id: Uuid,
    change: ReleaseChange,
) -> laravel::Result<ReleaseDetail> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut release = find_release(workspace_id, project_id, release_id).await?;
        if release.deleted_at.is_some() {
            return Err(laravel::abort(404));
        }

        let current = release_detail(release.clone()).await?;
        let stage = change.stage.present().copied().unwrap_or(release.stage);
        if change.stage.present().is_some() {
            check_stage_change(&release, stage)?;
        }
        let old_apps = &current.release.view.apps.0;
        let version = release_version(change.version.present().unwrap_or(&release.version), "version")?;
        let apps = match change.apps.present() {
            Some(apps) => checked_apps(project_id, apps, &version).await?,
            None => old_apps.clone(),
        };
        check_frozen_changes(release.stage, version != release.version, &apps != old_apps)?;
        if stage != ReleaseStage::Canceled && (version != release.version || release.stage == ReleaseStage::Canceled) {
            ensure_version_is_free(project_id, Some(release_id), &version).await?;
        }
        let name = change
            .name
            .present()
            .map_or_else(|| release.name.clone(), |name| optional_name(name.as_deref()));
        let target_date = change.target_date.present().copied().unwrap_or(release.target_date);
        let notes = change
            .notes
            .present()
            .map_or_else(|| release.notes.clone(), |notes| notes.clone().unwrap_or_default());
        let release_notes = change.release_notes.present().map_or_else(
            || release.release_notes.clone(),
            |notes| notes.clone().unwrap_or_default(),
        );
        let fields = [
            ("version", json!(release.version), json!(version)),
            ("name", json!(release.name), json!(name)),
            ("target_date", json!(release.target_date), json!(target_date)),
            ("apps", json!(old_apps), json!(apps)),
            ("stage", json!(release.stage), json!(stage)),
        ];
        let mut changes = vec![Change {
            model: "releases",
            id: release_id,
            action: Action::Update,
        }];
        for (field, from, to) in fields.into_iter().filter(|(_, from, to)| from != to) {
            changes.push(
                release_activity(
                    &release,
                    actor_id,
                    "release.changed",
                    json!({ "field": field, "from": from, "to": to }),
                )
                .await?,
            );
        }
        for (field, changed) in [
            ("notes", notes != release.notes),
            ("release_notes", release_notes != release.release_notes),
        ] {
            if changed {
                changes.push(
                    release_activity(&release, actor_id, "release.notes_updated", json!({ "field": field })).await?,
                );
            }
        }
        if changes.len() == 1 {
            return Ok(current);
        }
        if &apps != old_apps {
            replace_apps(&release, &apps).await?;
        }
        update!(release {
            version,
            name,
            target_date,
            notes,
            release_notes,
            stage
        })
        .await?;
        record_change(tx, workspace_id, &changes).await?;
        release_detail(release).await
    })
    .await
}

fn check_frozen_changes(stage: ReleaseStage, version_changed: bool, apps_changed: bool) -> laravel::Result<()> {
    if !matches!(stage, ReleaseStage::Released | ReleaseStage::Canceled) {
        return Ok(());
    }

    match (version_changed, apps_changed) {
        (true, _) => Err(InvalidInput::new()
            .with(
                "version",
                "The version of a released or canceled release cannot change.",
            )
            .into()),
        (_, true) => Err(InvalidInput::new()
            .with("apps", "The apps of a released or canceled release cannot change.")
            .into()),
        (false, false) => Ok(()),
    }
}

fn check_stage_change(release: &Release, stage: ReleaseStage) -> laravel::Result<()> {
    use ReleaseStage::{Canceled, InProgress, Planned, Released};

    let message = match (release.stage, stage) {
        (_, Released) => "Use Ship to release a version.",
        (_, Canceled) if release.released_on.is_some() => "A release that was shipped cannot be canceled.",
        (before, after) if before == after => return Ok(()),
        (Planned | InProgress, Planned | InProgress | Canceled) | (Released, InProgress) | (Canceled, Planned) => {
            return Ok(());
        }
        _ => "The release cannot move directly to this stage.",
    };
    Err(InvalidInput::new().with("stage", message).into())
}

pub async fn ship_release(
    workspace_id: Uuid,
    project_id: Uuid,
    release_id: Uuid,
    actor_id: Uuid,
    input: ShipRelease,
) -> laravel::Result<ReleaseDetail> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut release = find_release(workspace_id, project_id, release_id).await?;
        if release.deleted_at.is_some() {
            return Err(laravel::abort(404));
        }
        match release.stage {
            ReleaseStage::Released => return release_detail(release).await,
            ReleaseStage::Canceled => return Err(laravel::abort_with(409, "A canceled release cannot be shipped.")),
            ReleaseStage::Planned | ReleaseStage::InProgress => {}
        }

        let day = release_day(input.released_on, today_utc())?;
        let detail = release_detail(release.clone()).await?;
        let stage = ReleaseStage::Released;
        let released_on = Some(day);
        update!(release { stage, released_on }).await?;
        let mut changes = vec![
            Change {
                model: "releases",
                id: release_id,
                action: Action::Update,
            },
            release_activity(&release, actor_id, "release.released", json!({ "released_on": day })).await?,
        ];
        for app in detail.release.view.apps.0 {
            AppVersion::record(
                tx,
                NewAppVersion {
                    project_id,
                    app_id: app.app_id,
                    version: &app.version,
                    released_on: day,
                    release_id: Some(release_id),
                    actor_id,
                    on_behalf_of: None,
                },
            )
            .await?;
            changes.push(Change {
                model: "apps",
                id: app.app_id,
                action: Action::Update,
            });
        }
        record_change(tx, workspace_id, &changes).await?;
        release_detail(release).await
    })
    .await
}

pub async fn set_release_deleted_at(
    workspace_id: Uuid,
    project_id: Uuid,
    release_id: Uuid,
    actor_id: Uuid,
    deleted_at: Option<Timestamp>,
) -> laravel::Result<ReleaseDetail> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut release = find_release(workspace_id, project_id, release_id).await?;
        if deleted_at.is_some() && release.released_on.is_some() {
            return Err(laravel::abort_with(
                409,
                "A release that was shipped cannot be deleted.",
            ));
        }
        if release.deleted_at.is_some() != deleted_at.is_some() {
            if deleted_at.is_none() {
                ensure_version_is_free(project_id, Some(release_id), &release.version).await?;
            }
            update!(release { deleted_at }).await?;
            let kind = if deleted_at.is_some() {
                "release.deleted"
            } else {
                "release.restored"
            };
            let mut changes = vec![
                Change {
                    model: "releases",
                    id: release_id,
                    action: trash_action(deleted_at.is_some()),
                },
                release_activity(&release, actor_id, kind, json!({})).await?,
            ];
            let issues = Issue::query()
                .filter(
                    Issue::workspace_id.eq(workspace_id)
                        & Issue::project_id.eq(project_id)
                        & Issue::release_id.eq(release_id)
                        & Issue::deleted_at.is_null(),
                )
                .pluck(Issue::id)
                .await?;
            changes.extend(issues.into_iter().map(|id| Change {
                model: "issues",
                id,
                action: Action::Update,
            }));
            record_change(tx, workspace_id, &changes).await?;
        }

        release_detail(release).await
    })
    .await
}
