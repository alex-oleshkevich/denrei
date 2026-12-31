use std::collections::HashMap;

use laravel::db::Json;
use laravel::model::{create, update};
use laravel::str::{self, Uuid};
use laravel::time::Timestamp;
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::actions::oauth::RUNNER_CLIENT_ID;
use crate::actions::projects::checked_project_ids;
use crate::models::{Connection, OauthClient, User};
use crate::runner::{CLOSE_UNAUTHENTICATED, Close, RunnerKey, RunnerRegistry};

pub const TOKEN_PREFIX: &str = "dr_";
pub const SECRET_LENGTH: usize = 43;
const LISTED_CONNECTIONS: u64 = 200;

#[derive(Serialize)]
pub struct ConnectionView {
    connection_id: Uuid,
    name: Option<String>,
    client_name: Option<String>,
    agent_name: Option<String>,
    scope: String,
    project_ids: Option<Vec<Uuid>>,
    expires_at: Option<Timestamp>,
    created_at: Timestamp,
}

impl From<&Connection> for ConnectionView {
    fn from(connection: &Connection) -> Self {
        Self {
            connection_id: connection.id,
            name: connection.name.clone(),
            client_name: None,
            agent_name: None,
            scope: connection.scope.clone(),
            project_ids: connection.project_ids.as_ref().map(|ids| ids.0.clone()),
            expires_at: connection.expires_at,
            created_at: connection.created_at,
        }
    }
}

#[derive(Clone, Copy)]
pub enum TokenKind {
    Key,
    Access,
    Refresh,
}

impl TokenKind {
    const fn name(self) -> &'static str {
        match self {
            Self::Key => "key",
            Self::Access => "at",
            Self::Refresh => "rt",
        }
    }
}

pub fn format_token(kind: TokenKind, connection_id: Uuid, secret: &str) -> String {
    format!("{TOKEN_PREFIX}{}_{connection_id}_{secret}", kind.name())
}

pub fn parse_token(token: &str) -> Option<(TokenKind, Uuid, &str)> {
    let (kind, rest) = token.strip_prefix(TOKEN_PREFIX)?.split_once('_')?;
    let (connection_id, secret) = rest.split_once('_')?;
    let kind = [TokenKind::Key, TokenKind::Access, TokenKind::Refresh]
        .into_iter()
        .find(|candidate| candidate.name() == kind)?;

    Some((kind, connection_id.parse().ok()?, secret))
}

pub fn hash_secret(secret: &str) -> Vec<u8> {
    Sha256::digest(secret.as_bytes()).to_vec()
}

pub fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    left.len() == right.len() && left.iter().zip(right).fold(0, |diff, (a, b)| diff | (a ^ b)) == 0
}

pub fn secret_matches(stored: &[u8], secret: &str) -> bool {
    constant_time_eq(stored, &hash_secret(secret))
}

pub async fn create_api_key(
    workspace_id: Uuid,
    user_id: Uuid,
    name: &str,
    scope: &str,
    expires_at: Option<Timestamp>,
    project_ids: Option<Json<Vec<Uuid>>>,
) -> laravel::Result<(Connection, String)> {
    let connection_id = str::uuid7();
    let secret = str::random(SECRET_LENGTH);
    let connection = create!(Connection {
        id: connection_id,
        workspace_id,
        user_id,
        name,
        scope,
        project_ids,
        secret_hash: hash_secret(&secret),
        expires_at,
    })
    .await?;

    Ok((connection, format_token(TokenKind::Key, connection_id, &secret)))
}

fn visible_to(workspace_id: Uuid, user: &User) -> laravel::db::Condition {
    Connection::workspace_id.eq(workspace_id)
        & Connection::revoked_at.is_null()
        & (Connection::user_id.eq(user.id) | Connection::granted_by.eq(user.id))
}

