use axum::body::Bytes;
use axum::extract::{FromRequest, Request as RawRequest};
use hmac::{Hmac, KeyInit, Mac};
use laravel::config::Section;
use laravel::http::{Request, StatusCode};
use laravel::time::ToSpan;
use laravel::{abort, cache};
use serde_json::Value;
use sha2::Sha256;

use crate::config::github::Github;
use crate::models::{CodeHost, CodeHostKind, CodeHostState};

const FAILED_CHECKS_PER_MINUTE: i64 = 60;
const SIGNATURE_DIGEST_BYTES: usize = 32;

pub async fn receive(config: Section<Github>, raw_request: RawRequest) -> laravel::Result<StatusCode> {
    let request = Request::from_http(raw_request);
    let ip = request.ip();
    let signature = request.headers().get("x-hub-signature-256").cloned();
    let event = request.headers().get("x-github-event").cloned();
    let body = match Bytes::from_request(request.into_http(), &()).await {
        Ok(body) => body,
        Err(error) => return Ok(error.status()),
    };

    let signature = signature.as_ref().and_then(|value| value.to_str().ok());
    if !valid_signature(config.webhook_secret.as_deref(), signature, &body) {
        let failures = cache::increment_or_add(&format!("github-webhook:failed:{ip}"), 1, 1.minute()).await?;
        return Ok(if failures > FAILED_CHECKS_PER_MINUTE {
            StatusCode::TOO_MANY_REQUESTS
        } else {
            StatusCode::UNAUTHORIZED
        });
    }

    let payload: Value = serde_json::from_slice(&body).map_err(|_| abort(400))?;
    let Some(installation_id) = payload["installation"]["id"].as_u64() else {
        return Ok(StatusCode::ACCEPTED);
    };
    let host = CodeHost::query()
        .filter(CodeHost::kind.eq(CodeHostKind::Github) & CodeHost::installation_id.eq(installation_id.to_string()))
        .first()
        .await?;
    let Some(host) = host else {
        return Ok(StatusCode::ACCEPTED);
    };

    match event.as_ref().and_then(|value| value.to_str().ok()) {
        Some("installation") => update_installation(&host, payload["action"].as_str()).await?,
        Some(event) if host.state == CodeHostState::Active => match event {
            "pull_request" => pull_request(&host, &payload),
            "pull_request_review" => pull_request_review(&host, &payload),
            "check_run" => check_run(&host, &payload),
            "check_suite" => check_suite(&host, &payload),
            "status" => status(&host, &payload),
            _ => {}
        },
        _ => {}
    }

    Ok(StatusCode::ACCEPTED)
}

fn valid_signature(secret: Option<&str>, signature: Option<&str>, body: &[u8]) -> bool {
    let Some(signature) = signature.and_then(|value| value.strip_prefix("sha256=")) else {
        return false;
    };
    let mut digest = [0; SIGNATURE_DIGEST_BYTES];
    if hex::decode_to_slice(signature, &mut digest).is_err() {
        return false;
    }

    let Some(secret) = secret.filter(|secret| !secret.trim().is_empty()) else {
        return false;
    };
    let Ok(mut mac) = Hmac::<Sha256>::new_from_slice(secret.as_bytes()) else {
        return false;
    };
    mac.update(body);
    mac.verify_slice(&digest).is_ok()
}

async fn update_installation(host: &CodeHost, action: Option<&str>) -> laravel::Result<()> {
    let (state_filter, new_state) = match action {
        Some("deleted") => (
            CodeHost::state.ne(CodeHostState::Disconnected),
            CodeHostState::Disconnected,
        ),
        Some("suspend") => (CodeHost::state.eq(CodeHostState::Active), CodeHostState::Suspended),
        Some("unsuspend") => (CodeHost::state.eq(CodeHostState::Suspended), CodeHostState::Active),
        _ => return Ok(()),
    };

    CodeHost::query()
        .filter(
            CodeHost::workspace_id.eq(host.workspace_id)
                & CodeHost::id.eq(host.id)
                & CodeHost::installation_id.eq(host.installation_id.as_str())
                & state_filter,
        )
        .update()
        .state(new_state)
        .await?;
    Ok(())
}

fn pull_request(_host: &CodeHost, _payload: &Value) {}
fn pull_request_review(_host: &CodeHost, _payload: &Value) {}
fn check_run(_host: &CodeHost, _payload: &Value) {}
fn check_suite(_host: &CodeHost, _payload: &Value) {}
fn status(_host: &CodeHost, _payload: &Value) {}
