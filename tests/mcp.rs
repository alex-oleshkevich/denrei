#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[path = "common/mcp.rs"]
mod mcp;

use http::{a_project, an_api_key, an_issue};
use laravel::testing::prelude::*;
use mcp::{ACCEPT, LEGACY_VERSION, STATELESS_VERSION, failure_text, rpc, tool, tool_names};
use roster::{a_user, a_workspace};

const WRITE_TOOLS: [&str; 3] = ["issue_create", "issue_update", "comment_create"];

// AC-16
// GIVEN a write key
// WHEN a 2025-11-25 client initializes and lists tools, and a 2026-07-28 client lists tools
// THEN both see all seven tools
#[laravel::test]
async fn both_protocol_versions_list_the_tools(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;

    let initialized = rpc(
        &app,
        &token,
        LEGACY_VERSION,
        "initialize",
        json!({ "protocolVersion": LEGACY_VERSION, "capabilities": {}, "clientInfo": { "name": "test", "version": "1.0.0" } }),
    )
    .await;
    assert_eq!(initialized["result"]["serverInfo"]["name"], "denrei");
    let legacy = rpc(&app, &token, LEGACY_VERSION, "tools/list", json!({})).await;
    let stateless = rpc(&app, &token, STATELESS_VERSION, "tools/list", json!({})).await;

    let original = [
        "comment_create",
        "comment_delete",
        "comment_list",
        "comment_restore",
        "comment_update",
        "issue_create",
        "issue_delete",
        "issue_get",
        "issue_list",
        "issue_restore",
        "issue_update",
        "label_delete",
        "label_list",
        "label_restore",
        "label_update",
        "project_get",
        "project_list",
    ];
    assert_eq!(tool_names(&legacy), tool_names(&stateless));
    for name in original {
        assert!(tool_names(&legacy).contains(&name), "{name} is missing");
    }
}

// AC-16
// GIVEN a request to /mcp without a token, with a dead token, or from a foreign Origin
// WHEN it is sent
// THEN no token and a dead token get 401 with resource_metadata, and the foreign Origin gets 403
#[laravel::test]
async fn missing_credentials_and_foreign_origins_are_refused(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {} });

    for response in [
        app.post("/mcp").json(body.clone()).header("accept", ACCEPT).await,
        app.post("/mcp")
            .token("dr_key_nonsense")
            .json(body.clone())
            .header("accept", ACCEPT)
            .await,
    ] {
        response.assert_unauthorized().assert_header_present("www-authenticate");
        let challenge = response.header("www-authenticate").expect("a challenge");
        assert!(
            challenge.contains("resource_metadata=")
                && challenge.ends_with("/.well-known/oauth-protected-resource/mcp\"")
        );
    }
    app.post("/mcp")
        .token(&token)
        .json(body)
        .header("accept", ACCEPT)
        .header("origin", "https://evil.example")
        .await
        .assert_forbidden();
}

// AC-6
// GIVEN a read key
// WHEN it lists tools and calls a write tool
// THEN the write tools are not listed, the call is a tool error, and no issue is created
#[laravel::test]
async fn a_read_key_gets_no_write_tools(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "PAY").await;
    let token = an_api_key(&app, &owner, "read").await;

    let listed = rpc(&app, &token, LEGACY_VERSION, "tools/list", json!({})).await;
    let refused = tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "PAY", "title": "Nope", "type": "task" }),
    )
    .await;

    assert!(tool_names(&listed).iter().all(|name| !WRITE_TOOLS.contains(name)));
    assert_eq!(failure_text(&refused), "This key is read-only.");
    app.assert_database_count("issues", 0).await;
}

// AC-6
// GIVEN a project with an issue, a label and a comment
// WHEN a read key calls project_list, project_get, issue_list and issue_get
// THEN each returns the workspace's data by name
#[laravel::test]
async fn the_read_tools_return_workspace_data(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    an_issue(&app, "acme", &project, &owner, "Fix login").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(
        &app,
        &token,
        "comment_create",
        json!({ "key": "PAY-1", "body": "Looking" }),
    )
    .await;
    let read_token = an_api_key(&app, &owner, "read").await;

    let projects = tool(&app, &read_token, "project_list", json!({})).await;
    let detail = tool(&app, &read_token, "project_get", json!({ "project": "pay" })).await;
    let listed = tool(
        &app,
        &read_token,
        "issue_list",
        json!({ "project": "PAY", "status": "backlog", "assignee": "me" }),
    )
    .await;
    let everyone = tool(&app, &read_token, "issue_list", json!({ "status": "backlog" })).await;
    let issue = tool(&app, &read_token, "issue_get", json!({ "key": "PAY-1" })).await;

    assert_eq!(projects["structuredContent"]["projects"][0]["key"], "PAY");
    let statuses = detail["structuredContent"]["statuses"].as_array().expect("statuses");
    assert!(statuses.iter().any(|status| status["name"] == "Backlog"));
    assert_eq!(detail["structuredContent"]["members"][0]["name"], owner.name);
    assert_eq!(listed["structuredContent"]["issues"], json!([]));
    assert_eq!(everyone["structuredContent"]["issues"][0]["key"], "PAY-1");
    assert_eq!(everyone["structuredContent"]["issues"][0]["status"], "Backlog");
    assert_eq!(issue["structuredContent"]["issue"]["title"], "Fix login");
    assert_eq!(issue["structuredContent"]["comments"][0]["body"], "Looking");
}

