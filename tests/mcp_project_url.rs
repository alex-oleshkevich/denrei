#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared MCP helpers are used by other test files")]
#[path = "common/mcp.rs"]
mod mcp;

use app::actions::oauth::app_url;
use http::a_project;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde_json::Value;

const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const REDIRECT_URI: &str = "http://127.0.0.1:8080/callback";

fn text(value: &Value, field: &str) -> String {
    value[field].as_str().expect("a string field").to_owned()
}

async fn a_key(app: &Application, only_web: bool) -> String {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(app, "acme", &owner, "PAY").await;
    let web = text(&a_project(app, "acme", &owner, "WEB").await, "project_id");
    let body = if only_web {
        json!({ "name": "CI", "scope": "write", "project_ids": [web] })
    } else {
        json!({ "name": "CI", "scope": "write" })
    };

    text(
        &app.post("/api/workspaces/acme/connections")
            .json(body)
            .acting_as(&owner)
            .await
            .assert_created()
            .json(),
        "token",
    )
}

async fn call(app: &Application, path: &str, token: &str) -> TestResponse {
    app.post(path)
        .token(token)
        .json(json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": { "name": "project_list", "arguments": {} },
        }))
        .header("accept", mcp::ACCEPT)
        .header("mcp-protocol-version", mcp::LEGACY_VERSION)
        .header("mcp-method", "tools/call")
        .await
}

async fn keys_at(app: &Application, path: &str, token: &str) -> Vec<String> {
    let reply: Value = call(app, path, token).await.assert_ok().json();

    reply["result"]["structuredContent"]["projects"]
        .as_array()
        .expect("projects")
        .iter()
        .map(|project| text(project, "key"))
        .collect()
}

// GIVEN a token that allows every project
// WHEN it calls /mcp/PAY, /mcp/pay and /mcp
// THEN the first two list PAY only and /mcp lists both
#[laravel::test]
async fn a_project_url_limits_the_call_to_that_project(app: Application) {
    let token = a_key(&app, false).await;

    assert_eq!(keys_at(&app, "/mcp/PAY", &token).await, ["PAY"]);
    assert_eq!(keys_at(&app, "/mcp/pay", &token).await, ["PAY"]);
    assert_eq!(keys_at(&app, "/mcp", &token).await.len(), 2);
}

// GIVEN a token limited to WEB
// WHEN it calls /mcp/PAY
// THEN 401 naming the PAY resource metadata, so the client signs in again for PAY
// AND /mcp/WEB works
#[laravel::test]
async fn a_project_url_cannot_widen_the_token(app: Application) {
    let token = a_key(&app, true).await;

    let response = call(&app, "/mcp/PAY", &token).await;

    response.assert_unauthorized();
    assert_eq!(
        response.headers()["www-authenticate"],
        format!(
            r#"Bearer resource_metadata="{}/.well-known/oauth-protected-resource/mcp/PAY""#,
            app_url()
        )
    );
    assert_eq!(keys_at(&app, "/mcp/WEB", &token).await, ["WEB"]);
}

// GIVEN a token
// WHEN it calls /mcp/NOPE or /mcp/1
// THEN the unknown key answers 401 like a project outside the token, and the malformed one 404
#[laravel::test]
async fn an_unknown_key_answers_401_and_a_malformed_one_404(app: Application) {
    let token = a_key(&app, false).await;

    call(&app, "/mcp/NOPE", &token).await.assert_unauthorized();
    call(&app, "/mcp/1", &token).await.assert_not_found();
}

// GIVEN no token
// WHEN POST /mcp/PAY
// THEN 401 naming the per-project resource metadata
// AND /mcp keeps its challenge
#[laravel::test]
async fn a_project_url_without_a_token_names_its_own_resource(app: Application) {
    let response = app.post("/mcp/PAY").json(json!({})).await;
    let plain = app.post("/mcp").json(json!({})).await;
    response.assert_unauthorized();
    plain.assert_unauthorized();

    assert_eq!(
        response.headers()["www-authenticate"],
        format!(
            r#"Bearer resource_metadata="{}/.well-known/oauth-protected-resource/mcp/PAY""#,
            app_url()
        )
    );
    assert_eq!(
        plain.headers()["www-authenticate"],
        format!(
            r#"Bearer resource_metadata="{}/.well-known/oauth-protected-resource/mcp""#,
            app_url()
        )
    );
}

// GIVEN the discovery URL for PAY
// WHEN it is fetched
// THEN the resource is {app}/mcp/PAY
// AND a malformed key answers 404
#[laravel::test]
async fn discovery_names_the_project_resource(app: Application) {
    let metadata: Value = app
        .get("/.well-known/oauth-protected-resource/mcp/PAY")
        .await
        .assert_ok()
        .json();

    assert_eq!(metadata["resource"], format!("{}/mcp/PAY", app_url()));
    app.get("/.well-known/oauth-protected-resource/mcp/1")
        .await
        .assert_not_found();
}

// GIVEN a registered client
// WHEN consent carries the resource {app}/mcp/PAY, or {app}/mcp/1
// THEN the first redirects with a code and the second with invalid_target
#[laravel::test]
async fn consent_accepts_a_project_resource(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let client_id = text(
        &app.post("/oauth/register")
            .json(json!({ "client_name": "Claude Code", "redirect_uris": [REDIRECT_URI] }))
            .await
            .assert_created()
            .json(),
        "client_id",
    );
    let consent = |resource: String| {
        app.post("/api/oauth/consent")
            .json(json!({
                "request": {
                    "client_id": client_id,
                    "redirect_uri": REDIRECT_URI,
                    "response_type": "code",
                    "code_challenge": CHALLENGE,
                    "code_challenge_method": "S256",
                    "resource": resource,
                },
                "workspace": "acme",
                "scope": "write",
                "allow": true,
            }))
            .acting_as(&owner)
    };

    let accepted: Value = consent(format!("{}/mcp/PAY", app_url())).await.assert_ok().json();
    let refused: Value = consent(format!("{}/mcp/1", app_url())).await.assert_ok().json();

    assert!(text(&accepted, "redirect_url").contains("code="));
    assert!(text(&refused, "redirect_url").contains("invalid_target"));
}
