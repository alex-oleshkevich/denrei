use axum::body::Bytes;
use axum::extract::{FromRequest, Request as RawRequest};
use laravel::config::Section;
use laravel::http::StatusCode;
use laravel::prelude::*;
use serde::Deserialize;

use crate::actions::accounts::erase_account;
use crate::config::auth::{Auth, AuthMode};
use crate::config::clerk::Clerk;
use crate::http::clerk;
use crate::models::User;

#[derive(Deserialize)]
struct Event {
    #[serde(rename = "type")]
    kind: String,
    data: EventData,
}

#[derive(Deserialize)]
struct EventData {
    id: String,
}

// The signature is not checked: the event is only a hint, and Clerk's API says whether the user is gone.
pub async fn receive(
    auth: Section<Auth>,
    clerk_config: Section<Clerk>,
    raw_request: RawRequest,
) -> laravel::Result<StatusCode> {
    let body = match Bytes::from_request(raw_request, &()).await {
        Ok(body) => body,
        Err(error) => return Ok(error.status()),
    };
    if auth.mode != AuthMode::Clerk {
        return Ok(StatusCode::ACCEPTED);
    }
    let Ok(event) = serde_json::from_slice::<Event>(&body) else {
        return Ok(StatusCode::ACCEPTED);
    };
    let external_id = event.data.id.as_str();
    if event.kind != "user.deleted" || !clerk::is_clerk_user_id(external_id) {
        return Ok(StatusCode::ACCEPTED);
    }
    let Some(user) = User::first_where(User::external_id.eq(external_id)).await? else {
        return Ok(StatusCode::ACCEPTED);
    };

    if clerk::is_user_deleted(external_id, &clerk_config).await? {
        erase_account(user.id).await?;
        tracing::info!(user_id = %user.id, "account erased after clerk deletion");
    }

    Ok(StatusCode::ACCEPTED)
}
