use std::net::IpAddr;

use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::agents::{agent_setting, find_active_agent};
use crate::actions::oauth::{
    AuthorizeParams, CLI_CLIENT_ID, DEVICE_GRANT_TYPE, INVALID_TARGET, RUNNER_CLIENT_ID, app_url, decide_device,
    exchange_code, exchange_device, find_pending_device, is_registration_valid, is_valid_resource, live_runner,
    normalize_user_code, project_key_of, refresh, register_client, registered_client, revoke_token, runner_refusal,
    start_device,
};
use crate::actions::projects::checked_project_ids;
use crate::actions::secrets::may_connect_runner;
use crate::http::handlers::spa;
use crate::http::handlers::workspaces::active_membership;
use crate::http::principal::ensure_human;
use crate::models::{OauthClient, OauthCode, User};

const REGISTERED_GRANT_TYPES: [&str; 2] = ["authorization_code", "refresh_token"];
const DEFAULT_CLIENT_NAME: &str = "MCP client";
const SUPPORTED_GRANT_TYPES: [&str; 3] = ["authorization_code", "refresh_token", DEVICE_GRANT_TYPE];
const SCOPES: [&str; 2] = ["read", "write"];
const TRIES_PER_PERSON: u32 = 5;
const TRIES_PER_IP: u32 = 20;
const TRY_WINDOW_MINUTES: i64 = 10;

#[laravel::input]
pub struct Registration {
    client_name: Option<String>,
    #[serde(default)]
    redirect_uris: Vec<String>,
    token_endpoint_auth_method: Option<String>,
    grant_types: Option<Vec<String>>,
}

#[laravel::input]
pub struct TokenRequest {
    grant_type: String,
    client_id: String,
    code: Option<String>,
    code_verifier: Option<String>,
    redirect_uri: Option<String>,
    refresh_token: Option<String>,
    resource: Option<String>,
    device_code: Option<String>,
}

#[laravel::input]
pub struct DeviceAuthorizationRequest {
    client_id: String,
    resource: Option<String>,
}

#[laravel::input]
pub struct DeviceCode {
    user_code: String,
}

#[laravel::input]
pub struct DeviceDecision {
    user_code: String,
    workspace: String,
    scope: String,
    project_ids: Option<Vec<Uuid>>,
    agent_id: Option<Uuid>,
    allow: bool,
}

#[laravel::input]
pub struct RevokeRequest {
    token: String,
    client_id: String,
}

#[laravel::input]
pub struct Consent {
    request: AuthorizeParams,
    workspace: String,
    scope: String,
    project_ids: Option<Vec<Uuid>>,
    agent_id: Option<Uuid>,
    allow: bool,
}

#[derive(Serialize)]
pub struct ClientView {
    name: String,
    runner: bool,
}

#[derive(Serialize)]
pub struct DeviceView {
    name: String,
    first_party: bool,
    runner: bool,
    created_at: Timestamp,
}

#[derive(Serialize)]
pub struct ConsentRedirect {
    redirect_url: String,
}

#[derive(Deserialize)]
pub struct ClientParams {
    client_id: String,
}

fn oauth_error(error: &str) -> Response {
    (StatusCode::BAD_REQUEST, Json(json!({ "error": error }))).into_response()
}

fn no_frames(response: Response) -> Response {
    response
        .with_header("content-security-policy", "frame-ancestors 'none'")
        .with_header("x-frame-options", "DENY")
        .with_header("referrer-policy", "no-referrer")
        .with_header("cache-control", "no-store")
}

fn check_scope(scope: &str, asked: Option<&str>) -> laravel::Result<()> {
    let is_allowed = SCOPES.contains(&scope) && (scope == "read" || asked.is_none_or(|asked| asked.contains("write")));

    if is_allowed {
        return Ok(());
    }

    Err(InvalidInput::new()
        .with("scope", "Choose a scope the app asked for.")
        .into())
}

async fn runner_agent(workspace_id: Uuid, person_id: Uuid, agent_id: Option<Uuid>) -> laravel::Result<User> {
    let agent = match agent_id {
        Some(agent_id) => find_active_agent(workspace_id, agent_id).await?,
        None => None,
    }
    .ok_or_else(|| InvalidInput::new().with("agent_id", "Choose an agent."))?;
    if agent_setting(workspace_id, agent.id)
        .await?
        .is_some_and(|s| s.provider_id.is_some())
    {
        return Err(InvalidInput::new().with("agent_id", "Choose a Builder.").into());
    }
    if let Some(live) = live_runner(workspace_id, agent.id).await? {
        return Err(InvalidInput::new()
            .with("agent_id", runner_refusal(&agent.name, &live))
            .into());
    }
    if !may_connect_runner(workspace_id, agent.id, person_id).await? {
        return Err(InvalidInput::new()
            .with(
                "agent_id",
                "This agent uses project secrets. Ask an owner or admin to connect its runner.",
            )
            .into());
    }

    Ok(agent)
}

