use std::sync::{Arc, OnceLock};

use axum::body::Body;
use axum::http::request::Parts;
use laravel::context::Context;
use laravel::http::{Request, Response, StatusCode};
use laravel::str::Uuid;
use laravel::validation::{InvalidInput, Sometimes, Validate};
use rmcp::handler::server::common::{AsRequestContext, FromContextPart};
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::tool::{IntoCallToolResult, ToolCallContext};
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, ListToolsResult, PaginatedRequestParams,
    ServerCapabilities, ServerConfig,
};
use rmcp::service::RequestContext;
use rmcp::transport::streamable_http_server::session::never::NeverSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, RoleServer, ServerHandler, schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::actions::comments::{NewComment, create_comment, issue_comments};
use crate::actions::issues::{
    IssueChange, NewIssue, create_issue, find_issue, find_issue_by_key, issue_summaries, issue_summary,
    project_statuses, update_issue,
};
use crate::actions::labels::{ensure_label_cap, set_issue_labels, usable_labels};
use crate::actions::members::member_views;
use crate::actions::oauth::app_url;
use crate::actions::projects::{ProjectView, find_project_by_key, list_projects};
use crate::actions::relations::relations_view;
use crate::http::middleware::authority;
use crate::http::principal::Principal;
use crate::models::{Issue, IssueType, Label, Project, Status};

const DEFAULT_ISSUE_LIMIT: u64 = 50;
const MAX_ISSUE_LIMIT: u64 = 100;
const READ_ONLY_MESSAGE: &str = "This key is read-only.";

static SERVICE: OnceLock<StreamableHttpService<Denrei, NeverSessionManager>> = OnceLock::new();

pub async fn serve(request: Request) -> Response {
    let service = SERVICE.get_or_init(|| {
        let app_url = app_url();
        let config = StreamableHttpServerConfig::default()
            .with_legacy_session_mode(false)
            .with_json_response(true)
            .with_allowed_hosts([authority(&app_url)])
            .with_allowed_origins([app_url.as_str()]);

        StreamableHttpService::new(Denrei::new, Arc::new(NeverSessionManager::default()), config)
    });

    Response::from_http(service.handle(request.into_http()).await.map(Body::new))
}

struct ToolError(String);

impl From<laravel::Error> for ToolError {
    fn from(error: laravel::Error) -> Self {
        if let Some(invalid) = error.downcast_ref::<InvalidInput>() {
            let messages: Vec<String> = invalid
                .errors()
                .iter()
                .map(|(field, messages)| format!("{field}: {}", messages.join(" ")))
                .collect();

            return Self(messages.join("; "));
        }

        match error.status() {
            StatusCode::NOT_FOUND => Self("Not found.".to_owned()),
            StatusCode::FORBIDDEN => Self("Forbidden.".to_owned()),
            _ => {
                tracing::error!(%error, "mcp tool failed");

                Self("Something went wrong.".to_owned())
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
        Ok(CallToolResult::error(vec![ContentBlock::text(self.0)]).into())
    }
}

type ToolResult = Result<CallToolResult, ToolError>;

fn reply(value: Value) -> ToolResult {
    Ok(CallToolResult::structured(value))
}

fn invalid(message: impl Into<String>) -> ToolError {
    ToolError(message.into())
}

fn not_found() -> ToolError {
    invalid("Not found.")
}

fn principal(context: &RequestContext<RoleServer>) -> Result<Principal, ErrorData> {
    context
        .extensions
        .get::<Parts>()
        .and_then(|parts| parts.extensions.get::<Principal>())
        .cloned()
        .ok_or_else(|| ErrorData::internal_error("missing principal", None))
}

struct Caller {
    user_id: Uuid,
    workspace_id: Uuid,
}

impl<C: AsRequestContext> FromContextPart<C> for Caller {
    fn from_context_part(context: &mut C) -> Result<Self, ErrorData> {
        let principal = principal(context.as_request_context())?;

        Ok(Self {
            user_id: principal.user.id,
            workspace_id: principal.connection.workspace_id,
        })
    }
}

fn parse_id(field: &str, text: &str) -> Result<Uuid, ToolError> {
    text.parse().map_err(|_| invalid(format!("{field} must be an id.")))
}

fn parse_optional_id(field: &str, text: Option<&str>) -> Result<Option<Uuid>, ToolError> {
    text.map(|text| parse_id(field, text)).transpose()
}

fn parse_type(text: &str) -> Result<IssueType, ToolError> {
    serde_json::from_value(json!(text)).map_err(|_| invalid("type must be bug or task."))
}

fn pick<'a, T>(items: &'a [T], name: &str, kind: &str, name_of: impl Fn(&T) -> &str) -> Result<&'a T, ToolError> {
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
        .ok_or_else(|| invalid(format!("Unknown project '{key}'.")))
}

