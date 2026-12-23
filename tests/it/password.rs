use app::models::{User, UserKind};
use laravel::auth::ResetPasswordEmail;
use laravel::model::{create, update};
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use laravel::time::ToSpan;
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
    app.assert_database_count("users", 2).await;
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

    app.assert_database_count("users", 2).await;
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

    app.assert_database_count("users", 1).await;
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

// GIVEN accounts with a password and a valid reset token before they become non-human
// WHEN someone signs in, requests or redeems a reset, or runs the password command
// THEN neither the agent nor the service account can use any of those routes.
#[laravel::test(app = app_in_password_mode)]
async fn non_human_accounts_cannot_use_passwords(app: Application) {
    let mail = mail::fake();
    for (index, (email, kind)) in [
        ("agent@example.test", UserKind::Agent),
        ("service@example.test", UserKind::Service),
    ]
    .into_iter()
    .enumerate()
    {
        let mut user = a_user(email).await;
        let request = json!({"email": email});
        app.post("/api/forgot-password").json(&request).await.assert_ok();
        let issued = mail.queued::<ResetPasswordEmail>();
        let token = &issued[index].mailable().token;
        update!(user { kind }).await.unwrap();

        login(&app, email, PASSWORD)
            .await
            .assert_unprocessable()
            .assert_invalid(&["email"]);
        app.post("/api/reset-password")
            .json(json!({
                "email": email, "token": token, "password": "a-brand-new-password",
                "password_confirmation": "a-brand-new-password",
            }))
            .await
            .assert_unprocessable()
            .assert_invalid(&["email"]);
        app.travel(1.minutes());
        app.post("/api/forgot-password").json(&request).await.assert_ok();
        assert_eq!(mail.queued::<ResetPasswordEmail>().len(), index + 1);
        app.command_args(["user:password", email]).await.assert_exit_code(1);
    }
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
