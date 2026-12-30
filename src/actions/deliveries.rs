use laravel::db::{self, Transaction};
use laravel::model::create;
use laravel::prelude::Enum;
use laravel::rate_limit::{self, Limit};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::actions::apps::{app_view, today_utc};
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::actions::releases::{
    ReleaseDetail, find_release, next_planned_release, release_activity, release_detail, release_in,
};
use crate::models::{
    AppVersion, DeliveryCategory, DeliveryStatus, NewAppVersion, Release, ReleaseStage, ReleaseStatus,
};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

const REPORTS_PER_MINUTE: u32 = 60;
const NAMES_IN_ERROR: usize = 20;

const WEB_STATUSES: [(&str, DeliveryCategory); 4] = [
    ("Pending", DeliveryCategory::Pending),
    ("Deploying", DeliveryCategory::Active),
    ("Deployed", DeliveryCategory::Live),
    ("Failed", DeliveryCategory::Failed),
];
const STORE_STATUSES: [(&str, DeliveryCategory); 6] = [
    ("Pending", DeliveryCategory::Pending),
    ("Submitted", DeliveryCategory::Active),
    ("In review", DeliveryCategory::Active),
    ("Approved", DeliveryCategory::Active),
    ("Released", DeliveryCategory::Live),
    ("Rejected", DeliveryCategory::Failed),
];

#[derive(Clone, Copy, Default, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum DeliveryPreset {
    #[default]
    Web,
    Store,
}

pub async fn create_delivery_statuses(project_id: Uuid, app_id: Uuid, preset: DeliveryPreset) -> laravel::Result<()> {
    let statuses: &[_] = match preset {
        DeliveryPreset::Web => &WEB_STATUSES,
        DeliveryPreset::Store => &STORE_STATUSES,
    };
    for (position, &(name, category)) in (1_u8..).zip(statuses) {
        create!(DeliveryStatus {
            project_id,
            app_id,
            name,
            category,
            sort_order: f64::from(position),
        })
        .await?;
    }

    Ok(())
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct DeliveryReport {
    #[validate(required, max_length(64), NoHiddenCharacters)]
    pub app: String,
    #[validate(required, max_length(64), NoHiddenCharacters)]
    pub version: String,
    #[validate(required, max_length(64), NoHiddenCharacters)]
    pub status: String,
    #[validate(url, max_length(2000), NoHiddenCharacters)]
    pub url: Option<String>,
    #[validate(max_length(64), NoHiddenCharacters)]
    pub release: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct DeliveryUpdate {
    pub status_id: Uuid,
    #[validate(url, max_length(2000), NoHiddenCharacters)]
    pub url: Sometimes<Option<String>>,
}

#[derive(Serialize)]
pub struct DeliveryReply {
    release: ReportedRelease,
    app: String,
    status: String,
    changed: bool,
    released: bool,
}

#[derive(Serialize)]
struct ReportedRelease {
    release_id: Uuid,
    version: String,
    status: String,
}

pub(crate) struct DeliveryChange {
    changed: bool,
    released: bool,
}

#[derive(db::FromRow)]
struct ReportedApp {
    app_id: Uuid,
    name: String,
}

#[derive(db::FromRow)]
struct Candidate {
    release_id: Uuid,
    version: String,
    stage: ReleaseStage,
    is_trashed: bool,
}

#[derive(db::FromRow)]
struct CurrentDelivery {
    version: String,
    status_id: Uuid,
    name: String,
    category: DeliveryCategory,
    url: Option<String>,
}

pub async fn report_delivery(
    workspace_id: Uuid,
    project_id: Uuid,
    actor_id: Uuid,
    report: DeliveryReport,
) -> laravel::Result<DeliveryReply> {
    let limit = Limit::per_minute(REPORTS_PER_MINUTE);
    rate_limit::attempt(&format!("deliveries:{actor_id}"), limit).await??;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let app = reported_app(project_id, report.app.trim()).await?;
        let status = reported_status(project_id, app.app_id, report.status.trim()).await?;
        let release_id = reported_release(project_id, &app, report.version.trim(), report.release.as_deref()).await?;
        let mut release = find_release(workspace_id, project_id, release_id).await?;
        let url = report
            .url
            .map_or(Sometimes::Missing, |url| Sometimes::Present(Some(url)));
        let change = change_delivery(tx, &mut release, app.app_id, &status, url, actor_id).await?;
        let release_status = ReleaseStatus::first_where(ReleaseStatus::id.eq(release.status_id))
            .await?
            .ok_or_else(|| laravel::Error::msg("the release has no status"))?;

        Ok(DeliveryReply {
            release: ReportedRelease {
                release_id,
                version: release.version,
                status: release_status.name,
            },
            app: app.name,
            status: status.name,
            changed: change.changed,
            released: change.released,
        })
    })
    .await
}

