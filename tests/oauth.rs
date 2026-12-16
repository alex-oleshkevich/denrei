#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::oauth::app_url;
use app::models::{Connection, User};
use http::app_in_password_mode;
use laravel::model::update;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde_json::Value;

const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const REDIRECT_URI: &str = "http://127.0.0.1:8080/callback";
const OTHER_VERIFIER: &str = "aBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

async fn a_client(app: &Application) -> String {
    app.post("/oauth/register")
        .json(json!({ "client_name": "Claude Code", "redirect_uris": [REDIRECT_URI] }))
        .await
        .assert_created()
        .json()["client_id"]
        .as_str()
        .expect("a client id")
        .to_owned()
}

fn authorize_params(client_id: &str) -> Value {
    json!({
        "client_id": client_id,
        "redirect_uri": REDIRECT_URI,
        "response_type": "code",
        "code_challenge": CHALLENGE,
        "code_challenge_method": "S256",
        "state": "xyz",
        "resource": format!("{}/mcp", app_url()),
    })
}

async fn consent(app: &Application, user: &User, request: Value, allow: bool) -> TestResponse {
    app.post("/api/oauth/consent")
        .json(json!({ "request": request, "workspace": "acme", "scope": "write", "allow": allow }))
        .acting_as(user)
        .await
}

async fn a_code(app: &Application, user: &User, client_id: &str) -> String {
    let redirect = consent(app, user, authorize_params(client_id), true)
        .await
        .assert_ok()
        .json()["redirect_url"]
        .as_str()
        .expect("a redirect")
        .to_owned();

    redirect
        .split("code=")
        .nth(1)
        .and_then(|rest| rest.split('&').next())
        .expect("a code")
        .to_owned()
}

fn code_form(client_id: &str, code: &str, verifier: &str, redirect_uri: &str) -> Vec<(String, String)> {
    [
        ("grant_type", "authorization_code"),
        ("client_id", client_id),
        ("code", code),
        ("code_verifier", verifier),
        ("redirect_uri", redirect_uri),
    ]
    .map(|(name, value)| (name.to_owned(), value.to_owned()))
    .to_vec()
}

async fn exchange(app: &Application, form: Vec<(String, String)>) -> TestResponse {
    app.post("/oauth/token").form(form).await
}

fn refresh_form(client_id: &str, refresh_token: &str) -> Vec<(String, String)> {
    [
        ("grant_type", "refresh_token"),
        ("client_id", client_id),
        ("refresh_token", refresh_token),
    ]
    .map(|(name, value)| (name.to_owned(), value.to_owned()))
    .to_vec()
}

async fn signed_up(app: &Application) -> (User, String) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;

    (owner, a_client(app).await)
}

async fn a_token_pair(app: &Application, owner: &User, client_id: &str) -> Value {
    let code = a_code(app, owner, client_id).await;

    exchange(app, code_form(client_id, &code, VERIFIER, REDIRECT_URI))
        .await
        .assert_ok()
        .json()
}

fn text(value: &Value, field: &str) -> String {
    value[field].as_str().expect("a string field").to_owned()
}

// AC-7
// GIVEN a registered client and an approved consent
// WHEN the code is exchanged with the right verifier and the refresh token is used
// THEN tokens are issued, the access token works, and refresh gives a new pair while the old access token stops
#[laravel::test]
async fn a_code_is_exchanged_and_a_refresh_rotates_the_pair(app: Application) {
    let (owner, client_id) = signed_up(&app).await;

    let first = a_token_pair(&app, &owner, &client_id).await;
    app.get("/api/me").token(text(&first, "access_token")).await.assert_ok();

    let second = exchange(&app, refresh_form(&client_id, &text(&first, "refresh_token")))
        .await
        .assert_ok()
        .json();

    app.get("/api/me")
        .token(text(&first, "access_token"))
        .await
        .assert_unauthorized();
    app.get("/api/me")
        .token(text(&second, "access_token"))
        .await
        .assert_ok();
}

// A refresh secret is not a bearer credential.
// GIVEN an OAuth connection from the code flow
// WHEN its refresh secret is sent as a key token to /api/me and /mcp
// THEN both answer 401
#[laravel::test]
async fn a_refresh_secret_sent_as_a_key_token_is_refused(app: Application) {
    let (owner, client_id) = signed_up(&app).await;
    let pair = a_token_pair(&app, &owner, &client_id).await;
    let as_key = text(&pair, "refresh_token").replacen("dr_refresh_", "dr_key_", 1);

    app.get("/api/me").token(as_key.clone()).await.assert_unauthorized();
    app.post("/mcp")
        .token(as_key)
        .json(json!({"jsonrpc": "2.0", "id": 1, "method": "ping"}))
        .header("accept", "application/json, text/event-stream")
        .await
        .assert_unauthorized();
}

