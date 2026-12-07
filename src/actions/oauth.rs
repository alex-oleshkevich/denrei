use axum::http::Uri;
use laravel::db::{self, Json, col};
use laravel::model::{create, update};
use laravel::prelude::Dates;
use laravel::str::{self, Uuid};
use laravel::time::ToSpan;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::actions::connections::{
    SECRET_LENGTH, TokenKind, constant_time_eq, format_token, hash_secret, parse_token, revoke, secret_matches,
};
use crate::models::{Connection, OauthClient, OauthCode};

const CODE_SECONDS: i64 = 60;
const ACCESS_TOKEN_SECONDS: i64 = 3600;
const REFRESH_IDLE_DAYS: i64 = 30;
const ROTATION_RACE_SECONDS: i64 = 30;
const MAX_REDIRECT_URIS: usize = 5;
const MAX_REDIRECT_URI_LENGTH: usize = 500;
const MAX_CLIENT_NAME_LENGTH: usize = 100;
const MAX_STATE_LENGTH: usize = 500;
const CHALLENGE_LENGTH: usize = 43;
const MIN_VERIFIER_LENGTH: usize = 43;
const MAX_VERIFIER_LENGTH: usize = 128;
const UNUSED_CLIENT_HOURS: i64 = 24;
const CLI_CLIENT_ID: &str = "denrei-cli";
const LOOPBACK_HOSTS: [&str; 3] = ["127.0.0.1", "[::1]", "localhost"];
const BASE64_URL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

pub const INVALID_GRANT: &str = "invalid_grant";
pub const INVALID_TARGET: &str = "invalid_target";

pub type Grant = Result<Value, &'static str>;

#[laravel::query]
pub struct AuthorizeParams {
    pub client_id: String,
    pub redirect_uri: String,
    response_type: Option<String>,
    code_challenge: Option<String>,
    code_challenge_method: Option<String>,
    pub state: Option<String>,
    resource: Option<String>,
    pub scope: Option<String>,
}

pub fn app_url() -> String {
    laravel::config().app.url.trim_end_matches('/').to_owned()
}

pub fn is_valid_resource(resource: Option<&str>) -> bool {
    let app_url = app_url();

    resource.is_none_or(|resource| resource == app_url || resource.strip_prefix(&app_url) == Some("/mcp"))
}

fn base64_url(bytes: &[u8]) -> String {
    let mut encoded = String::new();

    for chunk in bytes.chunks(3) {
        let block = chunk.iter().enumerate().fold(0_u32, |block, (index, byte)| {
            block | u32::from(*byte) << (16 - 8 * index)
        });

        for index in 0..=chunk.len() {
            encoded.push(char::from(BASE64_URL[(block >> (18 - 6 * index) & 63) as usize]));
        }
    }

    encoded
}

fn percent_encode(value: &str) -> String {
    value
        .bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => char::from(byte).to_string(),
            _ => format!("%{byte:02X}"),
        })
        .collect()
}

fn redirect_url(redirect_uri: &str, params: &[(&str, &str)]) -> String {
    let separator = if redirect_uri.contains('?') { '&' } else { '?' };
    let query: Vec<String> = params
        .iter()
        .map(|(name, value)| format!("{name}={}", percent_encode(value)))
        .collect();

    format!("{redirect_uri}{separator}{}", query.join("&"))
}

pub fn is_redirect_uri_allowed(redirect_uri: &str) -> bool {
    let Ok(uri) = redirect_uri.parse::<Uri>() else {
        return false;
    };
    let Some(authority) = uri.authority() else {
        return false;
    };
    let host = authority.host();

    redirect_uri.len() <= MAX_REDIRECT_URI_LENGTH
        && !redirect_uri.contains('#')
        && !authority.as_str().contains('@')
        && match uri.scheme_str() {
            Some("https") => true,
            Some("http") => LOOPBACK_HOSTS.contains(&host),
            _ => false,
        }
}

pub async fn register_client(name: &str, redirect_uris: Vec<String>) -> laravel::Result<OauthClient> {
    create!(OauthClient {
        id: str::uuid7().to_string(),
        name,
        redirect_uris: Json(redirect_uris),
    })
    .await
}

