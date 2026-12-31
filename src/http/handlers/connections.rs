use laravel::http::Created;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::ToSpan;
use laravel::validation::{InvalidInput, Sometimes};
use serde::{Deserialize, Serialize};

use crate::actions::connections::{
    ConnectionView, create_api_key, revoke_visible, rotate_api_key, set_connection_projects, visible_connections,
};
use crate::actions::projects::checked_project_ids;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct NewApiKey {
    #[validate(required, max_length(100))]
    name: String,
    #[validate(required, one_of("read", "write"))]
    scope: String,
    #[validate(min_value(1), max_value(365))]
    expires_in_days: Option<i64>,
    project_ids: Option<Vec<Uuid>>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ConnectionChange {
    project_ids: Sometimes<Option<Vec<Uuid>>>,
}

#[derive(Serialize)]
pub struct ApiKeyCreated {
    connection: ConnectionView,
    token: String,
}

#[derive(Deserialize)]
pub struct ConnectionParams {
    slug: SlugParam,
    connection_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<ConnectionView>>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(visible_connections(workspace.id, &user).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewApiKey>,
) -> laravel::Result<Created<ApiKeyCreated>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let expires_at = input
        .expires_in_days
        .map(|days| laravel::now().plus(days.days()).timestamp());

    let project_ids = checked_project_ids(workspace.id, input.project_ids).await?;

    let (connection, token) = create_api_key(
        workspace.id,
        user.id,
        &input.name,
        &input.scope,
        expires_at,
        project_ids,
    )
    .await?;

    Ok(Created(ApiKeyCreated {
        connection: ConnectionView::from(&connection),
        token,
    }))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(ConnectionParams {
        slug: SlugParam(slug),
        connection_id,
    }): Params<ConnectionParams>,
    Valid(input): Valid<ConnectionChange>,
) -> laravel::Result<Json<ConnectionView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let project_ids = input
        .project_ids
        .present()
        .ok_or_else(|| InvalidInput::new().with("project_ids", "Send null for all projects, or a list."))?
        .clone();

    Ok(Json(
        set_connection_projects(workspace.id, &user, connection_id, project_ids).await?,
    ))
}

pub async fn rotate(
    Authenticated(user): Authenticated<User>,
    Params(ConnectionParams {
        slug: SlugParam(slug),
        connection_id,
    }): Params<ConnectionParams>,
) -> laravel::Result<Json<ApiKeyCreated>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let (connection, token) = rotate_api_key(workspace.id, &user, connection_id).await?;

    Ok(Json(ApiKeyCreated {
        connection: ConnectionView::from(&connection),
        token,
    }))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(ConnectionParams {
        slug: SlugParam(slug),
        connection_id,
    }): Params<ConnectionParams>,
) -> laravel::Result<StatusCode> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    revoke_visible(workspace.id, &user, connection_id).await?;

    Ok(StatusCode::NO_CONTENT)
}
