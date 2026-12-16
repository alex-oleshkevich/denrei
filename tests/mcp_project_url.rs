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
