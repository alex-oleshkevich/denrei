use std::future::Future;
use std::time::Duration;

use denrei_client::guarded::{check_endpoint, guarded_client};
use denrei_client::{Client, Url};
use laravel::cache;
use laravel::crypt;
use laravel::db;
use laravel::model::update;
use laravel::prelude::Dates;
use laravel::queue::{Queueable, job};
use laravel::str::{Uuid, uuid};
use laravel::stream::TryStreamExt;
use laravel::time::{Timestamp, ToSpan};
use laravel::validation::InvalidInput;
use rmcp::transport::auth::{
    AuthError, AuthorizationManager, CredentialStore, InMemoryCredentialStore, InMemoryStateStore, OAuthClientConfig,
    StateStore, StoredAuthorizationState, StoredCredentials,
};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::actions::mcp_servers::{ListMcpServerTools, McpServerView, find_mcp_server, mcp_server_view};
use crate::actions::members::lock_workspace;
use crate::actions::oauth::app_url;
use crate::config::mcp::Mcp;
use crate::models::{
    McpAuthKind, McpCredentials, McpOauthClient, McpOauthTokens, McpPendingOauth, McpServer, McpServerStatus,
    WorkspaceMember,
};
use crate::sync::{Action, Change, mcp_change, record_change};

const STATE_MINUTES: i64 = 10;
const REFRESH_WINDOW_MINUTES: i64 = 5;
const REFRESH_COOLDOWN_SECONDS: i64 = 30;
const OAUTH_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_TOKEN_LIFETIME_SECONDS: i64 = 365 * 24 * 60 * 60;