fn no_store(response: Response) -> Response {
    response
        .with_header("cache-control", "no-store")
        .with_header("pragma", "no-cache")
}

pub async fn authorization_server() -> Json<Value> {
    let app_url = app_url();

    Json(json!({
        "issuer": app_url,
        "authorization_endpoint": format!("{app_url}/oauth/authorize"),
        "token_endpoint": format!("{app_url}/oauth/token"),
        "registration_endpoint": format!("{app_url}/oauth/register"),
        "revocation_endpoint": format!("{app_url}/oauth/revoke"),
        "device_authorization_endpoint": format!("{app_url}/oauth/device_authorization"),
        "revocation_endpoint_auth_methods_supported": ["none"],
        "response_types_supported": ["code"],
        "grant_types_supported": SUPPORTED_GRANT_TYPES,
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "scopes_supported": SCOPES,
        "authorization_response_iss_parameter_supported": true,
    }))
}

pub async fn protected_resource() -> Json<Value> {
    resource_metadata("/mcp")
}

pub async fn project_protected_resource(request: Request) -> laravel::Result<Json<Value>> {
    let mcp_path = request
        .path()
        .strip_prefix("/.well-known/oauth-protected-resource")
        .filter(|path| project_key_of(path).is_some())
        .ok_or_else(|| laravel::abort(404))?;

    Ok(resource_metadata(mcp_path))
}

fn resource_metadata(mcp_path: &str) -> Json<Value> {
    let app_url = app_url();

    Json(json!({
        "resource": format!("{app_url}{mcp_path}"),
        "authorization_servers": [app_url],
        "scopes_supported": SCOPES,
        "bearer_methods_supported": ["header"],
    }))
}

pub async fn register(request: Request) -> laravel::Result<Response> {
    let registration: Registration = request.parse()?;
    let name = registration.client_name.as_deref().unwrap_or(DEFAULT_CLIENT_NAME);
    if !is_registration_valid(name, &registration.redirect_uris) {
        return Ok(oauth_error("invalid_redirect_uri"));
    }
    let is_public = registration
        .token_endpoint_auth_method
        .is_none_or(|method| method == "none");
    let are_grants_known = registration.grant_types.as_ref().is_none_or(|grants| {
        grants
            .iter()
            .all(|grant| REGISTERED_GRANT_TYPES.contains(&grant.as_str()))
    });
    if !is_public || !are_grants_known {
        return Ok(oauth_error("invalid_client_metadata"));
    }

    let client = register_client(name, registration.redirect_uris).await?;

    Ok((
        StatusCode::CREATED,
        Json(json!({
            "client_id": client.id,
            "client_name": client.name,
            "redirect_uris": client.redirect_uris.0,
            "token_endpoint_auth_method": "none",
            "grant_types": REGISTERED_GRANT_TYPES,
            "response_types": ["code"],
        })),
    )
        .into_response())
}

pub async fn authorize(Query(params): Query<AuthorizeParams>, request: Request) -> laravel::Result<Response> {
    registered_client(&params.client_id, Some(&params.redirect_uri))
        .await?
        .ok_or_else(|| laravel::abort(400))?;

    let response = match params.error() {
        Some(error) => Redirect::to(params.redirect(&[("error", error)])).into_response(),
        None => spa::show(request).await?,
    };

    Ok(no_frames(response))
}

pub async fn device_page(request: Request) -> laravel::Result<Response> {
    Ok(no_frames(spa::show(request).await?))
}

pub async fn device_authorization(request: Request) -> laravel::Result<Response> {
    let Ok(body) = request.parse::<DeviceAuthorizationRequest>() else {
        return Ok(no_store(oauth_error("invalid_request")));
    };
    if !is_valid_resource(body.resource.as_deref()) {
        return Ok(no_store(oauth_error(INVALID_TARGET)));
    }

    Ok(no_store(match start_device(&body.client_id).await? {
        Some(started) => Json(started).into_response(),
        None => oauth_error("invalid_client"),
    }))
}

async fn pending_device_for(
    user: &User,
    ip: IpAddr,
    step: &str,
    user_code: &str,
) -> laravel::Result<(OauthCode, OauthClient)> {
    let window = TRY_WINDOW_MINUTES.minutes();

    // Every try counts, before the lookup, so parallel guesses can't all pass; a right code uses an attempt too.
    rate_limit::attempt(
        &format!("device-{step}:{}", user.id),
        Limit::per(TRIES_PER_PERSON, window),
    )
    .await??;
    rate_limit::attempt(&format!("device-{step}-ip:{ip}"), Limit::per(TRIES_PER_IP, window)).await??;

    find_pending_device(&normalize_user_code(user_code))
        .await?
        .ok_or_else(|| {
            InvalidInput::new()
                .with("user_code", "That code is not valid. Check it and try again.")
                .into()
        })
}

