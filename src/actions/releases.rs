use std::collections::{HashMap, HashSet};

use laravel::db::{self, Transaction};
use laravel::model::{create, update};
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::stream::TryStreamExt;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use laravel::validation::{InvalidInput, Sometimes};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::activity::{ActivityView, Subject, field_changes, record_subject_activity};
use crate::actions::apps::{VERSION_LENGTH, app_rows, release_day, today_utc};
use crate::actions::epics::OPEN_ISSUE_CATEGORIES;
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::actions::release_statuses::{ReleaseStatusView, first_status, release_status_rows};
use crate::actions::release_versions::{CalverFormat, Semver, VersionBump};
use crate::models::{
    Activity, App, AppVersion, DeliveryCategory, Issue, NewAppVersion, Project, Release, ReleaseStage, StatusCategory,
    VersionScheme,
};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change, trash_action};

mod readiness;

use readiness::{Readiness, ReleaseEpic, ReleaseIssue, release_epics, release_issues};

pub const RELEASE_LIMIT: i64 = 500;
const APPS_PER_RELEASE: usize = 500;
const SCOPE_ISSUE_LIMIT: usize = 100;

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
    status_id: Uuid,
    stage: ReleaseStage,
    target_date: Option<Date>,
    released_on: Option<Date>,
    apps: db::Json<Vec<ReleaseAppView>>,
    counted_issues: i64,
    completed_issues: i64,
    created_at: Timestamp,
    updated_at: Timestamp,
    deleted_at: Option<Timestamp>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq, db::FromRow)]
pub struct ReleaseApp {
    pub app_id: Uuid,
    pub version: String,
}

// Apart from ReleaseApp: an edit compares that one, and its activity must not list delivery changes.
#[derive(Deserialize, Serialize)]
struct ReleaseAppView {
    #[serde(flatten)]
    app: ReleaseApp,
    delivery_status_id: Uuid,
    delivery_category: DeliveryCategory,
    delivery_url: Option<String>,
    delivered_at: Option<Timestamp>,
}

#[derive(Serialize)]
pub struct ReleaseDetail {
    release: ReleaseWithNotes,
    readiness: Option<Readiness>,
    epics: Vec<ReleaseEpic>,
    issues: Vec<ReleaseIssue>,
}

#[derive(Serialize)]
pub struct ReleaseWrite {
    #[serde(flatten)]
    detail: ReleaseDetail,
    version_hint: Option<&'static str>,
}

#[derive(Default, Serialize)]
pub struct ReleaseSuggestion {
    version: Option<String>,
    apps: Vec<ReleaseApp>,
}

#[derive(db::FromRow)]
struct PastVersion {
    version: String,
    app_id: Option<Uuid>,
}

