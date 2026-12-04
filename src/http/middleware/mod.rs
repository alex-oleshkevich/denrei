use laravel::http::{Next, Request, Response, middleware};

const HASHED_ASSET_PREFIX: &str = "/vendor/app/assets/";

/// Vite names these files after their content, so a name never changes meaning and browsers may keep it for good.
/// The framework only sends `immutable` for URLs with its own `?id=` hash, which Vite's `<script>` tags lack.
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
