use laravel::str::Uuid;
use laravel::validation::Validate;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::apps::{finish_page, page_offset, parse_date, scoped_project};
use super::{
    Caller, Denrei, ToolError, ToolResult, clearable, not_found, page_limit, parse_enum, parse_id, pick, present, reply,
};
use crate::actions::deliveries::{DeliveryReport, report_delivery};
use crate::actions::release_statuses::{ReleaseStatusView, release_status_rows};
use crate::actions::releases::{
    NewRelease, ReleaseAppInput, ReleaseChange, ReleaseTrash, ShipRelease, create_release, release_detail,
    release_rows, set_release_deleted_at, ship_release, update_release,
};
use crate::models::{DeliveryStatus, Release, ReleaseStage};

pub(super) async fn scoped_release(caller: &Caller, release_id: &str) -> Result<Release, ToolError> {
    let release_id = parse_id("release_id", release_id)?;
    let release = Release::first_where(Release::workspace_id.eq(caller.workspace_id) & Release::id.eq(release_id))
        .await?
        .ok_or_else(not_found)?;
    caller.check(Some(release.project_id))?;
    Ok(release)
}

fn add_status(release: &mut Value, statuses: &[ReleaseStatusView]) {
    let status = statuses
        .iter()
        .find(|status| release["status_id"] == json!(status.status_id));
    release["status"] = json!(status.map(ReleaseStatusView::label));
}

async fn add_delivery_statuses(release: &mut Value) -> laravel::Result<()> {
    let Some(apps) = release["apps"].as_array_mut() else {
        return Ok(());
    };
    let ids: Vec<Uuid> = apps
        .iter()
        .filter_map(|app| app["delivery_status_id"].as_str()?.parse().ok())
        .collect();
    let statuses = DeliveryStatus::query()
        .filter(DeliveryStatus::id.is_in(&ids))
        .get()
        .await?;
    for app in apps {
        let status = statuses
            .iter()
            .find(|status| app["delivery_status_id"] == json!(status.id));
        app["delivery_status"] =
            json!(status.map(|status| json!({ "name": status.name, "category": status.category })));
    }

    Ok(())
}

async fn reply_detail(project_id: Uuid, detail: impl Serialize) -> ToolResult {
    let statuses = release_status_rows(project_id).await?;
    let mut detail = serde_json::to_value(detail).map_err(laravel::Error::from)?;
    add_status(&mut detail["release"], &statuses);
    add_delivery_statuses(&mut detail["release"]).await?;
    reply(detail)
}

// A name wins over a category word, which picks the first status of that category.
fn named_status<'a>(statuses: &'a [ReleaseStatusView], text: &str) -> Result<&'a ReleaseStatusView, ToolError> {
    let word = text.trim();
    let category = serde_json::from_value::<ReleaseStage>(json!(word.to_ascii_lowercase())).ok();

    statuses
        .iter()
        .find(|status| status.name.eq_ignore_ascii_case(word))
        .or_else(|| statuses.iter().find(|status| Some(status.category) == category))
        .map_or_else(|| pick(statuses, word, "status", |status| &status.name), Ok)
}

