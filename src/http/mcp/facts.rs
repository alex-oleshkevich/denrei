use laravel::validation::Validate;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::{Caller, Denrei, ToolError, ToolResult, issue_keyed, parse_enum, parse_optional_id, project_named, reply};
use crate::actions::facts::{FactFilter, NewFact, create_fact, list_facts};
use crate::models::FactKind;

const DEFAULT_FACT_LIMIT: u64 = 100;
const MAX_FACT_LIMIT: u64 = 200;

#[derive(Deserialize, schemars::JsonSchema)]
struct FactRecordParams {
    /// A project key.
    project: String,
    /// One sentence.
    text: String,
    /// decision, constraint, user, metric, risk or question.
    kind: String,
    /// Pin it.
    #[serde(default)]
    pinned: bool,
    /// The id of the fact this one replaces.
    supersedes: Option<String>,
    /// The issue key it comes from.
    source_issue: Option<String>,
    /// The comment id it comes from.
    source_comment_id: Option<String>,
    /// The epic id it comes from.
    source_epic_id: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct FactListParams {
    /// A project key.
    project: String,
    /// One kind.
    kind: Option<String>,
    /// Only pinned facts.
    #[serde(default)]
    pinned_only: bool,
    /// Words in the text.
    query: Option<String>,
    /// Also replaced facts.
    #[serde(default)]
    include_superseded: bool,
    /// At most 200; default 100.
    limit: Option<u64>,
}

fn parse_kind(text: &str) -> Result<FactKind, ToolError> {
    parse_enum(
        text,
        "kind must be decision, constraint, user, metric, risk or question.",
    )
}

#[tool_router(router = fact_router, vis = "pub(super)")]
impl Denrei {
    #[tool(description = "Record a project fact; supersedes replaces an older one.")]
    async fn fact_record(&self, Parameters(params): Parameters<FactRecordParams>, caller: Caller) -> ToolResult {
        let project = project_named(&caller, &params.project).await?;
        let source_issue_id = match params.source_issue.as_deref() {
            Some(key) => Some(issue_keyed(&caller, key).await?.id),
            None => None,
        };
        let input = NewFact {
            text: params.text,
            kind: parse_kind(&params.kind)?,
            is_pinned: Some(params.pinned),
            supersedes_fact_id: parse_optional_id("supersedes", params.supersedes.as_deref())?,
            source_issue_id,
            source_comment_id: parse_optional_id("source_comment_id", params.source_comment_id.as_deref())?,
            source_epic_id: parse_optional_id("source_epic_id", params.source_epic_id.as_deref())?,
        };
        input.validate().await?;

        let fact = create_fact(caller.workspace_id, caller.user_id, project.id, input).await?;

        reply(json!({ "fact": fact }))
    }

    #[tool(
        description = "List a project's current facts; pinned first, newest first.",
        annotations(read_only_hint = true)
    )]
    async fn fact_list(&self, Parameters(params): Parameters<FactListParams>, caller: Caller) -> ToolResult {
        let project = project_named(&caller, &params.project).await?;
        let filter = FactFilter {
            kind: params.kind.as_deref().map(parse_kind).transpose()?,
            is_pinned_only: params.pinned_only,
            query: params.query,
            include_superseded: params.include_superseded,
            limit: params.limit.unwrap_or(DEFAULT_FACT_LIMIT).clamp(1, MAX_FACT_LIMIT) as i64,
        };

        reply(json!({ "facts": list_facts(caller.workspace_id, project.id, &filter).await? }))
    }
}
