#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use std::sync::{Arc, Mutex};

use app::actions::mcp_servers::ListMcpServerTools;
use app::config::mcp::Mcp;
use app::models::{
    McpAuthKind, McpCredentials, McpOauthClient, McpOauthTokens, McpPendingOauth, McpServer, McpServerStatus, User,
    Workspace,
};
use denrei_client::Url;
use http::a_workspace_with_member;
use laravel::db;
use laravel::model::create;
use laravel::prelude::Dates;
use laravel::queue;
use laravel::testing::prelude::*;
use laravel::time::ToSpan;
use roster::{a_user, join};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

const CALLBACK_URL: &str = "/api/workspaces/acme/mcp-oauth/callback";
const CALLBACK_PAGE: &str = "http://localhost:8040/settings/mcp-servers/oauth/callback";

fn app_allowing_private_urls() -> Application {
    app::testing::configure()
        .with_config(|config, _| config.section_mut::<Mcp>().allow_private_urls = true)
        .create()
}

/// An MCP server and its authorization server on one address. `/mcp` answers 401 and names `/prm` as its protected
/// resource metadata, so only a client that reads the challenge finds the metadata; the well-known paths for it are 404.
/// The server records the first line of every request, and a request body as `body <path> <body>`. `/token-rejected`
/// refuses with `invalid_grant`.
async fn fake_authorization_server(registers: bool, requires_iss: bool) -> (String, Arc<Mutex<Vec<String>>>) {
    #[expect(deprecated, reason = "the only ring provider rustls 0.23.48 offers")]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}", listener.local_addr().expect("an address"));
    let challenge = format!("Bearer resource_metadata=\"{base}/prm\"");
    let protected_resource = json!({ "resource": format!("{base}/mcp"), "authorization_servers": [base] });
    let metadata = json!({
        "issuer": base,
        "authorization_endpoint": format!("{base}/authorize"),
        "token_endpoint": format!("{base}/token"),
        "registration_endpoint": registers.then(|| format!("{base}/register")),
        "revocation_endpoint": format!("{base}/revoke"),
        "code_challenge_methods_supported": ["S256"],
        "authorization_response_iss_parameter_supported": requires_iss,
    });

    let hits = Arc::new(Mutex::new(Vec::new()));
    let recorded = hits.clone();
    tokio::spawn(async move {
        loop {
            let (mut stream, _) = listener.accept().await.expect("a connection");
            let (challenge, protected_resource, metadata) =
                (challenge.clone(), protected_resource.clone(), metadata.clone());
            let hits = recorded.clone();
            tokio::spawn(async move {
                let mut received = Vec::new();
                let mut chunk = [0; 4096];
                let body_start = loop {
                    let read = stream.read(&mut chunk).await.expect("a read");
                    received.extend_from_slice(&chunk[..read]);
                    if let Some(end) = String::from_utf8_lossy(&received).find("\r\n\r\n") {
                        break end + 4;
                    }
                };
                let head = String::from_utf8_lossy(&received[..body_start]).to_lowercase();
                let body_length: usize = head
                    .lines()
                    .find_map(|line| line.strip_prefix("content-length: "))
                    .and_then(|length| length.trim().parse().ok())
                    .unwrap_or(0);
                while received.len() < body_start + body_length {
                    let read = stream.read(&mut chunk).await.expect("a read");
                    received.extend_from_slice(&chunk[..read]);
                }
                let request = String::from_utf8_lossy(&received).into_owned();
                let path = request.split_whitespace().nth(1).unwrap_or_default();
                {
                    let mut hits = hits.lock().expect("hits");
                    hits.push(request.lines().next().unwrap_or_default().to_owned());
                    if body_length > 0 {
                        hits.push(format!("body {path} {}", &request[body_start..]));
                    }
                }
                let (status, extra_header, body) = match path {
                    "/mcp" => (
                        "401 Unauthorized",
                        format!("WWW-Authenticate: {challenge}\r\n"),
                        json!({}),
                    ),
                    "/prm" => ("200 OK", String::new(), protected_resource),
                    path if path.starts_with("/.well-known/oauth-authorization-server") => {
                        ("200 OK", String::new(), metadata)
                    }
                    "/register" => (
                        "201 Created",
                        String::new(),
                        json!({ "client_id": "dcr-client", "client_secret": "dcr-secret", "redirect_uris": [] }),
                    ),
                    "/token" => (
                        "200 OK",
                        String::new(),
                        json!({ "access_token": "at-1", "token_type": "Bearer", "refresh_token": "rt-1", "expires_in": 3600 }),
                    ),
                    "/token-rejected" => ("400 Bad Request", String::new(), json!({ "error": "invalid_grant" })),
                    "/revoke" => ("200 OK", String::new(), json!({})),
                    _ => ("404 Not Found", String::new(), json!({})),
                };
                let body = body.to_string();
                let reply = format!(
                    "HTTP/1.1 {status}\r\n{extra_header}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(reply.as_bytes()).await.expect("a write");
            });
        }
    });

    (base, hits)
}

/// The url check wants https, and the fake speaks plain http. Every test starts with a fresh database.
async fn allow_http_urls() {
    db::query!("ALTER TABLE mcp_servers DROP CONSTRAINT mcp_servers_url_check")
        .statement()
        .await
        .expect("a dropped check");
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

fn query_value(authorization_url: &Value, key: &str) -> Option<String> {
    let url = Url::parse(authorization_url.as_str().expect("a url")).expect("a url");
    url.query_pairs()
        .find(|(name, _)| name == key)
        .map(|(_, value)| value.into_owned())
}

async fn reloaded(server: &McpServer) -> McpServer {
    McpServer::find(server.id).await.expect("a query").expect("the server")
}

fn oauth_parts(server: &McpServer) -> (Option<McpOauthClient>, Option<McpOauthTokens>, Option<McpPendingOauth>) {
    match server.credentials.as_deref() {
        Some(McpCredentials::Oauth {
            client,
            tokens,
            pending,
        }) => (client.clone(), tokens.clone(), pending.clone()),
        _ => panic!("an OAuth server holds OAuth credentials"),
    }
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

    let started = app
        .post(start_url(&server))
        .json(json!({}))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let authorization_url = &started["authorization_url"];
    let state = query_value(authorization_url, "state").expect("a state");

    assert_eq!(
        query_value(authorization_url, "client_id").as_deref(),
        Some("dcr-client")
    );
    assert!(query_value(authorization_url, "resource").is_some());
    let hits_so_far = hits.lock().expect("hits").clone();
    assert!(hits_so_far.contains(&"GET /prm HTTP/1.1".to_owned()));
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
    let started = app
        .post(start_url(&server))
        .json(json!({ "client_id": "entered-id", "client_secret": "entered-secret" }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();

    assert_eq!(
        query_value(&started["authorization_url"], "client_id").as_deref(),
        Some("entered-id")
    );
    let pending = oauth_parts(&reloaded(&server).await).2.expect("a pending sign-in");
    assert_eq!(pending.client.client_id, "entered-id");
    assert_eq!(pending.client.client_secret.as_deref(), Some("entered-secret"));
}

const ATTEMPT_ID: &str = "0198a000-0000-7000-8000-000000000001";

fn an_oauth_client(token_endpoint: &str, revocation_endpoint: Option<String>) -> McpOauthClient {
    McpOauthClient {
        client_id: "dcr-client".to_owned(),
        client_secret: None,
        issuer: None,
        token_endpoint: token_endpoint.to_owned(),
        revocation_endpoint,
        resource: "https://mcp.example.com/mcp".to_owned(),
    }
}

async fn a_pending_server(workspace: &Workspace, user: &User) -> McpServer {
    create!(McpServer {
        workspace_id: workspace.id,
        name: "Linear",
        handle: "linear",
        url: "https://mcp.example.com/mcp",
        auth_kind: McpAuthKind::Oauth,
        credentials: Some(McpCredentials::Oauth {
            client: None,
            tokens: None,
            pending: Some(McpPendingOauth {
                attempt_id: ATTEMPT_ID.parse().expect("a uuid"),
                client: an_oauth_client("https://auth.example.com/token", None),
            }),
        }),
        status: McpServerStatus::NotConnected,
        created_by: user.id,
    })
    .await
    .expect("a server")
}

fn a_state(server: &McpServer, user: &User, minutes: i64) -> String {
    laravel::crypt::encrypt(json!({
        "workspace_id": server.workspace_id,
        "user_id": user.id,
        "mcp_server_id": server.id,
        "attempt_id": ATTEMPT_ID,
        "authorization": { "pkce_verifier": "verifier", "csrf_token": "csrf", "created_at": 0 },
        "expires_at": laravel::now().plus(minutes.minutes()).timestamp(),
    }))
    .expect("a state")
}

async fn assert_not_connected(server: &McpServer) {
    let stored = McpServer::find(server.id).await.expect("a query").expect("the server");

    assert_eq!(stored.status, McpServerStatus::NotConnected);
    assert!(stored.connected_by.is_none() && stored.expires_at.is_none());
    assert!(oauth_parts(&stored).1.is_none());
}

// GIVEN a state issued to one member, one that expired a minute ago, and one that Denrei never issued
// WHEN they are posted, the first by another member of the workspace
// THEN each is refused and nothing is stored
#[laravel::test]
async fn an_invalid_state_is_refused(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let other = a_user("other@example.com").await;
    join(&workspace, &other, "member").await;
    let server = a_pending_server(&workspace, &member).await;

    let cases = [
        (&other, a_state(&server, &member, 10)),
        (&member, a_state(&server, &member, -1)),
        (&member, "forged".to_owned()),
    ];
    for (poster, state) in cases {
        app.post(CALLBACK_URL)
            .json(json!({ "code": "code", "state": state }))
            .acting_as(poster)
            .await
            .assert_unprocessable();
    }

    assert_not_connected(&server).await;
}

async fn a_connected_server(workspace: &Workspace, member: &User, base: &str, token_path: &str) -> McpServer {
    a_connected_server_with_endpoints(
        workspace,
        member,
        base,
        &format!("{base}{token_path}"),
        &format!("{base}/revoke"),
    )
    .await
}

async fn a_connected_server_with_endpoints(
    workspace: &Workspace,
    member: &User,
    base: &str,
    token_endpoint: &str,
    revocation_endpoint: &str,
) -> McpServer {
    allow_http_urls().await;

    create!(McpServer {
        workspace_id: workspace.id,
        name: "Linear",
        handle: "linear",
        url: format!("{base}/mcp"),
        auth_kind: McpAuthKind::Oauth,
        credentials: Some(McpCredentials::Oauth {
            client: Some(McpOauthClient {
                resource: format!("{base}/mcp"),
                ..an_oauth_client(token_endpoint, Some(revocation_endpoint.to_owned()))
            }),
            tokens: Some(McpOauthTokens {
                access_token: "at-0".to_owned(),
                refresh_token: Some("rt-0".to_owned()),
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
// WHEN the refresh job runs
// THEN the token is replaced and the runners' snapshot carries the new one
#[laravel::test(app = app_allowing_private_urls)]
async fn a_token_close_to_expiry_is_refreshed_and_pushed(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let (base, _) = fake_authorization_server(true, false).await;
    let server = a_connected_server(&workspace, &member, &base, "/token").await;
    let before = last_sync_id(&workspace).await;

    refresh_mcp_token(server.id, true).await.expect("a refresh");

    let stored = reloaded(&server).await;
    let tokens = oauth_parts(&stored).1.expect("tokens");
    assert_eq!(tokens.access_token, "at-1");
    assert_eq!(tokens.refresh_token.as_deref(), Some("rt-1"));
    assert!(stored.expires_at > server.expires_at);
    assert_eq!(last_sync_id(&workspace).await, before + 1);
    let snapshot = mcp_snapshot(workspace.id).await.expect("a snapshot");
    assert_eq!(snapshot.servers[0].headers["Authorization"], "Bearer at-1");
}

// GIVEN a provider that refuses the refresh token
// WHEN the refresh job runs
// THEN the status is Reconnect needed and the tokens are gone
#[laravel::test(app = app_allowing_private_urls)]
async fn a_refused_refresh_needs_a_reconnect(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let (base, _) = fake_authorization_server(true, false).await;
    let server = a_connected_server(&workspace, &member, &base, "/token-rejected").await;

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
    let server = a_connected_server(&workspace, &member, &base, "/token").await;

    app.patch(format!("/api/workspaces/acme/members/{}", member.id))
        .json(json!({ "status": "disabled" }))
        .acting_as(&owner)
        .await
        .assert_ok();

    assert!(
        hits.lock()
            .expect("hits")
            .iter()
            .any(|hit| hit.starts_with("POST /revoke"))
    );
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
    let server = a_connected_server(&workspace, &member, &base, "/token").await;

    let mut states = Vec::new();
    for _ in 0..2 {
        let started = app
            .post(start_url(&server))
            .json(json!({}))
            .acting_as(&member)
            .await
            .assert_ok()
            .json();
        assert_eq!(
            query_value(&started["authorization_url"], "client_id").as_deref(),
            Some("dcr-client")
        );
        states.push(query_value(&started["authorization_url"], "state").expect("a state"));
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

// GIVEN a connected server whose stored token and revocation endpoints carry a username and password
// WHEN its token is refreshed, and then the member who connected it is removed
// THEN neither endpoint is called
#[laravel::test(app = app_allowing_private_urls)]
async fn an_endpoint_with_a_password_in_its_url_is_never_called(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let member = a_user("member@example.com").await;
    join(&workspace, &member, "member").await;
    let (base, hits) = fake_authorization_server(true, false).await;
    let with_password = base.replace("http://", "http://user:secret@");
    let server = a_connected_server_with_endpoints(
        &workspace,
        &member,
        &base,
        &format!("{with_password}/token"),
        &format!("{with_password}/revoke"),
    )
    .await;

    refresh_mcp_token(server.id, true).await.expect("a refresh");
    app.patch(format!("/api/workspaces/acme/members/{}", member.id))
        .json(json!({ "status": "disabled" }))
        .acting_as(&owner)
        .await
        .assert_ok();

    assert!(!has_hit(&hits, "POST /token") && !has_hit(&hits, "POST /revoke"));
}
