use laravel::validation::Validate;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::apps::{finish_page, page_offset, parse_date, scoped_project};
use super::{
    Caller, Denrei, ToolError, ToolResult, clearable, invalid, not_found, page_limit, parse_enum, parse_id, present,
    reply,
};
use crate::actions::releases::{
    NewRelease, ReleaseAppInput, ReleaseChange, ReleaseTrash, ShipRelease, create_release, release_detail,
    release_rows, set_release_deleted_at, ship_release, update_release,
};
use crate::models::Release;

async fn scoped_release(caller: &Caller, release_id: &str) -> Result<Release, ToolError> {
    let release_id = parse_id("release_id", release_id)?;
    let release = Release::first_where(Release::workspace_id.eq(caller.workspace_id) & Release::id.eq(release_id))
        .await?
        .ok_or_else(not_found)?;
    caller.check(Some(release.project_id))?;
    Ok(release)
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
struct ReleaseCreate {
    /// A project key.
    project: String,
    version: Option<String>,
    name: Option<String>,
    /// YYYY-MM-DD.
    target_date: Option<String>,
    notes: Option<String>,
    release_notes: Option<String>,
    apps: Option<Vec<ReleaseAppInput>>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct ReleaseUpdate {
    release_id: String,
    version: Option<String>,
    /// Pass an empty string to clear the name.
    name: Option<String>,
    /// YYYY-MM-DD or none.
    target_date: Option<String>,
    notes: Option<String>,
    release_notes: Option<String>,
    /// Replaces the entire set of apps when supplied.
    apps: Option<Vec<ReleaseAppInput>>,
    /// planned, in_progress or canceled. Use release_ship to release.
    stage: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct ReleaseShip {
    release_id: String,
    /// YYYY-MM-DD. Defaults to today in UTC.
    released_on: Option<String>,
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
        let version = params.version.as_deref().map(str::trim);
        if version.is_some_and(|version| version.contains('\0')) {
            return Err(invalid("Invalid version."));
        }
        let mut releases = release_rows(
            caller.workspace_id,
            Some(project.id),
            None,
            version,
            trashed,
            limit + 1,
            offset,
        )
        .await?;
        let next_cursor = finish_page(&mut releases, limit, offset);
        reply(json!({ "releases": releases, "next_cursor": next_cursor }))
    }

    #[tool(
        description = "Read a release with its notes and app versions.",
        annotations(read_only_hint = true)
    )]
    async fn release_get(&self, Parameters(params): Parameters<ReleaseId>, caller: Caller) -> ToolResult {
        let release = scoped_release(&caller, &params.release_id).await?;
        reply(serde_json::to_value(release_detail(release).await?).map_err(laravel::Error::from)?)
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
            notes: params.notes,
            release_notes: params.release_notes,
            apps: params.apps,
        };
        input.validate().await?;
        let detail = create_release(caller.workspace_id, project.id, caller.user_id, input).await?;
        reply(serde_json::to_value(detail).map_err(laravel::Error::from)?)
    }

    #[tool(description = "Update a release. Omitted fields keep their values.")]
    async fn release_update(&self, Parameters(params): Parameters<ReleaseUpdate>, caller: Caller) -> ToolResult {
        let release = scoped_release(&caller, &params.release_id).await?;
        let change = ReleaseChange {
            version: present(params.version),
            name: present(params.name.map(Some)),
            target_date: present(clearable(params.target_date.as_deref(), |date| {
                parse_date("target_date", date)
            })?),
            notes: present(params.notes.map(Some)),
            release_notes: present(params.release_notes.map(Some)),
            apps: present(params.apps),
            stage: present(
                params
                    .stage
                    .as_deref()
                    .map(|stage| parse_enum(stage, "Invalid release stage."))
                    .transpose()?,
            ),
        };
        change.validate().await?;
        let detail = update_release(
            caller.workspace_id,
            release.project_id,
            release.id,
            caller.user_id,
            change,
        )
        .await?;
        reply(serde_json::to_value(detail).map_err(laravel::Error::from)?)
    }

    #[tool(description = "Ship a release and record the versions of its apps.")]
    async fn release_ship(&self, Parameters(params): Parameters<ReleaseShip>, caller: Caller) -> ToolResult {
        let release = scoped_release(&caller, &params.release_id).await?;
        let released_on = params
            .released_on
            .as_deref()
            .map(|date| parse_date("released_on", date))
            .transpose()?;
        let detail = ship_release(
            caller.workspace_id,
            release.project_id,
            release.id,
            caller.user_id,
            ShipRelease { released_on },
        )
        .await?;
        reply(serde_json::to_value(detail).map_err(laravel::Error::from)?)
    }

    #[tool(description = "Move a release to the trash. Previously shipped releases cannot be deleted.")]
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
        reply(serde_json::to_value(detail).map_err(laravel::Error::from)?)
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
        reply(serde_json::to_value(detail).map_err(laravel::Error::from)?)
    }
}
