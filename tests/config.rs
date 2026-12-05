use app::config::auth::{Auth, AuthMode, Signup};
use app::console::serve::{check_debug_bind, run_migrations};
use laravel::config::app::Environment;
use laravel::testing::prelude::*;

fn app_in_password_mode() -> Application {
    app::testing::configure().with_env("AUTH_MODE", "password").create()
}

fn app_at_localhost_8040() -> Application {
    app::testing::configure()
        .with_env("APP_URL", "http://localhost:8040")
        .create()
}

fn app_in_closed_password_mode() -> Application {
    app::testing::configure()
        .with_envs([("AUTH_MODE", "password"), ("AUTH_SIGNUP", "closed")])
        .create()
}

// GIVEN AUTH_MODE is unset
// WHEN we ask for /api/config
// THEN the mode is none and sign-up is closed
#[laravel::test]
async fn config_defaults_to_none_mode(app: Application) {
    app.get("/api/config")
        .await
        .assert_ok()
        .assert_json(json!({ "auth_mode": "none", "signup_open": false }));
}

// GIVEN AUTH_MODE=password
// WHEN we ask for /api/config
// THEN the mode is password and sign-up is open
#[laravel::test(app = app_in_password_mode)]
async fn password_mode_opens_sign_up(app: Application) {
    app.get("/api/config")
        .await
        .assert_ok()
        .assert_json(json!({ "auth_mode": "password", "signup_open": true }));
}

// GIVEN AUTH_MODE=password and AUTH_SIGNUP=closed
// WHEN we ask for /api/config
// THEN sign-up is closed
#[laravel::test(app = app_in_closed_password_mode)]
async fn closed_sign_up_is_reported(app: Application) {
    app.get("/api/config")
        .await
        .assert_ok()
        .assert_json(json!({ "auth_mode": "password", "signup_open": false }));
}

// GIVEN AUTH_MODE=password
// WHEN a guarded route is requested without a login
// THEN it is 401, because only none mode has a guard so far
#[laravel::test(app = app_in_password_mode)]
async fn guarded_routes_are_unauthorized_outside_none_mode(app: Application) {
    app.get("/api/me").await.assert_unauthorized();
}

// GIVEN an unknown AUTH_MODE
// WHEN the application starts
// THEN startup fails and names the variable
#[test]
fn an_unknown_auth_mode_stops_startup() {
    let error = app::testing::configure()
        .with_env("AUTH_MODE", "magic")
        .try_create()
        .unwrap_err()
        .to_string();

    assert!(error.contains("AUTH_MODE"), "{error}");
}

// GIVEN none mode
// WHEN a non-loopback host is asked for
// THEN it is refused unless --insecure-public is passed; loopback and other modes pass
#[test]
fn none_mode_refuses_a_public_bind_without_the_flag() {
    let none = Auth {
        mode: AuthMode::None,
        signup: Signup::Open,
    };
    let password = Auth {
        mode: AuthMode::Password,
        signup: Signup::Open,
    };

    assert!(
        none.check_bind("0.0.0.0", false)
            .unwrap_err()
            .contains("--insecure-public")
    );
    assert!(none.check_bind("192.168.1.5", false).is_err());
    assert!(none.check_bind("0.0.0.0", true).is_ok());
    assert!(none.check_bind("127.0.0.1", false).is_ok());
    assert!(none.check_bind("::1", false).is_ok());
    assert!(none.check_bind("localhost", false).is_ok());
    assert!(password.check_bind("0.0.0.0", false).is_ok());
}

// M2: a local, testing or debug setup stays on this machine, whatever the auth mode.
// GIVEN APP_ENV=local, APP_ENV=testing, or APP_DEBUG=true
// WHEN serve is asked for a non-loopback address
// THEN it is refused, naming the variables, unless --insecure-public is passed
// AND loopback, also IPv6 in brackets, and production without debug, pass
#[test]
fn local_testing_or_debug_refuses_a_public_bind_without_the_flag() {
    let local = check_debug_bind(&Environment::Local, false, "0.0.0.0", false).unwrap_err();

    assert!(
        local.contains("APP_ENV=local") && local.contains("APP_ENV=testing") && local.contains("APP_DEBUG=true"),
        "{local}"
    );
    assert!(check_debug_bind(&Environment::Testing, false, "0.0.0.0", false).is_err());
    assert!(check_debug_bind(&Environment::Production, true, "192.168.1.5", false).is_err());
    assert!(check_debug_bind(&Environment::Local, true, "0.0.0.0", true).is_ok());
    assert!(check_debug_bind(&Environment::Local, true, "127.0.0.1", false).is_ok());
    assert!(check_debug_bind(&Environment::Local, true, "[::1]", false).is_ok());
    assert!(check_debug_bind(&Environment::Production, false, "0.0.0.0", false).is_ok());
}

// M2: only APP_URL's host and port are served, even in the testing environment, where the framework checks nothing.
// GIVEN APP_URL=http://localhost:8040
// WHEN we ask for /api/config with the Host evil.test, and with localhost on another port
// THEN each reply is 400
// AND the Host localhost:8040 gets 200
#[laravel::test(app = app_at_localhost_8040)]
async fn a_host_other_than_app_url_is_a_bad_request(app: Application) {
    for host in ["evil.test", "localhost:8041"] {
        app.get("/api/config").header("Host", host).await.assert_status(400);
    }

    app.get("/api/config")
        .header("Host", "localhost:8040")
        .await
        .assert_ok();
}

// The SPA's endpoints live in the web group under /api, next to the stateless api group.
// GIVEN routes in both groups under /api
// WHEN we ask for each, and for an unknown /api path
// THEN each answers, the unknown path is 404, and a SPA route carries a session cookie while /api/version does not
#[laravel::test]
async fn the_web_and_api_groups_share_the_api_prefix(app: Application) {
    app.get("/api/version")
        .await
        .assert_ok()
        .assert_cookie_missing("denrei_session");
    app.get("/api/config")
        .await
        .assert_ok()
        .assert_cookie_present("denrei_session");
    app.get("/api/nope").await.assert_not_found();
}

// The test binary is not the app, so the child `migrate --force` it runs exits with a failure.
// GIVEN the current binary does not know the migrate command
// WHEN serve --migrate runs the migrations
// THEN startup stops with an error naming the exit status
#[tokio::test]
async fn failed_migration_stops_startup() {
    let error = run_migrations().await.unwrap_err();

    assert!(error.to_string().contains("migrate failed: exit status"));
}