pub async fn update_delivery(
    workspace_id: Uuid,
    project_id: Uuid,
    release_id: Uuid,
    app_id: Uuid,
    actor_id: Uuid,
    input: DeliveryUpdate,
) -> laravel::Result<ReleaseDetail> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut release = find_release(workspace_id, project_id, release_id).await?;
        if release.deleted_at.is_some() {
            return Err(laravel::abort(404));
        }
        if release.stage == ReleaseStage::Canceled {
            return Err(laravel::abort_with(
                409,
                "A canceled release cannot change its deliveries.",
            ));
        }
        let status = DeliveryStatus::first_where(
            DeliveryStatus::id.eq(input.status_id)
                & DeliveryStatus::project_id.eq(project_id)
                & DeliveryStatus::app_id.eq(app_id),
        )
        .await?
        .ok_or_else(|| InvalidInput::new().with("status_id", "Choose a delivery status of this app."))?;
        change_delivery(tx, &mut release, app_id, &status, input.url, actor_id).await?;

        release_detail(release).await
    })
    .await
}

fn listed<'a>(names: impl Iterator<Item = &'a str>) -> String {
    names.take(NAMES_IN_ERROR).collect::<Vec<_>>().join(", ")
}

async fn reported_app(project_id: Uuid, name: &str) -> laravel::Result<ReportedApp> {
    let app = db::query!(
        "SELECT id AS app_id, name FROM apps WHERE project_id = {project_id} AND lower(name) = lower({name})"
    )
    .select_as::<ReportedApp>()
    .await?
    .pop();
    if let Some(app) = app {
        return Ok(app);
    }

    let limit = NAMES_IN_ERROR as i64;
    let apps = db::query!(
        "SELECT id AS app_id, name FROM apps WHERE project_id = {project_id} ORDER BY lower(name), id LIMIT {limit}"
    )
    .select_as::<ReportedApp>()
    .await?;
    let valid = listed(apps.iter().map(|app| app.name.as_str()));

    Err(InvalidInput::new()
        .with("app", format!("Unknown app '{name}'. Valid: {valid}."))
        .into())
}

// A category word never picks a status of another category, so renaming a status does not break CI.
async fn reported_status(project_id: Uuid, app_id: Uuid, word: &str) -> laravel::Result<DeliveryStatus> {
    let mut statuses = DeliveryStatus::query()
        .filter(DeliveryStatus::project_id.eq(project_id) & DeliveryStatus::app_id.eq(app_id))
        .order_by(DeliveryStatus::sort_order.asc())
        .order_by(DeliveryStatus::id.asc())
        .get()
        .await?
        .into_iter()
        .collect::<Vec<_>>();
    let category = serde_json::from_value::<DeliveryCategory>(json!(word.to_ascii_lowercase())).ok();
    let fits = |status: &DeliveryStatus| category.is_none_or(|category| status.category == category);
    let found = statuses
        .iter()
        .position(|status| fits(status) && status.name.eq_ignore_ascii_case(word))
        .or_else(|| statuses.iter().position(|status| Some(status.category) == category));
    if let Some(index) = found {
        return Ok(statuses.swap_remove(index));
    }

    let valid = listed(statuses.iter().map(|status| status.name.as_str()));

    Err(InvalidInput::new()
        .with("status", format!("Unknown status '{word}'. Valid: {valid}."))
        .into())
}

