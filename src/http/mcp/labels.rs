use laravel::validation::Validate;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::epics::parse_hue;
use super::{Caller, Denrei, ToolResult, invalid, non_empty, project_named, reply};
use crate::actions::labels::{NewLabel, create_label};
use crate::actions::projects::ProjectScope;
use crate::models::Hue;

#[derive(Deserialize, schemars::JsonSchema)]
struct LabelCreateParams {
    /// The label name.
    name: String,
    /// A project key such as ENG; omit for a workspace-wide label.
    project: Option<String>,
    /// The group the label is listed under.
    group: Option<String>,
    description: Option<String>,
    /// red, orange, amber, green, teal, blue, indigo, purple or pink; defaults to indigo.
    hue: Option<String>,
}

#[tool_router(router = label_router, vis = "pub(super)")]
impl Denrei {
    #[tool(description = "Create a label, workspace-wide or in one project.")]
    async fn label_create(&self, Parameters(params): Parameters<LabelCreateParams>, caller: Caller) -> ToolResult {
        let project_id = match params.project.as_deref() {
            Some(key) => Some(project_named(&caller, key).await?.id),
            None if caller.projects != ProjectScope::All => {
                return Err(invalid(
                    "project: This connection works in some projects only. Give a project key.",
                ));
            }
            None => None,
        };
        let input = NewLabel {
            name: params.name.trim().to_owned(),
            hue: params.hue.as_deref().map(parse_hue).transpose()?.unwrap_or(Hue::Indigo),
            group_name: non_empty(params.group),
            description: non_empty(params.description),
            project_id,
        };
        input.validate().await?;

        reply(json!({ "label": create_label(caller.workspace_id, input).await? }))
    }
}
