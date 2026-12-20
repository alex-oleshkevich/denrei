#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the fake MCP server needs only part of these helpers")]
#[path = "../client/tests/common/fake_http.rs"]
mod fake_http;

#[path = "../client/tests/common/fake_mcp.rs"]
mod fake_mcp;

use app::actions::mcp_runner::report_mcp_status;
use app::actions::mcp_servers::{ListMcpServerTools, queue_mcp_server_listings};
use app::models::{McpAuthKind, McpCredentials, McpServer, McpServerStatus, McpServerTool, User, Workspace};
use app::runner::RunnerKey;
use denrei_client::protocol::{McpStatus, McpStatusKind};
use fake_mcp::fake_mcp;
use http::{a_workspace_with_member, allow_http_urls, app_allowing_private_urls};
use laravel::model::{create, update};
use laravel::queue;
use laravel::testing::prelude::*;
use serde_json::{Value, json};

const SERVERS_URL: &str = "/api/workspaces/acme/mcp-servers";

/// Answers the MCP handshake and `tools/list` in plain JSON, or 401 to everything.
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
    allow_http_urls().await;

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

async fn run_listing(app: &Application, server: &McpServer) {
    app.job(ListMcpServerTools {
        mcp_server_id: server.id,
        after_refresh: false,
    })
    .await
    .assert_succeeded();
}

async fn reloaded(server: &McpServer) -> McpServer {
    McpServer::find(server.id).await.expect("a query").expect("the server")
}

// GIVEN a server with 3 tools
// AND a fourth tool whose name hides a zero-width space
// WHEN a member adds a server that needs no sign-in, and the daily schedule queues its listing and the job runs
// THEN it starts as connected
// AND after the listing its 3 tools are stored, and the tool with the hidden character is skipped, with their hints
#[laravel::test(app = app_allowing_private_urls)]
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
    let mut server = McpServer::first_where(McpServer::workspace_id.eq(workspace.id))
        .await
        .expect("a query")
        .expect("the server");
    assert_eq!(created["mcp_server_id"], server.id.to_string());
    assert_eq!(created["status"], "connected");

    allow_http_urls().await;
    let url = fake_mcp(three_tools(), false).await.url;
    update!(server { url }).await.expect("a fake address");
    queue_mcp_server_listings().await.expect("a scan");
    queue.assert_pushed_times::<ListMcpServerTools>(2);
    run_listing(&app, &server).await;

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
#[laravel::test(app = app_allowing_private_urls)]
async fn a_new_tool_of_a_manual_server_is_off(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let url = fake_mcp(
        json!([
            { "name": "read", "description": "After", "inputSchema": { "type": "object" } },
            { "name": "write", "description": "Writes", "inputSchema": { "type": "object" } },
        ]),
        false,
    )
    .await
    .url;
    let server = a_server_row(&workspace, &member, &url, false).await;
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

    run_listing(&app, &server).await;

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
#[laravel::test(app = app_allowing_private_urls)]
async fn a_server_that_answers_401_needs_a_reconnect(app: Application) {
    let queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let url = fake_mcp(json!([]), true).await.url;
    let server = a_server_row(&workspace, &member, &url, true).await;
    app.post(format!("{SERVERS_URL}/{}/refresh", server.id))
        .acting_as(&member)
        .await
        .assert_status(204);
    queue.assert_pushed_where::<ListMcpServerTools>(|job| job.mcp_server_id == server.id);

    run_listing(&app, &server).await;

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