#[derive(Deserialize, schemars::JsonSchema)]
struct ReleaseId {
    release_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct ReleaseList {
    /// A project key.
    project: String,
    version: Option<String>,
    /// live, include or only.
    trashed: Option<String>,
    limit: Option<u64>,
    /// The next_cursor of the previous reply.
    cursor: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct ReleaseCreate {
    /// A project key.
    project: String,
    version: Option<String>,
    name: Option<String>,
    /// YYYY-MM-DD.
    target_date: Option<String>,
    release_notes: Option<String>,
    apps: Option<Vec<ReleaseAppInput>>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct ReleaseUpdate {
    release_id: String,
    version: Option<String>,
    /// Pass an empty string to clear the name.
    name: Option<String>,
    /// YYYY-MM-DD or none.
    target_date: Option<String>,
    release_notes: Option<String>,
    /// Replaces the entire set of apps when supplied.
    apps: Option<Vec<ReleaseAppInput>>,
    /// A release status name from project_get, or planning, stabilizing or canceled. Use release_ship to release.
    status: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct ReleaseShip {
    release_id: String,
    /// YYYY-MM-DD. Defaults to today in UTC.
    released_on: Option<String>,
    /// The release_id of a planned release that takes the unfinished issues. Without it they stay.
    move_unfinished_to: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct Delivery {
    /// A project key.
    project: String,
    /// An app name.
    app: String,
    /// The app's version in the release.
    version: String,
    /// A delivery status name of the app, or pending, active, live or failed.
    status: String,
    /// An http or https link to the run. Without it the stored link stays.
    url: Option<String>,
    /// The release version. Needed when several open releases have this app version.
    release: Option<String>,
}

#[tool_router(router = release_router, vis = "pub(super)")]
impl Denrei {
    #[tool(
        description = "List a project's releases or find a release by version.",
        annotations(read_only_hint = true)
    )]
    async fn release_list(&self, Parameters(params): Parameters<ReleaseList>, caller: Caller) -> ToolResult {
        let project = scoped_project(&caller, &params.project).await?;
        let offset = page_offset(params.cursor.as_deref())?;
        let limit = page_limit(params.limit) as i64;
        let trashed: ReleaseTrash = params
            .trashed
            .as_deref()
            .map(|value| parse_enum(value, "trashed must be live, include or only."))
            .transpose()?
            .unwrap_or_default();
        let mut releases = release_rows(
            caller.workspace_id,
            Some(project.id),
            None,
            params.version.as_deref(),
            trashed,
            limit + 1,
            offset,
        )
        .await?;
        let next_cursor = finish_page(&mut releases, limit, offset);
        let statuses = release_status_rows(project.id).await?;
        let mut releases = json!(releases);
        for release in releases.as_array_mut().into_iter().flatten() {
            add_status(release, &statuses);
        }
        reply(json!({ "releases": releases, "next_cursor": next_cursor }))
    }

    #[tool(
        description = "Read a release with its notes, app versions, issues, epics and readiness.",
        annotations(read_only_hint = true)
    )]
    async fn release_get(&self, Parameters(params): Parameters<ReleaseId>, caller: Caller) -> ToolResult {
        let release = scoped_release(&caller, &params.release_id).await?;
        reply_detail(release.project_id, release_detail(release).await?).await
    }

    #[tool(description = "Create a planned release with optional apps.")]
    async fn release_create(&self, Parameters(params): Parameters<ReleaseCreate>, caller: Caller) -> ToolResult {
        let project = scoped_project(&caller, &params.project).await?;
        let input = NewRelease {
            version: params.version,
            name: params.name,
            target_date: params
                .target_date
                .as_deref()
                .map(|date| parse_date("target_date", date))
                .transpose()?,
            release_notes: params.release_notes,
            apps: params.apps,
        };
        input.validate().await?;
        let detail = create_release(caller.workspace_id, project.id, caller.user_id, input).await?;
        reply_detail(project.id, detail).await
    }

    #[tool(description = "Update a release. Omitted fields keep their values.")]
    async fn release_update(&self, Parameters(params): Parameters<ReleaseUpdate>, caller: Caller) -> ToolResult {
        let release = scoped_release(&caller, &params.release_id).await?;
        let status_id = match params.status {
            Some(status) => Some(named_status(&release_status_rows(release.project_id).await?, &status)?.status_id),
            None => None,
        };
        let change = ReleaseChange {
            version: present(params.version),
            name: present(params.name.map(Some)),
            target_date: present(clearable(params.target_date.as_deref(), |date| {
                parse_date("target_date", date)
            })?),
            release_notes: present(params.release_notes.map(Some)),
            apps: present(params.apps),
            status_id: present(status_id),
        };
        change.validate().await?;
        let detail = update_release(
            caller.workspace_id,
            release.project_id,
            release.id,
            caller.user_id,
            change,
            false,
        )
        .await?;
        reply_detail(release.project_id, detail).await
    }

    #[tool(description = "Report where an app version stands. The release is released when all its apps are live.")]
    async fn delivery_report(&self, Parameters(params): Parameters<Delivery>, caller: Caller) -> ToolResult {
        let project = scoped_project(&caller, &params.project).await?;
        let report = DeliveryReport {
            app: params.app,
            version: params.version,
            status: params.status,
            url: params.url,
            release: params.release,
        };
        report.validate().await?;
        let delivery = report_delivery(caller.workspace_id, project.id, caller.user_id, report).await?;
        reply(json!(delivery))
    }

    #[tool(description = "Mark a release as released and record the versions of its apps.")]
    async fn release_ship(&self, Parameters(params): Parameters<ReleaseShip>, caller: Caller) -> ToolResult {
        let release = scoped_release(&caller, &params.release_id).await?;
        let released_on = params
            .released_on
            .as_deref()
            .map(|date| parse_date("released_on", date))
            .transpose()?;
        let move_unfinished_to = params
            .move_unfinished_to
            .as_deref()
            .map(|release_id| parse_id("move_unfinished_to", release_id))
            .transpose()?;
        let detail = ship_release(
            caller.workspace_id,
            release.project_id,
            release.id,
            caller.user_id,
            ShipRelease {
                released_on,
                move_unfinished_to,
            },
        )
        .await?;
        reply_detail(release.project_id, detail).await
    }

    #[tool(description = "Move a release to the trash. Previously released versions cannot be deleted.")]
    async fn release_delete(&self, Parameters(params): Parameters<ReleaseId>, caller: Caller) -> ToolResult {
        let release = scoped_release(&caller, &params.release_id).await?;
        let detail = set_release_deleted_at(
            caller.workspace_id,
            release.project_id,
            release.id,
            caller.user_id,
            Some(laravel::now().into()),
        )
        .await?;
        reply_detail(release.project_id, detail).await
    }

    #[tool(description = "Restore a release from the trash.")]
    async fn release_restore(&self, Parameters(params): Parameters<ReleaseId>, caller: Caller) -> ToolResult {
        let release = scoped_release(&caller, &params.release_id).await?;
        let detail = set_release_deleted_at(
            caller.workspace_id,
            release.project_id,
            release.id,
            caller.user_id,
            None,
        )
        .await?;
        reply_detail(release.project_id, detail).await
    }
}
