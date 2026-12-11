use laravel::validation::Validate;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::{
    Caller, Denrei, ToolError, ToolResult, issue_keyed, not_found, page_limit, parse_enum, parse_id, parse_optional_id,
    project_named, reply, split_page,
};
use crate::actions::agent_memories::{
    MemoryFilter, NewMemory, create_memory, delete_memory, memory_page, memory_views,
};
use crate::models::{AgentMemory, AgentMemoryKind};

#[derive(Deserialize, schemars::JsonSchema)]
struct MemoryRecordParams {
    /// A project key.
    project: String,
    /// One sentence.
    text: String,
    /// decision, constraint, user, metric, risk or question.
    kind: String,
    /// Pin it.
    #[serde(default)]
    pinned: bool,
    /// The id of the memory this one replaces.
    supersedes: Option<String>,
    /// The issue key it comes from.
    source_issue: Option<String>,
    /// The comment id it comes from.
    source_comment_id: Option<String>,
    /// The epic id it comes from.
    source_epic_id: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct MemoryListParams {
    /// A project key.
    project: String,
    /// One kind.
    kind: Option<String>,
    /// Only pinned memories.
    #[serde(default)]
    pinned_only: bool,
    /// Words in the text.
    query: Option<String>,
    /// Also replaced memories.
    #[serde(default)]
    include_superseded: bool,
    /// At most 100; default 50.
    limit: Option<u64>,
    /// The `next_cursor` of the previous reply.
    cursor: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct MemoryForgetParams {
    /// A memory id.
    memory_id: String,
}

fn parse_kind(text: &str) -> Result<AgentMemoryKind, ToolError> {
    parse_enum(
        text,
        "kind must be decision, constraint, user, metric, risk or question.",
    )
}

async fn memory_in_scope(caller: &Caller, memory_id: &str) -> Result<AgentMemory, ToolError> {
    let memory_id = parse_id("memory_id", memory_id)?;
    let memory =
        AgentMemory::first_where(AgentMemory::workspace_id.eq(caller.workspace_id) & AgentMemory::id.eq(memory_id))
            .await?
            .ok_or_else(not_found)?;
    caller.check(Some(memory.project_id))?;

    Ok(memory)
}

#[tool_router(router = memory_router, vis = "pub(super)")]
impl Denrei {
    #[tool(description = "Record an agent memory for a project; supersedes replaces an older one.")]
    async fn memory_record(&self, Parameters(params): Parameters<MemoryRecordParams>, caller: Caller) -> ToolResult {
        let project = project_named(&caller, &params.project).await?;
        let source_issue_id = match params.source_issue.as_deref() {
            Some(key) => Some(issue_keyed(&caller, key).await?.id),
            None => None,
        };
        let input = NewMemory {
            text: params.text,
            kind: parse_kind(&params.kind)?,
            is_pinned: Some(params.pinned),
            supersedes_memory_id: parse_optional_id("supersedes", params.supersedes.as_deref())?,
            source_issue_id,
            source_comment_id: parse_optional_id("source_comment_id", params.source_comment_id.as_deref())?,
            source_epic_id: parse_optional_id("source_epic_id", params.source_epic_id.as_deref())?,
        };
        input.validate().await?;

        let memory = create_memory(caller.workspace_id, caller.user_id, project.id, input).await?;

        reply(json!({ "memory": memory }))
    }

    #[tool(
        description = "List a project's current agent memories; pinned first, newest first.",
        annotations(read_only_hint = true)
    )]
    async fn memory_list(&self, Parameters(params): Parameters<MemoryListParams>, caller: Caller) -> ToolResult {
        let project = project_named(&caller, &params.project).await?;
        let filter = MemoryFilter {
            kind: params.kind.as_deref().map(parse_kind).transpose()?,
            is_pinned_only: params.pinned_only,
            query: params.query,
            include_superseded: params.include_superseded,
            limit: page_limit(params.limit) as i64,
        };
        let page = memory_page(caller.workspace_id, project.id, &filter, params.cursor.as_deref()).await?;
        let (memories, next_cursor) = split_page(page, params.cursor.as_deref())?;
        let memory_ids: Vec<_> = memories.iter().map(|memory| memory.id).collect();

        reply(json!({
            "memories": memory_views(caller.workspace_id, &memory_ids).await?,
            "next_cursor": next_cursor,
        }))
    }

    #[tool(description = "Forget an agent memory; a memory it replaced becomes current again.")]
    async fn memory_forget(&self, Parameters(params): Parameters<MemoryForgetParams>, caller: Caller) -> ToolResult {
        let memory = memory_in_scope(&caller, &params.memory_id).await?;
        delete_memory(caller.workspace_id, memory.project_id, memory.id).await?;

        reply(json!({ "forgotten": memory.id }))
    }
}
