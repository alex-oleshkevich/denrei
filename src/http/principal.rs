use std::convert::Infallible;

use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use laravel::http::middleware::PreventRequestForgery;
use laravel::http::{Method, Next, Request, Response, StatusCode, middleware};
use laravel::prelude::*;
use laravel::str::Uuid;

use crate::actions::connections::{TOKEN_PREFIX, TokenKind, parse_token, secret_matches};
use crate::actions::mockups::mockup_by_ref;
use crate::actions::oauth::{RUNNER_CLIENT_ID, app_url, project_key_of};
use crate::actions::projects::{ProjectScope, find_project_by_key};
use crate::actions::workspaces::in_live_workspace;
use crate::models::{Connection, Plan, User, UserKind, Workspace, WorkspaceMember};
use crate::sync::written_by;

const UNAUTHORIZED_CHALLENGE: &str = r#"Bearer error="invalid_token""#;
const MCP_PATH: &str = "/mcp";
const MCP_PROJECT_PREFIX: &str = "/mcp/";

#[derive(Clone)]
pub struct Principal {
    pub user: User,
    pub connection: Connection,
    pub projects: ProjectScope,
}

impl<S: Send + Sync> FromRequestParts<S> for ProjectScope {
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        Ok(parts
            .extensions
            .get::<Principal>()
            .map_or(ProjectScope::All, |principal| principal.projects.clone()))
    }
}

// A token is never a person, whoever owns it: only a person may open a locked release scope.
pub struct ByPerson(pub bool);

impl<S: Send + Sync> FromRequestParts<S> for ByPerson {
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        Ok(Self(parts.extensions.get::<Principal>().is_none()))
    }
}

impl Principal {
    pub fn can_write(&self) -> bool {
        self.connection.scope == "write"
    }
}

pub(super) fn ensure_human(user: &User) -> laravel::Result<()> {
    if user.kind != UserKind::Human {
        return Err(laravel::abort(403));
    }

    Ok(())
}

pub async fn active_member(workspace_id: Uuid, user_id: Uuid) -> laravel::Result<Option<WorkspaceMember>> {
    WorkspaceMember::first_where(
        WorkspaceMember::workspace_id.eq(workspace_id)
            & WorkspaceMember::user_id.eq(user_id)
            & WorkspaceMember::removed_at.is_null()
            & in_live_workspace("workspace_members.workspace_id"),
    )
    .await
}

pub async fn is_active_member(workspace_id: Uuid, user_id: Uuid) -> laravel::Result<bool> {
    Ok(active_member(workspace_id, user_id).await?.is_some())
}

pub async fn principal(token: &str) -> laravel::Result<Option<Principal>> {
    let Some((kind, connection_id, secret)) = parse_token(token) else {
        return Ok(None);
    };
    let Some(connection) = Connection::first_where(Connection::id.eq(connection_id)).await? else {
        return Ok(None);
    };

    let (stored_hash, expires_at) = match kind {
        TokenKind::Key if connection.client_id.is_none() => (Some(&connection.secret_hash), connection.expires_at),
        TokenKind::Access if connection.client_id.is_some() => {
            (connection.access_token_hash.as_ref(), connection.access_expires_at)
        }
        TokenKind::Key | TokenKind::Access | TokenKind::Refresh => return Ok(None),
    };
    let is_secret_valid = stored_hash.is_some_and(|stored| secret_matches(stored, secret));
    let is_live =
        connection.revoked_at.is_none() && expires_at.is_none_or(|expires_at| expires_at > laravel::now().timestamp());
    if !is_secret_valid || !is_live {
        return Ok(None);
    }

    if !is_active_member(connection.workspace_id, connection.user_id).await? {
        return Ok(None);
    }
    match connection.granted_by {
        Some(granted_by) if !is_active_member(connection.workspace_id, granted_by).await? => return Ok(None),
        None if connection.client_id.as_deref() == Some(RUNNER_CLIENT_ID) => return Ok(None),
        _ => {}
    }

    let Some(user) = User::find(connection.user_id).await? else {
        return Ok(None);
    };

    let projects = ProjectScope::of(connection.project_ids.as_ref());

    Ok(Some(Principal {
        user,
        connection,
        projects,
    }))
}

fn is_in_scope(path: &str, workspace: &Workspace) -> bool {
    let own = format!("/api/workspaces/{}", workspace.slug);

    path == "/api/me" || path == own || path.starts_with(&format!("{own}/"))
}

fn is_open_to_limited(project_ids: &[Uuid], method: &Method, path: &str, workspace: &Workspace) -> bool {
    let is_read = matches!(*method, Method::GET | Method::HEAD);
    if path == "/api/me" {
        return is_read;
    }
    let own = format!("/api/workspaces/{}", workspace.slug);
    let rest = if path == own {
        ""
    } else {
        path.strip_prefix(&format!("{own}/")).unwrap_or("/")
    };
    let segments: Vec<&str> = if rest.is_empty() {
        Vec::new()
    } else {
        rest.split('/').collect()
    };

    match segments.as_slice() {
        []
        | ["members"]
        | ["projects"]
        | ["issues", _]
        | [
            "issues",
            _,
            "pull-requests" | "environments" | "agents" | "mockups" | "spend",
        ]
        | ["mockup-previews"] => is_read,
        ["projects", project_id, _, ..] => project_id.parse::<Uuid>().is_ok_and(|id| project_ids.contains(&id)),
        // The list and the new plan check the project in their handlers.
        ["plans"] => true,
        ["mockups"] => is_read,
        _ => false,
    }
}

