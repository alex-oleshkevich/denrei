use laravel::http::middleware::{LimitBody, LimitUploads};
use laravel::routing::Router;

use crate::http::handlers::github_webhooks;

const GITHUB_BODY_LIMIT_MIB: usize = 10;

pub fn routes(route: &mut Router) {
    route
        .post("/hooks/github", github_webhooks::receive)
        .middleware(LimitBody::megabytes(GITHUB_BODY_LIMIT_MIB))
        .middleware(LimitUploads::megabytes(GITHUB_BODY_LIMIT_MIB));
}
