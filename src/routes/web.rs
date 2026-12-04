use laravel::auth::Authenticate;
use laravel::http::middleware::{PreventRequestForgery, Throttle};
use laravel::prelude::*;

use crate::config::auth::{Auth, AuthMode};
use crate::http::guards::AppGuard;
use crate::http::handlers::{config, me, password_resets, registrations, sessions, spa, workspaces};

/// Attempts per minute from one client on forgot and reset password, which anyone can call.
const PASSWORD_RESET_PER_MINUTE: u32 = 5;
/// Sign-ups per minute from one client.
const REGISTER_PER_MINUTE: u32 = 5;

pub fn routes(route: &mut Router, auth: &Auth) {
    // The SPA's JSON endpoints live here, not in api.rs, because password mode needs the session cookie and CSRF
    // check that only the web group has. api.rs keeps the stateless `/api` routes, such as `/api/version`...
    route.prefix("/api").group(|route| {
        route.get("/config", config::show);

        // Without a login, none mode has nothing to answer on these paths.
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

        route.middleware(Authenticate::via::<AppGuard>()).group(|route| {
            route.get("/me", me::show);
            route.post("/workspaces", workspaces::store);
            route.get("/workspaces/{workspace:slug}", workspaces::show);
        });

        route.fallback(async || laravel::abort(404));
    });

    // The link in the reset email; see `password_resets::show`. The framework needs the route in every mode.
    route.get("/reset-password/{token}", password_resets::show);

    // Every other page is the SPA's. A fallback only handles paths under its group's prefix, so the one above keeps
    // unknown `/api` paths a 404 and this one never sees them.
    route.fallback(spa::show).without_middleware::<PreventRequestForgery>();
}