// A plan's path does not name its project, and this must answer before validation can.
async fn is_plan_of(project_ids: &[Uuid], path: &str, workspace: &Workspace) -> laravel::Result<bool> {
    let plan_id = path
        .strip_prefix(&format!("/api/workspaces/{}/plans/", workspace.slug))
        .and_then(|rest| rest.split('/').next())
        .and_then(|segment| segment.parse::<Uuid>().ok());
    let Some(plan_id) = plan_id else {
        return Ok(false);
    };

    Plan::query()
        .filter(
            Plan::workspace_id.eq(workspace.id) & Plan::id.eq(plan_id) & Plan::project_id.is_in(project_ids.to_vec()),
        )
        .exists()
        .await
}

// Nor does a mockup's path.
async fn is_mockup_of(project_ids: &[Uuid], path: &str, workspace: &Workspace) -> laravel::Result<bool> {
    let mockup_ref = path
        .strip_prefix(&format!("/api/workspaces/{}/mockups/", workspace.slug))
        .and_then(|rest| rest.split('/').next());
    let Some(mockup_ref) = mockup_ref else {
        return Ok(false);
    };
    let mockup = mockup_by_ref(workspace.id, mockup_ref).await?;

    Ok(mockup
        .and_then(|mockup| mockup.project_id)
        .is_some_and(|id| project_ids.contains(&id)))
}

pub fn unauthorized(is_mcp: bool) -> Response {
    unauthorized_at(is_mcp.then_some(MCP_PATH))
}

fn unauthorized_at(mcp_path: Option<&str>) -> Response {
    let challenge = match mcp_path {
        Some(path) => format!(
            r#"Bearer resource_metadata="{}/.well-known/oauth-protected-resource{path}""#,
            app_url()
        ),
        None => UNAUTHORIZED_CHALLENGE.to_owned(),
    };

    StatusCode::UNAUTHORIZED
        .into_response()
        .with_header("www-authenticate", challenge)
}

#[middleware]
pub async fn authenticate_token(mut request: Request, next: Next) -> laravel::Result<Response> {
    let is_mcp = request.path() == MCP_PATH || request.path().starts_with(MCP_PROJECT_PREFIX);
    let challenge_path = if project_key_of(request.path()).is_some() {
        request.path().to_owned()
    } else {
        MCP_PATH.to_owned()
    };
    let token = request
        .bearer_token()
        .filter(|token| token.starts_with(TOKEN_PREFIX))
        .map(str::to_owned);
    let Some(token) = token else {
        if is_mcp {
            return Ok(unauthorized_at(Some(&challenge_path)));
        }

        return PreventRequestForgery::new().handle(request, next).await;
    };

    let Some(mut principal) = principal(&token).await? else {
        if !is_mcp {
            return Ok(unauthorized(false));
        }
        tracing::warn!(mcp_path = %challenge_path, "mcp token rejected");

        return Ok(unauthorized_at(Some(&challenge_path)));
    };
    let workspace = Workspace::find(principal.connection.workspace_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if is_mcp && request.path() != MCP_PATH {
        let key = project_key_of(request.path()).ok_or_else(|| laravel::abort(404))?;
        let project = find_project_by_key(workspace.id, key)
            .await?
            .filter(|project| principal.projects.allows(project.id));
        let Some(project) = project else {
            tracing::warn!(
                connection_id = %principal.connection.id,
                workspace_id = %workspace.id,
                mcp_path = %challenge_path,
                "mcp project outside connection"
            );

            return Ok(unauthorized_at(Some(&challenge_path)));
        };
        principal.projects = ProjectScope::Only(vec![project.id]);
    }
    if !is_mcp && !is_in_scope(request.path(), &workspace) {
        return Err(laravel::abort(404));
    }
    if let ProjectScope::Only(project_ids) = &principal.projects
        && !is_mcp
        && !is_open_to_limited(project_ids, request.method(), request.path(), &workspace)
        && !is_plan_of(project_ids, request.path(), &workspace).await?
        && !is_mockup_of(project_ids, request.path(), &workspace).await?
    {
        return Err(laravel::abort(404));
    }
    let is_read = matches!(*request.method(), Method::GET | Method::HEAD);
    if !is_mcp && !is_read && !principal.can_write() {
        return Err(laravel::abort(403));
    }

    let has_session = request.cookie(&laravel::config().session.cookie).is_some();
    let user_id = principal.user.id;
    request.extensions_mut().insert(principal);
    if has_session && !is_mcp {
        return written_by(user_id, PreventRequestForgery::new().handle(request, next)).await;
    }

    Ok(written_by(user_id, next.run(request)).await)
}