#[laravel::input]
#[validate(authenticated)]
pub struct StartMcpOauth {
    #[validate(max_length(512))]
    client_id: Option<String>,
    #[validate(max_length(2048))]
    client_secret: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct McpOauthCallback {
    #[validate(required, max_length(4096))]
    code: String,
    #[validate(required, max_length(4096))]
    state: String,
    #[validate(max_length(2048))]
    iss: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct PendingAuthorization {
    workspace_id: Uuid,
    user_id: Uuid,
    mcp_server_id: Uuid,
    attempt_id: Uuid,
    authorization: StoredAuthorizationState,
    expires_at: Timestamp,
}

/// The token response as RFC 6749 §5.1 writes it, which rmcp's response type reads and writes too.
#[derive(Serialize, Deserialize)]
struct Tokens {
    access_token: String,
    #[serde(default = "bearer")]
    token_type: String,
    refresh_token: Option<String>,
    expires_in: Option<i64>,
}

fn bearer() -> String {
    "bearer".to_owned()
}

impl Tokens {
    fn stored(self) -> (McpOauthTokens, Option<Timestamp>) {
        let expires_at = self.expires_in.map(|seconds| {
            let lifetime = seconds.clamp(0, MAX_TOKEN_LIFETIME_SECONDS);
            laravel::now().plus(lifetime.seconds()).timestamp()
        });
        let tokens = McpOauthTokens {
            access_token: self.access_token,
            refresh_token: self.refresh_token,
        };

        (tokens, expires_at)
    }
}

/// rmcp's token types come from `oauth2`, which Denrei does not depend on, so they convert through serde.
fn convert<T: DeserializeOwned>(value: &impl Serialize) -> Result<T, AuthError> {
    serde_json::from_value(serde_json::to_value(value).map_err(invalid)?).map_err(invalid)
}

fn callback_uri() -> String {
    format!("{}/settings/mcp-servers/oauth/callback", app_url())
}

fn checked(endpoint: &str) -> Result<(), AuthError> {
    check_endpoint(endpoint, allow_private_urls())
        .map_err(|_| invalid("the provider named an address Denrei will not call"))
}

fn refused() -> InvalidInput {
    InvalidInput::new().with("state", "This sign-in link is not valid. Start again.")
}

fn allow_private_urls() -> bool {
    laravel::config().section::<Mcp>().allow_private_urls
}

fn guarded() -> Result<Client, AuthError> {
    guarded_client(allow_private_urls()).map_err(invalid)
}

/// rmcp ignores the request timeout, and the guarded client has none.
async fn within<T>(call: impl Future<Output = Result<T, AuthError>>) -> Result<T, AuthError> {
    tokio::time::timeout(OAUTH_TIMEOUT, call)
        .await
        .map_err(|_| AuthError::InternalError("the provider did not answer in time".to_owned()))?
}

fn invalid(error: impl ToString) -> AuthError {
    AuthError::InternalError(error.to_string())
}

async fn manager(url: &str) -> Result<AuthorizationManager, AuthError> {
    let mut manager = if allow_private_urls() {
        AuthorizationManager::new_allowing_private_addresses(url).await?
    } else {
        AuthorizationManager::new(url).await?
    };
    manager.with_client(guarded()?)?;

    Ok(manager)
}

/// A manager for a connection `begin_authorization` saved. The token endpoint stands in for the authorization endpoint,
/// which only the browser uses.
async fn restored_manager(client: &McpOauthClient) -> Result<AuthorizationManager, AuthError> {
    checked(&client.token_endpoint)?;

    let mut manager = manager(&client.resource).await?;
    manager.set_metadata(
        serde_json::from_value(json!({
            "authorization_endpoint": client.token_endpoint,
            "token_endpoint": client.token_endpoint,
            "token_endpoint_auth_methods_supported": client.token_endpoint_auth_methods_supported,
            "issuer": client.issuer,
        }))
        .map_err(invalid)?,
    );
    let mut config = OAuthClientConfig::new(&client.client_id, callback_uri());
    config.client_secret = client.client_secret.clone();
    manager.configure_client(config)?;

    Ok(manager)
}

/// Discovers the authorization server (the 401's `resource_metadata` first, RFC 9728), and signs Denrei in as the client
/// the member `entered`, the `known` one when the same authorization server issued it, or a newly registered one. It
/// builds the authorization URL.
async fn begin_authorization(
    server_url: &str,
    entered: Option<(String, Option<String>)>,
    known: Option<McpOauthClient>,
) -> Result<(Url, McpOauthClient, StoredAuthorizationState), AuthError> {
    checked(server_url)?;

    let redirect_uri = callback_uri();
    let mut manager = manager(server_url).await?;
    let metadata = manager.resolve_metadata().await?.metadata;
    let revocation_endpoint = metadata
        .additional_fields
        .get("revocation_endpoint")
        .and_then(|endpoint| endpoint.as_str())
        .map(str::to_owned);
    let token_endpoint_auth_methods_supported = metadata
        .additional_fields
        .get("token_endpoint_auth_methods_supported")
        .and_then(|methods| serde_json::from_value(methods.clone()).ok());
    let endpoints = [
        Some(&metadata.authorization_endpoint),
        Some(&metadata.token_endpoint),
        metadata.registration_endpoint.as_ref(),
        revocation_endpoint.as_ref(),
    ];
    for endpoint in endpoints.into_iter().flatten() {
        checked(endpoint)?;
    }
    let issuer = metadata.issuer.clone();
    let token_endpoint = metadata.token_endpoint.clone();
    manager.set_metadata(metadata);

    let scopes = manager.select_initial_scopes(&[]).await;
    let scope_names: Vec<&str> = scopes.iter().map(String::as_str).collect();
    // A client and its secret belong to the authorization server that issued them.
    let reusable = known
        .filter(|known| known.issuer == issuer && known.token_endpoint == token_endpoint)
        .map(|known| (known.client_id, known.client_secret));
    // rmcp's session registers the client but keeps its secret, so Denrei configures the client itself.
    let (client_id, client_secret) = match entered.or(reusable) {
        Some((client_id, client_secret)) => {
            let mut config = OAuthClientConfig::new(&client_id, &redirect_uri);
            config.client_secret = client_secret.clone();
            manager.configure_client(config)?;
            (client_id, client_secret)
        }
        None => {
            let registered = manager.register_client("Denrei", &redirect_uri, &scope_names).await?;
            (registered.client_id, registered.client_secret)
        }
    };

    let states = InMemoryStateStore::new();
    manager.set_state_store(states.clone());
    let url = Url::parse(&manager.get_authorization_url(&scope_names).await?)?;
    let query = |key: &str| {
        url.query_pairs()
            .find(|(name, _)| name == key)
            .map(|(_, value)| value.into_owned())
    };
    let resource = query("resource").ok_or_else(|| invalid("the authorization URL has no resource"))?;
    let csrf_token = query("state").ok_or_else(|| invalid("the authorization URL has no state"))?;
    let authorization = states
        .load(&csrf_token)
        .await?
        .ok_or_else(|| invalid("the authorization state is missing"))?;
    let client = McpOauthClient {
        client_id,
        client_secret,
        issuer,
        token_endpoint,
        token_endpoint_auth_methods_supported,
        revocation_endpoint,
        resource,
    };

    Ok((url, client, authorization))
}

/// Exchanges the code. rmcp refuses a wrong `iss`, and a missing one when the server's metadata requires it (RFC 9207).
async fn exchange_code(
    client: &McpOauthClient,
    authorization: StoredAuthorizationState,
    state: &str,
    code: &str,
    iss: Option<&str>,
) -> Result<Tokens, AuthError> {
    let mut manager = restored_manager(client).await?;
    let states = InMemoryStateStore::new();
    states.save(state, authorization).await?;
    manager.set_state_store(states);
    let response = manager.exchange_code_for_token_with_issuer(code, state, iss).await?;

    convert(&response)
}

async fn find_oauth_server(workspace_id: Uuid, mcp_server_id: Uuid) -> laravel::Result<McpServer> {
    find_mcp_server(workspace_id, mcp_server_id)
        .await?
        .filter(|server| server.auth_kind == McpAuthKind::Oauth)
        .ok_or_else(|| laravel::abort(404))
}

/// The parts of an OAuth server's credentials; a server that never started a sign-in holds none.
fn oauth_parts(server: &McpServer) -> (Option<McpOauthClient>, Option<McpOauthTokens>, Option<McpPendingOauth>) {
    match server.credentials.as_deref() {
        Some(McpCredentials::Oauth {
            client,
            tokens,
            pending,
        }) => (client.clone(), tokens.clone(), pending.clone()),
        _ => (None, None, None),
    }
}

/// The tokens a server holds, with the client that holds them, for `queue_revocation`.
pub fn oauth_grants(server: &McpServer) -> Vec<(McpOauthClient, McpOauthTokens)> {
    let (client, tokens, _) = oauth_parts(server);

    client.zip(tokens).into_iter().collect()
}

pub async fn start_mcp_oauth(
    workspace_id: Uuid,
    user_id: Uuid,
    mcp_server_id: Uuid,
    input: StartMcpOauth,
) -> laravel::Result<String> {
    let server = find_oauth_server(workspace_id, mcp_server_id).await?;
    let (client, _, pending) = oauth_parts(&server);
    let known = client.or(pending.map(|pending| pending.client));
    let entered = input.client_id.map(|client_id| (client_id, input.client_secret));
    let (mut url, new_client, authorization) =
        within(begin_authorization(&server.url, entered, known))
            .await
            .map_err(|error| match error {
                AuthError::RegistrationFailed(_) => InvalidInput::new().with(
                    "client_id",
                    "Denrei could not register with this server. Enter a client ID and secret.",
                ),
                _ => InvalidInput::new().with("url", "Denrei could not reach this server to sign in. Check its URL."),
            })?;

    let attempt_id = uuid();
    let state = PendingAuthorization {
        workspace_id,
        user_id,
        mcp_server_id,
        attempt_id,
        authorization,
        expires_at: laravel::now().plus(STATE_MINUTES.minutes()).timestamp(),
    };
    let query: Vec<(String, String)> = url
        .query_pairs()
        .filter(|(key, _)| key != "state")
        .map(|(key, value)| (key.into_owned(), value.into_owned()))
        .collect();
    url.query_pairs_mut()
        .clear()
        .extend_pairs(query)
        .append_pair("state", &crypt::encrypt(&state)?);

    db::transaction(async |_| {
        lock_workspace(workspace_id).await?;
        let mut current = find_oauth_server(workspace_id, mcp_server_id).await?;
        if current.url != server.url {
            return Err(refused().into());
        }
        // The working connection stays until a sign-in completes, so a reconnect that is never finished costs nothing.
        let (client, tokens, _) = oauth_parts(&current);
        let credentials = McpCredentials::Oauth {
            client,
            tokens,
            pending: Some(McpPendingOauth {
                attempt_id,
                client: new_client,
            }),
        };
        update!(current {
            credentials: Some(credentials)
        })
        .await?;

        Ok(())
    })
    .await?;

    Ok(url.into())
}

pub async fn complete_mcp_oauth(
    workspace_id: Uuid,
    user_id: Uuid,
    input: McpOauthCallback,
) -> laravel::Result<McpServerView> {
    let state: PendingAuthorization = crypt::decrypt(&input.state).map_err(|_| refused())?;
    if state.workspace_id != workspace_id || state.user_id != user_id || state.expires_at <= laravel::now().timestamp()
    {
        return Err(refused().into());
    }

    let mcp_server_id = state.mcp_server_id;
    let server = find_oauth_server(workspace_id, mcp_server_id).await?;
    let (_, _, pending) = oauth_parts(&server);
    let pending = pending
        .filter(|pending| pending.attempt_id == state.attempt_id)
        .ok_or_else(refused)?;
    let tokens = within(exchange_code(
        &pending.client,
        state.authorization,
        &input.state,
        &input.code,
        input.iss.as_deref(),
    ))
    .await
    .map_err(|_| InvalidInput::new().with("code", "The server refused this sign-in. Try again."))?;
    let (tokens, expires_at) = tokens.stored();

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut current = find_oauth_server(workspace_id, mcp_server_id).await?;
        let is_member = WorkspaceMember::first_where(
            WorkspaceMember::workspace_id.eq(workspace_id)
                & WorkspaceMember::user_id.eq(user_id)
                & WorkspaceMember::removed_at.is_null(),
        )
        .await?
        .is_some();
        let (old_client, old_tokens, current_pending) = oauth_parts(&current);
        let is_current_attempt = current_pending.is_some_and(|current| current.attempt_id == state.attempt_id);
        if !is_current_attempt || current.url != server.url || !is_member {
            return Err(refused().into());
        }

        let credentials = McpCredentials::Oauth {
            client: Some(pending.client),
            tokens: Some(tokens),
            pending: None,
        };
        update!(current {
            credentials: Some(credentials),
            expires_at,
            connected_by: Some(user_id),
            status: McpServerStatus::Connected,
            last_error: None::<String>
        })
        .await?;
        ListMcpServerTools { mcp_server_id }.dispatch().await?;
        queue_revocation(old_client.zip(old_tokens).into_iter().collect()).await?;
        record_change(tx, workspace_id, &[mcp_change(mcp_server_id, Action::Update)]).await?;

        Ok(())
    })
    .await?;

