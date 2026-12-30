use laravel::db;
use laravel::http::middleware::Throttle;
use laravel::http::{Next, NoContent, middleware};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::ValidRequest;
use serde::{Deserialize, Serialize};

use super::workspaces::SlugParam;
use crate::actions::members::manager;
use crate::actions::oauth::RUNNER_CLIENT_ID;
use crate::actions::projects::find_project;
use crate::actions::secrets::{
    self, AccessView, ProviderInput, ProviderView, SecretInput, SecretView, Session, SessionSecret,
};
use crate::http::principal::{Principal, active_member, principal};
use crate::models::{User, UserKind};

const RUNNER_SECRETS_PER_MINUTE: u32 = 1200;

#[derive(Serialize)]
pub struct Saved {
    id: Uuid,
}

#[derive(Serialize)]
pub struct Providers {
    providers: Vec<ProviderView>,
}

#[derive(Serialize)]
pub struct Secrets<T> {
    secrets: Vec<T>,
}

#[derive(Serialize)]
pub struct Access {
    access: Vec<AccessView>,
}

#[derive(Deserialize)]
pub struct ProviderParams {
    slug: SlugParam,
    id: Option<Uuid>,
}

impl ProviderParams {
    async fn workspace(&self, user: &User) -> laravel::Result<Uuid> {
        Ok(manager(user, &self.slug.0).await?.0.id)
    }
}

#[derive(Deserialize)]
pub struct SecretParams {
    slug: SlugParam,
    project_id: Uuid,
    id: Option<Uuid>,
}

