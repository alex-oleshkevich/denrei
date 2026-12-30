use app::models::User;
use jsonwebtoken::{Algorithm, EncodingKey, Header, encode, get_current_timestamp};
use laravel::http::client;
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::Value;

const TEST_KEY: &[u8] = include_bytes!("fixtures/clerk_test_key.der");
const TEST_JWKS: &str = include_str!("fixtures/clerk_jwks.json");
const APP_URL: &str = "http://localhost:8040";
const HTTPS_APP_URL: &str = "https://localhost:8040";
const KEY_ID: &str = "ins_test";
const SUBJECT: &str = "user_2abc";
const PUBLISHABLE_KEY: &str = "pk_test_not_decoded";
const API_URL: &str = "https://api.clerk.com/v1";
const AN_HOUR: u64 = 3600;

fn app_in_clerk_mode() -> Application {
    app_in_clerk_mode_with(APP_URL, "open")
}

fn app_in_clerk_mode_with_closed_sign_up() -> Application {
    app_in_clerk_mode_with(APP_URL, "closed")
}

fn app_in_clerk_mode_behind_https() -> Application {
    app_in_clerk_mode_with(HTTPS_APP_URL, "open")
}

fn app_in_clerk_mode_with(app_url: &str, signup: &str) -> Application {
    app::testing::configure()
        .with_envs([
            ("AUTH_MODE", "clerk"),
            ("AUTH_SIGNUP", signup),
            ("APP_URL", app_url),
            ("CLERK_PUBLISHABLE_KEY", PUBLISHABLE_KEY),
            ("CLERK_SECRET_KEY", "sk_test_not_a_secret"),
            ("CLERK_API_URL", API_URL),
        ])
        .create()
}

fn fake_clerk() -> client::HttpFake {
    fake_clerk_serving(jwks_with_kid(KEY_ID))
}

fn fake_clerk_serving(jwks: impl Into<client::FakeHandler>) -> client::HttpFake {
    client::fake()
        .with("api.clerk.com/v1/jwks", jwks)
        .with("api.clerk.com/v1/users/*", clerk_user())
}

fn fake_clerk_with_user(user: Value) -> client::HttpFake {
    client::fake()
        .with("api.clerk.com/v1/jwks", jwks_with_kid(KEY_ID))
        .with("api.clerk.com/v1/users/*", user)
}

fn clerk_user() -> Value {
    json!({
        "first_name": "Ada",
        "last_name": "Lovelace",
        "primary_email_address_id": "idn_2",
        "email_addresses": [
            { "id": "idn_1", "email_address": "other@example.com", "verification": { "status": "verified" } },
            { "id": "idn_2", "email_address": "Ada@Example.com", "verification": { "status": "verified" } },
        ],
    })
}

fn token_with(issuer: &str, azp: &str, expires_in: i64) -> String {
    token_valid_from(issuer, azp, expires_in, -2 * AN_HOUR as i64)
}

fn token_valid_from(issuer: &str, azp: &str, expires_in: i64, not_before_in: i64) -> String {
    token_with_kid(KEY_ID, issuer, azp, expires_in, not_before_in)
}

fn token_with_kid(key_id: &str, issuer: &str, azp: &str, expires_in: i64, not_before_in: i64) -> String {
    let now = get_current_timestamp();
    let expires_at = now.saturating_add_signed(expires_in);
    let not_before = now.saturating_add_signed(not_before_in);
    let claims = json!({ "sub": SUBJECT, "iss": issuer, "azp": azp, "exp": expires_at, "nbf": not_before });

    sign(key_id, &claims)
}

fn token_for_subject(subject: &str) -> String {
    let expires_at = get_current_timestamp() + AN_HOUR;

    sign(KEY_ID, &json!({ "sub": subject, "azp": APP_URL, "exp": expires_at }))
}

fn sign(key_id: &str, claims: &Value) -> String {
    let mut header = Header::new(Algorithm::RS256);
    header.kid = Some(key_id.to_owned());

    encode(&header, claims, &EncodingKey::from_rsa_der(TEST_KEY)).expect("a signed token")
}

fn user_fetch_count(http: &client::HttpFake) -> usize {
    http.sent()
        .iter()
        .filter(|request| request.url().contains("/users/"))
        .count()
}

