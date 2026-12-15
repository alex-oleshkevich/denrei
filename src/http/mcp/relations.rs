use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::{Caller, Denrei, ToolError, ToolResult, issue_keyed, issue_keyed_or_trashed, parse_enum, reply};
use crate::actions::relations::{RequestedKind, add_relation, relations_view, remove_relation};

#[derive(Deserialize, schemars::JsonSchema)]
struct RelationParams {
    /// The issue key, such as ENG-12.
    key: String,
    /// `blocks`, `blocked_by`, `related` or `duplicate_of`.
    kind: String,
    /// The other issue's key.
    other: String,
}

fn parse_kind(text: &str) -> Result<RequestedKind, ToolError> {
    parse_enum(text, "kind must be blocks, blocked_by, related or duplicate_of.")
}

#[tool_router(router = relation_router, vis = "pub(super)")]
impl Denrei {
    #[tool(description = "Relate an issue to another: blocks, blocked_by, related or duplicate_of.")]
    async fn relation_add(&self, Parameters(params): Parameters<RelationParams>, caller: Caller) -> ToolResult {
        let kind = parse_kind(&params.kind)?;
        let issue = issue_keyed(&caller, &params.key).await?;
        let other = issue_keyed(&caller, &params.other).await?;

        let relations = add_relation(
            caller.workspace_id,
            caller.user_id,
            issue.project_id,
            issue.id,
            kind,
            other.id,
            &caller.projects,
        )
        .await?;

        reply(json!({ "relations": relations }))
    }

    #[tool(description = "Remove a relation between two issues.")]
    async fn relation_remove(&self, Parameters(params): Parameters<RelationParams>, caller: Caller) -> ToolResult {
        let kind = parse_kind(&params.kind)?;
        let issue = issue_keyed(&caller, &params.key).await?;
        let other = issue_keyed_or_trashed(&caller, &params.other).await?;

        remove_relation(
            caller.workspace_id,
            caller.user_id,
            issue.project_id,
            issue.id,
            kind,
            other.id,
            &caller.projects,
        )
        .await?;

        reply(json!({ "relations": relations_view(caller.workspace_id, issue.id, &caller.projects).await? }))
    }
}
