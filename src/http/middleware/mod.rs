use laravel::http::{Next, Request, Response, middleware};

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

fn authority(url: &str) -> &str {
    let without_scheme = url.split_once("://").map_or(url, |(_, rest)| rest);

    without_scheme.split('/').next().unwrap_or(without_scheme)
}
