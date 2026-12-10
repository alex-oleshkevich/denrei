use app::models::User;
use laravel::auth::ResetPasswordEmail;
use laravel::model::create;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use laravel::{mail, task};

const PASSWORD: &str = "correct-horse-battery";

fn app_in_password_mode() -> Application {
    app::testing::configure().with_env("AUTH_MODE", "password").create()
}

fn app_in_closed_password_mode() -> Application {
    app::testing::configure()
        .with_envs([("AUTH_MODE", "password"), ("AUTH_SIGNUP", "closed")])
        .create()
}

fn app_behind_a_trusted_proxy() -> Application {
    app::testing::configure()
        .with_envs([("AUTH_MODE", "password"), ("TRUSTED_PROXIES", "10.0.0.0/8")])
        .create()
}

async fn a_user(email: &str) -> User {
    create!(User {
        name: "Ada",
        email,
        password: PASSWORD,
    })
    .await
    .expect("a valid user")
}

async fn login(app: &Application, email: &str, password: &str) -> TestResponse {
    app.post("/api/login")
        .json(json!({ "email": email, "password": password }))
        .await
}

async fn login_through_proxy(app: &Application, client: &str, email: &str, password: &str) -> TestResponse {
    app.post("/api/login")
        .with_ip([10, 0, 0, 1])
        .header("X-Forwarded-For", client)
        .json(json!({ "email": email, "password": password }))
        .await
}

// GIVEN password mode and no session
// WHEN a JSON request hits /api/me
// THEN it is 401, not a redirect
#[laravel::test(app = app_in_password_mode)]
async fn a_guest_gets_401_from_me(app: Application) {
    app.get("/api/me")
        .header("Accept", "application/json")
        .await
        .assert_unauthorized();
}

// GIVEN password mode
// WHEN valid input is POSTed to /api/register
// THEN it is 201, the user has a hashed password and a lowercase email, and the session is logged in
#[laravel::test(app = app_in_password_mode)]
async fn registering_creates_the_user_and_signs_them_in(app: Application) {
    let response = app
        .post("/api/register")
        .json(json!({ "name": "Ada", "email": "Ada@Example.com", "password": PASSWORD }))
        .await;
    response
        .assert_created()
        .assert_json(json!({ "name": "Ada", "email": "ada@example.com" }));

    let user = User::first_where(User::email.eq("ada@example.com"))
        .await
        .expect("a query")
        .expect("the user");
    assert_ne!(user.password.as_ref().map(|hash| hash.as_str()), Some(PASSWORD));

    app.get("/api/me")
        .with_cookies_from(&response)
        .await
        .assert_ok()
        .assert_json(json!({ "email": "ada@example.com", "workspaces": [] }));
    app.assert_database_count("users", 1).await;
}

// GIVEN a user with the email ada@example.com
// WHEN a POST has a bad name, email or password, or the email again in another case
// THEN it is 422 on that field and no row is written
#[laravel::test(app = app_in_password_mode)]
async fn invalid_registrations_are_unprocessable_and_write_nothing(app: Application) {
    a_user("ada@example.com").await;

    for (body, field) in [
        (
            json!({ "name": "", "email": "new@example.com", "password": PASSWORD }),
            "name",
        ),
        (
            json!({ "name": "Bo", "email": "not-an-email", "password": PASSWORD }),
            "email",
        ),
        (
            json!({ "name": "Bo", "email": "Ada@Example.com", "password": PASSWORD }),
            "email",
        ),
        (
            json!({ "name": "Bo", "email": "new@example.com", "password": "short" }),
            "password",
        ),
    ] {
        app.post("/api/register")
            .json(body)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    app.assert_database_count("users", 1).await;
}

// GIVEN AUTH_SIGNUP=closed
// WHEN a POST hits /api/register
// THEN it is 403 and no user is written
#[laravel::test(app = app_in_closed_password_mode)]
async fn closed_sign_up_refuses_new_accounts(app: Application) {
    app.post("/api/register")
        .json(json!({ "name": "Ada", "email": "ada@example.com", "password": PASSWORD }))
        .await
        .assert_status(403);

    app.assert_database_count("users", 0).await;
}

// GIVEN a user
// WHEN they log in with their email in any case, and then with a wrong password
// THEN the first is 200 and /api/me answers; the second is 422 on email
#[laravel::test(app = app_in_password_mode)]
async fn login_accepts_any_email_case_and_rejects_a_wrong_password(app: Application) {
    a_user("ada@example.com").await;

    let response = login(&app, "ADA@example.com", PASSWORD).await;
    response.assert_ok();
    app.get("/api/me")
        .with_cookies_from(&response)
        .await
        .assert_ok()
        .assert_json(json!({ "email": "ada@example.com" }));

    login(&app, "ada@example.com", "wrong-password")
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);
}