fn token_signed_as(key_id: &str) -> String {
    token_with_kid(key_id, "https://clerk.test", APP_URL, AN_HOUR as i64, -(AN_HOUR as i64))
}

fn jwks_with_kid(key_id: &str) -> Value {
    serde_json::from_str(&TEST_JWKS.replace(KEY_ID, key_id)).unwrap_or_default()
}

fn jwks_fetch_count(http: &client::HttpFake) -> usize {
    http.sent()
        .iter()
        .filter(|request| request.url().ends_with("/jwks"))
        .count()
}

fn valid_token() -> String {
    token_with("https://clerk.test", APP_URL, AN_HOUR as i64)
}

async fn me(app: &Application, token: &str) -> laravel::testing::TestResponse {
    app.get("/api/me")
        .header("Accept", "application/json")
        .header("Authorization", format!("Bearer {token}"))
        .await
}

// GIVEN clerk mode
// WHEN /api/config is requested
// THEN it reports clerk, sign-up open and the publishable key; none mode reports null
#[laravel::test(app = app_in_clerk_mode)]
async fn clerk_mode_publishes_the_key(app: Application) {
    app.get("/api/config").await.assert_ok().assert_json(json!({
        "auth_mode": "clerk",
        "signup_open": true,
        "clerk_publishable_key": PUBLISHABLE_KEY,
    }));
}

// GIVEN clerk mode
// WHEN /api/me has no token
// THEN it is 401
#[laravel::test(app = app_in_clerk_mode)]
async fn a_request_without_a_token_is_unauthorized(app: Application) {
    app.get("/api/me")
        .header("Accept", "application/json")
        .await
        .assert_unauthorized();
}

// GIVEN a token signed by the JWKS key
// WHEN /api/me is called twice
// THEN both are 200, one users row has the external_id, and Clerk's Backend API was read once
#[laravel::test(app = app_in_clerk_mode)]
async fn a_valid_token_provisions_the_user_once(app: Application) {
    let http = fake_clerk();
    let token = valid_token();

    me(&app, &token).await.assert_ok().assert_json(json!({
        "name": "Ada Lovelace",
        "email": "ada@example.com",
        "workspaces": [],
    }));
    me(&app, &token).await.assert_ok();

    let user = User::first_where(User::external_id.eq(SUBJECT))
        .await
        .expect("a query")
        .expect("the user");
    assert_eq!(user.email, "ada@example.com");
    app.assert_database_count("users", 2).await;
    http.assert_sent_count(2);
}

// GIVEN a token that is expired, not yet valid, has the wrong authorized party, or a broken signature
// WHEN /api/me is called
// THEN it is 401 and no user is written
#[laravel::test(app = app_in_clerk_mode)]
async fn unacceptable_tokens_are_unauthorized(app: Application) {
    let _http = fake_clerk();
    let valid = valid_token();
    let (payload, signature) = valid.rsplit_once('.').expect("a signed token");
    let first = if signature.starts_with('A') { "B" } else { "A" };
    let tampered = format!("{payload}.{first}{}", &signature[1..]);
    let tokens = [
        token_with("https://clerk.test", APP_URL, -(AN_HOUR as i64)),
        token_with("https://clerk.test", "https://evil.test", AN_HOUR as i64),
        token_valid_from("https://clerk.test", APP_URL, 2 * AN_HOUR as i64, AN_HOUR as i64),
        tampered,
        "not.a.jwt".to_owned(),
    ];

    for token in tokens {
        me(&app, &token).await.assert_unauthorized();
    }

    app.assert_database_count("users", 1).await;
}

