use std::sync::Arc;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::response::Response;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::task;
use serde_json::json;
use tokio::sync::broadcast::error::RecvError;
use tokio::time::{Instant, interval_at, sleep};

use crate::actions::pages::MAX_STATE_BYTES;
use crate::http::handlers::live::{
    CLOSE_FORBIDDEN, CLOSE_NORMAL, Close, MAX_SOCKET_AGE, PING_EVERY, enter, revokes, send as send_json, send_close,
    send_message, server_error, upgrade,
};
use crate::http::handlers::pages::PageParams;
use crate::http::handlers::workspaces::SlugParam;
use crate::http::principal::Principal;
use crate::hub::{Event, Subscription};
use crate::models::User;
use crate::page_rooms::{Ending, Outgoing, Rooms, Seat, Unmergeable};

const CLOSE_TOO_BIG: u16 = 1009;
const CLOSE_RESTARTING: u16 = 1012;
const CLOSE_BEHIND: u16 = 1013;
const CLOSE_UNREADABLE: u16 = 4400;
const CLOSE_NO_PAGE: u16 = 4404;

pub async fn show(
    socket: WebSocketUpgrade,
    Params(PageParams {
        slug: SlugParam(slug),
        page_id,
    }): Params<PageParams>,
    mut request: Request,
) -> laravel::Result<Response> {
    // An API key or OAuth token would otherwise write through a GET.
    if request.extensions_mut().get::<Principal>().is_some() {
        return Err(laravel::abort(403));
    }
    let (user, context) = upgrade(&request).await?;

    Ok(socket
        // One paste may bring as much as the whole document holds.
        .max_message_size(MAX_STATE_BYTES)
        .max_frame_size(MAX_STATE_BYTES)
        .on_upgrade(move |socket| context.scope(serve(socket, slug, page_id, user))))
}

async fn serve(mut socket: WebSocket, slug: String, page_id: Uuid, user: Option<User>) {
    if let Err(close) = run(&mut socket, &slug, page_id, user).await {
        send_close(&mut socket, close).await;
    }
}

async fn run(socket: &mut WebSocket, slug: &str, page_id: Uuid, user: Option<User>) -> Result<(), Close> {
    let (user, workspace, mut subscription) = enter(socket, slug, user).await?;
    let rooms = laravel::resolve::<Rooms>().await.map_err(server_error)?;
    let mut seat = rooms
        .join(workspace.id, page_id)
        .await
        .map_err(|error| {
            if error.is::<Unmergeable>() {
                closed_by(Ending::Unmergeable)
            } else {
                server_error(error)
            }
        })?
        .ok_or(Close(CLOSE_NO_PAGE, "no such page"))?;

    let ran = exchange(socket, &mut seat, user.id, &mut subscription).await;
    rooms.leave(seat).await;

    ran
}

async fn exchange(
    socket: &mut WebSocket,
    seat: &mut Seat,
    user_id: Uuid,
    subscription: &mut Subscription,
) -> Result<(), Close> {
    let room = seat.room.clone();
    send_json(socket, "document", json!({ "document_id": room.document_id })).await?;
    if room.is_too_long() {
        send_json(socket, "saving", json!({ "ok": false })).await?;
    }
    if room.is_save_failing() {
        send_json(socket, "stored", json!({ "ok": false })).await?;
    }
    let greeted = room.clone();
    let greeting = task::spawn_blocking(move || greeted.greeting())
        .await
        .map_err(|error| server_error(error.into()))?
        .map_err(server_error)?;
    for message in greeting {
        send_message(socket, Message::Binary(message.into())).await?;
    }

    let mut ping = interval_at(Instant::now() + PING_EVERY, PING_EVERY);
    let expired = sleep(MAX_SOCKET_AGE);
    tokio::pin!(expired);

    loop {
        tokio::select! {
            outgoing = seat.frames.recv() => match outgoing.as_deref() {
                Ok(Outgoing::Frame { from, bytes }) => {
                    if *from != seat.socket_id {
                        send_message(socket, Message::Binary(bytes.clone().into())).await?;
                    }
                }
                Ok(Outgoing::Saving(is_saving)) => send_json(socket, "saving", json!({ "ok": is_saving })).await?,
                Ok(Outgoing::Stored(is_stored)) => send_json(socket, "stored", json!({ "ok": is_stored })).await?,
                Ok(Outgoing::End(ending)) => return Err(closed_by(*ending)),
                Err(RecvError::Lagged(_)) => return Err(Close(CLOSE_BEHIND, "fell behind")),
                Err(RecvError::Closed) => return Ok(()),
            },
            event = subscription.events.recv() => match event {
                Ok(event) => {
                    if matches!(event.as_ref(), Event::Delta { changes, .. } if changes.iter().any(|change| revokes(change, user_id))) {
                        return Err(Close(CLOSE_FORBIDDEN, "revoked"));
                    }
                }
                // A missed event may be a revocation, and a new socket checks again.
                Err(RecvError::Lagged(_)) => return Err(Close(CLOSE_BEHIND, "fell behind")),
                Err(RecvError::Closed) => return Ok(()),
            },
            frame = socket.recv() => match frame {
                Some(Ok(Message::Binary(bytes))) => {
                    let (room, socket_id) = (Arc::clone(&room), seat.socket_id);
                    let reply = task::spawn_blocking(move || room.receive(socket_id, user_id, &bytes))
                        .await
                        .map_err(|error| server_error(error.into()))?
                        .ok_or(Close(CLOSE_UNREADABLE, "unreadable message"))?;
                    if let Some(reply) = reply {
                        send_message(socket, Message::Binary(reply.into())).await?;
                    }
                }
                Some(Ok(Message::Close(_))) | None => return Ok(()),
                Some(Err(_)) => return Err(Close(CLOSE_TOO_BIG, "message refused")),
                Some(Ok(_)) => {}
            },
            _ = ping.tick() => send_message(socket, Message::Ping(Vec::new().into())).await?,
            () = &mut expired => return Err(Close(CLOSE_NORMAL, "session expired")),
        }
    }
}

fn closed_by(ending: Ending) -> Close {
    match ending {
        Ending::Trashed => Close(CLOSE_NO_PAGE, "page trashed"),
        Ending::Replaced => Close(CLOSE_NORMAL, "document replaced"),
        Ending::Restarting => Close(CLOSE_RESTARTING, "server restarting"),
        Ending::Unmergeable => Close(CLOSE_UNREADABLE, "document cannot be merged"),
    }
}