pub async fn visible_connections(workspace_id: Uuid, user: &User) -> laravel::Result<Vec<ConnectionView>> {
    let connections = Connection::query()
        .filter(visible_to(workspace_id, user))
        .order_by(Connection::created_at.desc())
        .order_by(Connection::id.asc())
        .limit(LISTED_CONNECTIONS)
        .get()
        .await?;
    let client_ids: Vec<String> = connections
        .iter()
        .filter_map(|connection| connection.client_id.clone())
        .collect();
    let client_names: HashMap<String, String> = OauthClient::query()
        .filter(OauthClient::id.is_in(client_ids))
        .get()
        .await?
        .into_iter()
        .map(|client| (client.id, client.name))
        .collect();
    let agent_ids: Vec<Uuid> = connections
        .iter()
        .filter(|connection| connection.granted_by == Some(user.id))
        .map(|connection| connection.user_id)
        .collect();
    let agent_names: HashMap<Uuid, String> = User::query()
        .filter(User::id.is_in(agent_ids))
        .get()
        .await?
        .into_iter()
        .map(|agent| (agent.id, agent.name))
        .collect();

    Ok(connections
        .iter()
        .map(|connection| ConnectionView {
            client_name: connection
                .client_id
                .as_ref()
                .and_then(|id| client_names.get(id).cloned()),
            agent_name: connection
                .granted_by
                .and_then(|_| agent_names.get(&connection.user_id).cloned()),
            ..ConnectionView::from(connection)
        })
        .collect())
}

pub async fn set_connection_projects(
    workspace_id: Uuid,
    user: &User,
    connection_id: Uuid,
    project_ids: Option<Vec<Uuid>>,
) -> laravel::Result<ConnectionView> {
    let connection = Connection::query()
        .filter(visible_to(workspace_id, user) & Connection::granted_by.is_null() & Connection::id.eq(connection_id))
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let project_ids = checked_project_ids(workspace_id, project_ids).await?;
    let current = Connection::query().filter(Connection::id.eq(connection.id));
    update!(current {
        project_ids: project_ids.clone()
    })
    .await?;

    Ok(ConnectionView::from(&Connection {
        project_ids,
        ..connection
    }))
}

pub async fn rotate_api_key(
    workspace_id: Uuid,
    user: &User,
    connection_id: Uuid,
) -> laravel::Result<(Connection, String)> {
    let connection = Connection::query()
        .filter(
            visible_to(workspace_id, user)
                & Connection::client_id.is_null()
                & Connection::granted_by.is_null()
                & Connection::id.eq(connection_id),
        )
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    // Expiry stays on rotation, so a new secret for an expired key could never be used.
    if connection
        .expires_at
        .is_some_and(|expires_at| expires_at <= laravel::now().timestamp())
    {
        return Err(laravel::abort(409));
    }

    let secret = str::random(SECRET_LENGTH);
    let current = Connection::query().filter(Connection::id.eq(connection.id));
    update!(current {
        secret_hash: hash_secret(&secret)
    })
    .await?;
    let token = format_token(TokenKind::Key, connection.id, &secret);

    Ok((connection, token))
}

pub async fn revoke_visible(workspace_id: Uuid, user: &User, connection_id: Uuid) -> laravel::Result<()> {
    let connection = Connection::query()
        .filter(visible_to(workspace_id, user) & Connection::id.eq(connection_id))
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    revoke(Connection::id.eq(connection.id)).await?;
    if connection.client_id.as_deref() == Some(RUNNER_CLIENT_ID) {
        close_runners(&[RunnerKey {
            workspace_id,
            user_id: connection.user_id,
        }])
        .await?;
    }

    Ok(())
}

pub async fn revoke_granted_runners(workspace_id: Uuid, granter_id: Uuid) -> laravel::Result<Vec<RunnerKey>> {
    let granted = || {
        Connection::workspace_id.eq(workspace_id)
            & Connection::granted_by.eq(granter_id)
            & Connection::client_id.eq(RUNNER_CLIENT_ID)
            & Connection::revoked_at.is_null()
    };
    let keys = Connection::query()
        .filter(granted())
        .get()
        .await?
        .into_iter()
        .map(|connection| RunnerKey {
            workspace_id,
            user_id: connection.user_id,
        })
        .collect();
    revoke(granted()).await?;

    Ok(keys)
}

pub async fn close_runners(keys: &[RunnerKey]) -> laravel::Result<()> {
    let registry = laravel::resolve::<RunnerRegistry>().await?;
    for key in keys {
        registry.close(key, Close::new(CLOSE_UNAUTHENTICATED, "connection revoked"));
    }

    Ok(())
}

pub async fn revoke(condition: laravel::db::Condition) -> laravel::Result<()> {
    let connections = Connection::query().filter(condition & Connection::revoked_at.is_null());
    update!(connections {
        revoked_at: laravel::now()
    })
    .await?;

    Ok(())
}
