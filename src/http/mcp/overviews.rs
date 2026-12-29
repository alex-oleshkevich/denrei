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
    /// Where things stand now, at most 8 words.
    title: String,
    /// At most 30, in reading order.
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
                       progress, what comes next, epics, pull requests, releases and what waits for the owner. Call this first, then \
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
                       once, also when nothing changed. Plain US English for a busy owner, no technical \
                       words, no issue keys in the text, each thing once. Finished work is not live until its \
                       release is out, so never write that customers have it before. Title: where things stand \
                       now, at most 8 words, no list of features. Project page: lists headed Now (being worked \
                       on), Next and Done (the last 7 days), at most 5 rows each, each row a few plain words \
                       that name the thing, with its link; leave out an empty list. Then goals, and releases or \
                       pull requests with aside. Workspace page: the title and releases aside; add a list only \
                       for something that concerns several projects. Denrei itself shows the issues in \
                       `waiting` and each project's title, so leave them out of every list."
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
