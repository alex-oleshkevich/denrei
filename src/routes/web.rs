use laravel::auth::Authenticate;
use laravel::http::middleware::{PreventRequestForgery, Throttle};
use laravel::prelude::*;

use crate::config::auth::{Auth, AuthMode};
use crate::http::guards::AppGuard;
use crate::http::handlers::{
    config, invitations, issue_restores, issues, live, me, members, password_resets, projects, registrations, sessions,
    spa, workspaces,
};

const PASSWORD_RESET_PER_MINUTE: u32 = 5;
const REGISTER_PER_MINUTE: u32 = 5;

pub fn routes(route: &mut Router, auth: &Auth) {
    // The SPA's JSON endpoints live here, not in api.rs: password mode needs the web group's session cookie and CSRF check.
    route.prefix("/api").group(|route| {
        route.get("/config", config::show);

        if auth.mode == AuthMode::Password {
            // Closed sign-up answers 403 here, before validation, so the `unique` email error can't probe which accounts exist.
            if auth.signup_open() {
                route
                    .middleware(Throttle::per_minute(REGISTER_PER_MINUTE).bucket("register"))
                    .group(|route| {
                        route.post("/register", registrations::store);
                    });
            } else {
                route.post("/register", async || Err::<(), _>(laravel::abort(403)));
            }
            route.post("/login", sessions::store);
            route.post("/logout", sessions::destroy);

            route
                .middleware(Throttle::per_minute(PASSWORD_RESET_PER_MINUTE).bucket("password-reset"))
                .group(|route| {
                    route.post("/forgot-password", password_resets::create);
                    route.post("/reset-password", password_resets::update);
                });
        }

        route.get("/invitations/{token}", invitations::show);

        // Not behind Authenticate: a Clerk socket proves itself with its first frame.
        route.get("/workspaces/{slug}/ws", live::show);

        route.middleware(Authenticate::via::<AppGuard>()).group(|route| {
            route.get("/me", me::show);
            route.post("/workspaces", workspaces::store);
            route.get("/workspaces/{slug}", workspaces::show);
            route.get("/workspaces/{slug}/members", members::index);
            route.post("/workspaces/{slug}/members", members::store);
            route.patch("/workspaces/{slug}/members/{user_id}", members::update);
            route.post(
                "/workspaces/{slug}/invitations/{invitation_id}/resend",
                invitations::resend,
            );
            route.delete("/workspaces/{slug}/invitations/{invitation_id}", invitations::destroy);
            route.get("/workspaces/{slug}/projects", projects::index);
            route.post("/workspaces/{slug}/projects", projects::store);
            route.patch("/workspaces/{slug}/projects/{project_id}", projects::update);
            route.get("/workspaces/{slug}/projects/{project_id}/issues", issues::index);
            route.post("/workspaces/{slug}/projects/{project_id}/issues", issues::store);
            route.get("/workspaces/{slug}/projects/{project_id}/statuses", issues::statuses);
            route.get("/workspaces/{slug}/issues/{key}", issues::show);
            route.patch(
                "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}",
                issues::update,
            );
            route.delete(
                "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}",
                issues::destroy,
            );
            route.post(
                "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/restore",
                issue_restores::store,
            );
            route.post("/invitations/{token}/accept", invitations::accept);
        });

        route.fallback(async || laravel::abort(404));
    });

    // The link in the reset email; the framework needs the route in every mode.
    route.get("/reset-password/{token}", password_resets::show);

    route.get("/invite/{token}", invitations::page);

    // A fallback only handles paths under its group's prefix, so the route above keeps unknown `/api` paths a 404.
    route.fallback(spa::show).without_middleware::<PreventRequestForgery>();
}