#[derive(Serialize)]
pub struct ReleaseWithNotes {
    #[serde(flatten)]
    view: ReleaseView,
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
#[serde(deny_unknown_fields)]
pub struct NewRelease {
    #[validate(max_length(64), NoHiddenCharacters)]
    pub version: Option<String>,
    #[validate(max_length(255), NoHiddenCharacters)]
    pub name: Option<String>,
    pub target_date: Option<Date>,
    #[validate(max_length(100000))]
    pub release_notes: Option<String>,
    pub apps: Option<Vec<ReleaseAppInput>>,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct ReleaseChange {
    #[validate(max_length(64), NoHiddenCharacters)]
    pub version: Sometimes<String>,
    #[validate(max_length(255), NoHiddenCharacters)]
    pub name: Sometimes<Option<String>>,
    pub target_date: Sometimes<Option<Date>>,
    #[validate(max_length(100000))]
    pub release_notes: Sometimes<Option<String>>,
    pub apps: Sometimes<Vec<ReleaseAppInput>>,
    pub status_id: Sometimes<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ShipRelease {
    pub released_on: Option<Date>,
    pub move_unfinished_to: Option<Uuid>,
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
    let version = version.map(str::trim);
    let is_live = trash != ReleaseTrash::Only;
    let is_trashed = trash != ReleaseTrash::Live;
    let completed = StatusCategory::Completed;
    db::query!(
        "SELECT r.id AS release_id, r.project_id, r.version, r.name, r.status_id, r.stage,
                r.target_date, r.released_on, r.created_at, r.updated_at, r.deleted_at,
                progress.counted_issues, progress.completed_issues,
                COALESCE((SELECT jsonb_agg(jsonb_build_object('app_id', a.app_id, 'version', a.version,
                              'delivery_status_id', a.delivery_status_id, 'delivery_category', status.category,
                              'delivery_url', a.delivery_url,
                              'delivered_at', a.delivered_at AT TIME ZONE 'UTC') ORDER BY a.app_id)
                          FROM release_apps a JOIN delivery_statuses status
                            ON status.id = a.delivery_status_id AND status.app_id = a.app_id
                          WHERE a.release_id = r.id AND a.project_id = r.project_id), '[]'::jsonb) AS apps
         FROM releases r
         CROSS JOIN LATERAL (
            SELECT count(*) AS counted_issues,
                   count(*) FILTER (WHERE s.category = {completed}) AS completed_issues
            FROM issues i JOIN statuses s ON s.id = i.status_id AND s.project_id = i.project_id
            WHERE i.release_id = r.id AND i.workspace_id = r.workspace_id AND i.project_id = r.project_id
              AND i.deleted_at IS NULL
              AND (s.category = {completed} OR s.category IN ({...OPEN_ISSUE_CATEGORIES}))
         ) progress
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

pub(super) fn release_change(id: Uuid) -> Change {
    Change {
        model: "releases",
        id,
        action: Action::Update,
    }
}

pub async fn find_release(workspace_id: Uuid, project_id: Uuid, release_id: Uuid) -> laravel::Result<Release> {
    Release::first_where(
        Release::workspace_id.eq(workspace_id) & Release::project_id.eq(project_id) & Release::id.eq(release_id),
    )
    .await?
    .ok_or_else(|| laravel::abort(404))
}

async fn live_release_apps(release: &Release) -> laravel::Result<Vec<ReleaseApp>> {
    Ok(release_view(release.workspace_id, release.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?
        .apps
        .0
        .into_iter()
        .map(|row| row.app)
        .collect())
}

pub async fn release_with_notes(release: &Release) -> laravel::Result<ReleaseWithNotes> {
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

    Ok(ReleaseWithNotes {
        view,
        release_notes: release.release_notes.clone(),
    })
}

pub async fn release_detail(release: Release) -> laravel::Result<ReleaseDetail> {
    let with_notes = release_with_notes(&release).await?;
    let mut readiness = None;
    let mut issues = Vec::new();
    let mut epics = Vec::new();
    if with_notes.view.deleted_at.is_none() {
        issues = release_issues(&release).await?;
        epics = release_epics(&release).await?;
        if matches!(release.stage, ReleaseStage::Planning | ReleaseStage::Stabilizing) {
            readiness = Some(Readiness::load(&release, issues.is_empty(), &epics).await?);
        }
    }

    Ok(ReleaseDetail {
        release: with_notes,
        readiness,
        epics,
        issues,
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
    let kept = db::Json(apps);
    db::query!(
        "DELETE FROM release_apps WHERE project_id = {release.project_id} AND release_id = {release.id}
         AND app_id NOT IN (SELECT app_id FROM jsonb_to_recordset({kept}::jsonb) AS app(app_id uuid))"
    )
    .statement()
    .await?;
    let apps = db::Json(apps);
    db::query!(
        "INSERT INTO release_apps (project_id, release_id, app_id, version, delivery_status_id)
         SELECT {release.project_id}, {release.id}, app_id, version,
                (SELECT id FROM delivery_statuses s WHERE s.app_id = app.app_id AND s.category = 'pending'
                 ORDER BY s.sort_order, s.id LIMIT 1)
         FROM jsonb_to_recordset({apps}::jsonb) AS app(app_id uuid, version text)
         ON CONFLICT (release_id, app_id) DO UPDATE
         SET version = EXCLUDED.version, delivery_status_id = EXCLUDED.delivery_status_id,
             delivery_url = NULL, delivered_at = NULL
         WHERE release_apps.version <> EXCLUDED.version"
    )
    .statement()
    .await?;
    Ok(())
}

pub(crate) async fn release_activity(
    workspace_id: Uuid,
    release_id: Uuid,
    actor_id: Uuid,
    kind: &str,
    data: Value,
) -> laravel::Result<Change> {
    record_subject_activity(workspace_id, Subject::Release(release_id), actor_id, kind, data).await
}

pub async fn release_scope_activity(
    workspace_id: Uuid,
    release_id: Uuid,
    actor_id: Uuid,
    kind: &str,
    issue_ids: &[Uuid],
    mut data: Value,
) -> laravel::Result<Change> {
    data["issue_ids"] = json!(issue_ids[..issue_ids.len().min(SCOPE_ISSUE_LIMIT)]);
    data["count"] = json!(issue_ids.len());
    release_activity(workspace_id, release_id, actor_id, kind, data).await
}

#[derive(Clone, Serialize, db::FromRow)]
struct ScopeIssue {
    issue_id: Uuid,
    key: String,
    title: String,
    is_trashed: bool,
}

#[derive(Serialize)]
pub struct ReleaseActivityView {
    #[serde(flatten)]
    activity: ActivityView,
    #[serde(skip_serializing_if = "Option::is_none")]
    issues: Option<Vec<ScopeIssue>>,
}

pub async fn release_activity_views(
    release: &Release,
    activity: &[Activity],
) -> laravel::Result<Vec<ReleaseActivityView>> {
    let listed_ids = |row: &Activity| Vec::<Uuid>::deserialize(&row.data["issue_ids"]).ok();
    let issue_ids = db::Json(activity.iter().filter_map(listed_ids).flatten().collect::<HashSet<_>>());
    let issues: HashMap<Uuid, ScopeIssue> = db::query!(
        "SELECT i.id AS issue_id, p.key || '-' || i.number AS key, i.title, i.deleted_at IS NOT NULL AS is_trashed
         FROM issues i JOIN projects p ON p.id = i.project_id
         WHERE i.workspace_id = {release.workspace_id} AND i.project_id = {release.project_id}
           AND i.id IN (SELECT value::uuid FROM jsonb_array_elements_text({issue_ids}::jsonb))"
    )
    .select_as::<ScopeIssue>()
    .await?
    .into_iter()
    .map(|issue| (issue.issue_id, issue))
    .collect();

    Ok(activity
        .iter()
        .map(|row| ReleaseActivityView {
            activity: ActivityView::from(row),
            issues: listed_ids(row).map(|ids| ids.iter().filter_map(|id| issues.get(id).cloned()).collect()),
        })
        .collect())
}

fn optional_name(name: Option<&str>) -> Option<String> {
    name.map(str::trim).filter(|name| !name.is_empty()).map(str::to_owned)
}

fn version_write(project: &Project, detail: ReleaseDetail) -> ReleaseWrite {
    let version = &detail.release.view.version;
    let version_hint = match project.version_scheme {
        VersionScheme::Semver if Semver::parse(version).is_none() => Some("This version does not match SemVer."),
        VersionScheme::Calver
            if CalverFormat::parse(&project.calver_format)
                .and_then(|format| format.patch(version, None))
                .is_none() =>
        {
            Some("This version does not match the project's CalVer format.")
        }
        _ => None,
    };
    ReleaseWrite { detail, version_hint }
}

pub async fn suggest_release(
    project: &Project,
    release_id: Option<Uuid>,
    target_date: Option<Date>,
    bump: Option<VersionBump>,
) -> laravel::Result<ReleaseSuggestion> {
    let (bump, target_date) = if let Some(release_id) = release_id {
        let release = find_release(project.workspace_id, project.id, release_id).await?;
        if release.deleted_at.is_some() {
            return Err(laravel::abort(404));
        }
        let bump = match bump {
            Some(bump) => bump,
            None if project.version_scheme == VersionScheme::Semver => {
                let only_bugs = db::query!(
                    "SELECT COALESCE(bool_and(type = 'bug'), false) FROM issues
                     WHERE workspace_id = {project.workspace_id} AND project_id = {project.id}
                       AND release_id = {release_id} AND deleted_at IS NULL"
                )
                .scalar::<bool>()
                .await?
                .unwrap_or_default();
                if only_bugs {
                    VersionBump::Patch
                } else {
                    VersionBump::Minor
                }
            }
            None => VersionBump::Minor,
        };
        (bump, target_date.or(release.target_date))
    } else {
        (bump.unwrap_or_default(), target_date)
    };
    suggest_versions(project, release_id, target_date, bump, true).await
}

async fn suggest_versions(
    project: &Project,
    release_id: Option<Uuid>,
    target_date: Option<Date>,
    bump: VersionBump,
    include_apps: bool,
) -> laravel::Result<ReleaseSuggestion> {
    if project.version_scheme == VersionScheme::None {
        return Ok(ReleaseSuggestion::default());
    }

    let is_semver = project.version_scheme == VersionScheme::Semver;
    let include_app_history = is_semver && include_apps;
    let apps = if include_apps {
        app_rows(project.workspace_id, Some(project.id), None, None, 0).await?
    } else {
        Vec::new()
    };
    let mut history = db::query!(
        "WITH active AS (
             SELECT id, version FROM releases WHERE workspace_id = {project.workspace_id} AND project_id = {project.id}
               AND stage <> 'canceled' AND deleted_at IS NULL AND id IS DISTINCT FROM {release_id}::uuid
         )
         SELECT version, NULL::uuid AS app_id FROM active
         UNION ALL
         SELECT a.version, a.app_id FROM release_apps a JOIN active r ON r.id = a.release_id
         WHERE {include_app_history} AND a.project_id = {project.id}"
    )
    .cursor_as::<PastVersion>();

    let cannot_suggest =
        || InvalidInput::new().with("version", "The next version is too large. Enter a version manually.");
    if is_semver {
        let mut highest = None;
        let mut app_versions = HashMap::new();
        while let Some(row) = history.try_next().await? {
            let Some(version) = Semver::parse(&row.version) else {
                continue;
            };
            if let Some(app_id) = row.app_id {
                let previous = app_versions.entry(app_id).or_insert(version);
                *previous = (*previous).max(version);
            } else {
                highest = highest.max(Some(version));
            }
        }
        let version = Semver::next(highest, bump).ok_or_else(cannot_suggest)?;
        let apps = apps
            .into_iter()
            .map(|app| {
                let live = app.live_version.as_deref().and_then(Semver::parse);
                let highest = live.max(app_versions.get(&app.app_id).copied());
                let version = Semver::next(highest, bump).ok_or_else(cannot_suggest)?;
                Ok(ReleaseApp {
                    app_id: app.app_id,
                    version,
                })
            })
            .collect::<Result<Vec<_>, InvalidInput>>()?;
        return Ok(ReleaseSuggestion {
            version: Some(version),
            apps,
        });
    }

    let format = CalverFormat::parse(&project.calver_format)
        .ok_or_else(|| InvalidInput::new().with("calver_format", "The format must contain a date token and PATCH."))?;
    let date = target_date.unwrap_or_else(today_utc);
    let mut patch = 0;
    while let Some(row) = history.try_next().await? {
        if let Some(previous) = format.patch(&row.version, Some(date)) {
            patch = patch.max(previous);
        }
    }
    let version = format.render(date, patch.checked_add(1).ok_or_else(cannot_suggest)?);
    let version = release_version(&version, "version")?;
    let apps = apps
        .into_iter()
        .map(|app| ReleaseApp {
            app_id: app.app_id,
            version: version.clone(),
        })
        .collect();
    Ok(ReleaseSuggestion {
        version: Some(version),
        apps,
    })
}

pub async fn create_release(
    workspace_id: Uuid,
    project_id: Uuid,
    actor_id: Uuid,
    input: NewRelease,
) -> laravel::Result<ReleaseWrite> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project = find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let version = match input.version {
            Some(version) => release_version(&version, "version")?,
            None => suggest_versions(&project, None, input.target_date, VersionBump::Minor, false)
                .await?
                .version
                .ok_or_else(|| InvalidInput::new().with("version", "Enter a version."))?,
        };
        ensure_version_is_free(project_id, None, &version).await?;
        let apps = checked_apps(project_id, input.apps.as_deref().unwrap_or_default(), &version).await?;
        let statuses = release_status_rows(project_id).await?;
        let release = create!(Release {
            workspace_id,
            project_id,
            version: version.as_str(),
            name: optional_name(input.name.as_deref()),
            status_id: first_status(&statuses, ReleaseStage::Planning)?.status_id,
            stage: ReleaseStage::Planning,
            target_date: input.target_date,
            released_on: None,
            release_notes: input.release_notes.unwrap_or_default(),
            deleted_at: None
        })
        .await?;
        if !apps.is_empty() {
            replace_apps(&release, &apps).await?;
        }
        let activity = release_activity(workspace_id, release.id, actor_id, "release.created", json!({})).await?;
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
        Ok(version_write(&project, release_detail(release).await?))
    })
    .await
}

pub async fn update_release(
    workspace_id: Uuid,
    project_id: Uuid,
    release_id: Uuid,
    actor_id: Uuid,
    change: ReleaseChange,
    by_person: bool,
) -> laravel::Result<ReleaseWrite> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project = find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let mut release = find_release(workspace_id, project_id, release_id).await?;
        if release.deleted_at.is_some() {
            return Err(laravel::abort(404));
        }

        let old_apps = live_release_apps(&release).await?;
        let statuses = release_status_rows(project_id).await?;
        let (status_id, stage) = changed_status(&release, &statuses, &change)?;
        let version = release_version(change.version.present().unwrap_or(&release.version), "version")?;
        let apps = match change.apps.present() {
            Some(apps) => checked_apps(project_id, apps, &version).await?,
            None => old_apps.clone(),
        };
        check_frozen_changes(release.stage, version != release.version, apps != old_apps)?;
        if !by_person {
            check_locked_scope(&release, &statuses, stage, version != release.version, apps != old_apps)?;
        }
        if stage != ReleaseStage::Canceled && (version != release.version || release.stage == ReleaseStage::Canceled) {
            ensure_version_is_free(project_id, Some(release_id), &version).await?;
        }
        let name = change
            .name
            .present()
            .map_or_else(|| release.name.clone(), |name| optional_name(name.as_deref()));
        let target_date = change.target_date.present().copied().unwrap_or(release.target_date);
        let release_notes = change.release_notes.present().map_or_else(
            || release.release_notes.clone(),
            |notes| notes.clone().unwrap_or_default(),
        );
        let status_label = |status_id| {
            let status = statuses.iter().find(|status| status.status_id == status_id);
            json!(status.map(ReleaseStatusView::label))
        };
        let edits = field_changes([
            ("version", json!(release.version), json!(version)),
            ("name", json!(release.name), json!(name)),
            ("target_date", json!(release.target_date), json!(target_date)),
            ("apps", json!(old_apps), json!(apps)),
            ("status", status_label(release.status_id), status_label(status_id)),
        ]);
        let mut changes = vec![Change {
            model: "releases",
            id: release_id,
            action: Action::Update,
        }];
        for data in edits {
            changes.push(release_activity(workspace_id, release.id, actor_id, "release.changed", data).await?);
        }
        if release_notes != release.release_notes {
            let data = json!({ "field": "release_notes" });
            changes.push(release_activity(workspace_id, release.id, actor_id, "release.notes_updated", data).await?);
        }
        if changes.len() == 1 {
            return Ok(version_write(&project, release_detail(release).await?));
        }
        if apps != old_apps {
            replace_apps(&release, &apps).await?;
        }
        update!(release {
            version,
            name,
            target_date,
            release_notes,
            status_id,
            stage
        })
        .await?;
        record_change(tx, workspace_id, &changes).await?;
        Ok(version_write(&project, release_detail(release).await?))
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

// A token that could reopen the scope, or change what a locked release deploys, would undo the lock.
fn check_locked_scope(
    release: &Release,
    statuses: &[ReleaseStatusView],
    stage: ReleaseStage,
    version_changed: bool,
    apps_changed: bool,
) -> laravel::Result<()> {
    let version = &release.version;
    if release.stage != ReleaseStage::Planning && stage == ReleaseStage::Planning {
        let message = format!("Only a person can move release {version} back to planning.");
        return Err(InvalidInput::new().with("status_id", message).into());
    }
    if release.stage != ReleaseStage::Stabilizing || !(version_changed || apps_changed) {
        return Ok(());
    }

    let status = statuses.iter().find(|status| status.status_id == release.status_id);
    let status = status.ok_or_else(|| laravel::Error::msg("the release has no status"))?;
    let field = if version_changed { "version" } else { "apps" };
    let message = format!(
        "Release {version} is in {}. Only a person can change its version and apps.",
        status.name
    );
    Err(InvalidInput::new().with(field, message).into())
}

fn changed_status(
    release: &Release,
    statuses: &[ReleaseStatusView],
    change: &ReleaseChange,
) -> laravel::Result<(Uuid, ReleaseStage)> {
    let Some(&status_id) = change.status_id.present() else {
        return Ok((release.status_id, release.stage));
    };
    let status = statuses
        .iter()
        .find(|status| status.status_id == status_id)
        .ok_or_else(|| InvalidInput::new().with("status_id", "Choose a release status of this project."))?;
    check_stage_change(release, status.category)?;

    Ok((status_id, status.category))
}

fn check_stage_change(release: &Release, stage: ReleaseStage) -> laravel::Result<()> {
    use ReleaseStage::{Canceled, Planning, Released, Stabilizing};

    let message = match (release.stage, stage) {
        (_, Released) => "Use the Release action to release a version.",
        (_, Canceled) if release.released_on.is_some() => "A previously released version cannot be canceled.",
        (before, after) if before == after => return Ok(()),
        (Planning | Stabilizing, Planning | Stabilizing | Canceled)
        | (Released, Planning | Stabilizing)
        | (Canceled, Planning) => return Ok(()),
        _ => "The release cannot move directly to this stage.",
    };
    Err(InvalidInput::new().with("status_id", message).into())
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
            ReleaseStage::Canceled => return Err(laravel::abort_with(409, "A canceled release cannot be released.")),
            ReleaseStage::Planning | ReleaseStage::Stabilizing => {}
        }

        let day = release_day(input.released_on, today_utc())?;
        release_in(tx, &mut release, actor_id, day, input.move_unfinished_to).await?;
        release_detail(release).await
    })
    .await
}

// The caller holds the workspace lock and has checked that the release is open.
pub(crate) async fn release_in(
    tx: &mut Transaction<'_>,
    release: &mut Release,
    actor_id: Uuid,
    day: Date,
    move_to: Option<Uuid>,
) -> laravel::Result<()> {
    let (workspace_id, project_id, release_id) = (release.workspace_id, release.project_id, release.id);
    if let Some(target_id) = move_to {
        ensure_move_target(release, target_id).await?;
    }
    let now: Timestamp = laravel::now().into();
    // An app that is already live has its version row.
    let apps = db::query!(
        tx,
        "UPDATE release_apps SET delivered_at = {now}, delivery_status_id =
             (SELECT id FROM delivery_statuses s WHERE s.app_id = release_apps.app_id AND s.category = 'live'
              ORDER BY s.sort_order, s.id LIMIT 1)
         WHERE project_id = {project_id} AND release_id = {release_id} AND delivery_status_id NOT IN
             (SELECT id FROM delivery_statuses WHERE project_id = {project_id} AND category = 'live')
         RETURNING app_id, version"
    )
    .insert_returning_all_as::<ReleaseApp>()
    .await?;
    let stage = ReleaseStage::Released;
    let status_id = first_status(&release_status_rows(project_id).await?, stage)?.status_id;
    let released_on = Some(day);
    update!(release {
        status_id,
        stage,
        released_on
    })
    .await?;
    let mut changes = vec![
        Change {
            model: "releases",
            id: release_id,
            action: Action::Update,
        },
        release_activity(
            workspace_id,
            release_id,
            actor_id,
            "release.released",
            json!({ "released_on": day }),
        )
        .await?,
    ];
    for app in apps {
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
    if let Some(target_id) = move_to {
        changes.extend(move_unfinished_issues(tx, release, target_id, actor_id).await?);
    }
    record_change(tx, workspace_id, &changes).await?;

    Ok(())
}

pub(crate) async fn next_planned_release(release: &Release) -> laravel::Result<Option<Uuid>> {
    Release::query()
        .filter(
            Release::id.ne(release.id)
                & Release::workspace_id.eq(release.workspace_id)
                & Release::project_id.eq(release.project_id)
                & Release::deleted_at.is_null()
                & Release::stage.eq(ReleaseStage::Planning),
        )
        .order_by(Release::target_date.asc())
        .order_by(Release::created_at.asc())
        .order_by(Release::id.asc())
        .value(Release::id)
        .await
}

async fn ensure_move_target(release: &Release, target_id: Uuid) -> laravel::Result<()> {
    let is_target = target_id != release.id
        && Release::query()
            .filter(
                Release::id.eq(target_id)
                    & Release::workspace_id.eq(release.workspace_id)
                    & Release::project_id.eq(release.project_id)
                    & Release::deleted_at.is_null()
                    & Release::stage.eq(ReleaseStage::Planning),
            )
            .value(Release::id)
            .await?
            .is_some();
    if !is_target {
        return Err(InvalidInput::new()
            .with("move_unfinished_to", "Choose another planned release of this project.")
            .into());
    }

    Ok(())
}

#[derive(db::FromRow)]
struct MovedIssue {
    issue_id: Uuid,
    activity_id: Uuid,
}

async fn move_unfinished_issues(
    tx: &mut Transaction<'_>,
    release: &Release,
    target_id: Uuid,
    actor_id: Uuid,
) -> laravel::Result<Vec<Change>> {
    let workspace_id = release.workspace_id;
    let data = db::Json(json!({ "field": "release_id", "from": release.id, "to": target_id }));
    let now: Timestamp = laravel::now().into();
    let moved = db::query!(
        tx,
        "WITH moved AS (
            UPDATE issues SET release_id = {target_id}, updated_at = {now}
            FROM statuses
            WHERE statuses.id = issues.status_id AND statuses.category IN ('backlog', 'unstarted', 'started')
              AND issues.workspace_id = {workspace_id} AND issues.project_id = {release.project_id}
              AND issues.release_id = {release.id} AND issues.deleted_at IS NULL
            RETURNING issues.id
         )
         INSERT INTO activity (id, workspace_id, issue_id, actor_id, kind, data, created_at)
         SELECT gen_random_uuid(), {workspace_id}, id, {actor_id}, 'issue.changed', {data}::jsonb, {now}
         FROM moved
         RETURNING issue_id, id AS activity_id"
    )
    .insert_returning_all_as::<MovedIssue>()
    .await?;
    if moved.is_empty() {
        return Ok(Vec::new());
    }

    let mut changes: Vec<Change> = moved
        .iter()
        .flat_map(|issue| {
            [
                Change {
                    model: "issues",
                    id: issue.issue_id,
                    action: Action::Update,
                },
                Change {
                    model: "activity",
                    id: issue.activity_id,
                    action: Action::Insert,
                },
            ]
        })
        .collect();
    changes.push(release_change(target_id));
    let issue_ids: Vec<Uuid> = moved.iter().map(|issue| issue.issue_id).collect();
    let data = json!({ "to": target_id, "cause": "release" });
    let kind = "release.issues_removed";
    changes.push(release_scope_activity(workspace_id, release.id, actor_id, kind, &issue_ids, data).await?);
    let data = json!({ "late": false, "reason": null, "from": release.id, "cause": "release" });
    let kind = "release.issues_added";
    changes.push(release_scope_activity(workspace_id, target_id, actor_id, kind, &issue_ids, data).await?);

    Ok(changes)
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
                "A previously released version cannot be deleted.",
            ));
        }
        if release.deleted_at.is_some() != deleted_at.is_some() {
            if deleted_at.is_none() && release.stage != ReleaseStage::Canceled {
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
                release_activity(workspace_id, release.id, actor_id, kind, json!({})).await?,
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
