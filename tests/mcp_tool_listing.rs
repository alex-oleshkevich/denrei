#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use app::actions::mcp_servers::{ListMcpServerTools, fetch_tools, list_mcp_server_tools, record_listing};
use app::models::{McpAuthKind, McpServer, McpServerStatus, McpServerTool, User, Workspace};
use denrei_client::reqwest::Client;
use http::a_workspace_with_member;
use laravel::model::create;
use laravel::queue;
use laravel::testing::prelude::*;
use roster::a_user;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const SERVERS_URL: &str = "/api/workspaces/acme/mcp-servers";

#[expect(deprecated, reason = "the only ring provider rustls 0.23.48 offers")]
fn install_crypto_provider() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

/// Answers the MCP handshake and `tools/list` in plain JSON, or 401 to everything.
async fn fake_mcp_server(tools: Value, is_unauthorized: bool) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let url = format!("http://{}/mcp", listener.local_addr().expect("an address"));

    tokio::spawn(async move {
        loop {
            let (stream, _) = listener.accept().await.expect("a connection");
            tokio::spawn(answer(stream, tools.clone(), is_unauthorized));
        }
    });

    url
}

async fn answer(mut stream: TcpStream, tools: Value, is_unauthorized: bool) {
    let mut received = Vec::new();
    let mut chunk = [0; 4096];
    let (head_length, length) = loop {
        let read = stream.read(&mut chunk).await.expect("a read");
        received.extend_from_slice(&chunk[..read]);
        let text = String::from_utf8_lossy(&received).into_owned();
        if let Some(head_length) = text.find("\r\n\r\n") {
            let length = text[..head_length]
                .to_lowercase()
                .lines()
                .find_map(|line| {
                    line.strip_prefix("content-length: ")
                        .map(|value| value.trim().parse().unwrap_or(0))
                })
                .unwrap_or(0);
            if received.len() >= head_length + 4 + length {
                break (head_length + 4, length);
            }
        }
        assert!(read > 0, "the client closed early");
    };
    let is_post = received.starts_with(b"POST");
    let body: Value = serde_json::from_slice(&received[head_length..head_length + length]).unwrap_or(Value::Null);
    let id = body["id"].clone();

    let result = match body["method"].as_str() {
        _ if is_unauthorized => None,
        Some("initialize") => Some(json!({
            "protocolVersion": "2025-03-26",
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "fake", "version": "1" },
        })),
        Some("tools/list") => Some(json!({ "tools": tools })),
        _ => None,
    };
    let reply = match (is_unauthorized, is_post, result, body["method"].as_str()) {
        (true, ..) => "HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Bearer\r\nContent-Length: 0\r\n\r\n".to_owned(),
        (_, false, ..) => "HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\n\r\n".to_owned(),
        (_, _, Some(result), _) => json_reply(json!({ "jsonrpc": "2.0", "id": id, "result": result })),
        (_, _, None, Some("notifications/initialized")) => {
            "HTTP/1.1 202 Accepted\r\nContent-Length: 0\r\n\r\n".to_owned()
        }
        _ => json_reply(
            json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": "Method not found" } }),
        ),
    };
    stream.write_all(reply.as_bytes()).await.expect("a write");
}

fn json_reply(body: Value) -> String {
    let body = body.to_string();

    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    )
}

fn three_tools() -> Value {
    json!([
        { "name": "read", "description": "Reads\nfiles\u{202e}", "inputSchema": { "type": "object" },
          "annotations": { "readOnlyHint": true } },
        { "name": "write", "description": "Writes", "inputSchema": { "type": "object" } },
        { "name": "delete", "description": "Deletes", "inputSchema": { "type": "object" },
          "annotations": { "destructiveHint": true } },
    ])
}

async fn a_server_row(workspace: &Workspace, user: &User, url: &str, all_tools: bool) -> McpServer {
    create!(McpServer {
        workspace_id: workspace.id,
        name: "GitHub",
        handle: "github",
        url,
        auth_kind: McpAuthKind::None,
        all_tools,
        status: McpServerStatus::Unreachable,
        created_by: user.id,
    })
    .await
    .expect("a server")
}

