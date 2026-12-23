use app::config::auth::{Auth, AuthMode, Signup};
use laravel::testing::prelude::*;

fn app_in_password_mode() -> Application {
    app::testing::configure().with_env("AUTH_MODE", "password").create()
}

fn app_at_localhost_8040() -> Application {
    app::testing::configure()
        .with_env("APP_URL", "http://localhost:8040")
        .create()
}

// GIVEN AUTH_MODE=password
// WHEN we ask for /api/config
// THEN the mode is password and sign-up is open
#[laravel::test(app = app_in_password_mode)]
async fn password_mode_opens_sign_up(app: Application) {
    let response = app.get("/api/config").await;
    response
        .assert_ok()
        .assert_json(json!({ "auth_mode": "password", "signup_open": true }));
    assert!(response.json().get("github_app_configured").is_none());
}

// GIVEN AUTH_MODE=password
// WHEN a guarded route is requested without a login
// THEN it is 401, because only none mode has a guard so far
#[laravel::test(app = app_in_password_mode)]
async fn guarded_routes_are_unauthorized_outside_none_mode(app: Application) {
    app.get("/api/me").await.assert_unauthorized();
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
