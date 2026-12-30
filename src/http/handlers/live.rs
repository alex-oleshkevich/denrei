use std::time::Duration;

use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::response::Response;
use laravel::auth::RequestGuard;
use laravel::cache;
use laravel::context::Context;
use laravel::db;
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::time::{Instant, interval_at, sleep, timeout};

use crate::config::auth::{Auth, AuthMode};
use crate::config::clerk::Clerk;
use crate::http::clerk;
use crate::http::guards::AppGuard;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::hub::{Event, Hub};
use crate::models::User;

const MAX_CLIENT_FRAME_BYTES: usize = 4096;
const AUTH_FRAME_WAIT: Duration = Duration::from_secs(5);
const PING_EVERY: Duration = Duration::from_secs(25);
const PRESENCE_EVERY: Duration = Duration::from_secs(25);
const PRESENCE_SECONDS: i64 = 60;
const MAX_SOCKET_AGE: Duration = Duration::from_secs(15 * 60);
const PROTOCOL_VERSION: u8 = 1;

const CLOSE_NORMAL: u16 = 1000;
const CLOSE_SERVER_ERROR: u16 = 1011;
const CLOSE_UNAUTHENTICATED: u16 = 4401;
const CLOSE_FORBIDDEN: u16 = 4403;
const CLOSE_TOO_MANY: u16 = 4429;

struct Close(u16, &'static str);

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum ClientFrame {
    Auth { token: String },
}

pub async fn show(
    socket: WebSocketUpgrade,
    Params(SlugParam(slug)): Params<SlugParam>,
    request: Request,
) -> laravel::Result<Response> {
    let app_url = laravel::config().app.url.clone();
    if request.header("origin") != Some(app_url.trim_end_matches('/')) {
        return Err(laravel::abort(403));
    }

    let user = AppGuard.user(&request).await?;
    let context = Context::current().ok_or_else(|| laravel::Error::msg("no application context"))?;

    Ok(socket
        .max_message_size(MAX_CLIENT_FRAME_BYTES)
        .max_frame_size(MAX_CLIENT_FRAME_BYTES)
        .on_upgrade(move |socket| context.scope(serve(socket, slug, user))))
}

async fn serve(mut socket: WebSocket, slug: String, user: Option<User>) {
    if let Err(Close(code, reason)) = run(&mut socket, &slug, user).await {
        let _ = socket
            .send(Message::Close(Some(CloseFrame {
                code,
                reason: reason.into(),
            })))
            .await;
    }
}

async fn run(socket: &mut WebSocket, slug: &str, user: Option<User>) -> Result<(), Close> {
    let user = match user {
        Some(user) => user,
        None => user_from_auth_frame(socket).await?,
    };
    let (workspace, _member) = active_membership(slug, user.id)
        .await
        .map_err(server_error)?
        .ok_or(Close(CLOSE_FORBIDDEN, "not a member"))?;

    let hub = laravel::resolve::<Hub>().await.map_err(server_error)?;
    hub.start().await.map_err(server_error)?;
    let mut subscription = hub
        .join(workspace.id, user.id)
        .ok_or(Close(CLOSE_TOO_MANY, "too many sockets"))?;
    let sync_id = db::query!("SELECT last_sync_id FROM workspaces WHERE id = {workspace.id}")
        .scalar::<i64>()
        .await
        .map_err(server_error)?;
    send(socket, "hello", json!({ "sync_id": sync_id })).await?;

    let mut ping = interval_at(Instant::now() + PING_EVERY, PING_EVERY);
    let expired = sleep(MAX_SOCKET_AGE);
    tokio::pin!(expired);
    let mut marked_at = None;
    mark_present(user.id, &mut marked_at).await;

    loop {
        tokio::select! {
            event = subscription.events.recv() => match event {
                Ok(event) => match event.as_ref() {
                    Event::Delta { sync_id, changes } => {
                        if changes.iter().any(|change| revokes(change, user.id)) {
                            return Err(Close(CLOSE_FORBIDDEN, "revoked"));
                        }
                        send(socket, "delta", json!({ "sync_id": sync_id, "changes": changes })).await?;
                    }
                    Event::Resync(reason) => send(socket, "resync", json!({ "reason": reason })).await?,
                },
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                    send(socket, "resync", json!({ "reason": "lagged" })).await?;
                }
                Err(tokio::sync::broadcast::error::RecvError::Closed) => return Ok(()),
            },
            frame = socket.recv() => match frame {
                Some(Ok(Message::Close(_)) | Err(_)) | None => return Ok(()),
                Some(Ok(_)) => mark_present(user.id, &mut marked_at).await,
            },
            _ = ping.tick() => socket.send(Message::Ping(Vec::new().into())).await.map_err(|_| Close(CLOSE_NORMAL, "gone"))?,
            () = &mut expired => return Err(Close(CLOSE_NORMAL, "session expired")),
        }
    }
}

pub fn presence_key(user_id: Uuid) -> String {
    format!("presence:{user_id}")
}

async fn mark_present(user_id: Uuid, marked_at: &mut Option<Instant>) {
    if marked_at.is_some_and(|at| at.elapsed() < PRESENCE_EVERY) {
        return;
    }
    if let Err(error) = cache::put(&presence_key(user_id), true, PRESENCE_SECONDS.seconds()).await {
        tracing::warn!(error = %format_args!("{error:#}"), "could not store presence");
    }
    *marked_at = Some(Instant::now());
}

async fn user_from_auth_frame(socket: &mut WebSocket) -> Result<User, Close> {
    let unauthenticated = Close(CLOSE_UNAUTHENTICATED, "unauthenticated");
    let config = laravel::config();
    if config.section::<Auth>().mode != AuthMode::Clerk {
        return Err(unauthenticated);
    }

    let Ok(Some(Ok(Message::Text(text)))) = timeout(AUTH_FRAME_WAIT, socket.recv()).await else {
        return Err(unauthenticated);
    };
    let Ok(ClientFrame::Auth { token }) = serde_json::from_str(text.as_str()) else {
        return Err(unauthenticated);
    };

    match clerk::user(&token, config.section::<Clerk>(), &config.app.url).await {
        Ok(Some(user)) => Ok(user),
        _ => Err(unauthenticated),
    }
}

fn revokes(change: &crate::hub::Change, user_id: Uuid) -> bool {
    (change.model == "workspaces" && change.action == "D")
        || (change.model == "workspace_members"
            && change.id == user_id
            && change.data.as_ref().is_none_or(|member| member["status"] == "disabled"))
}

async fn send(socket: &mut WebSocket, kind: &str, mut body: Value) -> Result<(), Close> {
    body["v"] = json!(PROTOCOL_VERSION);
    body["type"] = json!(kind);

    socket
        .send(Message::Text(body.to_string().into()))
        .await
        .map_err(|_| Close(CLOSE_NORMAL, "gone"))
}

fn server_error(error: laravel::Error) -> Close {
    tracing::error!(%error, "live socket failed");

    Close(CLOSE_SERVER_ERROR, "server error")
}
