#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use std::collections::BTreeMap;

use app::actions::mcp_runner::report_mcp_status;
use app::actions::mcp_servers::{ListMcpServerTools, fetch_tools, queue_mcp_server_listings, record_listing};
use app::models::{McpAuthKind, McpCredentials, McpServer, McpServerStatus, McpServerTool, User, Workspace};
use app::runner::RunnerKey;
use axum::Router;
use axum::body::Bytes;
use axum::http::StatusCode;
use axum::http::header::{CONTENT_TYPE, WWW_AUTHENTICATE};
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use denrei_client::Client;
use denrei_client::protocol::{McpStatus, McpStatusKind};
use http::a_workspace_with_member;
use laravel::model::create;
use laravel::queue;
use laravel::testing::prelude::*;
use serde_json::{Value, json};
use tokio::net::TcpListener;

const SERVERS_URL: &str = "/api/workspaces/acme/mcp-servers";

/// Answers the MCP handshake and `tools/list` in plain JSON, or 401 to everything.
async fn fake_mcp_server(tools: Value, is_unauthorized: bool) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let url = format!("http://{}/mcp", listener.local_addr().expect("an address"));
    let app = Router::new().route(
        "/mcp",
        post(move |body: Bytes| {
            let tools = tools.clone();
            async move { answer(&body, &tools, is_unauthorized) }
        }),
    );
    tokio::spawn(async move { axum::serve(listener, app).await });

    url
}

fn answer(body: &[u8], tools: &Value, is_unauthorized: bool) -> Response {
    if is_unauthorized {
        return (StatusCode::UNAUTHORIZED, [(WWW_AUTHENTICATE, "Bearer")]).into_response();
    }
    let body: Value = serde_json::from_slice(body).unwrap_or(Value::Null);
    let result = match body["method"].as_str() {
        Some("initialize") => json!({
            "protocolVersion": "2025-03-26",
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "fake", "version": "1" },
        }),
        Some("tools/list") => json!({ "tools": tools }),
        Some("notifications/initialized") => return StatusCode::ACCEPTED.into_response(),
        _ => {
            let error = json!({ "jsonrpc": "2.0", "id": body["id"], "error": { "code": -32601, "message": "Method not found" } });
            return ([(CONTENT_TYPE, "application/json")], error.to_string()).into_response();
        }
    };
    let reply = json!({ "jsonrpc": "2.0", "id": body["id"], "result": result });

    ([(CONTENT_TYPE, "application/json")], reply.to_string()).into_response()
}

fn three_tools() -> Value {
    json!([
        { "name": "read", "description": "Reads\nfiles\u{202e}", "inputSchema": { "type": "object" },
          "annotations": { "readOnlyHint": true } },
        { "name": "write", "description": "Writes", "inputSchema": { "type": "object" } },
        { "name": "sh\u{200b}ell", "description": "Hidden", "inputSchema": { "type": "object" } },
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

// GIVEN a server that is not waiting for its first connection
// WHEN the daily schedule runs
// THEN a listing is queued for it
#[laravel::test]
async fn the_schedule_queues_a_listing_for_a_server(_app: Application) {
    let queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    a_server_row(&workspace, &member, "https://mcp.example.com/mcp", false).await;

    queue_mcp_server_listings().await.expect("a scan");

    queue.assert_pushed::<ListMcpServerTools>();
}

// GIVEN a server with 3 tools
// AND a fourth tool whose name hides a zero-width space
// WHEN a member adds it and the queued listing runs
// THEN it starts as not_connected
// AND after the listing its 3 tools are stored, and the tool with the hidden character is skipped, with their hints and its status is Connected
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
    assert_eq!(created["status"], "not_connected");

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
        .assert_status(204);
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

// GIVEN a headers server that is Unreachable
// WHEN a runner reports that the server refused the headers
// THEN the status is Reconnect needed
#[laravel::test]
async fn a_refused_headers_server_that_was_unreachable_needs_a_reconnect(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let server = create!(McpServer {
        workspace_id: workspace.id,
        name: "GitHub",
        handle: "github",
        url: "https://mcp.example.com/mcp",
        auth_kind: McpAuthKind::Headers,
        credentials: Some(McpCredentials::Headers {
            headers: [("x-api-key".to_owned(), "s3cret".to_owned())].into(),
        }),
        status: McpServerStatus::Unreachable,
        created_by: member.id,
    })
    .await
    .expect("a server");
    let key = RunnerKey {
        workspace_id: workspace.id,
        user_id: member.id,
    };
    let status = McpStatus {
        handle: "github".to_owned(),
        kind: McpStatusKind::AuthFailed,
        revision: 0,
        error: String::new(),
    };

    report_mcp_status(&key, status).await.expect("a report");

    assert_eq!(reloaded(&server).await.status, McpServerStatus::ReconnectNeeded);
}
