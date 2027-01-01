mod apps;
pub(crate) mod assistant;
mod comments;
mod criteria;
mod environments;
mod epics;
mod issues;
mod labels;
mod memories;
mod mockups;
mod overviews;
mod pages;
mod plans;
mod questions;
mod references;
mod relations;
mod releases;
mod skill;
mod web_search;
mod webhooks;

use std::io::{self, Write};
use std::sync::{Arc, OnceLock};

use axum::body::Body;
use axum::http::request::Parts;
use laravel::auth::Authorizable;
use laravel::context::Context;
use laravel::http::{Request, Response, StatusCode};
use laravel::pagination::CursorPaginator;
use laravel::str::Uuid;
use laravel::validation::{InvalidInput, Sometimes};
use rmcp::handler::server::common::{AsRequestContext, FromContextPart};
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::tool::{IntoCallToolResult, ToolCallContext};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, GetSkillRequestParams, GetSkillResult,
    JsonObject, ListSkillsResult, ListToolsResult, PaginatedRequestParams, ReadResourceRequestParams,
    ReadResourceResponse, ServerCapabilities, ServerConfig, Tool,
};
use rmcp::service::RequestContext;
use rmcp::transport::streamable_http_server::session::never::NeverSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, RoleServer, ServerHandler};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use crate::actions::agent_sessions::context::{ASSISTANT_WRITE_PROMPT, ContextUnavailable};
use crate::actions::issues::{PRIORITY_NAMES, find_issue_by_key, project_statuses};
use crate::actions::labels::{ensure_label_cap, usable_labels};
use crate::actions::links::resolve_page_titles;
use crate::actions::oauth::{RUNNER_CLIENT_ID, app_url};
use crate::actions::plans::replies::{Author, Origin};
use crate::actions::projects::{ProjectScope, find_project_by_key};
use crate::actions::web_search::default_search_provider;
use crate::http::middleware::authority;
use crate::http::principal::Principal;
use crate::models::{Issue, IssueType, Label, MemberPolicy, Project, Status, User, UserKind, WorkspaceMember};
use crate::sync::written_by;

const DEFAULT_PAGE_LIMIT: u64 = 50;
const MAX_PAGE_LIMIT: u64 = 100;
const MAX_ASSISTANT_REPLY_BYTES: usize = 120 * 1024;
// shortcut: oversized plans and mockups are refused, add paged reads when they must be opened.
const MAX_ASSISTANT_SOURCE_BYTES: i64 = crate::actions::plans::replies::MAX_SNAPSHOT_BYTES;
const ECHOED_ARGUMENTS: usize = 5;
const ECHOED_ARGUMENT_CHARS: usize = 64;
const CLEAR: &str = "none";
const CALLER: &str = "me";
const READ_ONLY_MESSAGE: &str = "This key is read-only.";

static SERVICE: OnceLock<StreamableHttpService<Denrei, NeverSessionManager>> = OnceLock::new();
tokio::task_local! { static ASSISTANT_WRITE: bool; }

fn service() -> &'static StreamableHttpService<Denrei, NeverSessionManager> {
    SERVICE.get_or_init(|| {
        let app_url = app_url();
        let config = StreamableHttpServerConfig::default()
            .with_legacy_session_mode(false)
            .with_json_response(true)
            .with_allowed_hosts([authority(&app_url)])
            .with_allowed_origins([app_url.as_str()]);

        StreamableHttpService::new(Denrei::new, Arc::new(NeverSessionManager::default()), config)
    })
}

pub async fn serve(request: Request) -> Response {
    Response::from_http(service().handle(request.into_http()).await.map(Body::new))
}

enum ToolError {
    Message(String),
    ContextUnavailable(String),
}

