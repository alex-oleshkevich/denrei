use app::models::User;
use jsonwebtoken::{Algorithm, EncodingKey, Header, encode, get_current_timestamp};
use laravel::http::client;
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::Value;

const TEST_KEY: &[u8] = include_bytes!("fixtures/clerk_test_key.der");
const TEST_JWKS: &str = include_str!("fixtures/clerk_jwks.json");
const APP_URL: &str = "http://localhost:8040";
const KEY_ID: &str = "ins_test";
const SUBJECT: &str = "user_2abc";
const PUBLISHABLE_KEY: &str = "pk_test_not_decoded";
const API_URL: &str = "https://api.clerk.com/v1";
const AN_HOUR: u64 = 3600;

fn app_in_clerk_mode() -> Application {
    app::testing::configure()
        .with_envs([
            ("AUTH_MODE", "clerk"),
            ("APP_URL", APP_URL),
            ("CLERK_PUBLISHABLE_KEY", PUBLISHABLE_KEY),
            ("CLERK_SECRET_KEY", "sk_test_not_a_secret"),
            ("CLERK_API_URL", API_URL),
        ])
        .create()
}

/// Serves the JWKS and the Backend API from memory, so no test calls Clerk.
fn fake_clerk() -> client::HttpFake {
    fake_clerk_serving(jwks_with_kid(KEY_ID))
}

fn fake_clerk_serving(jwks: impl Into<client::FakeHandler>) -> client::HttpFake {
    client::fake().with("api.clerk.com/v1/jwks", jwks).with(
        "api.clerk.com/v1/users/*",
        json!({
            "first_name": "Ada",
            "last_name": "Lovelace",
            "primary_email_address_id": "idn_2",
            "email_addresses": [
                { "id": "idn_1", "email_address": "other@example.com" },
                { "id": "idn_2", "email_address": "Ada@Example.com" },
            ],
        }),
    )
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
    let mut header = Header::new(Algorithm::RS256);
    header.kid = Some(key_id.to_owned());
    let claims = json!({ "sub": SUBJECT, "iss": issuer, "azp": azp, "exp": expires_at, "nbf": not_before });

    encode(&header, &claims, &EncodingKey::from_rsa_der(TEST_KEY)).expect("a signed token")
}

fn token_signed_as(key_id: &str) -> String {
    token_with_kid(key_id, "https://clerk.test", APP_URL, AN_HOUR as i64, -(AN_HOUR as i64))
}

/// The fixture's JWKS, with its one key published under another `kid`.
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

#[laravel::test]
async fn none_mode_publishes_no_key(app: Application) {
    app.get("/api/config")
        .await
        .assert_ok()
        .assert_json(json!({ "clerk_publishable_key": null }));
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
    app.assert_database_count("users", 1).await;
    http.assert_sent_count(2);
}

// GIVEN a token that is expired, not yet valid, has the wrong authorized party, or a broken signature
// WHEN /api/me is called
// THEN it is 401 and no user is written
#[laravel::test(app = app_in_clerk_mode)]
async fn unacceptable_tokens_are_unauthorized(app: Application) {
    let _http = fake_clerk();
    // Change the signature's first character: the last one carries padding bits that don't affect the bytes.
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

    app.assert_database_count("users", 0).await;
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

    app.assert_database_count("users", 1).await;
}

// GIVEN clerk mode and no secret key
// WHEN the application starts
// THEN startup fails and names the variable
#[test]
fn clerk_mode_without_its_keys_stops_startup() {
    let error = app::testing::configure()
        .with_envs([("AUTH_MODE", "clerk"), ("CLERK_PUBLISHABLE_KEY", PUBLISHABLE_KEY)])
        .try_create()
        .unwrap_err()
        .to_string();

    assert!(error.contains("CLERK_SECRET_KEY"), "{error}");
    assert!(error.contains("CLERK_API_URL"), "{error}");
}

// GIVEN a cached JWKS that only knows kid "old", and Clerk now serving "new"
// WHEN a token signed as "new" is used
// THEN it is accepted after one refetch of the JWKS
#[laravel::test(app = app_in_clerk_mode)]
async fn a_rotated_signing_key_is_picked_up_by_refetching(app: Application) {
    let http = fake_clerk_serving(client::sequence().push(jwks_with_kid("old")).push(jwks_with_kid("new")));

    me(&app, &token_signed_as("old")).await.assert_ok();
    me(&app, &token_signed_as("new")).await.assert_ok();

    assert_eq!(jwks_fetch_count(&http), 2);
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

    // The first fetch fills the cache; the second is the one forced refetch.
    assert_eq!(jwks_fetch_count(&http), 2);
}