pub async fn sweep_oauth() -> laravel::Result<()> {
    let codes = OauthCode::query()
        .filter(OauthCode::expires_at.lt(laravel::now().timestamp()))
        .delete()
        .await;
    let cutoff = laravel::now().minus(UNUSED_CLIENT_HOURS.hours()).timestamp();
    let clients = OauthClient::query()
        .filter(
            OauthClient::created_at.lt(cutoff)
                & OauthClient::id.ne(CLI_CLIENT_ID)
                & !db::exists(
                    db::table("connections").filter(col("connections.client_id").eq(col("oauth_clients.id"))),
                ),
        )
        .delete()
        .await;

    codes.and(clients).map(|_| ())
}

pub fn is_registration_valid(name: &str, redirect_uris: &[String]) -> bool {
    name.chars().count() <= MAX_CLIENT_NAME_LENGTH
        && (1..=MAX_REDIRECT_URIS).contains(&redirect_uris.len())
        && redirect_uris.iter().all(|uri| is_redirect_uri_allowed(uri))
}

pub async fn registered_client(client_id: &str, redirect_uri: Option<&str>) -> laravel::Result<Option<OauthClient>> {
    if client_id.contains('\0') {
        return Ok(None);
    }
    let client = OauthClient::find(client_id.to_owned()).await?;

    Ok(client.filter(|client| redirect_uri.is_none_or(|uri| client.redirect_uris.0.iter().any(|known| known == uri))))
}

impl AuthorizeParams {
    pub fn error(&self) -> Option<&'static str> {
        if self.response_type.as_deref() != Some("code") {
            return Some("unsupported_response_type");
        }
        let has_challenge = self.code_challenge.as_deref().is_some_and(|challenge| {
            challenge.len() == CHALLENGE_LENGTH
                && challenge
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"-_".contains(&byte))
        });
        let is_state_short = self
            .state
            .as_deref()
            .is_none_or(|state| state.len() <= MAX_STATE_LENGTH);
        if self.code_challenge_method.as_deref() != Some("S256") || !has_challenge || !is_state_short {
            return Some("invalid_request");
        }

        (!is_valid_resource(self.resource.as_deref())).then_some(INVALID_TARGET)
    }

    pub fn redirect(&self, params: &[(&str, &str)]) -> String {
        let issuer = app_url();
        let mut all = params.to_vec();
        all.extend(self.state.as_deref().map(|state| ("state", state)));
        all.push(("iss", &issuer));

        redirect_url(&self.redirect_uri, &all)
    }

    pub async fn issue_code(&self, workspace_id: Uuid, user_id: Uuid, scope: &str) -> laravel::Result<String> {
        let code = str::random(SECRET_LENGTH);
        create!(OauthCode {
            kind: "authorization",
            code_hash: hash_secret(&code),
            client_id: &self.client_id,
            redirect_uri: &self.redirect_uri,
            code_challenge: self.code_challenge.as_deref(),
            scope,
            workspace_id,
            user_id,
            status: "approved",
            expires_at: laravel::now().plus(CODE_SECONDS.seconds()).timestamp(),
        })
        .await?;

        Ok(code)
    }
}

fn tokens(connection: &Connection, access_secret: &str, refresh_secret: &str) -> Value {
    json!({
        "access_token": format_token(TokenKind::Access, connection.id, access_secret),
        "token_type": "Bearer",
        "expires_in": ACCESS_TOKEN_SECONDS,
        "refresh_token": format_token(TokenKind::Refresh, connection.id, refresh_secret),
        "scope": connection.scope,
    })
}