    mcp_server_view(workspace_id, mcp_server_id)
        .await?
        .ok_or_else(|| laravel::abort(404))
}

async fn refresh_tokens(client: &McpOauthClient, tokens: &McpOauthTokens) -> Result<Tokens, AuthError> {
    let Some(refresh_token) = &tokens.refresh_token else {
        return Err(AuthError::AuthorizationRequired);
    };
    let mut manager = restored_manager(client).await?;
    let stored = convert(&Tokens {
        access_token: tokens.access_token.clone(),
        token_type: bearer(),
        refresh_token: Some(refresh_token.clone()),
        expires_in: None,
    })?;
    let store = InMemoryCredentialStore::new();
    store
        .save(StoredCredentials::new(
            client.client_id.clone(),
            Some(stored),
            Vec::new(),
            None,
        ))
        .await?;
    manager.set_credential_store(store);
    let response = manager.refresh_token().await?;

    convert(&response)
}

#[derive(Queueable)]
pub struct RefreshMcpToken {
    pub mcp_server_id: Uuid,
    pub only_if_due: bool,
}

#[job]
impl RefreshMcpToken {
    async fn handle(self) -> laravel::Result<()> {
        refresh_mcp_token(self.mcp_server_id, self.only_if_due).await
    }
}

pub async fn queue_expiring_mcp_tokens() -> laravel::Result<()> {
    let due_before = laravel::now().plus(REFRESH_WINDOW_MINUTES.minutes()).timestamp();
    let mut servers = McpServer::query()
        .filter(
            McpServer::auth_kind.eq(McpAuthKind::Oauth)
                & (McpServer::status.eq(McpServerStatus::Connected)
                    | McpServer::status.eq(McpServerStatus::Unreachable))
                & McpServer::expires_at.lt(due_before),
        )
        .cursor();
    while let Some(server) = servers.try_next().await? {
        RefreshMcpToken {
            mcp_server_id: server.id,
            only_if_due: true,
        }
        .dispatch()
        .await?;
    }

    Ok(())
}

