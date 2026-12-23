use serde_json::{Value, json};
use tokio::net::TcpListener;
use tokio::sync::mpsc::unbounded_channel;

use super::fake_http::{FakeHttp, JSON_HEADER, read_request, respond};

/// A plain-JSON MCP upstream listing `tools`; every `tools/call` answers "A<U+202E>B". With `is_unauthorized` it answers 401 to everything but requests that carry "Bearer rotated".
pub async fn fake_mcp(tools: Value, is_unauthorized: bool) -> FakeHttp {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/mcp", listener.local_addr().unwrap());
    let (sender, requests) = unbounded_channel();

    tokio::spawn(async move {
        loop {
            let (mut stream, _) = listener.accept().await.unwrap();
            let (tools, sender) = (tools.clone(), sender.clone());
            tokio::spawn(async move {
                let request = read_request(&mut stream).await;
                let (status, headers, body) = mcp_answer(&request, &tools, is_unauthorized);
                let _ = sender.send(request);
                respond(&mut stream, status, headers, &body).await;
            });
        }
    });

    FakeHttp { url, requests }
}

fn mcp_answer(request: &str, tools: &Value, is_unauthorized: bool) -> (u16, &'static str, String) {
    if is_unauthorized && !request.to_ascii_lowercase().contains("bearer rotated") {
        return (401, "WWW-Authenticate: Bearer\r\n", String::new());
    }
    if !request.starts_with("POST ") {
        return (405, "", String::new());
    }

    let body: Value = serde_json::from_str(request.split_once("\r\n\r\n").unwrap().1).unwrap();
    let result = match body["method"].as_str() {
        Some("initialize") => json!({
            "protocolVersion": "2025-03-26",
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "fake", "version": "1" },
        }),
        Some("tools/list") => json!({ "tools": tools }),
        Some("tools/call") => json!({ "content": [{ "type": "text", "text": "A\u{202E}B" }] }),
        _ => return (202, "", String::new()),
    };
    let reply = json!({ "jsonrpc": "2.0", "id": body["id"], "result": result });

    (200, JSON_HEADER, reply.to_string())
}