pub async fn exchange_code(client_id: &str, code: &str, verifier: &str, redirect_uri: &str) -> laravel::Result<Grant> {
    let code_hash = hash_secret(code);

    db::transaction(async |_| {
        let unconsumed = OauthCode::query().filter(
            OauthCode::code_hash.eq(code_hash.clone())
                & OauthCode::kind.eq("authorization")
                & OauthCode::consumed_at.is_null(),
        );
        let claimed = update!(unconsumed {
            consumed_at: laravel::now()
        })
        .await?;
        let Some(row) = OauthCode::first_where(OauthCode::code_hash.eq(code_hash.clone())).await? else {
            return Ok(Err(INVALID_GRANT));
        };
        if claimed == 0 {
            if let Some(connection_id) = row.connection_id {
                revoke(Connection::id.eq(connection_id)).await?;
            }

            return Ok(Err(INVALID_GRANT));
        }

        let challenge = row.code_challenge.as_deref().unwrap_or_default();
        let is_verifier_valid = (MIN_VERIFIER_LENGTH..=MAX_VERIFIER_LENGTH).contains(&verifier.len())
            && verifier
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"-._~".contains(&byte))
            && constant_time_eq(
                base64_url(&Sha256::digest(verifier.as_bytes())).as_bytes(),
                challenge.as_bytes(),
            );
        let is_match = row.client_id == client_id
            && row.redirect_uri.as_deref() == Some(redirect_uri)
            && row.expires_at > laravel::now().timestamp();
        let (Some(workspace_id), Some(user_id), Some(scope)) = (row.workspace_id, row.user_id, row.scope.as_deref())
        else {
            return Ok(Err(INVALID_GRANT));
        };
        if !is_verifier_valid || !is_match {
            return Ok(Err(INVALID_GRANT));
        }

        let (access_secret, refresh_secret) = (str::random(SECRET_LENGTH), str::random(SECRET_LENGTH));
        let connection = create!(Connection {
            id: str::uuid7(),
            workspace_id,
            user_id,
            client_id,
            scope,
            secret_hash: hash_secret(&refresh_secret),
            access_token_hash: hash_secret(&access_secret),
            access_expires_at: laravel::now().plus(ACCESS_TOKEN_SECONDS.seconds()).timestamp(),
            expires_at: laravel::now().plus(REFRESH_IDLE_DAYS.days()).timestamp(),
        })
        .await?;
        let issued = OauthCode::query().filter(OauthCode::id.eq(row.id));
        update!(issued {
            connection_id: connection.id
        })
        .await?;

        Ok(Ok(tokens(&connection, &access_secret, &refresh_secret)))
    })
    .await
}

pub async fn refresh(client_id: &str, refresh_token: &str) -> laravel::Result<Grant> {
    let Some((TokenKind::Refresh, connection_id, secret)) = parse_token(refresh_token) else {
        return Ok(Err(INVALID_GRANT));
    };
    db::transaction(async |_| {
        let Some(connection) = Connection::query()
            .filter(Connection::id.eq(connection_id))
            .lock_for_update()
            .first()
            .await?
        else {
            return Ok(Err(INVALID_GRANT));
        };
        let is_live = connection.client_id.as_deref() == Some(client_id)
            && connection.revoked_at.is_none()
            && connection
                .expires_at
                .is_some_and(|expires_at| expires_at > laravel::now().timestamp());
        if !is_live {
            return Ok(Err(INVALID_GRANT));
        }

        if !secret_matches(&connection.secret_hash, secret) {
            let is_previous = connection
                .previous_secret_hash
                .as_deref()
                .is_some_and(|previous| secret_matches(previous, secret));
            let is_racing = connection.rotated_at.is_some_and(|rotated_at| {
                rotated_at > laravel::now().minus(ROTATION_RACE_SECONDS.seconds()).timestamp()
            });
            if is_previous && !is_racing {
                revoke(Connection::id.eq(connection.id)).await?;
            }

            return Ok(Err(INVALID_GRANT));
        }

        let (access_secret, refresh_secret) = (str::random(SECRET_LENGTH), str::random(SECRET_LENGTH));
        let current = Connection::query().filter(Connection::id.eq(connection.id));
        update!(current {
            previous_secret_hash: connection.secret_hash.clone(),
            secret_hash: hash_secret(&refresh_secret),
            rotated_at: laravel::now(),
            access_token_hash: hash_secret(&access_secret),
            access_expires_at: laravel::now().plus(ACCESS_TOKEN_SECONDS.seconds()).timestamp(),
            expires_at: laravel::now().plus(REFRESH_IDLE_DAYS.days()).timestamp(),
        })
        .await?;

        Ok(Ok(tokens(&connection, &access_secret, &refresh_secret)))
    })
    .await
}

pub async fn revoke_token(client_id: &str, token: &str) -> laravel::Result<()> {
    let Some((kind, connection_id, secret)) = parse_token(token) else {
        return Ok(());
    };
    let Some(connection) = Connection::find(connection_id).await? else {
        return Ok(());
    };
    let stored_hash = match kind {
        TokenKind::Access => connection.access_token_hash.as_deref(),
        TokenKind::Refresh => Some(connection.secret_hash.as_slice()),
        TokenKind::Key => None,
    };
    let is_owner = connection.client_id.as_deref() == Some(client_id)
        && stored_hash.is_some_and(|stored| secret_matches(stored, secret));
    if is_owner {
        revoke(Connection::id.eq(connection.id)).await?;
    }

    Ok(())
}
