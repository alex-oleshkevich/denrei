use axum::body::{Body, to_bytes};
use axum::http::Request;
use serde_json::{Value, json};

use super::{Caller, Denrei, service};
use crate::actions::oauth::app_url;
use crate::actions::projects::ProjectScope;
use crate::models::{AgentSession, UserKind};

const MAX_TOOL_BYTES: usize = 1024 * 1024;

fn allowed(name: &str) -> bool {
    matches!(
        name,
        "project_list"
            | "project_get"
            | "label_list"
            | "issue_list"
            | "issue_get"
            | "comment_list"
            | "page_search"
            | "page_get"
            | "epic_list"
            | "epic_get"
            | "memory_list"
    ) || writes(name)
}

pub(crate) fn writes(name: &str) -> bool {
    matches!(
        name,
        "issue_create"
            | "issue_update"
            | "comment_create"
            | "page_create"
            | "page_update"
            | "epic_create"
            | "epic_update"
            | "memory_record"
            | "criteria_update"
    )
}

pub(crate) fn tools() -> laravel::Result<Vec<Value>> {
    Ok(Denrei::new()?.tool_router.list_all().into_iter()
        .filter(|tool| allowed(&tool.name))
        .map(|tool| json!({"type":"function","function":{"name":tool.name,"description":tool.description,"parameters":tool.input_schema.as_ref()}}))
        .collect())
}

pub(crate) async fn call(session: &AgentSession, name: &str, arguments: Value) -> laravel::Result<Value> {
    if !allowed(name) {
        return Err(laravel::abort(403));
    }
    let caller = Caller {
        workspace_id: session.workspace_id,
        user_id: session.agent_id,
        user_kind: UserKind::Agent,
        projects: session
            .project_id
            .map_or(ProjectScope::All, |id| ProjectScope::Only(vec![id])),
    };
    let body = json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name,"arguments":arguments}});
    let request = Request::post(format!("{}/mcp", app_url()))
        .extension(caller)
        .header("content-type", "application/json")
        .header("accept", "application/json, text/event-stream")
        .header("mcp-protocol-version", "2025-11-25")
        .body(Body::from(body.to_string()))?;
    let response = service().handle(request).await;
    let bytes = to_bytes(Body::new(response.into_body()), MAX_TOOL_BYTES).await?;
    let result: Value = serde_json::from_slice(&bytes)?;
    let result = result.get("result").ok_or_else(|| laravel::abort(502))?;
    Ok(result.get("structuredContent").unwrap_or(&result["content"]).clone())
}
