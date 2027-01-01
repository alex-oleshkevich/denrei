use axum::body::{Body, to_bytes};
use axum::http::Request;
use laravel::str::Uuid;
use serde_json::{Value, json};

use super::{Caller, Denrei, service, web_search};
use crate::actions::mockups::mockup_by_ref;
use crate::actions::oauth::app_url;
use crate::actions::plans::find_plan;
use crate::actions::plans::replies::Origin;
use crate::actions::projects::ProjectScope;
use crate::actions::web_search::default_search_provider;
use crate::models::{AgentSession, MockupKind, UserKind};

const MAX_TOOL_BYTES: usize = 1024 * 1024;

fn is_plan_tool(name: &str) -> bool {
    matches!(
        name,
        "plan_get" | "plan_write" | "plan_draw" | "mockup_get" | "mockup_write"
    )
}

/// The plan tools only in the chat of a plan, where a person makes the issues and epics with Create.
fn allowed(session: &AgentSession, name: &str) -> bool {
    if matches!(name, "issue_create" | "epic_create") {
        return session.plan_id.is_none();
    }
    if is_plan_tool(name) {
        return session.plan_id.is_some();
    }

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

/// What must not happen twice when a failed prompt runs again. A search is here because each one is paid.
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
            | "plan_write"
            | "plan_draw"
            | "mockup_write"
            | web_search::TOOL_NAME
    )
}

pub(crate) async fn tools(session: &AgentSession) -> laravel::Result<Vec<Value>> {
    let can_search = default_search_provider(session.workspace_id).await?.is_some();
    Ok(Denrei::new()?.tool_router.list_all().into_iter()
        .filter(|tool| allowed(session, &tool.name))
        .filter(|tool| can_search || tool.name != web_search::TOOL_NAME)
        .map(|tool| json!({"type":"function","function":{"name":tool.name,"description":tool.description,"parameters":tool.input_schema.as_ref()}}))
        .collect())
}

/// The plan tools reach the chat's own plan and nothing else, also while it has no project.
async fn plan_scope(session: &AgentSession, plan_id: Uuid, arguments: &Value) -> laravel::Result<ProjectScope> {
    let plan = find_plan(session.workspace_id, plan_id, &ProjectScope::All, false).await?;
    let is_own_plan = match &arguments["plan"] {
        Value::Null => !arguments["mockup"].is_null() || arguments["project"].is_null(),
        id => id.as_str() == Some(plan.id.to_string().as_str()),
    };
    let is_own_mockup = match &arguments["mockup"] {
        Value::Null => true,
        mockup_ref => mockup_by_ref(session.workspace_id, mockup_ref.as_str().unwrap_or_default())
            .await?
            .is_some_and(|mockup| {
                mockup.plan_id == Some(plan.id)
                    || (mockup.kind == MockupKind::Component && mockup.project_id == plan.project_id)
            }),
    };
    if !is_own_plan || !is_own_mockup {
        return Err(laravel::abort(404));
    }

    Ok(plan
        .project_id
        .map_or(ProjectScope::All, |id| ProjectScope::Only(vec![id])))
}

pub(crate) async fn call(
    session: &AgentSession,
    prompt_entry_id: Uuid,
    name: &str,
    arguments: Value,
) -> laravel::Result<Value> {
    if !allowed(session, name) {
        return Err(laravel::abort(403));
    }
    let projects = match session.plan_id.filter(|_| is_plan_tool(name)) {
        Some(plan_id) => plan_scope(session, plan_id, &arguments).await?,
        None => session
            .project_id
            .map_or(ProjectScope::All, |id| ProjectScope::Only(vec![id])),
    };
    let caller = Caller {
        workspace_id: session.workspace_id,
        user_id: session.agent_id,
        user_kind: UserKind::Agent,
        projects,
        origin: Origin::Prompt {
            plan_id: session.plan_id,
            prompt_entry_id,
        },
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
