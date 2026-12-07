use laravel::http::{Next, Request, Response, middleware};
use serde_json::Value;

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