async fn stored_tools(server: &McpServer) -> Vec<McpServerTool> {
    McpServerTool::query()
        .filter(McpServerTool::mcp_server_id.eq(server.id))
        .order_by(McpServerTool::name.asc())
        .get()
        .await
        .expect("tools")
}

async fn reloaded(server: &McpServer) -> McpServer {
    McpServer::find(server.id).await.expect("a query").expect("the server")
}

// GIVEN a server with 3 tools
// WHEN a member adds it and the queued listing runs
// THEN its 3 tools are stored with their hints and its status is Connected
#[laravel::test]
async fn adding_a_server_stores_its_tools_and_connects(app: Application) {
    let queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let body =
        json!({ "name": "GitHub", "handle": "github", "url": "https://mcp.example.com/mcp", "auth_kind": "none" });
    let created = app
        .post(SERVERS_URL)
        .json(body)
        .acting_as(&member)
        .await
        .assert_created()
        .json();
    queue.assert_pushed::<ListMcpServerTools>();
    let server = McpServer::first_where(McpServer::workspace_id.eq(workspace.id))
        .await
        .expect("a query")
        .expect("the server");
    assert_eq!(created["mcp_server_id"], server.id.to_string());

    let url = fake_mcp_server(three_tools(), false).await;
    let listed = fetch_tools(&Client::new(), &url, &BTreeMap::new())
        .await
        .expect("a listing");
    record_listing(&server, Ok(listed)).await.expect("recorded");

    let tools = stored_tools(&server).await;
    let names: Vec<_> = tools.iter().map(|tool| tool.name.as_str()).collect();
    assert_eq!(names, ["delete", "read", "write"]);
    assert!(tools.iter().all(|tool| tool.is_enabled));
    assert!(tools[0].is_destructive && tools[1].is_read_only && !tools[2].is_read_only);
    assert_eq!(tools[1].description, "Reads\nfiles");
    let server = reloaded(&server).await;
    assert_eq!(server.status, McpServerStatus::Connected);
    assert!(server.tools_listed_at.is_some() && server.last_error.is_none());
}

// GIVEN a server in manual mode with the tools read and old
// WHEN a listing finds the new tool write, drops old and changes the description of read
// THEN write is off, read stays on with its new description and old is gone
#[laravel::test]
async fn a_new_tool_of_a_manual_server_is_off(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let server = a_server_row(&workspace, &member, "https://mcp.example.com/mcp", false).await;
    for name in ["read", "old"] {
        create!(McpServerTool {
            mcp_server_id: server.id,
            name,
            description: "Before",
            is_read_only: false,
            is_destructive: false,
            is_enabled: true,
        })
        .await
        .expect("a tool");
    }
    let url = fake_mcp_server(
        json!([
            { "name": "read", "description": "After", "inputSchema": { "type": "object" } },
            { "name": "write", "description": "Writes", "inputSchema": { "type": "object" } },
        ]),
        false,
    )
    .await;

    let listed = fetch_tools(&Client::new(), &url, &BTreeMap::new())
        .await
        .expect("a listing");
    record_listing(&server, Ok(listed)).await.expect("recorded");

    let tools = stored_tools(&server).await;
    let summary: Vec<_> = tools
        .iter()
        .map(|tool| (tool.name.as_str(), tool.description.as_str(), tool.is_enabled))
        .collect();
    assert_eq!(summary, [("read", "After", true), ("write", "Writes", false)]);
}