// GIVEN a Clerk user whose deletion Clerk answers with 500, then with 404
// WHEN they delete their account twice
// THEN the first reply is 502 and nothing changed
// AND the second is 204 and the account is erased
#[laravel::test(app = app_in_clerk_mode)]
async fn an_account_is_erased_only_after_clerk_dropped_the_sign_in(app: Application) {
    let _http = client::fake()
        .with("api.clerk.com/v1/jwks", jwks_with_kid(KEY_ID))
        .with("api.clerk.com/v1/users/*", client::sequence().push(500).push(404));
    let user = create!(User {
        name: "Ada",
        email: "ada@example.com",
        external_id: SUBJECT,
    })
    .await
    .expect("a linked user");
    let delete = async || {
        app.delete("/api/me")
            .header("Accept", "application/json")
            .header("Authorization", format!("Bearer {}", valid_token()))
            .await
    };

    delete()
        .await
        .assert_status(502)
        .assert_json(json!({ "message": "Your sign-in could not be deleted. Try again." }));
    let kept = User::find(user.id).await.expect("a query").expect("the user");
    assert_eq!(
        (kept.email.as_str(), kept.external_id.as_deref()),
        ("ada@example.com", Some(SUBJECT))
    );

    delete().await.assert_no_content();
    let erased = User::find(user.id).await.expect("a query").expect("the user");
    assert!(erased.is_erased() && erased.external_id.is_none());
}

async fn linked_user() -> User {
    create!(User {
        name: "Ada",
        email: "ada@example.com",
        external_id: SUBJECT,
    })
    .await
    .expect("a linked user")
}

async fn deletion_event(app: &Application) -> laravel::testing::TestResponse {
    app.post("/hooks/clerk")
        .json(json!({ "type": "user.deleted", "data": { "id": SUBJECT } }))
        .await
}

// GIVEN a linked user Clerk answers 404 for
// WHEN the user.deleted event arrives twice
// THEN both are 202, the account is erased, and Clerk was asked once
#[laravel::test(app = app_in_clerk_mode)]
async fn a_user_deleted_at_clerk_is_erased(app: Application) {
    let http = client::fake()
        .with(
            "api.clerk.com/v1/users/*",
            client::response()
                .status(404)
                .json(json!({ "errors": [{ "code": "resource_not_found" }] })),
        )
        .prevent_stray_requests();
    let user = linked_user().await;

    deletion_event(&app).await.assert_status(202);
    deletion_event(&app).await.assert_status(202);

    let erased = User::find(user.id).await.expect("a query").expect("the user");
    assert!(erased.is_erased() && erased.external_id.is_none());
    http.assert_sent_count(1);
}

// GIVEN a linked user Clerk still knows, then a Clerk that answers 500, then a wrong address that answers 404
// WHEN a user.deleted event arrives for each
// THEN the first is 202 and the others are server errors
// AND the account is unchanged
#[laravel::test(app = app_in_clerk_mode)]
async fn a_deletion_clerk_does_not_confirm_changes_nothing(app: Application) {
    let _http = client::fake()
        .with(
            "api.clerk.com/v1/users/*",
            client::sequence().push(clerk_user()).push(500).push(404),
        )
        .prevent_stray_requests();
    let user = linked_user().await;

    deletion_event(&app).await.assert_status(202);
    deletion_event(&app).await.assert_server_error();
    deletion_event(&app).await.assert_server_error();

    let kept = User::find(user.id).await.expect("a query").expect("the user");
    assert_eq!(
        (kept.email.as_str(), kept.external_id.as_deref()),
        ("ada@example.com", Some(SUBJECT))
    );
}

// GIVEN another user already has the email Clerk reports for a new sub
// WHEN /api/me is called with that sub's valid token, twice
// THEN both are 409 with a message, the accounts are not linked, and no row is added
#[laravel::test(app = app_in_clerk_mode)]
async fn a_clerk_email_that_belongs_to_another_user_is_a_conflict(app: Application) {
    let _http = fake_clerk();
    create!(User {
        name: "Ada",
        email: "ada@example.com",
    })
    .await
    .expect("a user");
    let token = valid_token();

    for _ in 0..2 {
        let body = me(&app, &token).await.assert_status(409).json();

        assert!(
            body["message"]
                .as_str()
                .is_some_and(|message| message.contains("already exists"))
        );
    }

    app.assert_database_count("users", 2).await;
}

// GIVEN tokens with a kid the JWKS doesn't have
// WHEN two requests arrive within the cooldown
// THEN both are 401 and only one forced refetch happened
#[laravel::test(app = app_in_clerk_mode)]
async fn an_unknown_kid_refetches_the_jwks_once_per_cooldown(app: Application) {
    let http = fake_clerk();
    let token = token_signed_as("unknown");

    me(&app, &token).await.assert_unauthorized();
    me(&app, &token).await.assert_unauthorized();

    assert_eq!(jwks_fetch_count(&http), 2);
}

