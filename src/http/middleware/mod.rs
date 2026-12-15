use laravel::http::middleware::Throttle;
use laravel::http::{IntoResponse, Json, Next, Request, Response, header, middleware};
use laravel::validation::InvalidInput;
use serde_json::{Value, json};

use crate::http::principal::Principal;

const API_PREFIX: &str = "/api/";
const BROWSER_SECURITY_HEADERS: [(&str, &str); 3] = [
    ("strict-transport-security", "max-age=31536000; includeSubDomains"),
    ("referrer-policy", "strict-origin-when-cross-origin"),
    ("permissions-policy", "camera=(), microphone=(), geolocation=()"),
];
const MCP_CALLS_PER_MINUTE: u32 = 300;
const HASHED_ASSET_PREFIX: &str = "/vendor/app/assets/";

/// Reset links are built from the Host, and in none mode DNS rebinding could reach us; the framework's own host check skips local and testing.
#[middleware]
pub async fn app_url_host_only(request: Request, next: Next) -> laravel::Result<Response> {
    let app_url = &laravel::config().app.url;
    let origin = request.origin();

    if !authority(&origin).eq_ignore_ascii_case(authority(app_url)) {
        return Err(laravel::abort_with(400, "Bad request."));
    }

    Ok(next.run(request).await)
}

/// The framework only sends `immutable` for URLs with its own `?id=` hash, which Vite's tags lack.
#[middleware]
pub async fn immutable_hashed_assets(request: Request, next: Next) -> Response {
    let is_hashed_asset = request.path().starts_with(HASHED_ASSET_PREFIX);
    let response = next.run(request).await;

    if is_hashed_asset && response.status().is_success() {
        response.with_header("cache-control", "public, max-age=31536000, immutable")
    } else {
        response
    }
}

#[middleware]
pub async fn browser_security_headers(request: Request, next: Next) -> Response {
    let mut response = next.run(request).await;
    for (name, value) in BROWSER_SECURITY_HEADERS {
        response
            .headers_mut()
            .entry(name)
            .or_insert(header::HeaderValue::from_static(value));
    }

    response
}

/// The framework renders 405 and 413 as HTML before the route's group is known, so an `/api` path gets its JSON shape here.
pub fn api_errors_are_json(response: Response, _error: &laravel::Error, request: &Request) -> Response {
    let is_html = response
        .headers()
        .get(header::CONTENT_TYPE)
        .is_some_and(|content_type| content_type.as_bytes().starts_with(b"text/html"));
    if !request.path().starts_with(API_PREFIX) || !is_html {
        return response;
    }

    let status = response.status();
    let message = status.canonical_reason().unwrap_or("Error");
    let mut json = (status, Json(json!({ "message": message }))).into_response();
    for (name, value) in response.headers() {
        if name != header::CONTENT_TYPE && name != header::CONTENT_LENGTH {
            json.headers_mut().insert(name.clone(), value.clone());
        }
    }

    json
}

/// Runs after `authenticate_token`, so every call has a connection to count against.
#[middleware]
pub async fn throttle_mcp(request: Request, next: Next) -> laravel::Result<Response> {
    let throttle = Throttle::per_minute(MCP_CALLS_PER_MINUTE).bucket("mcp");
    let throttle = match request.extension::<Principal>() {
        Some(principal) => throttle.by(format!("connection:{}", principal.connection.id)),
        None => throttle,
    };

    throttle.handle(request, next).await
}

/// Global, so it runs before the session starts: an ajax request is not remembered as the previous URL, which would put a long query string in the session cookie, and a rejected request answers JSON instead of redirecting with its input flashed.
#[middleware]
pub async fn api_requests_are_ajax(mut request: Request, next: Next) -> Response {
    if request.path().starts_with(API_PREFIX) {
        let headers = request.headers_mut();
        headers.insert(header::ACCEPT, header::HeaderValue::from_static("application/json"));
        headers.insert("x-requested-with", header::HeaderValue::from_static("XMLHttpRequest"));
    }

    next.run(request).await
}

/// Postgres rejects 0x00 in text, which would surface as a 500.
#[middleware]
pub async fn reject_nul_bytes(mut request: Request, next: Next) -> laravel::Result<Response> {
    let is_json = request
        .header("content-type")
        .is_some_and(|content_type| content_type.starts_with("application/json"));
    if is_json {
        request.load_input().await?;
    }

    if is_json && contains_nul(&request.json::<Value>()?) {
        return Err(laravel::abort_with(400, "Bad request."));
    }

    // The framework trims an edge NUL out of a query value, so a bare `q=%00` never reaches the handler's check.
    let nul_parameter = request
        .uri()
        .query()
        .and_then(|query| query.split('&').find(|pair| pair.contains("%00")))
        .map(|pair| pair.split_once('=').map_or(pair, |(name, _)| name).to_owned());
    if let Some(name) = nul_parameter {
        return Err(InvalidInput::new()
            .with(name, "Search text cannot contain a NUL character.")
            .into());
    }

    Ok(next.run(request).await)
}

fn contains_nul(value: &Value) -> bool {
    match value {
        Value::String(text) => text.contains('\0'),
        Value::Array(items) => items.iter().any(contains_nul),
        Value::Object(fields) => fields
            .iter()
            .any(|(key, field)| key.contains('\0') || contains_nul(field)),
        _ => false,
    }
}

pub fn authority(url: &str) -> &str {
    let without_scheme = url.split_once("://").map_or(url, |(_, rest)| rest);

    without_scheme.split('/').next().unwrap_or(without_scheme)
}