/// Queues a refresh unless one was queued within the cooldown, so repeated failures queue one job. It returns whether
/// it queued one.
pub async fn queue_token_refresh(mcp_server_id: Uuid) -> laravel::Result<bool> {
    let cooldown = REFRESH_COOLDOWN_SECONDS.seconds();
    if !cache::add(&format!("mcp-refresh:{mcp_server_id}"), true, cooldown).await? {
        return Ok(false);
    }
    RefreshMcpToken {
        mcp_server_id,
        only_if_due: false,
    }
    .dispatch()
    .await?;

    Ok(true)
}

/// With `only_if_due`, a token that is not close to its expiry is left alone. The provider call runs outside any
/// transaction, because it can take 30 seconds. The change reaches the runners as a new snapshot.
pub async fn refresh_mcp_token(mcp_server_id: Uuid, only_if_due: bool) -> laravel::Result<()> {
    let Some(server) = McpServer::first_where(McpServer::id.eq(mcp_server_id)).await? else {
        return Ok(());
    };
    let is_connected = matches!(server.status, McpServerStatus::Connected | McpServerStatus::Unreachable);
    let due_before = laravel::now().plus(REFRESH_WINDOW_MINUTES.minutes()).timestamp();
    let is_due = !only_if_due || server.expires_at.is_some_and(|expires_at| expires_at < due_before);
    let (Some(client), Some(old_tokens), _) = oauth_parts(&server) else {
        return Ok(());
    };
    if !is_connected || !is_due {
        return Ok(());
    }

    let renewal = match within(refresh_tokens(&client, &old_tokens)).await {
        Ok(tokens) => Some(tokens.stored()),
        Err(AuthError::TokenRefreshRejected(_) | AuthError::AuthorizationRequired) => None,
        Err(_) => {
            tracing::warn!(%mcp_server_id, "an MCP token refresh failed; it runs again on the next pass");
            return Ok(());
        }
    };

    db::transaction(async |tx| {
        lock_workspace(server.workspace_id).await?;
        let Some(mut current) = McpServer::first_where(McpServer::id.eq(mcp_server_id)).await? else {
            return Ok(());
        };
        // A reconnect or a URL change meanwhile replaced the tokens this refresh started from.
        let (current_client, current_tokens, pending) = oauth_parts(&current);
        if current_tokens.as_ref() != Some(&old_tokens) {
            return Ok(());
        }
        match renewal {
            Some((tokens, expires_at)) => {
                let credentials = McpCredentials::Oauth {
                    client: current_client,
                    tokens: Some(tokens),
                    pending,
                };
                update!(current {
                    credentials: Some(credentials),
                    expires_at
                })
                .await?;
                ListMcpServerTools { mcp_server_id }.dispatch().await?;
            }
            None => {
                let credentials = McpCredentials::Oauth {
                    client: current_client,
                    tokens: None,
                    pending,
                };
                update!(current {
                    credentials: Some(credentials),
                    expires_at: None::<Timestamp>,
                    status: McpServerStatus::ReconnectNeeded,
                    last_error: Some("The provider refused to renew the access token.".to_owned())
                })
                .await?;
            }
        }
        record_change(tx, server.workspace_id, &[mcp_change(mcp_server_id, Action::Update)]).await?;

        Ok(())
    })
    .await
}