// AC-8
// GIVEN an approved code
// WHEN the verifier does not match the S256 challenge
// THEN the token endpoint answers invalid_grant
#[laravel::test]
async fn a_wrong_verifier_is_invalid_grant(app: Application) {
    let (owner, client_id) = signed_up(&app).await;
    let code = a_code(&app, &owner, &client_id).await;

    exchange(&app, code_form(&client_id, &code, OTHER_VERIFIER, REDIRECT_URI))
        .await
        .assert_status(400)
        .assert_json(json!({ "error": "invalid_grant" }));
}

// AC-12
// GIVEN a request with code_challenge_method=plain
// WHEN it is authorized
// THEN the browser is redirected with error, state and iss, and consent refuses it the same way
#[laravel::test]
async fn plain_pkce_is_refused(app: Application) {
    let (owner, client_id) = signed_up(&app).await;
    let query = format!(
        "client_id={client_id}&redirect_uri={REDIRECT_URI}&response_type=code&code_challenge={CHALLENGE}&code_challenge_method=plain&state=xyz"
    );

    app.get(format!("/oauth/authorize?{query}"))
        .await
        .assert_redirect_contains("error=invalid_request")
        .assert_redirect_contains("state=xyz")
        .assert_redirect_contains("iss=");

    let mut params = authorize_params(&client_id);
    params["code_challenge_method"] = json!("plain");
    let response = consent(&app, &owner, params, true).await.assert_ok().json();
    assert!(text(&response, "redirect_url").contains("error=invalid_request"));
}

// AC-8
// GIVEN an approved code
// WHEN the redirect_uri at the token endpoint is a prefix or subpath of the registered one
// THEN it is invalid_grant, and authorize and consent refuse such a redirect_uri without redirecting
#[laravel::test]
async fn the_redirect_uri_must_match_exactly(app: Application) {
    let (owner, client_id) = signed_up(&app).await;
    let code = a_code(&app, &owner, &client_id).await;

    for uri in [format!("{REDIRECT_URI}/extra"), "http://127.0.0.1:8080/call".to_owned()] {
        exchange(&app, code_form(&client_id, &code, VERIFIER, &uri))
            .await
            .assert_status(400);

        let mut params = authorize_params(&client_id);
        params["redirect_uri"] = json!(uri);
        consent(&app, &owner, params, true).await.assert_status(400);
        app.get(format!(
            "/oauth/authorize?client_id={client_id}&redirect_uri={uri}&response_type=code"
        ))
        .await
        .assert_status(400)
        .assert_header_missing("location");
    }
}

// AC-8
// GIVEN a code already exchanged
// WHEN it is used a second time
// THEN it is invalid_grant and the tokens from the first use stop working
#[laravel::test]
async fn a_code_works_once_and_a_replay_revokes_its_tokens(app: Application) {
    let (owner, client_id) = signed_up(&app).await;
    let code = a_code(&app, &owner, &client_id).await;
    let form = code_form(&client_id, &code, VERIFIER, REDIRECT_URI);

    let tokens = exchange(&app, form.clone()).await.assert_ok().json();
    app.get("/api/me")
        .token(text(&tokens, "access_token"))
        .await
        .assert_ok();

    exchange(&app, form)
        .await
        .assert_status(400)
        .assert_json(json!({ "error": "invalid_grant" }));
    app.get("/api/me")
        .token(text(&tokens, "access_token"))
        .await
        .assert_unauthorized();
}

// AC-9
// GIVEN a rotated refresh token
// WHEN the old one is used within 30 seconds, then after, and a forged token is used on a live Connection
// THEN the race and the forgery are invalid_grant and change nothing, and the late reuse revokes the Connection
#[laravel::test]
async fn refresh_reuse_revokes_but_a_race_or_a_forgery_does_not(app: Application) {
    let (owner, client_id) = signed_up(&app).await;
    let first = a_token_pair(&app, &owner, &client_id).await;
    let old_refresh = text(&first, "refresh_token");
    let second = exchange(&app, refresh_form(&client_id, &old_refresh))
        .await
        .assert_ok()
        .json();
    let live_access = text(&second, "access_token");

    exchange(&app, refresh_form(&client_id, &old_refresh))
        .await
        .assert_status(400);
    let forged = format!("{}forged", &text(&second, "refresh_token")[..20]);
    exchange(&app, refresh_form(&client_id, &forged))
        .await
        .assert_status(400);
    app.get("/api/me").token(&live_access).await.assert_ok();

    let connections = Connection::query();
    update!(connections {
        rotated_at: laravel::now().minus(31.seconds())
    })
    .await
    .expect("an aged rotation");
    exchange(&app, refresh_form(&client_id, &old_refresh))
        .await
        .assert_status(400);
    app.get("/api/me").token(&live_access).await.assert_unauthorized();
}

