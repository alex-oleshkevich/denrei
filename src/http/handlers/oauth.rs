use laravel::prelude::*;
use laravel::validation::InvalidInput;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::oauth::{
    AuthorizeParams, INVALID_TARGET, app_url, exchange_code, is_registration_valid, is_valid_resource, refresh,
    register_client, registered_client, revoke_token,
};
use crate::http::handlers::spa;
use crate::http::handlers::workspaces::active_membership;
use crate::models::User;

const REGISTERED_GRANT_TYPES: [&str; 2] = ["authorization_code", "refresh_token"];
const DEFAULT_CLIENT_NAME: &str = "MCP client";
const SCOPES: [&str; 2] = ["read", "write"];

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
    allow: bool,
}

#[derive(Serialize)]
pub struct ClientView {
    name: String,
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
        "revocation_endpoint_auth_methods_supported": ["none"],
        "response_types_supported": ["code"],
        "grant_types_supported": REGISTERED_GRANT_TYPES,
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "scopes_supported": SCOPES,
        "authorization_response_iss_parameter_supported": true,
    }))
}

pub async fn protected_resource() -> Json<Value> {
    let app_url = app_url();

    Json(json!({
        "resource": format!("{app_url}/mcp"),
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

    Ok(response
        .with_header("content-security-policy", "frame-ancestors 'none'")
        .with_header("x-frame-options", "DENY")
        .with_header("referrer-policy", "no-referrer")
        .with_header("cache-control", "no-store"))
}

pub async fn client(
    Authenticated(_): Authenticated<User>,
    Params(ClientParams { client_id }): Params<ClientParams>,
) -> laravel::Result<Json<ClientView>> {
    let client = registered_client(&client_id, None)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(ClientView { name: client.name }))
}

pub async fn consent(
    Authenticated(user): Authenticated<User>,
    request: Request,
) -> laravel::Result<Json<ConsentRedirect>> {
    let consent: Consent = request.parse()?;
    let params = consent.request;
    registered_client(&params.client_id, Some(&params.redirect_uri))
        .await?
        .ok_or_else(|| laravel::abort(400))?;
    let (workspace, _) = active_membership(&consent.workspace, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let is_scope_allowed = SCOPES.contains(&consent.scope.as_str())
        && (consent.scope == "read" || params.scope.as_deref().is_none_or(|scope| scope.contains("write")));
    if !is_scope_allowed {
        return Err(InvalidInput::new()
            .with("scope", "Choose a scope the app asked for.")
            .into());
    }

    let redirect_url = if let Some(error) = params.error() {
        params.redirect(&[("error", error)])
    } else if consent.allow {
        let code = params.issue_code(workspace.id, user.id, &consent.scope).await?;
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
