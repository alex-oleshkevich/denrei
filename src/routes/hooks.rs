use laravel::http::middleware::{LimitBody, LimitUploads, Throttle};
use laravel::routing::Router;

use crate::http::handlers::{clerk_webhooks, github_webhooks};

const GITHUB_BODY_LIMIT_MIB: usize = 10;
const CLERK_BODY_LIMIT_MIB: usize = 1;
const CLERK_EVENTS_PER_MINUTE: u32 = 60;

pub fn routes(route: &mut Router) {
    route
        .post("/hooks/github", github_webhooks::receive)
        .middleware(LimitBody::megabytes(GITHUB_BODY_LIMIT_MIB))
        .middleware(LimitUploads::megabytes(GITHUB_BODY_LIMIT_MIB));
    route
        .post("/hooks/clerk", clerk_webhooks::receive)
        .middleware(Throttle::per_minute(CLERK_EVENTS_PER_MINUTE).bucket("clerk-webhook"))
        .middleware(LimitBody::megabytes(CLERK_BODY_LIMIT_MIB))
        .middleware(LimitUploads::megabytes(CLERK_BODY_LIMIT_MIB));
}