impl From<laravel::Error> for ToolError {
    fn from(error: laravel::Error) -> Self {
        if let Some(context) = error.downcast_ref::<ContextUnavailable>() {
            return Self::ContextUnavailable(context.0.clone());
        }
        if let Some(invalid) = error.downcast_ref::<InvalidInput>() {
            let messages: Vec<String> = invalid
                .errors()
                .iter()
                .map(|(field, messages)| format!("{field}: {}", messages.join(" ")))
                .collect();

            return Self::Message(messages.join("; "));
        }

        match error.status() {
            StatusCode::NOT_FOUND => Self::Message("Not found.".to_owned()),
            StatusCode::FORBIDDEN => Self::Message("Forbidden.".to_owned()),
            StatusCode::CONFLICT => Self::Message(error.to_string()),
            StatusCode::TOO_MANY_REQUESTS => Self::Message("Too many requests. Try again later.".to_owned()),
            _ => {
                tracing::error!(%error, "mcp tool failed");

                Self::Message("Something went wrong.".to_owned())
            }
        }
    }
}

impl From<laravel::validation::ValidationError> for ToolError {
    fn from(error: laravel::validation::ValidationError) -> Self {
        laravel::Error::from(error).into()
    }
}

impl IntoCallToolResult for ToolError {
    fn into_call_tool_result(self) -> Result<CallToolResponse, ErrorData> {
        let result = match self {
            Self::Message(message) => CallToolResult::error(vec![ContentBlock::text(message)]),
            Self::ContextUnavailable(message) => CallToolResult::structured_error(json!({"context_error": message})),
        };
        Ok(result.into())
    }
}

type ToolResult = Result<CallToolResult, ToolError>;

struct ReplyBudget(usize);

impl Write for ReplyBudget {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0 = self
            .0
            .checked_add(bytes.len())
            .ok_or_else(|| io::Error::other("reply too large"))?;
        if self.0 > MAX_ASSISTANT_REPLY_BYTES {
            return Err(io::Error::other("reply too large"));
        }
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn reply(value: Value) -> ToolResult {
    if let Ok(is_write) = ASSISTANT_WRITE.try_with(|write| *write)
        && serde_json::to_writer(ReplyBudget(0), &value).is_err()
    {
        return if is_write {
            Ok(CallToolResult::structured(json!(
                "The tool completed. Its reply is too large; check the result before retrying."
            )))
        } else {
            Ok(CallToolResult::error(vec![ContentBlock::text(
                "Result too large. Narrow the request.",
            )]))
        };
    }
    Ok(CallToolResult::structured(value))
}

#[cfg(test)]
mod reply_tests {
    use super::{ASSISTANT_WRITE, MAX_ASSISTANT_REPLY_BYTES, reply};
    use serde_json::json;

    #[tokio::test]
    async fn large_replies_preserve_whether_the_tool_wrote() {
        for is_write in [false, true] {
            let result = ASSISTANT_WRITE
                .scope(is_write, async {
                    reply(json!({"text": "x".repeat(MAX_ASSISTANT_REPLY_BYTES)}))
                })
                .await;
            let Ok(result) = result else { panic!("reply failed") };
            assert_eq!(result.is_error, Some(!is_write));
        }
    }
}

fn page_limit(limit: Option<u64>) -> u64 {
    limit.unwrap_or(DEFAULT_PAGE_LIMIT).clamp(1, MAX_PAGE_LIMIT)
}

fn split_page<T>(page: CursorPaginator<T>, cursor: Option<&str>) -> Result<(Vec<T>, Option<String>), ToolError> {
    if cursor.is_some() && page.on_first_page() {
        return Err(invalid_cursor());
    }
    let next_cursor = page.next_cursor();

    Ok((page.into_items(), next_cursor))
}

fn invalid_cursor() -> ToolError {
    invalid("cursor is not valid. Start again without it.")
}

fn invalid(message: impl Into<String>) -> ToolError {
    ToolError::Message(message.into())
}

fn not_found() -> ToolError {
    invalid("Not found.")
}

fn assistant(context: &RequestContext<RoleServer>) -> Option<&Caller> {
    context.extensions.get::<Parts>()?.extensions.get::<Caller>()
}

fn principal(context: &RequestContext<RoleServer>) -> Result<Principal, ErrorData> {
    context
        .extensions
        .get::<Parts>()
        .and_then(|parts| parts.extensions.get::<Principal>())
        .cloned()
        .ok_or_else(|| ErrorData::internal_error("missing principal", None))
}

#[derive(Clone)]
struct Caller {
    user_id: Uuid,
    user_kind: UserKind,
    workspace_id: Uuid,
    projects: ProjectScope,
    origin: Origin,
}

impl Caller {
    fn author(&self) -> Author {
        Author {
            workspace_id: self.workspace_id,
            agent_id: self.user_id,
            origin: self.origin,
        }
    }