// AC-8
// GIVEN a resource that is not the app or its /mcp
// WHEN it is sent to authorize, consent or the token endpoint
// THEN the answer is invalid_target
#[laravel::test]
async fn a_foreign_resource_is_invalid_target(app: Application) {
    let (owner, client_id) = signed_up(&app).await;
    let mut params = authorize_params(&client_id);
    params["resource"] = json!("https://evil.example/mcp");

    let redirect = consent(&app, &owner, params, true).await.assert_ok().json();
    assert!(text(&redirect, "redirect_url").contains("error=invalid_target"));

    let code = a_code(&app, &owner, &client_id).await;
    let mut form = code_form(&client_id, &code, VERIFIER, REDIRECT_URI);
    form.push(("resource".to_owned(), "https://evil.example/mcp".to_owned()));
    exchange(&app, form)
        .await
        .assert_status(400)
        .assert_json(json!({ "error": "invalid_target" }));
}

// AC-12
// GIVEN registration requests with bad redirect URIs
// WHEN they are posted
// THEN they are 400, and a loopback http redirect on any port is accepted
#[laravel::test]
async fn registration_caps_and_filters_redirect_uris(app: Application) {
    let too_long = format!("https://example.com/{}", "a".repeat(500));
    let rejected = [
        json!(["javascript:alert(1)"]),
        json!(["http://example.com/cb"]),
        json!(["https://example.com/cb#fragment"]),
        json!(["https://user:pass@example.com/cb"]),
        json!([too_long]),
        json!([]),
        json!([
            "https://a.example/1",
            "https://a.example/2",
            "https://a.example/3",
            "https://a.example/4",
            "https://a.example/5",
            "https://a.example/6"
        ]),
    ];

    for redirect_uris in rejected {
        app.post("/oauth/register")
            .json(json!({ "redirect_uris": redirect_uris }))
            .await
            .assert_status(400);
    }
    app.post("/oauth/register")
        .json(json!({ "redirect_uris": ["http://localhost:51234/cb", "http://[::1]:9/cb"] }))
        .await
        .assert_created();
    app.post("/oauth/register")
        .json(
            json!({ "redirect_uris": ["https://example.com/cb"], "token_endpoint_auth_method": "client_secret_basic" }),
        )
        .await
        .assert_status(400);
}

// AC-13
// GIVEN a Connection of one client
// WHEN a token is revoked with another client_id, with garbage, and with its own client_id
// THEN every answer is 200, and only the last one revokes
#[laravel::test]
async fn revoke_answers_200_and_only_revokes_the_owning_client(app: Application) {
    let (owner, client_id) = signed_up(&app).await;
    let other_client = a_client(&app).await;
    let tokens = a_token_pair(&app, &owner, &client_id).await;
    let access = text(&tokens, "access_token");

    for (token, client) in [
        (access.as_str(), other_client.as_str()),
        ("garbage", client_id.as_str()),
    ] {
        app.post("/oauth/revoke")
            .form([("token", token), ("client_id", client)])
            .await
            .assert_ok();
    }
    app.get("/api/me").token(&access).await.assert_ok();

    app.post("/oauth/revoke")
        .form([("token", access.as_str()), ("client_id", client_id.as_str())])
        .await
        .assert_ok();
    app.get("/api/me").token(&access).await.assert_unauthorized();
}

// GIVEN a cross-site consent write without the CSRF token
// WHEN it reaches /api/oauth/consent
// THEN it is 403
#[laravel::test(app = app_in_password_mode)]
async fn consent_without_a_csrf_token_is_refused(app: Application) {
    let (owner, client_id) = signed_up(&app).await;

    app.post("/api/oauth/consent")
        .header("sec-fetch-site", "cross-site")
        .json(json!({ "request": authorize_params(&client_id), "workspace": "acme", "scope": "write", "allow": true }))
        .acting_as(&owner)
        .await
        .assert_status(403)
        .assert_header("x-csrf-error", "token-mismatch");
}

// GIVEN a workspace the person does not belong to
// WHEN they consent for it
// THEN it is 404 and no code is issued
#[laravel::test]
async fn consent_for_a_foreign_workspace_is_404(app: Application) {
    let (_, client_id) = signed_up(&app).await;
    let stranger = a_user("stranger@example.com").await;

    consent(&app, &stranger, authorize_params(&client_id), true)
        .await
        .assert_status(404);
}
