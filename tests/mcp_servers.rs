#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::connections::create_api_key;
use app::actions::mcp_runner::report_mcp_status;
use app::actions::members::lock_workspace;
use app::models::{McpServer, McpServerStatus, McpServerTool, User, UserKind, Workspace};
use app::runner::RunnerKey;
use app::sync::{Action, Change, record_change};
use denrei_client::protocol::{McpStatus, McpStatusKind};
use http::{a_project, a_workspace_with_member, an_api_key};
use laravel::db;
use laravel::model::create;
use laravel::queue;
use laravel::testing::prelude::*;
use roster::{a_user, join, last_sync_id};
use serde_json::{Value, json};

const SERVERS_URL: &str = "/api/workspaces/acme/mcp-servers";

fn server_url(mcp_server_id: &Value) -> String {
    format!("{SERVERS_URL}/{}", mcp_server_id.as_str().expect("a server id"))
}

async fn a_server_row(workspace: &Workspace, user: &User, handle: &str) -> McpServer {
    create!(McpServer {
        workspace_id: workspace.id,
        name: handle,
        handle,
        url: "https://mcp.example.com/mcp",
        auth_kind: app::models::McpAuthKind::None,
        status: McpServerStatus::Connected,
        created_by: user.id,
    })
    .await
    .expect("a server")
}