// One app version can be in several releases, so the first match is never enough.
async fn reported_release(
    project_id: Uuid,
    app: &ReportedApp,
    version: &str,
    release: Option<&str>,
) -> laravel::Result<Uuid> {
    let release = release.map(str::trim);
    let limit = NAMES_IN_ERROR as i64;
    let matches = db::query!(
        "SELECT r.id AS release_id, r.version, r.stage, r.deleted_at IS NOT NULL AS is_trashed
         FROM release_apps a JOIN releases r ON r.id = a.release_id
         WHERE a.project_id = {project_id} AND a.app_id = {app.app_id} AND lower(a.version) = lower({version})
           AND ({release}::text IS NULL OR lower(r.version) = lower({release}))
         ORDER BY r.deleted_at IS NOT NULL OR r.stage = 'canceled', r.stage = 'released',
                  r.released_on DESC NULLS LAST, r.created_at DESC, r.id
         LIMIT {limit}"
    )
    .select_as::<Candidate>()
    .await?;
    let (usable, unusable): (Vec<_>, Vec<_>) = matches
        .into_iter()
        .partition(|found| !found.is_trashed && found.stage != ReleaseStage::Canceled);
    let open: Vec<&Candidate> = usable
        .iter()
        .filter(|found| found.stage != ReleaseStage::Released)
        .collect();
    let name = &app.name;
    if open.len() > 1 {
        let versions = listed(open.iter().map(|found| found.version.as_str()));
        let message = format!("Several open releases have {name} {version}: {versions}. Send release to choose one.");
        return Err(laravel::abort_with(409, message));
    }
    if let Some(found) = open.first().copied().or_else(|| usable.first()) {
        return Ok(found.release_id);
    }

    let wanted = release.map_or_else(String::new, |release| format!(" {release}"));
    let mut message = format!("No release{wanted} has {name} {version}.");
    if let Some(found) = unusable.first() {
        let state = if found.is_trashed { "in the trash" } else { "canceled" };
        message = format!("{message} Release {} has it, but it is {state}.", found.version);
    }

    Err(InvalidInput::new().with("version", message).into())
}

// The one delivery transition. The caller holds the workspace lock.
pub(crate) async fn change_delivery(
    tx: &mut Transaction<'_>,
    release: &mut Release,
    app_id: Uuid,
    status: &DeliveryStatus,
    url: Sometimes<Option<String>>,
    actor_id: Uuid,
) -> laravel::Result<DeliveryChange> {
    let (workspace_id, project_id, release_id) = (release.workspace_id, release.project_id, release.id);
    let current = db::query!(
        "SELECT a.version, s.id AS status_id, s.name, s.category, a.delivery_url AS url
         FROM release_apps a JOIN delivery_statuses s ON s.id = a.delivery_status_id
         WHERE a.project_id = {project_id} AND a.release_id = {release_id} AND a.app_id = {app_id}"
    )
    .select_as::<CurrentDelivery>()
    .await?
    .pop()
    .ok_or_else(|| laravel::abort(404))?;
    let sent_url = url.present().cloned();
    let url = sent_url.clone().unwrap_or_else(|| current.url.clone());
    if status.id == current.status_id && url == current.url {
        return Ok(DeliveryChange {
            changed: false,
            released: false,
        });
    }

    let now: Timestamp = laravel::now().into();
    db::query!(
        tx,
        "UPDATE release_apps SET delivery_status_id = {status.id}, delivery_url = {url}, delivered_at = {now}
         WHERE project_id = {project_id} AND release_id = {release_id} AND app_id = {app_id}"
    )
    .statement()
    .await?;
    let data = json!({
        "app_id": app_id,
        "version": current.version,
        "from": current.name,
        "to": status.name,
        "category": status.category,
        "url": sent_url.flatten(),
    });
    let mut changes = vec![
        Change {
            model: "releases",
            id: release_id,
            action: Action::Update,
        },
        release_activity(workspace_id, release_id, actor_id, "release.delivery_changed", data).await?,
    ];

    // Only the step into live of an open release counts: a late report must not bring an old version back.
    let is_open = matches!(release.stage, ReleaseStage::Planning | ReleaseStage::Stabilizing);
    let goes_live = is_open && status.category == DeliveryCategory::Live && current.category != DeliveryCategory::Live;
    if goes_live {
        let app = app_view(workspace_id, app_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if app.live_version.as_ref() != Some(&current.version) {
            AppVersion::record(
                tx,
                NewAppVersion {
                    project_id,
                    app_id,
                    version: &current.version,
                    released_on: app.default_live_day(),
                    release_id: Some(release_id),
                    actor_id,
                    on_behalf_of: None,
                },
            )
            .await?;
            changes.push(Change {
                model: "apps",
                id: app_id,
                action: Action::Update,
            });
        }
    }
    record_change(tx, workspace_id, &changes).await?;

    let released = goes_live && are_all_live(project_id, release_id).await?;
    if released {
        let move_to = next_planned_release(release).await?;
        release_in(tx, release, actor_id, today_utc(), move_to).await?;
    }

    Ok(DeliveryChange {
        changed: true,
        released,
    })
}

async fn are_all_live(project_id: Uuid, release_id: Uuid) -> laravel::Result<bool> {
    let waiting = db::query!(
        "SELECT a.app_id FROM release_apps a JOIN delivery_statuses s ON s.id = a.delivery_status_id
         WHERE a.project_id = {project_id} AND a.release_id = {release_id} AND s.category <> 'live' LIMIT 1"
    )
    .scalar::<Uuid>()
    .await?;

    Ok(waiting.is_none())
}