    fn check(&self, project_id: Option<Uuid>) -> Result<(), ToolError> {
        if self.projects.allows_home(project_id) {
            Ok(())
        } else {
            Err(not_found())
        }
    }

    async fn ensure_manager(&self) -> Result<(), ToolError> {
        let member = WorkspaceMember::first_where(
            WorkspaceMember::workspace_id.eq(self.workspace_id)
                & WorkspaceMember::user_id.eq(self.user_id)
                & WorkspaceMember::removed_at.is_null(),
        )
        .await?
        .ok_or_else(not_found)?;
        let user = User::find(self.user_id).await?.ok_or_else(not_found)?;
        user.authorize(MemberPolicy::manage, &member).await?;

        Ok(())
    }
}

impl<C: AsRequestContext> FromContextPart<C> for Caller {
    fn from_context_part(context: &mut C) -> Result<Self, ErrorData> {
        if let Some(caller) = assistant(context.as_request_context()) {
            return Ok(caller.clone());
        }
        let principal = principal(context.as_request_context())?;
        let is_runner = principal.connection.client_id.as_deref() == Some(RUNNER_CLIENT_ID);

        Ok(Self {
            origin: if is_runner { Origin::Runner } else { Origin::Outside },
            user_id: principal.user.id,
            user_kind: principal.user.kind,
            workspace_id: principal.connection.workspace_id,
            projects: principal.projects,
        })
    }
}

fn parse_id(field: &str, text: &str) -> Result<Uuid, ToolError> {
    text.parse().map_err(|_| invalid(format!("{field} must be an id.")))
}

fn parse_optional_id(field: &str, text: Option<&str>) -> Result<Option<Uuid>, ToolError> {
    text.map(|text| parse_id(field, text)).transpose()
}

fn non_empty(text: Option<String>) -> Option<String> {
    text.map(|text| text.trim().to_owned()).filter(|text| !text.is_empty())
}

fn present<T>(value: Option<T>) -> Sometimes<T> {
    value.map_or(Sometimes::Missing, Sometimes::Present)
}

async fn resolve_titles(caller: &Caller, field: &str, text: Option<String>) -> Result<Option<String>, ToolError> {
    match text {
        Some(text) => Ok(Some(
            resolve_page_titles(caller.workspace_id, text.trim(), field, &caller.projects).await?,
        )),
        None => Ok(None),
    }
}

fn clearable<T>(
    text: Option<&str>,
    parse: impl FnOnce(&str) -> Result<T, ToolError>,
) -> Result<Option<Option<T>>, ToolError> {
    match text {
        None => Ok(None),
        Some(CLEAR) => Ok(Some(None)),
        Some(text) => Ok(Some(Some(parse(text)?))),
    }
}

fn parse_member(caller: &Caller, field: &str, text: Option<&str>) -> Result<Option<Option<Uuid>>, ToolError> {
    clearable(text, |text| match text {
        CALLER => Ok(caller.user_id),
        _ => parse_id(field, text),
    })
}

fn parse_enum<T: DeserializeOwned>(text: &str, message: &str) -> Result<T, ToolError> {
    serde_json::from_value(json!(text)).map_err(|_| invalid(message))
}

fn parse_priority(text: &str) -> Result<i16, ToolError> {
    PRIORITY_NAMES
        .iter()
        .position(|name| name.eq_ignore_ascii_case(text))
        .map(|index| index as i16)
        .ok_or_else(|| invalid("priority must be urgent, high, medium, low or none."))
}

fn parse_type(text: &str) -> Result<IssueType, ToolError> {
    parse_enum(text, "type must be bug or task.")
}

fn pick<'a, T>(items: &'a [T], name: &str, kind: &str, name_of: impl Fn(&T) -> &str) -> Result<&'a T, ToolError> {
    let name = name.trim();

    items
        .iter()
        .find(|item| name_of(item).eq_ignore_ascii_case(name))
        .ok_or_else(|| {
            let valid: Vec<&str> = items.iter().map(&name_of).collect();

            invalid(format!("Unknown {kind} '{name}'. Valid: {}.", valid.join(", ")))
        })
}