/// The job carries live tokens, so the queue holds them sealed.
#[derive(Queueable)]
pub struct RevokeMcpTokens {
    sealed_grants: String,
}

#[job]
impl RevokeMcpTokens {
    async fn handle(self) -> laravel::Result<()> {
        let grants: Vec<(McpOauthClient, McpOauthTokens)> = crypt::decrypt(&self.sealed_grants)?;
        revoke(&grants).await;

        Ok(())
    }
}

/// Inside a transaction the job is queued once the transaction commits.
pub async fn queue_revocation(grants: Vec<(McpOauthClient, McpOauthTokens)>) -> laravel::Result<()> {
    if grants.is_empty() {
        return Ok(());
    }
    RevokeMcpTokens {
        sealed_grants: crypt::encrypt(&grants)?,
    }
    .dispatch()
    .await?;

    Ok(())
}

/// Best effort (RFC 7009): it revokes the refresh token, or else the access token, and logs a failure without the token.
async fn revoke(grants: &[(McpOauthClient, McpOauthTokens)]) {
    let Ok(http) = guarded() else {
        return;
    };

    for (client, tokens) in grants {
        revoke_grant(&http, client, tokens).await;
    }
}

async fn revoke_grant(http: &Client, client: &McpOauthClient, tokens: &McpOauthTokens) {
    let Some(endpoint) = client
        .revocation_endpoint
        .as_deref()
        .filter(|endpoint| checked(endpoint).is_ok())
    else {
        return;
    };
    let (token, hint) = match &tokens.refresh_token {
        Some(token) => (token, "refresh_token"),
        None => (&tokens.access_token, "access_token"),
    };

    let mut form = vec![("token", token.as_str()), ("token_type_hint", hint)];
    let request = http.post(endpoint).timeout(OAUTH_TIMEOUT);
    let request = match &client.client_secret {
        Some(secret) if client.uses_secret_post() => {
            form.push(("client_id", &client.client_id));
            form.push(("client_secret", secret));
            request
        }
        Some(secret) => request.basic_auth(&client.client_id, Some(secret)),
        None => {
            form.push(("client_id", &client.client_id));
            request
        }
    };
    match request.form(&form).send().await {
        Ok(response) if response.status().is_success() => {}
        Ok(response) => tracing::warn!(
            status = response.status().as_u16(),
            "an MCP token revocation was refused"
        ),
        Err(_) => tracing::warn!("an MCP token revocation failed"),
    }
}

/// Drops the tokens of the servers `user_id` connected, and queues their revocation for when the transaction commits.
pub async fn release_member_servers(workspace_id: Uuid, user_id: Uuid) -> laravel::Result<Vec<Change>> {
    let servers = McpServer::query()
        .filter(McpServer::workspace_id.eq(workspace_id) & McpServer::connected_by.eq(user_id))
        .get()
        .await?;

    let mut changes = Vec::new();
    let mut grants = Vec::new();
    for mut server in servers {
        let (client, tokens, _) = oauth_parts(&server);
        let credentials = McpCredentials::Oauth {
            client: client.clone(),
            tokens: None,
            pending: None,
        };
        update!(server {
            credentials: Some(credentials),
            expires_at: None::<Timestamp>,
            connected_by: None::<Uuid>,
            status: McpServerStatus::ReconnectNeeded,
            last_error: Some("The member who connected this server left the workspace.".to_owned())
        })
        .await?;
        changes.push(mcp_change(server.id, Action::Update));
        grants.extend(client.zip(tokens));
    }
    queue_revocation(grants).await?;

    Ok(changes)
}