// GIVEN 5 failed logins for one email from one client
// WHEN the 6th arrives with the right password
// THEN it is 429
#[laravel::test(app = app_in_password_mode)]
async fn the_sixth_login_after_five_failures_is_throttled(app: Application) {
    a_user("ada@example.com").await;

    for _ in 0..5 {
        login(&app, "ada@example.com", "wrong-password")
            .await
            .assert_unprocessable();
    }

    login(&app, "ada@example.com", PASSWORD).await.assert_status(429);
}

// GIVEN a logged-in session
// WHEN it POSTs /api/logout
// THEN it is 204 and the same cookie gets 401 from /api/me
#[laravel::test(app = app_in_password_mode)]
async fn logout_revokes_the_session(app: Application) {
    a_user("ada@example.com").await;
    let session = login(&app, "ada@example.com", PASSWORD).await;
    session.assert_ok();

    let logout = app.post("/api/logout").with_cookies_from(&session).await;
    logout.assert_no_content();

    app.get("/api/me")
        .with_cookies_from(&session)
        .await
        .assert_unauthorized();
    app.get("/api/me")
        .with_cookies_from(&logout)
        .await
        .assert_unauthorized();
}

// GIVEN a user
// WHEN anyone asks for a reset link for a known and for an unknown email
// THEN both get the same 200 body, and only the known one is mailed
#[laravel::test(app = app_in_password_mode)]
async fn forgot_password_answers_the_same_for_unknown_emails(app: Application) {
    let mail = mail::fake();
    a_user("ada@example.com").await;

    let known = app
        .post("/api/forgot-password")
        .json(json!({ "email": "Ada@example.com" }))
        .await
        .assert_ok()
        .json();
    let unknown = app
        .post("/api/forgot-password")
        .json(json!({ "email": "nobody@example.com" }))
        .await
        .assert_ok()
        .json();

    assert_eq!(known, unknown);
    assert_eq!(mail.queued::<ResetPasswordEmail>().len(), 1);
}

// GIVEN a reset token mailed to a user
// WHEN it is used with a new password, and then used again
// THEN the first works (the new password logs in, the old does not) and the second is 422 on email
#[laravel::test(app = app_in_password_mode)]
async fn a_reset_token_works_once(app: Application) {
    let mail = mail::fake();
    a_user("ada@example.com").await;
    app.post("/api/forgot-password")
        .json(json!({ "email": "ada@example.com" }))
        .await
        .assert_ok();
    let emails = mail.queued::<ResetPasswordEmail>();
    let token = &emails[0].mailable().token;
    let reset = json!({
        "email": "ada@example.com",
        "token": token,
        "password": "a-brand-new-password",
        "password_confirmation": "a-brand-new-password",
    });

    app.post("/api/reset-password").json(&reset).await.assert_ok();

    login(&app, "ada@example.com", "a-brand-new-password").await.assert_ok();
    login(&app, "ada@example.com", PASSWORD).await.assert_unprocessable();
    app.post("/api/reset-password")
        .json(&reset)
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);
}

// GIVEN a user
// WHEN `user:password` runs for their email in any case, and for an unknown email
// THEN the new password logs in; the unknown email fails with a message
#[laravel::test(app = app_in_password_mode)]
async fn the_console_sets_a_password(app: Application) {
    a_user("ada@example.com").await;

    app.command("user:password Ada@example.com")
        .expects_password("New password", "set-from-the-console")
        .await
        .assert_successful();
    login(&app, "ada@example.com", "set-from-the-console").await.assert_ok();

    app.command("user:password nobody@example.com")
        .await
        .assert_failed()
        .assert_error_output_contains("No user has the email");
}

// GIVEN none mode
// WHEN the five password routes are hit
// THEN each is 404, and the local owner is not created in password mode
#[laravel::test]
async fn none_mode_has_no_password_routes(app: Application) {
    for path in [
        "/api/register",
        "/api/login",
        "/api/logout",
        "/api/forgot-password",
        "/api/reset-password",
    ] {
        app.post(path).json(json!({})).await.assert_not_found();
    }
}

// GIVEN password mode
// WHEN /api/me is hit as a guest
// THEN no local owner row appears
#[laravel::test(app = app_in_password_mode)]
async fn password_mode_never_creates_the_local_owner(app: Application) {
    app.get("/api/me").await.assert_unauthorized();

    app.assert_database_count("users", 0).await;
}

