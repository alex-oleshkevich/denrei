use laravel::http::middleware::{LimitBody, Throttle};
use laravel::prelude::*;

use crate::http::agent_skill;
use crate::http::handlers::{oauth, runner, secrets};
use crate::http::mcp;
use crate::http::middleware::{reject_nul_bytes, throttle_mcp};
use crate::http::principal::authenticate_token;

const REGISTER_PER_MINUTE: u32 = 10;
const AUTHORIZE_PER_MINUTE: u32 = 60;
const TOKEN_PER_MINUTE: u32 = 60;
const DEVICE_AUTHORIZATION_PER_MINUTE: u32 = 10;
const REVOKE_PER_MINUTE: u32 = 60;
const RUNNER_WS_PER_MINUTE: u32 = 30;
const OAUTH_BODY_LIMIT_BYTES: usize = 16 * 1024;
const MCP_BODY_LIMIT_BYTES: usize = 512 * 1024;

pub fn routes(route: &mut Router) {
    route.get("/.well-known/oauth-authorization-server", oauth::authorization_server);
    route.get("/.well-known/oauth-protected-resource", oauth::protected_resource);
    route.get("/.well-known/oauth-protected-resource/mcp", oauth::protected_resource);
    route.get(
        "/.well-known/oauth-protected-resource/mcp/{key}",
        oauth::project_protected_resource,
    );
    route.get("/.well-known/agent-skills/index.json", agent_skill::index);
    route.get("/.well-known/agent-skills/denrei.tar.gz", agent_skill::archive);
    route.get("/.well-known/agent-skills/denrei/SKILL.md", agent_skill::file);
    route.get("/.well-known/agent-skills/denrei/references/{name}", agent_skill::file);

    route
        .middleware(Throttle::per_minute(RUNNER_WS_PER_MINUTE).bucket("runner-ws"))
        .group(|route| {
            route.get("/runner/ws", runner::show);
        });

    route
        .middleware(LimitBody::bytes(MCP_BODY_LIMIT_BYTES))
        .middleware(authenticate_token)
        .middleware(throttle_mcp)
        .middleware(reject_nul_bytes)
        .group(|route| {
            route.post("/mcp", mcp::serve);
            route.post("/mcp/{key}", mcp::serve);
        });

    route
        .middleware(LimitBody::bytes(OAUTH_BODY_LIMIT_BYTES))
        .middleware(secrets::throttle_runner_secrets)
        .middleware(reject_nul_bytes)
        .group(|route| {
            route.post("/runner/sessions/{id}/secrets/list", secrets::list);
            route.post("/runner/sessions/{id}/secrets/get", secrets::get);
            route.post("/runner/sessions/{id}/secrets/resolve", secrets::resolve);
        });

    route
        .middleware(LimitBody::bytes(OAUTH_BODY_LIMIT_BYTES))
        .middleware(reject_nul_bytes)
        .group(|route| {
            route
                .middleware(Throttle::per_minute(REGISTER_PER_MINUTE).bucket("oauth-register"))
                .group(|route| {
                    route.post("/oauth/register", oauth::register);
                });
            route
                .middleware(Throttle::per_minute(AUTHORIZE_PER_MINUTE).bucket("oauth-authorize"))
                .group(|route| {
                    route.get("/oauth/authorize", oauth::authorize);
                    route.get("/device", oauth::device_page);
                });
            route
                .middleware(Throttle::per_minute(DEVICE_AUTHORIZATION_PER_MINUTE).bucket("oauth-device"))
                .group(|route| {
                    route.post("/oauth/device_authorization", oauth::device_authorization);
                });
            route
                .middleware(Throttle::per_minute(TOKEN_PER_MINUTE).bucket("oauth-token"))
                .group(|route| {
                    route.post("/oauth/token", oauth::token);
                });
            route
                .middleware(Throttle::per_minute(REVOKE_PER_MINUTE).bucket("oauth-revoke"))
                .group(|route| {
                    route.post("/oauth/revoke", oauth::revoke);
                });
        });
}