// GIVEN a server that answers 401
// WHEN a member clicks Refresh and the listing runs
// THEN the status is Reconnect needed with a short message of ours
#[laravel::test]
async fn a_server_that_answers_401_needs_a_reconnect(app: Application) {
    let queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let server = a_server_row(&workspace, &member, "https://mcp.example.com/mcp", true).await;
    app.post(format!("{SERVERS_URL}/{}/refresh", server.id))
        .acting_as(&member)
        .await
        .assert_status(202);
    queue.assert_pushed_where::<ListMcpServerTools>(|job| job.mcp_server_id == server.id);

    let url = fake_mcp_server(json!([]), true).await;
    let failure = fetch_tools(&Client::new(), &url, &BTreeMap::new())
        .await
        .expect_err("a failure");
    record_listing(&server, Err(failure)).await.expect("recorded");

    let server = reloaded(&server).await;
    assert_eq!(server.status, McpServerStatus::ReconnectNeeded);
    assert!(server.last_error.is_some_and(|message| message.len() <= 500));
}

// GIVEN a server of another workspace
// WHEN a member refreshes it through their own workspace
// THEN the reply is 404 and nothing is queued
#[laravel::test]
async fn refreshing_a_server_of_another_workspace_is_404(app: Application) {
    let queue = queue::fake();
    let (_, member) = a_workspace_with_member().await;
    let outsider = a_user("outsider@example.com").await;
    let other = create!(Workspace {
        name: "Globex",
        slug: "globex"
    })
    .await
    .expect("a workspace");
    let foreign = a_server_row(&other, &outsider, "https://mcp.example.com/mcp", true).await;

    app.post(format!("{SERVERS_URL}/{}/refresh", foreign.id))
        .acting_as(&member)
        .await
        .assert_not_found();

    queue.assert_nothing_pushed();
}

// GIVEN a URL whose host resolves to 127.0.0.1
// WHEN a listing runs
// THEN no request reaches it and the status is Unreachable
#[laravel::test]
async fn a_host_that_resolves_to_loopback_is_not_contacted(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let connections = Arc::new(AtomicUsize::new(0));
    let counted = connections.clone();
    let port = listener.local_addr().expect("an address").port();
    tokio::spawn(async move {
        while listener.accept().await.is_ok() {
            counted.fetch_add(1, Ordering::SeqCst);
        }
    });
    let server = a_server_row(&workspace, &member, &format!("https://localhost:{port}/mcp"), true).await;
    let ip_literal = create!(McpServer {
        workspace_id: workspace.id,
        name: "Literal",
        handle: "literal",
        url: format!("https://2130706433:{port}/mcp"),
        auth_kind: McpAuthKind::None,
        status: McpServerStatus::Connected,
        created_by: member.id,
    })
    .await
    .expect("a server");

    for server in [&server, &ip_literal] {
        list_mcp_server_tools(server.id).await.expect("a listing");
        assert_eq!(reloaded(server).await.status, McpServerStatus::Unreachable);
    }

    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(connections.load(Ordering::SeqCst), 0);
}

// GIVEN a server with 3 tools, one with a bidi character in its description
// WHEN its tools are fetched
// THEN the 3 tools come back with their hints and a clean description
#[tokio::test]
async fn fetching_lists_every_tool_with_its_hints() {
    install_crypto_provider();
    let url = fake_mcp_server(three_tools(), false).await;

    let tools = fetch_tools(&Client::new(), &url, &BTreeMap::new())
        .await
        .expect("a listing");

    let summary: Vec<_> = tools
        .iter()
        .map(|tool| {
            (
                tool.name.as_str(),
                tool.description.as_str(),
                tool.is_read_only,
                tool.is_destructive,
            )
        })
        .collect();
    assert_eq!(
        summary,
        [
            ("delete", "Deletes", false, true),
            ("read", "Reads\nfiles", true, false),
            ("write", "Writes", false, false),
        ]
    );
}

// GIVEN a server that answers 401
// WHEN its tools are fetched
// THEN the failure is Reconnect needed
#[tokio::test]
async fn fetching_from_a_server_that_answers_401_asks_for_a_reconnect() {
    install_crypto_provider();
    let url = fake_mcp_server(json!([]), true).await;

    let failure = fetch_tools(&Client::new(), &url, &BTreeMap::new())
        .await
        .expect_err("a failure");

    assert_eq!(failure.status, McpServerStatus::ReconnectNeeded);
}