// H1: closed sign-up holds in clerk mode too.
// GIVEN clerk mode with sign-up closed, and a user already linked to another Clerk sub
// WHEN a valid token for an unknown sub calls /api/me
// THEN the reply is 403 "Sign-up is closed.", Clerk's Backend API is not asked, and no user is written
// AND the linked user's token still gets 200
#[laravel::test(app = app_in_clerk_mode_with_closed_sign_up)]
async fn closed_sign_up_refuses_a_new_clerk_identity(app: Application) {
    let http = fake_clerk();
    create!(User {
        name: "Grace",
        email: "grace@example.com",
        external_id: "user_known",
    })
    .await
    .expect("a linked user");

    me(&app, &valid_token())
        .await
        .assert_status(403)
        .assert_json(json!({ "message": "Sign-up is closed." }));

    assert_eq!(user_fetch_count(&http), 0);
    app.assert_database_count("users", 2).await;
    me(&app, &token_for_subject("user_known"))
        .await
        .assert_ok()
        .assert_json(json!({ "email": "grace@example.com" }));
}

// M2: the authorized party is checked against APP_URL, never against the origin the request arrived on.
// GIVEN APP_URL=https://localhost:8040, and requests that reach us over plain http on the same host
// WHEN a token minted for http://localhost:8040, the request's own origin, calls /api/me
// THEN the reply is 401 and no user is written
// AND a token minted for APP_URL gets 200
#[laravel::test(app = app_in_clerk_mode_behind_https)]
async fn the_authorized_party_must_be_app_url_not_the_request_origin(app: Application) {
    let _http = fake_clerk();

    me(&app, &token_with("https://clerk.test", APP_URL, AN_HOUR as i64))
        .await
        .assert_unauthorized();
    app.assert_database_count("users", 1).await;

    me(&app, &token_with("https://clerk.test", HTTPS_APP_URL, AN_HOUR as i64))
        .await
        .assert_ok();
}

// The sub goes into the Backend API URL, so only Clerk's own shape is accepted.
// GIVEN signed tokens whose sub has a path, a query, or no Clerk prefix
// WHEN each calls /api/me
// THEN each reply is 401 and Clerk's Backend API is never asked
#[laravel::test(app = app_in_clerk_mode)]
async fn a_sub_that_is_not_a_clerk_user_id_is_unauthorized(app: Application) {
    let http = fake_clerk();

    for subject in ["user_2abc/../../jwks", "user_2abc?x=1", "2abc", "user_"] {
        me(&app, &token_for_subject(subject)).await.assert_unauthorized();
    }

    assert_eq!(user_fetch_count(&http), 0);
    app.assert_database_count("users", 1).await;
}

// L5: an unverified email could belong to someone else.
// GIVEN Clerk reports the new user's primary email as unverified
// WHEN their valid token calls /api/me
// THEN the reply is 403 and no user is written
#[laravel::test(app = app_in_clerk_mode)]
async fn an_unverified_clerk_email_is_not_provisioned(app: Application) {
    let mut user = clerk_user();
    user["email_addresses"][1]["verification"]["status"] = json!("unverified");
    let _http = fake_clerk_with_user(user);

    me(&app, &valid_token()).await.assert_status(403);

    app.assert_database_count("users", 1).await;
}

// L2: names from Clerk lose the characters a typed name may not have.
// GIVEN Clerk reports a first name with a right-to-left override and a tag character, and a last name with a NUL,
// a Hangul filler and a line break
// WHEN the user's valid token calls /api/me
// THEN the user is saved as "Ada Lovelace"
#[laravel::test(app = app_in_clerk_mode)]
async fn hidden_characters_are_stripped_from_clerk_names(app: Application) {
    let mut user = clerk_user();
    user["first_name"] = json!("\u{202E}Ad\u{E0041}a");
    user["last_name"] = json!("Love\u{0000}la\u{3164}ce\r\n");
    let _http = fake_clerk_with_user(user);

    me(&app, &valid_token())
        .await
        .assert_ok()
        .assert_json(json!({ "name": "Ada Lovelace" }));
}