async fn issue_keyed(caller: &Caller, key: &str) -> Result<Issue, ToolError> {
    find_issue_by_key(caller.workspace_id, key)
        .await?
        .filter(|issue| issue.deleted_at.is_none())
        .ok_or_else(not_found)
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
    let ids = names
        .iter()
        .map(|name| pick(&labels, name, "label", |label: &Label| &label.name).map(|label| label.id))
        .collect::<Result<Vec<_>, _>>()?;
    ensure_label_cap(&ids)?;

    Ok(Some(ids))
}

async fn issue_reply(issue_id: Uuid, caller: &Caller) -> ToolResult {
    let issue = find_issue(caller.workspace_id, issue_id).await?.ok_or_else(not_found)?;
    let summary = issue_summary(&issue).await?;

    reply(json!({ "issue": summary, "description": issue.description }))
}

#[derive(Deserialize, schemars::JsonSchema)]
struct ProjectParams {
    /// The project key, such as ENG.
    project: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct IssueListParams {
    /// A project key.
    project: Option<String>,
    /// A status name.
    status: Option<String>,
    /// A member id, or `me`.
    assignee: Option<String>,
    /// An agent id.
    delegate: Option<String>,
    /// At most 100; default 50.
    limit: Option<u64>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct IssueKeyParams {
    /// The issue key, such as ENG-12.
    key: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct IssueCreateParams {
    /// A project key.
    project: String,
    title: String,
    /// `bug` or `task`.
    r#type: String,
    /// Markdown.
    description: Option<String>,
    /// A status name of the project.
    status: Option<String>,
    /// A member id.
    assignee: Option<String>,
    /// An agent id.
    delegate: Option<String>,
    /// Label names.
    labels: Option<Vec<String>>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct IssueUpdateParams {
    /// The issue key, such as ENG-12.
    key: String,
    title: Option<String>,
    /// Markdown.
    description: Option<String>,
    /// A status name of the project.
    status: Option<String>,
    /// A member id.
    assignee: Option<String>,
    /// An agent id.
    delegate: Option<String>,
    /// Label names; replaces the issue's labels.
    labels: Option<Vec<String>>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct CommentCreateParams {
    /// The issue key, such as ENG-12.
    key: String,
    /// Markdown.
    body: String,
    /// The id of the top-level comment to reply to.
    parent_comment_id: Option<String>,
}

#[derive(Clone)]
struct Denrei {
    tool_router: ToolRouter<Self>,
    context: Context,
}

fn present<T>(value: Option<T>) -> Sometimes<T> {
    value.map_or(Sometimes::Missing, Sometimes::Present)
}

#[tool_router]
impl Denrei {
    fn new() -> std::io::Result<Self> {
        Ok(Self {
            tool_router: Self::tool_router(),
            context: Context::current().ok_or_else(|| std::io::Error::other("outside a request"))?,
        })
    }

    #[tool(description = "List the projects.", annotations(read_only_hint = true))]
    async fn project_list(&self, caller: Caller) -> ToolResult {
        let projects = list_projects(caller.workspace_id).await?;

        reply(json!({ "projects": projects.iter().map(ProjectView::from).collect::<Vec<_>>() }))
    }

    #[tool(
        description = "A project's statuses, labels and members.",
        annotations(read_only_hint = true)
    )]
    async fn project_get(&self, Parameters(params): Parameters<ProjectParams>, caller: Caller) -> ToolResult {
        let project = project_named(&caller, &params.project).await?;
        let statuses = project_statuses(project.id).await?;
        let labels = usable_labels(caller.workspace_id, project.id).await?;

        reply(json!({
            "statuses": statuses.iter().map(|status| json!({ "name": status.name, "category": status.category })).collect::<Vec<_>>(),
            "labels": labels.iter().map(|label| &label.name).collect::<Vec<_>>(),
            "members": member_views(caller.workspace_id).await?,
        }))
    }

    #[tool(
        description = "List issues, most recently updated first.",
        annotations(read_only_hint = true)
    )]
    async fn issue_list(&self, Parameters(params): Parameters<IssueListParams>, caller: Caller) -> ToolResult {
        let workspace_id = caller.workspace_id;
        let projects = match &params.project {
            Some(key) => vec![project_named(&caller, key).await?],
            None => list_projects(workspace_id).await?,
        };
        let status_ids = match &params.status {
            Some(name) => {
                let project_ids: Vec<Uuid> = projects.iter().map(|project| project.id).collect();
                let statuses = Status::query()
                    .filter(Status::project_id.is_in(project_ids))
                    .get()
                    .await
                    .map_err(ToolError::from)?;
                let matching: Vec<Uuid> = statuses
                    .iter()
                    .filter(|status| status.name.eq_ignore_ascii_case(name))
                    .map(|status| status.id)
                    .collect();
                if matching.is_empty() {
                    pick(&statuses, name, "status", |status: &Status| &status.name)?;
                }
                Some(matching)
            }
            None => None,
        };
        let assignee_id = match params.assignee.as_deref() {
            Some("me") => Some(caller.user_id),
            other => parse_optional_id("assignee", other)?,
        };
        let delegate_id = parse_optional_id("delegate", params.delegate.as_deref())?;
        let project_ids = params
            .project
            .is_some()
            .then(|| projects.iter().map(|project| project.id).collect::<Vec<_>>());
        let limit = params.limit.unwrap_or(DEFAULT_ISSUE_LIMIT).clamp(1, MAX_ISSUE_LIMIT);

        let issues = Issue::query()
            .filter(Issue::workspace_id.eq(workspace_id) & Issue::deleted_at.is_null())
            .filter(project_ids.map(|ids| Issue::project_id.is_in(ids)))
            .filter(status_ids.map(|ids| Issue::status_id.is_in(ids)))
            .filter(assignee_id.map(|id| Issue::assignee_id.eq(id)))
            .filter(delegate_id.map(|id| Issue::delegate_id.eq(id)))
            .order_by(Issue::updated_at.desc())
            .order_by(Issue::id.desc())
            .limit(limit)
            .get()
            .await?;

        reply(json!({ "issues": issue_summaries(&issues).await? }))
    }

    #[tool(
        description = "One issue with its description, comments and relations.",
        annotations(read_only_hint = true)
    )]
    async fn issue_get(&self, Parameters(params): Parameters<IssueKeyParams>, caller: Caller) -> ToolResult {
        let issue = issue_keyed(&caller, &params.key).await?;
        let summary = issue_summary(&issue).await?;

        reply(json!({
            "issue": summary,
            "description": issue.description,
            "comments": issue_comments(caller.workspace_id, issue.id).await?,
            "relations": relations_view(caller.workspace_id, issue.id).await?,
        }))
    }

    #[tool(description = "Create an issue.")]
    async fn issue_create(&self, Parameters(params): Parameters<IssueCreateParams>, caller: Caller) -> ToolResult {
        let project = project_named(&caller, &params.project).await?;
        let status_id = status_id(project.id, params.status.as_deref()).await?;
        let labels = label_ids(&caller, project.id, params.labels.as_deref()).await?;
        let input = NewIssue {
            title: params.title,
            description: params.description,
            r#type: parse_type(&params.r#type)?,
            status_id,
            priority: None,
            assignee_id: parse_optional_id("assignee", params.assignee.as_deref())?,
            delegate_id: parse_optional_id("delegate", params.delegate.as_deref())?,
            reporter_id: None,
            parent_id: None,
            epic_id: None,
        };
        input.validate().await?;

        let created = create_issue(caller.workspace_id, caller.user_id, project.id, input).await?;
        if let Some(labels) = labels {
            set_issue_labels(
                caller.workspace_id,
                caller.user_id,
                project.id,
                created.issue_id,
                labels,
            )
            .await?;
        }

        issue_reply(created.issue_id, &caller).await
    }

    #[tool(description = "Update an issue; omitted fields stay as they are.")]
    async fn issue_update(&self, Parameters(params): Parameters<IssueUpdateParams>, caller: Caller) -> ToolResult {
        let issue = issue_keyed(&caller, &params.key).await?;
        let status_id = status_id(issue.project_id, params.status.as_deref()).await?;
        let labels = label_ids(&caller, issue.project_id, params.labels.as_deref()).await?;
        let change = IssueChange {
            title: present(params.title),
            description: present(params.description.map(Some)),
            r#type: Sometimes::Missing,
            status_id: present(status_id),
            priority: Sometimes::Missing,
            assignee_id: present(parse_optional_id("assignee", params.assignee.as_deref())?.map(Some)),
            delegate_id: present(parse_optional_id("delegate", params.delegate.as_deref())?.map(Some)),
            reporter_id: Sometimes::Missing,
            parent_id: Sometimes::Missing,
            epic_id: Sometimes::Missing,
        };
        change.validate().await?;

        update_issue(caller.workspace_id, caller.user_id, issue.project_id, issue.id, change).await?;
        if let Some(labels) = labels {
            set_issue_labels(caller.workspace_id, caller.user_id, issue.project_id, issue.id, labels).await?;
        }

        issue_reply(issue.id, &caller).await
    }

    #[tool(description = "Comment on an issue.")]
    async fn comment_create(&self, Parameters(params): Parameters<CommentCreateParams>, caller: Caller) -> ToolResult {
        let issue = issue_keyed(&caller, &params.key).await?;
        let input = NewComment {
            body: params.body,
            parent_id: parse_optional_id("parent_comment_id", params.parent_comment_id.as_deref())?,
            file_ids: None,
        };
        input.validate().await?;

        let comment = create_comment(caller.workspace_id, caller.user_id, issue.project_id, issue.id, input).await?;

        reply(json!({ "comment": comment }))
    }
}

impl ServerHandler for Denrei {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(rmcp::model::Implementation::new("denrei", env!("CARGO_PKG_VERSION")))
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        let can_write = principal(&context)?.can_write();
        let tools = self
            .tool_router
            .list_all()
            .into_iter()
            .filter(|tool| can_write || is_read_only(tool))
            .collect();

        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let is_write = self
            .tool_router
            .get(&request.name)
            .is_some_and(|tool| !is_read_only(tool));
        if is_write && !principal(&context)?.can_write() {
            return Ok(CallToolResult::error(vec![ContentBlock::text(READ_ONLY_MESSAGE)]).into());
        }

        let call = self.tool_router.call(ToolCallContext::new(self, request, context));

        self.context.clone().scope(call).await
    }
}

fn is_read_only(tool: &rmcp::model::Tool) -> bool {
    tool.annotations
        .as_ref()
        .is_some_and(|annotations| annotations.read_only_hint == Some(true))
}
