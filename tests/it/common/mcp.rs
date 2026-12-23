use laravel::testing::prelude::*;
use serde_json::Value;

pub const ACCEPT: &str = "application/json, text/event-stream";
pub const LEGACY_VERSION: &str = "2025-11-25";
pub const STATELESS_VERSION: &str = "2026-07-28";

pub async fn rpc(app: &Application, token: &str, version: &str, method: &str, params: Value) -> Value {
    let mut params = params;
    if version == STATELESS_VERSION {
        params["_meta"] = json!({
            "io.modelcontextprotocol/protocolVersion": version,
            "io.modelcontextprotocol/clientInfo": { "name": "test", "version": "1.0.0" },
            "io.modelcontextprotocol/clientCapabilities": {},
        });
    }

    app.post("/mcp")
        .token(token)
        .json(json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }))
        .header("accept", ACCEPT)
        .header("mcp-protocol-version", version)
        .header("mcp-method", method)
        .await
        .assert_ok()
        .json()
}

pub async fn tool(app: &Application, token: &str, name: &str, arguments: Value) -> Value {
    let reply = rpc(
        app,
        token,
        LEGACY_VERSION,
        "tools/call",
        json!({ "name": name, "arguments": arguments }),
    )
    .await;

    reply["result"].clone()
}

pub fn tool_names(reply: &Value) -> Vec<&str> {
    reply["result"]["tools"]
        .as_array()
        .expect("tools")
        .iter()
        .map(|tool| tool["name"].as_str().expect("a name"))
        .collect()
}

pub fn failure_text(result: &Value) -> &str {
    assert_eq!(result["isError"], true, "{result}");

    result["content"][0]["text"].as_str().expect("a message")
}