async fn project_named(caller: &Caller, key: &str) -> Result<Project, ToolError> {
    find_project_by_key(caller.workspace_id, key)
        .await?
        .filter(|project| caller.projects.allows(project.id))
        .ok_or_else(|| invalid(format!("Unknown project '{key}'.")))
}

async fn issue_keyed(caller: &Caller, key: &str) -> Result<Issue, ToolError> {
    let issue = issue_keyed_or_trashed(caller, key).await?;
    if issue.deleted_at.is_some() {
        return Err(not_found());
    }

    Ok(issue)
}

async fn issue_keyed_or_trashed(caller: &Caller, key: &str) -> Result<Issue, ToolError> {
    let issue = find_issue_by_key(caller.workspace_id, key)
        .await?
        .ok_or_else(not_found)?;
    caller.check(Some(issue.project_id))?;

    Ok(issue)
}

async fn status_id(project_id: Uuid, name: Option<&str>) -> Result<Option<Uuid>, ToolError> {
    let Some(name) = name else {
        return Ok(None);
    };
    let statuses = project_statuses(project_id).await?;

    Ok(Some(
        pick(&statuses, name, "status", |status: &Status| &status.name)?.id,
    ))
}

async fn label_ids(
    caller: &Caller,
    project_id: Uuid,
    names: Option<&[String]>,
) -> Result<Option<Vec<Uuid>>, ToolError> {
    let Some(names) = names else {
        return Ok(None);
    };
    let labels = usable_labels(caller.workspace_id, project_id).await?;
    let mut ids = names
        .iter()
        .map(|name| pick(&labels, name, "label", |label: &Label| &label.name).map(|label| label.id))
        .collect::<Result<Vec<_>, _>>()?;
    ids.sort();
    ids.dedup();
    ensure_label_cap("labels", &ids)?;

    Ok(Some(ids))
}

#[derive(Clone)]
struct Denrei {
    tool_router: ToolRouter<Self>,
    context: Context,
}

impl Denrei {
    fn new() -> std::io::Result<Self> {
        Ok(Self {
            tool_router: Self::issue_router()
                + Self::comment_router()
                + Self::epic_router()
                + Self::app_router()
                + Self::release_router()
                + Self::environment_router()
                + Self::label_router()
                + Self::page_router()
                + Self::relation_router()
                + Self::reference_router()
                + Self::memory_router()
                + Self::overview_router()
                + Self::question_router()
                + Self::criteria_router()
                + Self::plan_router()
                + Self::mockup_router()
                + Self::webhook_router()
                + Self::web_search_router(),
            context: Context::current().ok_or_else(|| std::io::Error::other("outside a request"))?,
        })
    }
}