impl SecretParams {
    async fn workspace(&self, user: &User) -> laravel::Result<Uuid> {
        let workspace_id = manager(user, &self.slug.0).await?.0.id;
        find_project(workspace_id, self.project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        Ok(workspace_id)
    }
}

pub async fn providers(
    Authenticated(user): Authenticated<User>,
    Params(p): Params<ProviderParams>,
) -> laravel::Result<Json<Providers>> {
    let workspace_id = p.workspace(&user).await?;
    Ok(Json(Providers {
        providers: secrets::providers(workspace_id).await?,
    }))
}

pub async fn save_provider(
    Authenticated(user): Authenticated<User>,
    Params(p): Params<ProviderParams>,
    Valid(input): Valid<ProviderInput>,
) -> laravel::Result<Json<Saved>> {
    let workspace_id = p.workspace(&user).await?;
    let id = secrets::save_provider(workspace_id, p.id, input).await?;
    Ok(Json(Saved { id }))
}

pub async fn check_provider(
    Authenticated(user): Authenticated<User>,
    Params(p): Params<ProviderParams>,
) -> laravel::Result<NoContent> {
    let workspace_id = p.workspace(&user).await?;
    secrets::check_provider(workspace_id, p.id.ok_or_else(|| laravel::abort(404))?).await?;
    Ok(NoContent)
}

pub async fn delete_provider(
    Authenticated(user): Authenticated<User>,
    Params(p): Params<ProviderParams>,
) -> laravel::Result<NoContent> {
    let workspace_id = p.workspace(&user).await?;
    secrets::delete_provider(workspace_id, p.id.ok_or_else(|| laravel::abort(404))?).await?;
    Ok(NoContent)
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(p): Params<SecretParams>,
) -> laravel::Result<Json<Secrets<SecretView>>> {
    let workspace_id = p.workspace(&user).await?;
    Ok(Json(Secrets {
        secrets: secrets::secrets(workspace_id, p.project_id).await?,
    }))
}

pub async fn save(
    Authenticated(user): Authenticated<User>,
    Params(p): Params<SecretParams>,
    Valid(input): Valid<SecretInput>,
) -> laravel::Result<Json<Saved>> {
    let workspace_id = p.workspace(&user).await?;
    let id = secrets::save(workspace_id, p.project_id, p.id, input).await?;
    Ok(Json(Saved { id }))
}

pub async fn check(
    Authenticated(user): Authenticated<User>,
    Params(p): Params<SecretParams>,
) -> laravel::Result<NoContent> {
    let workspace_id = p.workspace(&user).await?;
    secrets::check(workspace_id, p.project_id, p.id.ok_or_else(|| laravel::abort(404))?).await?;
    Ok(NoContent)
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(p): Params<SecretParams>,
) -> laravel::Result<NoContent> {
    let workspace_id = p.workspace(&user).await?;
    secrets::delete(workspace_id, p.project_id, p.id.ok_or_else(|| laravel::abort(404))?).await?;
    Ok(NoContent)
}

pub async fn access(
    Authenticated(user): Authenticated<User>,
    Params(p): Params<SecretParams>,
) -> laravel::Result<Json<Access>> {
    let workspace_id = p.workspace(&user).await?;
    Ok(Json(Access {
        access: secrets::access(workspace_id, p.project_id).await?,
    }))
}

#[middleware]
pub async fn throttle_runner_secrets(mut request: Request, next: Next) -> laravel::Result<Response> {
    let token = request.bearer_token().ok_or_else(|| laravel::abort(401))?;
    let caller = principal(token).await?.ok_or_else(|| laravel::abort(401))?;
    if request.header("origin").is_some()
        || caller.connection.client_id.as_deref() != Some(RUNNER_CLIENT_ID)
        || caller.user.kind != UserKind::Agent
    {
        return Err(laravel::abort(403));
    }
    let throttle = Throttle::per_minute(RUNNER_SECRETS_PER_MINUTE)
        .bucket("runner-secrets")
        .by(format!("connection:{}", caller.connection.id));
    request.extensions_mut().insert(caller);
    throttle.handle(request, next).await
}

async fn session(session_id: Uuid, request: &Request) -> laravel::Result<Session> {
    let caller = request.extension::<Principal>().ok_or_else(|| laravel::abort(401))?;
    let workspace_id = caller.connection.workspace_id;
    let agent_id = caller.user.id;
    let project_id = db::query!(
        "SELECT s.project_id FROM agent_sessions s JOIN projects p ON p.id=s.project_id AND p.workspace_id=s.workspace_id
        WHERE s.id={session_id} AND s.workspace_id={workspace_id} AND s.agent_id={agent_id}
        AND s.closed_at IS NULL AND s.status IN ('running','asking')"
    )
    .scalar::<Uuid>()
    .await?
    .filter(|id| caller.projects.allows(*id))
    .ok_or_else(|| laravel::abort(403))?;
    // A member can connect a runner before its agent gets secrets, and an admin can lose the role.
    let granter_id = caller.connection.granted_by.ok_or_else(|| laravel::abort(403))?;
    active_member(workspace_id, granter_id)
        .await?
        .filter(|granter| matches!(granter.role.as_str(), "owner" | "admin"))
        .ok_or_else(|| laravel::abort(403))?;

    Ok(Session {
        workspace_id,
        agent_id,
        project_id,
        session_id,
    })
}

pub async fn list(Params(id): Params<Uuid>, request: Request) -> laravel::Result<Json<Secrets<SessionSecret>>> {
    Ok(Json(Secrets {
        secrets: session(id, &request).await?.list().await?,
    }))
}

#[laravel::input]
#[validate(anyone)]
#[serde(deny_unknown_fields)]
pub struct Get {
    #[validate(required, max_length(512))]
    name: String,
}

#[laravel::input]
#[validate(anyone)]
#[serde(deny_unknown_fields)]
pub struct Resolve {
    #[validate(required, max_length(512))]
    name: String,
    #[validate(required, max_length(253))]
    host: String,
}

async fn lookup(id: Uuid, request: &Request, name: &str, host: Option<&str>) -> laravel::Result<Response> {
    let result = session(id, request).await?.get(name, host).await?;
    Ok(Json(result).into_response().with_header("cache-control", "no-store"))
}

pub async fn get(Params(id): Params<Uuid>, request: ValidRequest<Get>) -> laravel::Result<Response> {
    lookup(id, request.request(), &request.name, None).await
}

pub async fn resolve(Params(id): Params<Uuid>, request: ValidRequest<Resolve>) -> laravel::Result<Response> {
    lookup(id, request.request(), &request.name, Some(&request.host)).await
}