// GIVEN a user
// WHEN someone logs in with an unknown email, and with a wrong password for a real one
// THEN both get the same 422 message on email, so the answer doesn't reveal which emails exist
#[laravel::test(app = app_in_password_mode)]
async fn login_does_not_reveal_which_emails_exist(app: Application) {
    a_user("ada@example.com").await;

    let unknown = login(&app, "nobody@example.com", PASSWORD)
        .await
        .assert_unprocessable()
        .json();
    let wrong = login(&app, "ada@example.com", "wrong-password")
        .await
        .assert_unprocessable()
        .json();

    assert_eq!(unknown["errors"]["email"], wrong["errors"]["email"]);
}

// GIVEN a user who never asked for a reset
// WHEN a made-up token is submitted
// THEN it is 422 on email and the password is unchanged
#[laravel::test(app = app_in_password_mode)]
async fn a_token_that_was_never_issued_is_refused(app: Application) {
    a_user("ada@example.com").await;

    app.post("/api/reset-password")
        .json(json!({
            "email": "ada@example.com",
            "token": "never-issued",
            "password": "a-brand-new-password",
            "password_confirmation": "a-brand-new-password",
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);

    login(&app, "ada@example.com", PASSWORD).await.assert_ok();
}

// GIVEN a reset token mailed to a user
// WHEN the reset succeeds
// THEN the same session is signed in: /api/me is 200
#[laravel::test(app = app_in_password_mode)]
async fn a_reset_signs_the_user_in(app: Application) {
    let mail = mail::fake();
    a_user("ada@example.com").await;
    app.post("/api/forgot-password")
        .json(json!({ "email": "ada@example.com" }))
        .await
        .assert_ok();
    let emails = mail.queued::<ResetPasswordEmail>();
    let token = &emails[0].mailable().token;

    let reset = app
        .post("/api/reset-password")
        .json(json!({
            "email": "ada@example.com",
            "token": token,
            "password": "a-brand-new-password",
            "password_confirmation": "a-brand-new-password",
        }))
        .await;
    reset.assert_ok();

    app.get("/api/me")
        .with_cookies_from(&reset)
        .await
        .assert_ok()
        .assert_json(json!({ "email": "ada@example.com" }));
}

// GIVEN AUTH_SIGNUP=closed
// WHEN invalid input and a taken email are POSTed
// THEN both are 403, never a 422 that would show which emails exist
#[laravel::test(app = app_in_closed_password_mode)]
async fn closed_sign_up_answers_403_before_validation(app: Application) {
    a_user("ada@example.com").await;

    for body in [
        json!({ "name": "", "email": "bad", "password": "x" }),
        json!({ "name": "Bo", "email": "ada@example.com", "password": PASSWORD }),
    ] {
        app.post("/api/register").json(body).await.assert_status(403);
    }
}

// GIVEN a write without the CSRF token, sent as a cross-site request would be
// WHEN it reaches a web route
// THEN it is 403
#[laravel::test(app = app_in_password_mode)]
async fn a_post_without_the_csrf_token_is_403(app: Application) {
    app.post("/api/login")
        .header("sec-fetch-site", "cross-site")
        .json(json!({ "email": "ada@example.com", "password": PASSWORD }))
        .await
        .assert_status(403)
        .assert_header("x-csrf-error", "token-mismatch");
}

// L1 and L2: a name fits the users table and holds no control or invisible characters.
// GIVEN password mode
// WHEN a POST to /api/register has a name of 101 characters, one with a line break, or one with a right-to-left override
// THEN each reply is 422 on the name and no row is written
// AND a name of exactly 100 characters is accepted
#[laravel::test(app = app_in_password_mode)]
async fn a_registration_name_must_fit_and_show_what_it_says(app: Application) {
    for name in [
        "x".repeat(101),
        "Ada\r\nBcc: eve@example.com".to_owned(),
        "Ada\u{202E}".to_owned(),
    ] {
        app.post("/api/register")
            .json(json!({ "name": name, "email": "ada@example.com", "password": PASSWORD }))
            .await
            .assert_unprocessable()
            .assert_invalid(&["name"]);
    }
    app.assert_database_count("users", 0).await;

    app.post("/api/register")
        .json(json!({ "name": "x".repeat(100), "email": "ada@example.com", "password": PASSWORD }))
        .await
        .assert_created();
}

// M3: one client can't try one password across many accounts.
// GIVEN a user, and 20 failed logins from one client, each for a different unknown email
// WHEN the same client logs in as the user with the right password
// THEN the reply is 429
#[laravel::test(app = app_in_password_mode)]
async fn twenty_failures_across_emails_throttle_the_client(app: Application) {
    a_user("ada@example.com").await;

    for attempt in 0..20 {
        login(&app, &format!("nobody{attempt}@example.com"), PASSWORD)
            .await
            .assert_unprocessable();
    }

    login(&app, "ada@example.com", PASSWORD).await.assert_status(429);
}

// N3: the limits count each attempt before the password check, so parallel guesses can't all slip past them.
// GIVEN password mode
// WHEN one client sends 25 failed logins at once, each for a different unknown email
// THEN 20 replies are 422 and 5 are 429
#[laravel::test(app = app_in_password_mode)]
async fn parallel_failures_across_emails_stop_at_the_client_limit(app: Application) {
    let statuses = task::map(0..25, 25, async |attempt| -> laravel::Result<_> {
        Ok(login(&app, &format!("nobody{attempt}@example.com"), PASSWORD)
            .await
            .status())
    })
    .await
    .expect("every login answers");

    assert_eq!(statuses.iter().filter(|status| **status == 422).count(), 20);
    assert_eq!(statuses.iter().filter(|status| **status == 429).count(), 5);
}

// N3: the same holds for one email.
// GIVEN a user
// WHEN one client sends 8 wrong passwords for that user at once
// THEN 5 replies are 422 and 3 are 429
#[laravel::test(app = app_in_password_mode)]
async fn parallel_failures_for_one_email_stop_at_its_limit(app: Application) {
    a_user("ada@example.com").await;

    let statuses = task::map(0..8, 8, async |_| -> laravel::Result<_> {
        Ok(login(&app, "ada@example.com", "wrong-password").await.status())
    })
    .await
    .expect("every login answers");

    assert_eq!(statuses.iter().filter(|status| **status == 422).count(), 5);
    assert_eq!(statuses.iter().filter(|status| **status == 429).count(), 3);
}

// N1: behind a trusted load balancer, each client has its own limit.
// GIVEN TRUSTED_PROXIES=10.0.0.0/8, and 20 failed logins through the proxy 10.0.0.1 from client 203.0.113.7
// WHEN client 203.0.113.8 logs in through the same proxy with the right password
// THEN the reply is 200
// AND client 203.0.113.7 gets 429
#[laravel::test(app = app_behind_a_trusted_proxy)]
async fn a_trusted_proxy_gives_each_client_its_own_limit(app: Application) {
    a_user("ada@example.com").await;

    for attempt in 0..20 {
        login_through_proxy(&app, "203.0.113.7", &format!("nobody{attempt}@example.com"), PASSWORD)
            .await
            .assert_unprocessable();
    }

    login_through_proxy(&app, "203.0.113.8", "ada@example.com", PASSWORD)
        .await
        .assert_ok();
    login_through_proxy(&app, "203.0.113.7", "ada@example.com", PASSWORD)
        .await
        .assert_status(429);
}

// N1: without TRUSTED_PROXIES, a client can't pick its own address.
// GIVEN TRUSTED_PROXIES is unset, and 20 failed logins from 10.0.0.1, each claiming another X-Forwarded-For
// WHEN the same address logs in with the right password, claiming yet another client
// THEN the reply is 429
#[laravel::test(app = app_in_password_mode)]
async fn forwarded_for_is_ignored_without_trusted_proxies(app: Application) {
    a_user("ada@example.com").await;

    for attempt in 0..20 {
        login_through_proxy(
            &app,
            &format!("203.0.113.{attempt}"),
            &format!("nobody{attempt}@example.com"),
            PASSWORD,
        )
        .await
        .assert_unprocessable();
    }

    login_through_proxy(&app, "203.0.113.99", "ada@example.com", PASSWORD)
        .await
        .assert_status(429);
}

// N1: a mistyped TRUSTED_PROXIES stops startup, instead of quietly trusting no proxy.
// GIVEN TRUSTED_PROXIES=10.0.0.0/8,not-a-network
// WHEN the application starts
// THEN startup fails and names the variable
#[test]
#[should_panic(expected = "TRUSTED_PROXIES")]
fn an_invalid_trusted_proxy_stops_startup() {
    app::testing::configure()
        .with_env("TRUSTED_PROXIES", "10.0.0.0/8,not-a-network")
        .create();
}

// L7: the reset token is in the page's path, so the page must not leak it in a Referer.
// GIVEN the link from a reset email
// WHEN the browser opens /reset-password/{token}
// THEN the page is served with Referrer-Policy: no-referrer
#[laravel::test(app = app_in_password_mode)]
async fn the_reset_page_sends_no_referrer(app: Application) {
    app.get("/reset-password/a-reset-token?email=ada%40example.com")
        .await
        .assert_ok()
        .assert_header("referrer-policy", "no-referrer");
}
