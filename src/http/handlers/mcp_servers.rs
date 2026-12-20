use laravel::http::{Created, StatusCode};
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::actions::mcp_oauth::{McpOauthCallback, StartMcpOauth, complete_mcp_oauth, start_mcp_oauth};
use crate::actions::mcp_servers::{
    McpServerChange, McpServerView, NewMcpServer, create_mcp_server, delete_mcp_server, mcp_server_view,
    mcp_server_views, refresh_mcp_server, update_mcp_server,
};
use crate::http::handlers::spa;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{User, UserKind, Workspace};

#[derive(Deserialize)]
pub struct McpServerParams {
    slug: SlugParam,
    mcp_server_id: Uuid,
}

async fn workspace_of_human(user: &User, slug: &str) -> laravel::Result<Workspace> {
    if user.kind != UserKind::Human {
        return Err(laravel::abort(403));
    }

    active_membership(slug, user.id)
        .await?
        .map(|(workspace, _)| workspace)
        .ok_or_else(|| laravel::abort(404))
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<McpServerView>>> {
    let workspace = workspace_of_human(&user, &slug).await?;

    Ok(Json(mcp_server_views(workspace.id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewMcpServer>,
) -> laravel::Result<Created<McpServerView>> {
    let workspace = workspace_of_human(&user, &slug).await?;

    Ok(Created(create_mcp_server(workspace.id, user.id, input).await?))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(McpServerParams {
        slug: SlugParam(slug),
        mcp_server_id,
    }): Params<McpServerParams>,
) -> laravel::Result<Json<McpServerView>> {
    let workspace = workspace_of_human(&user, &slug).await?;
    let view = mcp_server_view(workspace.id, mcp_server_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(view))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(McpServerParams {
        slug: SlugParam(slug),
        mcp_server_id,
    }): Params<McpServerParams>,
    Valid(change): Valid<McpServerChange>,
) -> laravel::Result<Json<McpServerView>> {
    let workspace = workspace_of_human(&user, &slug).await?;

    Ok(Json(update_mcp_server(workspace.id, mcp_server_id, change).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(McpServerParams {
        slug: SlugParam(slug),
        mcp_server_id,
    }): Params<McpServerParams>,
) -> laravel::Result<StatusCode> {
    let workspace = workspace_of_human(&user, &slug).await?;
    delete_mcp_server(workspace.id, mcp_server_id).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn refresh(
    Authenticated(user): Authenticated<User>,
    Params(McpServerParams {
        slug: SlugParam(slug),
        mcp_server_id,
    }): Params<McpServerParams>,
) -> laravel::Result<StatusCode> {
    let workspace = workspace_of_human(&user, &slug).await?;
    refresh_mcp_server(workspace.id, mcp_server_id).await?;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn oauth_start(
    Authenticated(user): Authenticated<User>,
    Params(McpServerParams {
        slug: SlugParam(slug),
        mcp_server_id,
    }): Params<McpServerParams>,
    Valid(input): Valid<StartMcpOauth>,
) -> laravel::Result<Json<Value>> {
    let workspace = workspace_of_human(&user, &slug).await?;
    let authorization_url = start_mcp_oauth(workspace.id, user.id, mcp_server_id, input).await?;

    Ok(Json(json!({ "authorization_url": authorization_url })))
}

pub async fn oauth_callback(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<McpOauthCallback>,
) -> laravel::Result<Json<McpServerView>> {
    let workspace = workspace_of_human(&user, &slug).await?;

    Ok(Json(complete_mcp_oauth(workspace.id, user.id, input).await?))
}

/// The provider's redirect puts the code in the URL, so the page sends no `Referer` and is not cached.
pub async fn oauth_callback_page(request: Request) -> laravel::Result<Response> {
    Ok(spa::show(request)
        .await?
        .with_header("referrer-policy", "no-referrer")
        .with_header("cache-control", "no-store"))
}