impl ServerHandler for Denrei {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(
            ServerCapabilities::builder()
                .enable_tools()
                .enable_resources()
                .enable_skills()
                .build(),
        )
        .with_server_info(rmcp::model::Implementation::new("denrei", env!("CARGO_PKG_VERSION")))
        .with_instructions(skill::instructions())
    }

    async fn list_skills(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListSkillsResult, ErrorData> {
        Ok(ListSkillsResult::with_all_items(vec![skill::skill()]))
    }

    async fn get_skill(
        &self,
        request: GetSkillRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<GetSkillResult, ErrorData> {
        if request.uri != skill::skill_uri() {
            return Err(ErrorData::invalid_params(
                format!("unknown skill {}", request.uri),
                None,
            ));
        }

        Ok(GetSkillResult::new(skill::skill()))
    }

    async fn read_resource(
        &self,
        request: ReadResourceRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<ReadResourceResponse, ErrorData> {
        skill::read(&request.uri)
            .map(Into::into)
            .ok_or_else(|| ErrorData::resource_not_found(format!("unknown resource {}", request.uri), None))
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        let principal = principal(&context)?;
        let can_write = principal.can_write();
        let search_provider = default_search_provider(principal.connection.workspace_id);
        let can_search = self.context.clone().scope(search_provider).await.map_err(|error| {
            tracing::error!(%error, "mcp tool list failed");
            ErrorData::internal_error("Something went wrong.", None)
        })?;
        let tools = self
            .tool_router
            .list_all()
            .into_iter()
            .filter(|tool| can_write || is_read_only(tool))
            .filter(|tool| can_search.is_some() || tool.name != web_search::TOOL_NAME)
            .collect();

        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        if let Some(tool) = self.tool_router.get(&request.name) {
            if !is_read_only(tool) && assistant(&context).is_none() && !principal(&context)?.can_write() {
                return Ok(CallToolResult::error(vec![ContentBlock::text(READ_ONLY_MESSAGE)]).into());
            }
            if let Some(message) = unknown_arguments(tool, request.arguments.as_ref()) {
                return ToolError::Message(message).into_call_tool_result();
            }
        }

        // A tool may run on a task of its own, so it takes the writer from here, not from the request.
        let writer_id = match assistant(&context) {
            Some(caller) => caller.user_id,
            None => principal(&context)?.user.id,
        };
        let assistant = assistant(&context);
        let is_write = self
            .tool_router
            .get(&request.name)
            .is_some_and(|tool| !is_read_only(tool));
        let prompt = assistant.and_then(|caller| match caller.origin {
            Origin::Prompt { prompt_entry_id, .. } if is_write => Some((caller.workspace_id, prompt_entry_id)),
            _ => None,
        });
        let is_assistant = assistant.is_some();
        let call = self.tool_router.call(ToolCallContext::new(self, request, context));
        let call = self.context.clone().scope(written_by(writer_id, call));
        if is_assistant {
            let call = ASSISTANT_WRITE.scope(is_write, call);
            match prompt {
                Some(prompt) => ASSISTANT_WRITE_PROMPT.scope(prompt, call).await,
                None => call.await,
            }
        } else {
            call.await
        }
    }
}

fn unknown_arguments(tool: &Tool, arguments: Option<&JsonObject>) -> Option<String> {
    let valid: Vec<&str> = tool
        .input_schema
        .get("properties")
        .and_then(Value::as_object)
        .map(|properties| properties.keys().map(String::as_str).collect())
        .unwrap_or_default();
    let unknown: Vec<String> = arguments?
        .keys()
        .filter(|name| !valid.contains(&name.as_str()))
        .take(ECHOED_ARGUMENTS)
        .map(|name| name.chars().take(ECHOED_ARGUMENT_CHARS).collect())
        .collect();

    (!unknown.is_empty()).then(|| {
        format!(
            "Unknown argument '{}'. Valid: {}.",
            unknown.join("', '"),
            valid.join(", ")
        )
    })
}

fn is_read_only(tool: &Tool) -> bool {
    tool.annotations
        .as_ref()
        .is_some_and(|annotations| annotations.read_only_hint == Some(true))
}