// AC-6
// GIVEN a write key and a project with a label
// WHEN it creates an issue with a status and a label, updates it, and comments
// THEN each result shows the change, made as the key's owner, and unknown names list the valid ones
#[laravel::test]
async fn the_write_tools_act_as_the_person(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "PAY").await;
    app.post("/api/workspaces/acme/labels")
        .json(json!({ "name": "Backend", "hue": "blue" }))
        .acting_as(&owner)
        .await
        .assert_created();
    let token = an_api_key(&app, &owner, "write").await;

    let created = tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "PAY", "title": "Fix login", "type": "bug", "status": "todo", "labels": ["backend"] }),
    )
    .await;
    let updated = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "PAY-1", "title": "Fix signup", "status": "In Progress", "assignee": owner.id.to_string(), "labels": [] }),
    )
    .await;
    let commented = tool(
        &app,
        &token,
        "comment_create",
        json!({ "key": "PAY-1", "body": "On it" }),
    )
    .await;
    let unknown = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "PAY-1", "status": "Nowhere" }),
    )
    .await;

    assert_eq!(created["structuredContent"]["issue"]["key"], "PAY-1");
    assert_eq!(created["structuredContent"]["issue"]["status"], "Todo");
    assert_eq!(created["structuredContent"]["issue"]["labels"], json!(["Backend"]));
    assert_eq!(updated["structuredContent"]["issue"]["title"], "Fix signup");
    assert_eq!(updated["structuredContent"]["issue"]["status"], "In Progress");
    assert_eq!(updated["structuredContent"]["issue"]["assignee"]["name"], owner.name);
    assert_eq!(updated["structuredContent"]["issue"]["labels"], json!([]));
    assert_eq!(
        commented["structuredContent"]["comment"]["author_id"],
        owner.id.to_string()
    );
    assert!(failure_text(&unknown).contains("Unknown status 'Nowhere'. Valid: Backlog, Todo"));
}

// AC-6
// GIVEN an issue in "acme" and a key of another workspace
// WHEN the other key reads, updates and comments on that issue's key, and sends an overlong title
// THEN each is a tool error, and the overlong title names the field
#[laravel::test]
async fn another_workspaces_issue_is_not_found(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    an_issue(&app, "acme", &project, &owner, "Secret").await;
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "other").await;
    a_project(&app, "other", &outsider, "OTH").await;
    let token = app
        .post("/api/workspaces/other/connections")
        .json(json!({ "name": "Claude Code", "scope": "write" }))
        .acting_as(&outsider)
        .await
        .assert_created()
        .json()["token"]
        .as_str()
        .expect("a token")
        .to_owned();

    let read = tool(&app, &token, "issue_get", json!({ "key": "PAY-1" })).await;
    let update = tool(&app, &token, "issue_update", json!({ "key": "PAY-1", "title": "Mine" })).await;
    let comment = tool(&app, &token, "comment_create", json!({ "key": "PAY-1", "body": "Hi" })).await;
    let listed = tool(&app, &token, "issue_list", json!({ "project": "PAY" })).await;
    let long = tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "OTH", "title": "x".repeat(300), "type": "task" }),
    )
    .await;

    assert_eq!(failure_text(&read), "Not found.");
    assert_eq!(failure_text(&update), "Not found.");
    assert_eq!(failure_text(&comment), "Not found.");
    assert!(failure_text(&listed).starts_with("Unknown project 'PAY'"));
    assert!(failure_text(&long).starts_with("title:"));
}

// GIVEN projects ZED, ABC and MID
// WHEN I page through project_list one at a time
// THEN the projects come by key, each once, and the last next_cursor is null
#[laravel::test]
async fn project_list_pages_by_key(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    for key in ["ZED", "ABC", "MID"] {
        a_project(&app, "acme", &owner, key).await;
    }
    let token = an_api_key(&app, &owner, "write").await;

    let mut keys = Vec::new();
    let mut cursor = serde_json::Value::Null;
    loop {
        let reply = tool(&app, &token, "project_list", json!({ "limit": 1, "cursor": cursor })).await;
        keys.push(
            reply["structuredContent"]["projects"][0]["key"]
                .as_str()
                .expect("a key")
                .to_owned(),
        );
        cursor = reply["structuredContent"]["next_cursor"].clone();
        if cursor.is_null() {
            break;
        }
    }

    assert_eq!(keys, ["ABC", "MID", "ZED"]);
}

// GIVEN a key that calls /mcp faster than 300 times a minute
// WHEN it keeps calling, and another key calls
// THEN the first gets 429 with Retry-After and the other is served
#[laravel::test]
async fn mcp_calls_are_rate_limited_per_key(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let busy = an_api_key(&app, &owner, "write").await;
    let other = an_api_key(&app, &owner, "write").await;
    let call = |token: String| {
        app.post("/mcp")
            .token(token)
            .json(json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }))
            .header("accept", ACCEPT)
            .header("mcp-protocol-version", LEGACY_VERSION)
    };

    let mut limited = None;
    for _ in 0..600 {
        let response = call(busy.clone()).await;
        if response.status() == 429 {
            limited = Some(response);
            break;
        }
    }

    let limited = limited.expect("the key is limited");
    assert!(limited.header("retry-after").is_some());
    call(other).await.assert_ok();
}