pub async fn device_lookup(Authenticated(user): Authenticated<User>, request: Request) -> laravel::Result<Response> {
    ensure_human(&user)?;
    let body: DeviceCode = request.parse()?;
    let (code, client) = pending_device_for(&user, request.ip(), "lookup", &body.user_code).await?;

    Ok(no_store(
        Json(DeviceView {
            first_party: [CLI_CLIENT_ID, RUNNER_CLIENT_ID].contains(&client.id.as_str()),
            runner: client.id == RUNNER_CLIENT_ID,
            name: client.name,
            created_at: code.created_at,
        })
        .into_response(),
    ))
}

pub async fn device_decision(
    Authenticated(user): Authenticated<User>,
    request: Request,
) -> laravel::Result<StatusCode> {
    ensure_human(&user)?;
    let body: DeviceDecision = request.parse()?;
    let (_, client) = pending_device_for(&user, request.ip(), "decision", &body.user_code).await?;
    let (workspace, _) = active_membership(&body.workspace, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let (user_id, granted_by, scope, project_ids) = if client.id == RUNNER_CLIENT_ID {
        let agent_id = if body.allow {
            runner_agent(workspace.id, user.id, body.agent_id).await?.id
        } else {
            user.id
        };

        (agent_id, body.allow.then_some(user.id), "write", None)
    } else {
        check_scope(&body.scope, None)?;
        let project_ids = if body.allow {
            checked_project_ids(workspace.id, body.project_ids).await?
        } else {
            None
        };

        (user.id, None, body.scope.as_str(), project_ids)
    };

    if !decide_device(
        &normalize_user_code(&body.user_code),
        workspace.id,
        user_id,
        granted_by,
        scope,
        project_ids,
        body.allow,
    )
    .await?
    {
        return Err(laravel::abort(409));
    }

    Ok(StatusCode::NO_CONTENT)
}

pub async fn client(
    Authenticated(_): Authenticated<User>,
    Params(ClientParams { client_id }): Params<ClientParams>,
) -> laravel::Result<Json<ClientView>> {
    let client = registered_client(&client_id, None)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(ClientView {
        runner: client.id == RUNNER_CLIENT_ID,
        name: client.name,
    }))
}

pub async fn consent(
    Authenticated(user): Authenticated<User>,
    request: Request,
) -> laravel::Result<Json<ConsentRedirect>> {
    ensure_human(&user)?;
    let consent: Consent = request.parse()?;
    let params = consent.request;
    registered_client(&params.client_id, Some(&params.redirect_uri))
        .await?
        .ok_or_else(|| laravel::abort(400))?;
    let (workspace, _) = active_membership(&consent.workspace, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let is_runner = params.client_id == RUNNER_CLIENT_ID;
    if !is_runner {
        check_scope(&consent.scope, params.scope.as_deref())?;
    }

    let redirect_url = if let Some(error) = params.error() {
        params.redirect(&[("error", error)])
    } else if consent.allow && is_runner {
        let agent = runner_agent(workspace.id, user.id, consent.agent_id).await?;
        let code = params
            .issue_code(workspace.id, agent.id, Some(user.id), "write", None)
            .await?;
        params.redirect(&[("code", &code)])
    } else if consent.allow {
        let project_ids = checked_project_ids(workspace.id, consent.project_ids).await?;
        let code = params
            .issue_code(workspace.id, user.id, None, &consent.scope, project_ids)
            .await?;
        params.redirect(&[("code", &code)])
    } else {
        params.redirect(&[("error", "access_denied")])
    };

    Ok(Json(ConsentRedirect { redirect_url }))
}

pub async fn token(request: Request) -> laravel::Result<Response> {
    let Ok(body) = request.parse::<TokenRequest>() else {
        return Ok(no_store(oauth_error("invalid_request")));
    };
    let grant = if !is_valid_resource(body.resource.as_deref()) {
        Err(INVALID_TARGET)
    } else {
        match body.grant_type.as_str() {
            "authorization_code" => {
                exchange_code(
                    &body.client_id,
                    body.code.as_deref().unwrap_or_default(),
                    body.code_verifier.as_deref().unwrap_or_default(),
                    body.redirect_uri.as_deref().unwrap_or_default(),
                )
                .await?
            }
            "refresh_token" => refresh(&body.client_id, body.refresh_token.as_deref().unwrap_or_default()).await?,
            DEVICE_GRANT_TYPE => {
                exchange_device(&body.client_id, body.device_code.as_deref().unwrap_or_default()).await?
            }
            _ => Err("unsupported_grant_type"),
        }
    };

    Ok(no_store(match grant {
        Ok(tokens) => Json(tokens).into_response(),
        Err(error) => oauth_error(error),
    }))
}

pub async fn revoke(request: Request) -> laravel::Result<Response> {
    if let Ok(body) = request.parse::<RevokeRequest>() {
        revoke_token(&body.client_id, &body.token).await?;
    }

    Ok(no_store(StatusCode::OK.into_response()))
}
