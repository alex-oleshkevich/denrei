use laravel::str::Uuid;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::{Caller, Denrei, ToolError, ToolResult, invalid, project_named, reply};
use crate::actions::overviews::{overview_digest, write_overview};
use crate::models::OverviewBlock;

#[derive(Deserialize, schemars::JsonSchema)]
struct OverviewGetParams {
    /// A project key. Omit it for the workspace Overview.
    project: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct OverviewWriteParams {
    /// A project key. Omit it for the workspace Overview.
    project: Option<String>,
    /// One sentence, at most 256 characters.
    title: String,
    /// At most 30, in reading order. Start with one to three text blocks.
    blocks: Vec<OverviewBlock>,
}

async fn overview_project(caller: &Caller, key: Option<&str>) -> Result<Option<Uuid>, ToolError> {
    let project_id = match key {
        Some(key) => Some(project_named(caller, key).await?.id),
        None => None,
    };
    caller.check(project_id)?;

    Ok(project_id)
}

#[tool_router(router = overview_router, vis = "pub(super)")]
impl Denrei {
    #[tool(
        description = "Read all you need to write a Denrei Overview: the current page, what finished, what is in \
                       progress, epics, pull requests, releases and what waits for the owner. Call this first, then \
                       overview_write once. The workspace reply's `projects` names the projects whose page you \
                       also write: after the workspace page, call overview_get and overview_write once with \
                       `project` for each of them.",
        annotations(read_only_hint = true)
    )]
    async fn overview_get(&self, Parameters(params): Parameters<OverviewGetParams>, caller: Caller) -> ToolResult {
        let project_id = overview_project(&caller, params.project.as_deref()).await?;

        reply(overview_digest(caller.workspace_id, project_id).await?)
    }

    #[tool(
        description = "Write a Denrei Overview: replaces the whole page. Call overview_get first, then this \
                          once. Use plain US English for a busy owner, keep it short, only what changed or matters \
                          now, and link the names of real things. A project page opens with where the project \
                          stands now (what is live, what is being worked on, what comes next), then what changed; \
                          if nothing changed since the last page, leave that project's page as it is. Denrei itself \
                          lists what waits for the reader."
    )]
    async fn overview_write(&self, Parameters(params): Parameters<OverviewWriteParams>, caller: Caller) -> ToolResult {
        let project_id = overview_project(&caller, params.project.as_deref()).await?;
        let is_written = write_overview(
            caller.workspace_id,
            caller.user_id,
            project_id,
            &params.title,
            params.blocks,
        )
        .await?;
        if !is_written {
            return Err(invalid(
                "Only the agent chosen for this Overview can write it. A person chooses it on the Overview page.",
            ));
        }

        reply(json!({ "written": true }))
    }
}
