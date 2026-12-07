use laravel::http::middleware::LimitUploads;
use laravel::prelude::*;
use serde_json::json;

use crate::routes::API_UPLOAD_LIMIT_MB;

pub fn routes(route: &mut Router) {
    route
        .middleware(LimitUploads::megabytes(API_UPLOAD_LIMIT_MB))
        .group(|route| {
            route.get("/version", async || Json(json!({ "laravel": laravel::VERSION })));

            route.fallback(async || laravel::abort(404));
        });
}
