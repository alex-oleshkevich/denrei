use axum::body::{Body, to_bytes};
use axum::http::Request;
use laravel::str::Uuid;
use serde_json::{Value, json};

use super::{Caller, Denrei, is_read_only, service, web_search};
use crate::actions::agent_sessions::context::ContextUnavailable;
use crate::actions::mockups::mockup_by_ref;
use crate::actions::oauth::app_url;
use crate::actions::plans::find_plan;
use crate::actions::plans::replies::Origin;
use crate::actions::projects::ProjectScope;
use crate::actions::web_search::default_search_provider;
use crate::models::{AgentSession, MockupKind, Plan, UserKind};

pub(crate) mod tracker_view;

// Far above what the model reads, so that a large reply to a write still tells whether it saved.
const MAX_REPLY_BYTES: usize = 4 * 1024 * 1024;
pub(crate) const PLAN_START: &str = "plan_start";

fn is_plan_tool(name: &str) -> bool {
    matches!(
        name,
        "plan_get" | "plan_write" | "plan_draw" | "mockup_get" | "mockup_write"
    )
}

fn allowed(session: &AgentSession, has_plan: bool, name: &str) -> bool {
    if matches!(name, "issue_create" | "epic_create") {
        return session.plan_id.is_none() && !has_plan;
    }
    if is_plan_tool(name) {
        return has_plan;
    }

    // Not here: webhooks, delivery and deployment reports, and uploads, which need bytes the chat cannot send.
    matches!(
        name,
        "question_ask"
            | "project_list"
            | "project_get"
            | "project_update"
            | "issue_list"
            | "issue_get"
            | "issue_update"
            | "issue_delete"
            | "issue_restore"
            | "comment_list"
            | "comment_create"
            | "comment_update"
            | "comment_delete"
            | "comment_restore"
            | "criteria_update"
            | "relation_add"
            | "relation_remove"
            | "reference_add"
            | "reference_remove"
            | "label_list"
            | "label_create"
            | "label_update"
            | "label_delete"
            | "label_restore"
            | "page_search"
            | "page_get"
            | "page_create"
            | "page_update"
            | "page_duplicate"
            | "page_move"
            | "page_delete"
            | "page_restore"
            | "epic_list"
            | "epic_get"
            | "epic_update"
            | "epic_delete"
            | "epic_restore"
            | "epic_page_add"
            | "epic_page_remove"
            | "release_list"
            | "release_get"
            | "release_create"
            | "release_update"
            | "release_ship"
            | "release_delete"
            | "release_restore"
            | "app_list"
            | "app_versions"
            | "app_create"
            | "app_update"
            | "app_set_version"
            | "environment_list"
            | "deployment_get"
            | "overview_get"
            | "overview_write"
            | "memory_list"
            | "memory_record"
            | "memory_forget"
            | web_search::TOOL_NAME
    )
}

// The read-only hint also holds back read-only keys, so a write tool cannot be missing from a second list.
pub(crate) fn writes(name: &str) -> laravel::Result<bool> {
    Ok(Denrei::new()?
        .tool_router
        .get(name)
        .is_some_and(|tool| !is_read_only(tool)))
}

pub(crate) async fn tools(session: &AgentSession, has_plan: bool) -> laravel::Result<Vec<Value>> {
    let can_search = default_search_provider(session.workspace_id).await?.is_some();
    let mut tools: Vec<Value> = Denrei::new()?.tool_router.list_all().into_iter()
        .filter(|tool| allowed(session, has_plan, &tool.name))
        .filter(|tool| can_search || tool.name != web_search::TOOL_NAME)
        .map(|tool| json!({"type":"function","function":{"name":tool.name,"description":tool.description,"parameters":tool.input_schema.as_ref()}}))
        .collect();
    tools.push(tracker_view::tool());
    if session.plan_id.is_none() && !has_plan {
        tools.push(json!({"type":"function","function":{
            "name": PLAN_START,
            "description": "Attach a draft plan to this chat when the person asks for a draft, plan or sketch.",
            "parameters": {"type":"object","properties":{},"additionalProperties": false}
        }}));
    }

    Ok(tools)
}

/// The plan tools reach the turn's plan, also while it has no project.
async fn plan_scope(session: &AgentSession, plan: &Plan, arguments: &Value) -> laravel::Result<ProjectScope> {
    let scope = ProjectScope::only_home(plan.project_id);
    find_plan(session.workspace_id, plan.id, &scope, false).await?;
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

    Ok(scope)
}

pub(crate) async fn call(
    session: &AgentSession,
    prompt_entry_id: Uuid,
    plan: Option<&Plan>,
    name: &str,
    arguments: Value,
) -> laravel::Result<Option<(Value, bool)>> {
    if !allowed(session, plan.is_some(), name) {
        return Err(laravel::abort(403));
    }
    // A delegate starts a build agent, and text the assistant reads must not be able to do that.
    let delegate = &arguments["delegate"];
    if matches!(name, "issue_create" | "issue_update") && !delegate.is_null() && delegate != "none" {
        let refusal =
            "Only a person can delegate an issue to an agent. Nothing was changed. Ask them to set the delegate.";
        return Ok(Some((json!(refusal), true)));
    }
    let projects = if is_plan_tool(name) {
        let plan = plan.ok_or_else(|| laravel::abort(404))?;
        plan_scope(session, plan, &arguments).await?
    } else {
        session
            .project_id
            .map_or(ProjectScope::All, |id| ProjectScope::Only(vec![id]))
    };
    let caller = Caller {
        workspace_id: session.workspace_id,
        user_id: session.agent_id,
        user_kind: UserKind::Agent,
        projects,
        origin: Origin::Prompt {
            plan_id: plan.map(|plan| plan.id),
            session_plan_id: session.plan_id,
            prompt_entry_id,
            plan_project_id: plan.and_then(|plan| plan.project_id),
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
    // No error for a larger reply: after a write it would read as not done.
    let Ok(bytes) = to_bytes(Body::new(response.into_body()), MAX_REPLY_BYTES).await else {
        return Ok(None);
    };
    let result: Value = serde_json::from_slice(&bytes)?;
    let result = result.get("result").ok_or_else(|| laravel::abort(502))?;
    if result["isError"] == true
        && let Some(message) = result["structuredContent"]["context_error"].as_str()
    {
        return Err(laravel::Error::new(409, ContextUnavailable(message.to_owned())));
    }
    let content = result.get("structuredContent").unwrap_or(&result["content"]).clone();
    Ok(Some((content, result["isError"] == true)))
}
