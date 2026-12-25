use laravel::time::civil::Date;
use laravel::validation::Validate;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::{Caller, Denrei, ToolError, ToolResult, invalid, not_found, page_limit, parse_enum, parse_id, reply};
use crate::actions::apps::{AppName, SetVersion, app_history, app_rows, save_app, set_app_version};
use crate::actions::projects::find_project_by_key;
use crate::models::{App, Project};

pub(super) async fn scoped_project(caller: &Caller, key: &str) -> Result<Project, ToolError> {
    let project = find_project_by_key(caller.workspace_id, key)
        .await?
        .ok_or_else(not_found)?;
    caller.check(Some(project.id))?;
    Ok(project)
}

pub(super) fn page_offset(cursor: Option<&str>) -> Result<i64, ToolError> {
    match cursor {
        None => Ok(0),
        Some(cursor) => cursor
            .parse::<u32>()
            .map(i64::from)
            .map_err(|_| invalid("Invalid cursor.")),
    }
}

pub(super) fn finish_page<T>(rows: &mut Vec<T>, limit: i64, offset: i64) -> Option<String> {
    if rows.len() <= limit as usize {
        return None;
    }
    rows.pop();
    Some((offset + limit).to_string())
}

pub(super) fn parse_date(field: &str, date: &str) -> Result<Date, ToolError> {
    date.parse()
        .map_err(|_| invalid(format!("{field} must be YYYY-MM-DD.")))
}

async fn scoped_app(caller: &Caller, app_id: &str) -> Result<App, ToolError> {
    let app_id = parse_id("app_id", app_id)?;
    let app = App::first_where(App::workspace_id.eq(caller.workspace_id) & App::id.eq(app_id))
        .await?
        .ok_or_else(not_found)?;
    caller.check(Some(app.project_id))?;
    Ok(app)
}

#[derive(Deserialize, schemars::JsonSchema)]
struct AppList {
    /// A project key.
    project: String,
    limit: Option<u64>,
    /// The next_cursor of the previous reply.
    cursor: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct AppVersions {
    app_id: String,
    limit: Option<u64>,
    /// The next_cursor of the previous reply.
    cursor: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct AppCreate {
    /// A project key.
    project: String,
    name: String,
    /// web (default) or store: the delivery statuses the app starts with.
    delivery_preset: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct AppUpdate {
    app_id: String,
    name: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct AppSetVersion {
    app_id: String,
    version: String,
    /// YYYY-MM-DD.
    released_on: Option<String>,
}

#[tool_router(router = app_router, vis = "pub(super)")]
impl Denrei {
    #[tool(
        description = "List a project's apps with their live versions.",
        annotations(read_only_hint = true)
    )]
    async fn app_list(&self, Parameters(params): Parameters<AppList>, caller: Caller) -> ToolResult {
        let project = scoped_project(&caller, &params.project).await?;
        let offset = page_offset(params.cursor.as_deref())?;
        let limit = page_limit(params.limit) as i64;
        let mut apps = app_rows(caller.workspace_id, Some(project.id), None, Some(limit + 1), offset).await?;
        let next_cursor = finish_page(&mut apps, limit, offset);
        reply(json!({ "apps": apps, "next_cursor": next_cursor }))
    }

    #[tool(
        description = "List an app's version history, most recent release date first.",
        annotations(read_only_hint = true)
    )]
    async fn app_versions(&self, Parameters(params): Parameters<AppVersions>, caller: Caller) -> ToolResult {
        let app = scoped_app(&caller, &params.app_id).await?;
        let offset = page_offset(params.cursor.as_deref())?;
        let limit = page_limit(params.limit) as i64;
        let mut versions = app_history(caller.workspace_id, app.project_id, app.id, limit + 1, offset).await?;
        let next_cursor = finish_page(&mut versions, limit, offset);
        reply(json!({ "versions": versions, "next_cursor": next_cursor }))
    }

    #[tool(description = "Create an app in a project.")]
    async fn app_create(&self, Parameters(params): Parameters<AppCreate>, caller: Caller) -> ToolResult {
        let project = scoped_project(&caller, &params.project).await?;
        let delivery_preset = params
            .delivery_preset
            .as_deref()
            .map(|preset| parse_enum(preset, "delivery_preset must be web or store."))
            .transpose()?;
        let input = AppName {
            name: params.name,
            delivery_preset,
        };
        input.validate().await?;
        let app = save_app(caller.workspace_id, project.id, None, input).await?;
        reply(json!({ "app": app }))
    }

    #[tool(description = "Rename an app.")]
    async fn app_update(&self, Parameters(params): Parameters<AppUpdate>, caller: Caller) -> ToolResult {
        let app = scoped_app(&caller, &params.app_id).await?;
        let input = AppName {
            name: params.name,
            delivery_preset: None,
        };
        input.validate().await?;
        let app = save_app(caller.workspace_id, app.project_id, Some(app.id), input).await?;
        reply(json!({ "app": app }))
    }

    #[tool(description = "Record an app version. Repeating the live version changes nothing.")]
    async fn app_set_version(&self, Parameters(params): Parameters<AppSetVersion>, caller: Caller) -> ToolResult {
        let app = scoped_app(&caller, &params.app_id).await?;
        let input = SetVersion {
            version: params.version,
            released_on: params
                .released_on
                .as_deref()
                .map(|date| parse_date("released_on", date))
                .transpose()?,
        };
        input.validate().await?;
        let app = set_app_version(caller.workspace_id, app.project_id, app.id, caller.user_id, input).await?;
        reply(json!({ "app": app }))
    }
}
