use crate::common::roster;

use crate::common::http;

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use app::actions::mcp_oauth::{
    RefreshMcpToken, RevokeMcpToken, oauth_parts, queue_expiring_mcp_tokens, refresh_mcp_token,
};
use app::actions::mcp_runner::mcp_snapshot;
use app::actions::mcp_servers::ListMcpServerTools;
use app::models::{
    McpAuthKind, McpCredentials, McpOauthClient, McpOauthTokens, McpServer, McpServerStatus, User, Workspace,
};
use axum::body::Bytes;
use axum::http::header::WWW_AUTHENTICATE;
use axum::http::{Method, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::{Json, Router};
use denrei_client::Url;
use http::{a_workspace_with_member, allow_http_urls, app_allowing_private_urls};
use laravel::model::create;
use laravel::prelude::Dates;
use laravel::queue;
use laravel::testing::prelude::*;
use laravel::time::ToSpan;
use roster::{a_user, a_workspace, join, last_sync_id};
use serde_json::{Value, json};
use tokio::net::TcpListener;

const CALLBACK_URL: &str = "/api/workspaces/acme/mcp-oauth/callback";
const CALLBACK_PAGE: &str = "http://localhost:8040/settings/mcp-servers/oauth/callback";

type Hits = Arc<Mutex<Vec<String>>>;

/// An MCP server and its authorization server on one address. `/mcp` answers 401 and names `/prm` as its protected
/// resource metadata, so only a client that reads the challenge finds the metadata; the well-known paths for it are 404.
/// The server records `<method> <path>` of every request, and a request body as `body <path> <body>`. `/token-rejected`
/// refuses with `invalid_grant`. Each `/token` request is answered with the next numbered token pair, `at-1` and `rt-1` first.
async fn fake_authorization_server(registers: bool, requires_iss: bool) -> (String, Hits) {
    #[expect(deprecated, reason = "the only ring provider rustls 0.23.48 offers")]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}", listener.local_addr().expect("an address"));
    let hits = Hits::default();

    let (served_base, recorded, issued) = (base.clone(), hits.clone(), Arc::new(AtomicUsize::new(0)));
    let app = Router::new().fallback(move |method: Method, uri: Uri, body: Bytes| {
        let (base, recorded, issued) = (served_base.clone(), recorded.clone(), issued.clone());
        async move {
            let path = uri.path();
            {
                let mut hits = recorded.lock().expect("hits");
                hits.push(format!("{method} {path}"));
                if !body.is_empty() {
                    hits.push(format!("body {path} {}", String::from_utf8_lossy(&body)));
                }
            }

            answer(&base, path, registers, requires_iss, &issued)
        }
    });
    tokio::spawn(async move { axum::serve(listener, app).await });

    (base, hits)
}

fn answer(base: &str, path: &str, registers: bool, requires_iss: bool, issued: &AtomicUsize) -> Response {
    match path {
        "/mcp" => (
            StatusCode::UNAUTHORIZED,
            [(WWW_AUTHENTICATE, format!("Bearer resource_metadata=\"{base}/prm\""))],
        )
            .into_response(),
        "/prm" => Json(json!({ "resource": format!("{base}/mcp"), "authorization_servers": [base] })).into_response(),
        path if path.starts_with("/.well-known/oauth-authorization-server") => Json(json!({
            "issuer": base,
            "authorization_endpoint": format!("{base}/authorize"),
            "token_endpoint": format!("{base}/token"),
            "registration_endpoint": registers.then(|| format!("{base}/register")),
            "revocation_endpoint": format!("{base}/revoke"),
            "code_challenge_methods_supported": ["S256"],
            "authorization_response_iss_parameter_supported": requires_iss,
        }))
        .into_response(),
        "/register" => (
            StatusCode::CREATED,
            Json(json!({ "client_id": "dcr-client", "client_secret": "dcr-secret", "redirect_uris": [] })),
        )
            .into_response(),
        "/token" => {
            let number = issued.fetch_add(1, Ordering::SeqCst) + 1;
            Json(json!({
                "access_token": format!("at-{number}"),
                "token_type": "Bearer",
                "refresh_token": format!("rt-{number}"),
                "expires_in": 3600,
            }))
            .into_response()
        }
        "/token-rejected" => (StatusCode::BAD_REQUEST, Json(json!({ "error": "invalid_grant" }))).into_response(),
        "/revoke" => Json(json!({})).into_response(),
        _ => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn an_unconnected_server(workspace: &Workspace, user: &User, base: &str) -> McpServer {
    allow_http_urls().await;

    create!(McpServer {
        workspace_id: workspace.id,
        name: "Linear",
        handle: "linear",
        url: format!("{base}/mcp"),
        auth_kind: McpAuthKind::Oauth,
        status: McpServerStatus::NotConnected,
        created_by: user.id,
    })
    .await
    .expect("a server")
}

fn start_url(server: &McpServer) -> String {
    format!("/api/workspaces/acme/mcp-servers/{}/oauth/start", server.id)
}

async fn start(app: &Application, member: &User, server: &McpServer, body: Value) -> Value {
    app.post(start_url(server))
        .json(body)
        .acting_as(member)
        .await
        .assert_ok()
        .json()["authorization_url"]
        .clone()
}

fn query_value(authorization_url: &Value, key: &str) -> Option<String> {
    let url = Url::parse(authorization_url.as_str().expect("a url")).expect("a url");
    url.query_pairs()
        .find(|(name, _)| name == key)
        .map(|(_, value)| value.into_owned())
}

async fn reloaded(server: &McpServer) -> McpServer {
    McpServer::find(server.id).await.expect("a query").expect("the server")
}

fn has_hit(hits: &Mutex<Vec<String>>, prefix: &str) -> bool {
    hits.lock().expect("hits").iter().any(|hit| hit.starts_with(prefix))
}

// GIVEN a server with Dynamic Client Registration whose 401 names its resource metadata
// WHEN a member starts the connection and approves on the provider, whose redirect carries `iss`
// THEN Denrei found the metadata through the 401, not the well-known path
// AND the callback without `iss` is refused
// AND the callback with it connects the server, shows who connected it and starts a listing
// AND the registered client secret is stored with the tokens
// AND the code exchange sent the callback page as redirect_uri (RFC 6749 §4.1.3)
#[laravel::test(app = app_allowing_private_urls)]
async fn a_member_connects_a_server_with_dynamic_registration(app: Application) {
    let queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let (base, hits) = fake_authorization_server(true, true).await;
    let server = an_unconnected_server(&workspace, &member, &base).await;

    let authorization_url = start(&app, &member, &server, json!({})).await;
    let state = query_value(&authorization_url, "state").expect("a state");

    assert_eq!(
        query_value(&authorization_url, "client_id").as_deref(),
        Some("dcr-client")
    );
    assert!(query_value(&authorization_url, "resource").is_some());
    let hits_so_far = hits.lock().expect("hits").clone();
    assert!(hits_so_far.contains(&"GET /prm".to_owned()));
    assert!(hits_so_far.iter().all(|hit| !hit.contains("oauth-protected-resource")));

    app.post(CALLBACK_URL)
        .json(json!({ "code": "code", "state": state }))
        .acting_as(&member)
        .await
        .assert_unprocessable();
    assert_eq!(reloaded(&server).await.status, McpServerStatus::NotConnected);

    let connected = app
        .post(CALLBACK_URL)
        .json(json!({ "code": "code", "state": state, "iss": base }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();

    assert_eq!(connected["status"], "connected");
    assert_eq!(connected["connected_by"], json!(member.id));
    queue.assert_pushed::<ListMcpServerTools>();
    let (client, tokens, pending) = oauth_parts(&reloaded(&server).await);
    assert_eq!(client.expect("a client").client_secret.as_deref(), Some("dcr-secret"));
    let tokens = tokens.expect("tokens");
    assert_eq!(tokens.access_token, "at-1");
    assert_eq!(tokens.refresh_token.as_deref(), Some("rt-1"));
    assert!(pending.is_none());
    let token_body = hits
        .lock()
        .expect("hits")
        .iter()
        .find_map(|hit| hit.strip_prefix("body /token ").map(str::to_owned))
        .expect("a token request");
    let redirect_uri = Url::parse_with_params("http://x/?", [("redirect_uri", CALLBACK_PAGE)]).expect("a url");
    assert!(
        token_body.contains(redirect_uri.query().expect("a query").trim_start_matches('?')),
        "{token_body}"
    );
}

// GIVEN a server without Dynamic Client Registration
// WHEN a member starts the connection without and then with a client ID and secret
// THEN the first is refused
// AND the second sends the member to the provider with the entered client, and stores it
#[laravel::test(app = app_allowing_private_urls)]
async fn a_server_without_registration_needs_the_members_client(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let (base, _) = fake_authorization_server(false, false).await;
    let server = an_unconnected_server(&workspace, &member, &base).await;

    app.post(start_url(&server))
        .json(json!({}))
        .acting_as(&member)
        .await
        .assert_unprocessable();
    let authorization_url = start(
        &app,
        &member,
        &server,
        json!({ "client_id": "entered-id", "client_secret": "entered-secret" }),
    )
    .await;

    assert_eq!(
        query_value(&authorization_url, "client_id").as_deref(),
        Some("entered-id")
    );
    let pending = oauth_parts(&reloaded(&server).await).2.expect("a pending sign-in");
    assert_eq!(pending.client.client_id, "entered-id");
    assert_eq!(pending.client.client_secret.as_deref(), Some("entered-secret"));
}

// GIVEN a sign-in link issued to one member
// WHEN another member posts it, and a forged state is posted, and the member posts it after it expired
// THEN each is refused and the server stays not connected
#[laravel::test(app = app_allowing_private_urls)]
async fn an_invalid_state_is_refused(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let other = a_user("other@example.com").await;
    join(&workspace, &other, "member").await;
    let (base, _) = fake_authorization_server(true, false).await;
    let server = an_unconnected_server(&workspace, &member, &base).await;
    let state = query_value(&start(&app, &member, &server, json!({})).await, "state").expect("a state");

    let wrong_member = (&other, state.clone());
    let forged = (&member, "forged".to_owned());
    for (poster, state) in [wrong_member, forged] {
        app.post(CALLBACK_URL)
            .json(json!({ "code": "code", "state": state }))
            .acting_as(poster)
            .await
            .assert_unprocessable();
    }
    app.travel(11.minutes());
    app.post(CALLBACK_URL)
        .json(json!({ "code": "code", "state": state }))
        .acting_as(&member)
        .await
        .assert_unprocessable();

    let stored = reloaded(&server).await;
    assert_eq!(stored.status, McpServerStatus::NotConnected);
    assert!(stored.connected_by.is_none() && oauth_parts(&stored).1.is_none());
}

/// A connected server whose token expires in 2 minutes; the revocation endpoint is the provider's.
async fn a_connected_server(workspace: &Workspace, member: &User, base: &str, token_endpoint: &str) -> McpServer {
    allow_http_urls().await;
    let metadata = json!({
        "issuer": base,
        "authorization_endpoint": format!("{base}/authorize"),
        "token_endpoint": token_endpoint,
        "revocation_endpoint": format!("{base}/revoke"),
    });

    create!(McpServer {
        workspace_id: workspace.id,
        name: "Linear",
        handle: "linear",
        url: format!("{base}/mcp"),
        auth_kind: McpAuthKind::Oauth,
        credentials: Some(McpCredentials::Oauth {
            client: Some(McpOauthClient {
                client_id: "dcr-client".to_owned(),
                client_secret: None,
                metadata: serde_json::from_value(metadata).expect("metadata"),
                resource: format!("{base}/mcp"),
            }),
            tokens: Some(McpOauthTokens {
                access_token: "at-0".to_owned(),
                token_type: "bearer".to_owned(),
                refresh_token: Some("rt-0".to_owned()),
                expires_in: None,
            }),
            pending: None,
        }),
        expires_at: laravel::now().plus(2.minutes()).timestamp(),
        status: McpServerStatus::Connected,
        connected_by: member.id,
        created_by: member.id,
    })
    .await
    .expect("a server")
}

// GIVEN an access token that expires in 2 minutes
// WHEN the schedule queues a refresh and the job runs
// THEN the token is replaced and the runners' snapshot carries the new one
// AND the server's tools are listed again
#[laravel::test(app = app_allowing_private_urls)]
async fn a_token_close_to_expiry_is_refreshed_and_pushed(app: Application) {
    let queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let (base, _) = fake_authorization_server(true, false).await;
    let server = a_connected_server(&workspace, &member, &base, &format!("{base}/token")).await;
    let before = last_sync_id(&workspace).await;

    queue_expiring_mcp_tokens().await.expect("a scan");
    queue.assert_pushed_where::<RefreshMcpToken>(|job| job.mcp_server_id == server.id);
    app.job(RefreshMcpToken {
        mcp_server_id: server.id,
        only_if_due: true,
    })
    .await
    .assert_succeeded();

    let stored = reloaded(&server).await;
    let tokens = oauth_parts(&stored).1.expect("tokens");
    assert_eq!(tokens.access_token, "at-1");
    assert_eq!(tokens.refresh_token.as_deref(), Some("rt-1"));
    assert!(stored.expires_at > server.expires_at);
    assert_eq!(last_sync_id(&workspace).await, before + 1);
    let snapshot = mcp_snapshot(workspace.id).await.expect("a snapshot");
    assert_eq!(snapshot.servers[0].headers["Authorization"], "Bearer at-1");
    queue.assert_pushed::<ListMcpServerTools>();
}

// GIVEN a provider that rotates refresh tokens
// WHEN two auth failures refresh the same server at once
// THEN the second refresh presents the token the first one stored
#[laravel::test(app = app_allowing_private_urls)]
async fn concurrent_refreshes_present_the_rotated_token(_app: Application) {
    let _queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let (base, hits) = fake_authorization_server(true, false).await;
    let server = a_connected_server(&workspace, &member, &base, &format!("{base}/token")).await;

    let (first, second) = tokio::join!(refresh_mcp_token(server.id, false), refresh_mcp_token(server.id, false));
    first.expect("a refresh");
    second.expect("a refresh");

    let bodies: Vec<String> = hits
        .lock()
        .expect("hits")
        .iter()
        .filter_map(|hit| hit.strip_prefix("body /token ").map(str::to_owned))
        .collect();
    assert!(bodies[0].contains("refresh_token=rt-0") && bodies[1].contains("refresh_token=rt-1"));
    assert_eq!(
        oauth_parts(&reloaded(&server).await).1.expect("tokens").access_token,
        "at-2"
    );
}

// GIVEN a provider that refuses the refresh token
// WHEN the refresh job runs
// THEN the status is Reconnect needed and the tokens are gone
#[laravel::test(app = app_allowing_private_urls)]
async fn a_refused_refresh_needs_a_reconnect(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let (base, _) = fake_authorization_server(true, false).await;
    let server = a_connected_server(&workspace, &member, &base, &format!("{base}/token-rejected")).await;

    refresh_mcp_token(server.id, true).await.expect("a refresh");

    let stored = reloaded(&server).await;
    assert_eq!(stored.status, McpServerStatus::ReconnectNeeded);
    assert!(oauth_parts(&stored).1.is_none());
}

// GIVEN the member who connected a server
// WHEN a manager removes them from the workspace
// THEN the provider's revocation endpoint is called
// AND the server's tokens are gone and its status is Reconnect needed
#[laravel::test(app = app_allowing_private_urls)]
async fn removing_the_member_who_connected_a_server_revokes_its_tokens(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let member = a_user("member@example.com").await;
    join(&workspace, &member, "member").await;
    let (base, hits) = fake_authorization_server(true, false).await;
    let server = a_connected_server(&workspace, &member, &base, &format!("{base}/token")).await;

    app.patch(format!("/api/workspaces/acme/members/{}", member.id))
        .json(json!({ "status": "disabled" }))
        .acting_as(&owner)
        .await
        .assert_ok();

    assert!(has_hit(&hits, "POST /revoke"));
    let stored = reloaded(&server).await;
    assert_eq!(stored.status, McpServerStatus::ReconnectNeeded);
    assert!(stored.connected_by.is_none());
    assert!(oauth_parts(&stored).1.is_none());
}

// GIVEN a connected server
// WHEN a member starts a reconnect twice, against a provider without Dynamic Client Registration
// THEN the server keeps its tokens and status, and the stored client is reused without asking for one again
// AND the first link is refused once the second exists
// AND the second connects the server with the new tokens
#[laravel::test(app = app_allowing_private_urls)]
async fn a_reconnect_keeps_the_tokens_and_only_its_latest_link_works(app: Application) {
    let _queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let (base, _) = fake_authorization_server(false, false).await;
    let server = a_connected_server(&workspace, &member, &base, &format!("{base}/token")).await;

    let mut states = Vec::new();
    for _ in 0..2 {
        let authorization_url = start(&app, &member, &server, json!({})).await;
        assert_eq!(
            query_value(&authorization_url, "client_id").as_deref(),
            Some("dcr-client")
        );
        states.push(query_value(&authorization_url, "state").expect("a state"));
    }

    let waiting = reloaded(&server).await;
    assert_eq!(waiting.status, McpServerStatus::Connected);
    assert_eq!(oauth_parts(&waiting).1.expect("tokens").access_token, "at-0");

    app.post(CALLBACK_URL)
        .json(json!({ "code": "code", "state": states[0] }))
        .acting_as(&member)
        .await
        .assert_unprocessable();
    assert_eq!(
        oauth_parts(&reloaded(&server).await).1.expect("tokens").access_token,
        "at-0"
    );

    app.post(CALLBACK_URL)
        .json(json!({ "code": "code", "state": states[1] }))
        .acting_as(&member)
        .await
        .assert_ok();
    let (_, tokens, pending) = oauth_parts(&reloaded(&server).await);
    assert_eq!(tokens.expect("tokens").access_token, "at-1");
    assert!(pending.is_none());
}

// GIVEN a connected server whose provider does not advertise the `offline_access` scope
// WHEN a member reconnects it with another client
// THEN the sign-in link carries the new client, not the stored one
// AND it asks for offline access and a new consent, so the provider returns a refresh token
#[laravel::test(app = app_allowing_private_urls)]
async fn a_sign_in_without_the_offline_scope_asks_for_a_refresh_token(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let (base, _) = fake_authorization_server(false, false).await;
    let server = a_connected_server(&workspace, &member, &base, &format!("{base}/token")).await;

    let authorization_url = start(&app, &member, &server, json!({ "client_id": "new-client" })).await;

    let value = |key| query_value(&authorization_url, key);
    assert_eq!(value("client_id").as_deref(), Some("new-client"));
    assert_eq!(value("access_type").as_deref(), Some("offline"));
    assert_eq!(value("prompt").as_deref(), Some("consent"));
}

// GIVEN a connected server whose stored client came from another authorization server, and a provider without
//   Dynamic Client Registration
// WHEN a member starts a reconnect
// THEN the stored client is not reused and the reply is 422 on client_id
#[laravel::test(app = app_allowing_private_urls)]
async fn a_reconnect_does_not_reuse_a_client_of_another_authorization_server(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let (base, _) = fake_authorization_server(false, false).await;
    let server = a_connected_server(&workspace, &member, &base, "https://other.example.com/token").await;

    app.post(start_url(&server))
        .json(json!({}))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["client_id"]);
}

// GIVEN a server whose stored URL is an IP address
// WHEN a member starts the connection
// THEN the reply is 422 on url and no request reaches the address
#[laravel::test]
async fn a_stored_url_that_fails_the_guarded_check_is_not_contacted(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let (base, hits) = fake_authorization_server(true, false).await;
    let server = an_unconnected_server(&workspace, &member, &base).await;

    app.post(start_url(&server))
        .json(json!({}))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["url"]);

    assert!(hits.lock().expect("hits").is_empty());
}

// GIVEN a connected OAuth server
// WHEN a member moves it to another URL
// THEN the old grant is queued for revocation
// AND the server holds no tokens and is not connected
#[laravel::test]
async fn moving_a_server_revokes_its_old_tokens(app: Application) {
    let queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let server = a_connected_server(
        &workspace,
        &member,
        "https://mcp.example.com",
        "https://mcp.example.com/token",
    )
    .await;

    app.patch(format!("/api/workspaces/acme/mcp-servers/{}", server.id))
        .json(json!({ "url": "https://other.example.com/mcp" }))
        .acting_as(&member)
        .await
        .assert_ok();

    queue.assert_pushed::<RevokeMcpToken>();
    let stored = reloaded(&server).await;
    assert_eq!(stored.status, McpServerStatus::NotConnected);
    assert!(stored.credentials.is_none());
}