// GIVEN a member
// WHEN they create a server with the secret header x-api-key
// THEN the server is listed with the header name and without its value
// AND the stored credentials hold no plain text
// AND moving the server to another URL without new headers is refused
#[laravel::test]
async fn a_secret_header_is_stored_encrypted_and_never_returned(app: Application) {
    let _queue = queue::fake();
    let (_, member) = a_workspace_with_member().await;
    let body = json!({
        "name": "GitHub",
        "handle": "github",
        "url": "https://mcp.example.com/mcp",
        "auth_kind": "headers",
        "headers": [{ "name": "X-Api-Key", "value": "s3cret-value" }],
    });

    let created = app
        .post(SERVERS_URL)
        .json(body)
        .acting_as(&member)
        .await
        .assert_created()
        .text();
    let mcp_server_id = serde_json::from_str::<Value>(&created).expect("json")["mcp_server_id"].clone();
    app.patch(server_url(&mcp_server_id))
        .json(json!({ "url": "https://other.example.com/mcp" }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["headers"]);
    let listed = app.get(SERVERS_URL).acting_as(&member).await.assert_ok().text();

    for reply in [created, listed] {
        assert!(reply.contains("x-api-key") && !reply.contains("s3cret-value"));
    }
    let stored = db::query!("SELECT credentials FROM mcp_servers")
        .scalar::<String>()
        .await
        .expect("a query")
        .expect("credentials");
    assert!(!stored.contains("s3cret-value") && !stored.contains("x-api-key"));
}

// GIVEN an API key and an agent's token
// WHEN each calls the MCP servers endpoints
// THEN every reply is 401
#[laravel::test]
async fn an_api_key_or_agent_token_is_refused(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let agent = create!(User {
        name: "Builder",
        email: "builder@agents.invalid",
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    join(&workspace, &agent, "member").await;
    let (_, agent_token) = create_api_key(workspace.id, agent.id, "agent", "write", None, None)
        .await
        .expect("an agent token");
    let server = a_server_row(&workspace, &member, "github").await;

    for token in [an_api_key(&app, &member, "write").await, agent_token] {
        app.get(SERVERS_URL).token(&token).await.assert_unauthorized();
        app.post(SERVERS_URL)
            .token(&token)
            .json(json!({ "name": "A", "handle": "a", "url": "https://mcp.example.com", "auth_kind": "none" }))
            .await
            .assert_unauthorized();
        app.get(format!("{SERVERS_URL}/{}", server.id))
            .token(&token)
            .await
            .assert_unauthorized();
        app.patch(format!("{SERVERS_URL}/{}", server.id))
            .token(&token)
            .json(json!({ "name": "B" }))
            .await
            .assert_unauthorized();
        app.delete(format!("{SERVERS_URL}/{}", server.id))
            .token(&token)
            .await
            .assert_unauthorized();
    }
    app.assert_database_count("mcp_servers", 1).await;
}

// GIVEN a server of workspace "globex"
// WHEN a member of "acme" shows, updates or deletes it through their own workspace
// THEN every reply is 404 and the server is unchanged
#[laravel::test]
async fn a_server_of_another_workspace_is_404(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let outsider = a_user("outsider@example.com").await;
    let other = create!(Workspace {
        name: "Globex",
        slug: "globex"
    })
    .await
    .expect("a workspace");
    let foreign = a_server_row(&other, &outsider, "github").await;
    let url = format!("{SERVERS_URL}/{}", foreign.id);

    app.get(&url).acting_as(&member).await.assert_not_found();
    app.patch(&url)
        .json(json!({ "name": "Taken" }))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.delete(&url).acting_as(&member).await.assert_not_found();
    app.get("/api/workspaces/globex/mcp-servers")
        .acting_as(&member)
        .await
        .assert_not_found();
    let unchanged = McpServer::find(foreign.id).await.expect("a query").expect("the server");
    assert_eq!(unchanged.name, "github");
}

// GIVEN a member
// WHEN they create a server with the handle denrei, a duplicate handle, an http:// URL or https://10.0.0.5
// THEN each reply is 422 on the offending field and nothing more is written
#[laravel::test]
async fn an_unsafe_or_reserved_server_is_refused(app: Application) {
    let _queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    a_server_row(&workspace, &member, "github").await;
    let cases = [
        ("denrei", "https://mcp.example.com", "handle"),
        ("github", "https://mcp.example.com", "handle"),
        ("plain", "http://mcp.example.com", "url"),
        ("direct", "https://10.0.0.5", "url"),
        ("shout", "HTTPS://mcp.example.com", "url"),
    ];

    for (handle, url, field) in cases {
        app.post(SERVERS_URL)
            .json(json!({ "name": "A", "handle": handle, "url": url, "auth_kind": "none" }))
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }
    app.assert_database_count("mcp_servers", 1).await;
}

// GIVEN a server in automatic mode with 3 tools that are off
// WHEN a member chooses tools
// THEN all_tools is false and the 3 tools are on
// AND exposing all tools sets all_tools back to true
#[laravel::test]
async fn choosing_tools_turns_every_current_tool_on(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let server = a_server_row(&workspace, &member, "github").await;
    for name in ["read", "write", "delete"] {
        create!(McpServerTool {
            mcp_server_id: server.id,
            name,
            description: "",
            is_read_only: false,
            is_destructive: false,
            is_enabled: false,
        })
        .await
        .expect("a tool");
    }
    let url = format!("{SERVERS_URL}/{}", server.id);

    let chosen = app
        .patch(&url)
        .json(json!({ "all_tools": false }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert_eq!(chosen["all_tools"], false);
    let tools = chosen["tools"].as_array().expect("tools");
    assert!(tools.len() == 3 && tools.iter().all(|tool| tool["is_enabled"] == true));

    let switched = app
        .patch(&url)
        .json(json!({ "tools": [{ "tool_id": tools[0]["tool_id"], "is_enabled": false }] }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let enabled = switched["tools"]
        .as_array()
        .expect("tools")
        .iter()
        .filter(|tool| tool["is_enabled"] == true)
        .count();
    assert_eq!(enabled, 2);

    let exposed = app
        .patch(&url)
        .json(json!({ "all_tools": true }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert_eq!(exposed["all_tools"], true);

    let moved = app
        .patch(&url)
        .json(json!({ "url": "https://other.example.com/mcp" }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert_eq!(moved["tools"], json!([]));
}

// GIVEN a project of "acme" and an OAuth server limited to it
// WHEN a member creates the server and narrows it to all projects
// THEN the server starts "not_connected" and its project_ids become null
// AND a project of another workspace is refused
#[laravel::test]
async fn a_server_is_limited_to_projects_of_its_workspace(app: Application) {
    let _queue = queue::fake();
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let body = |project_ids: Value| {
        json!({
            "name": "GitHub",
            "handle": "github",
            "url": "https://mcp.example.com/mcp",
            "auth_kind": "oauth",
            "project_ids": project_ids,
        })
    };

    app.post(SERVERS_URL)
        .json(body(json!([laravel::str::uuid7()])))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["project_ids"]);
    let created = app
        .post(SERVERS_URL)
        .json(body(json!([project["project_id"]])))
        .acting_as(&member)
        .await
        .assert_created()
        .json();
    assert_eq!(created["status"], "not_connected");
    assert_eq!(created["project_ids"], json!([project["project_id"]]));

    let widened = app
        .patch(server_url(&created["mcp_server_id"]))
        .json(json!({ "project_ids": null }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert_eq!(widened["project_ids"], Value::Null);

    app.patch(server_url(&created["mcp_server_id"]))
        .json(json!({ "headers": [{ "name": "X-Api-Key", "value": "s3cret-value" }] }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["headers"]);
}

// GIVEN a connected server that changed after a runner took its snapshot
// WHEN the runner reports it unreachable with the snapshot's revision, then a runner with the current revision does
// THEN the stale report is ignored and the current one marks the server Unreachable
#[laravel::test]
async fn a_status_report_from_before_the_servers_last_change_is_ignored(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let server = a_server_row(&workspace, &member, "github").await;
    let stale_revision = last_sync_id(&workspace).await;
    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let changes = [Change {
            model: "mcp_servers",
            id: server.id,
            action: Action::Update,
        }];
        record_change(tx, workspace.id, &changes).await?;

        Ok(())
    })
    .await
    .expect("a change");
    let key = RunnerKey {
        workspace_id: workspace.id,
        user_id: member.id,
    };
    let report = |revision| McpStatus {
        handle: "github".to_owned(),
        kind: McpStatusKind::Unreachable,
        revision,
        error: String::new(),
    };

    report_mcp_status(&key, report(stale_revision)).await.expect("a report");
    let status = || async {
        McpServer::find(server.id)
            .await
            .expect("a query")
            .expect("the server")
            .status
    };
    assert_eq!(status().await, McpServerStatus::Connected);

    report_mcp_status(&key, report(last_sync_id(&workspace).await))
        .await
        .expect("a report");
    assert_eq!(status().await, McpServerStatus::Unreachable);
}
