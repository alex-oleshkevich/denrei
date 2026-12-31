use axum::body::Bytes;
use axum::extract::{FromRequest, Request as RawRequest};
use hmac::{Hmac, KeyInit, Mac};
use laravel::config::Section;
use laravel::db::Json;
use laravel::http::{Request, StatusCode};
use laravel::time::ToSpan;
use laravel::{abort, cache, db};
use serde_json::Value;
use sha2::Sha256;

use crate::actions::repositories::{has_other_path, unlink_lost_repositories};
use crate::config::github::Github;
use crate::http::github::{repository_path, valid_head_sha};
use crate::jobs::record_pull_request_activity::RecordPullRequestActivity;
use crate::jobs::refresh_repository_paths::RefreshRepositoryPaths;
use crate::jobs::sync_pull_request::SyncPullRequest;
use crate::jobs::wake_for_review::WakeForReview;
use crate::models::{CodeHost, CodeHostKind, CodeHostState, Repository};

const FAILED_CHECKS_PER_MINUTE: i64 = 60;
const SIGNATURE_DIGEST_BYTES: usize = 32;
const MAX_CHECK_SYNC_TARGETS: i64 = 100;
const MERGE_DELAY_SECONDS: i64 = 30;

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

    let event = event.as_ref().and_then(|value| value.to_str().ok());
    let repository = &payload["repository"];
    // Deliveries can arrive late or out of order, so a new name here only starts a look at GitHub.
    let is_renamed = match (repository["id"].as_i64(), repository["full_name"].as_str()) {
        (Some(repository_id), Some(path)) => has_other_path(&host, repository_id, path).await?,
        _ => event == Some("installation_target"),
    };
    if is_renamed {
        RefreshRepositoryPaths {
            workspace_id: host.workspace_id,
            code_host_id: host.id,
            installation_id,
        }
        .dispatch()
        .await?;
    }

    match event {
        Some("installation") => update_installation(&host, payload["action"].as_str()).await?,
        Some("installation_repositories") => {
            let removed = payload["repositories_removed"].as_array().into_iter().flatten();
            let removed_ids: Vec<i64> = removed.filter_map(|repository| repository["id"].as_i64()).collect();
            unlink_lost_repositories(&host, Repository::host_repository_id.is_in(removed_ids)).await?;
        }
        Some(event) if host.state == CodeHostState::Active => match event {
            "pull_request" | "pull_request_review" => pull_request(&host, installation_id, event, &payload).await?,
            "check_run" | "check_suite" => {
                let check = &payload[event];
                sync_head(
                    &host,
                    installation_id,
                    &payload["repository"],
                    &check["head_sha"],
                    &check["pull_requests"],
                )
                .await?;
            }
            "status" => {
                sync_head(
                    &host,
                    installation_id,
                    &payload["repository"],
                    &payload["sha"],
                    &Value::Null,
                )
                .await?
            }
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

    db::transaction(async |tx| {
        crate::actions::members::lock_workspace(host.workspace_id).await?;
        let updated = CodeHost::query()
            .filter(
                CodeHost::workspace_id.eq(host.workspace_id)
                    & CodeHost::id.eq(host.id)
                    & CodeHost::installation_id.eq(host.installation_id.as_str())
                    & state_filter,
            )
            .update()
            .state(new_state)
            .await?;
        if updated > 0 {
            crate::actions::pull_requests::record_code_host_change(tx, host.workspace_id, host.id).await?;
        }
        Ok(())
    })
    .await
}

async fn pull_request(host: &CodeHost, installation_id: u64, event: &str, payload: &Value) -> laravel::Result<()> {
    let repository = &payload["repository"];
    if event == "pull_request"
        && let (Some(repository_id), Some(path), Some(number)) = (
            repository["id"].as_i64(),
            repository["full_name"].as_str(),
            payload["number"].as_i64().and_then(|number| i32::try_from(number).ok()),
        )
    {
        if payload["action"] == "reopened" {
            forget_checks(host, repository_id, number).await?;
        }
        dispatch_sync(host, installation_id, repository_id, path, number).await?;
    }

    if let Some(job) = RecordPullRequestActivity::from_delivery(host, event, payload) {
        // A merge waits for the debounced state sync, so a pull request opened or closed just before it counts.
        let delay = if job.is_merge() { MERGE_DELAY_SECONDS } else { 0 };
        job.dispatch().delay(delay.seconds()).await?;
    }
    if event == "pull_request_review"
        && let Some(job) = WakeForReview::from_delivery(host, installation_id, payload)
    {
        job.dispatch().await?;
    }

    Ok(())
}

/// The sync then reports the checks again, because the preview went away with the close.
async fn forget_checks(host: &CodeHost, repository_id: i64, number: i32) -> laravel::Result<()> {
    let (workspace_id, code_host_id) = (host.workspace_id, host.id);
    db::query!(
        "UPDATE pull_requests p SET checks = NULL FROM repositories r
         WHERE r.id = p.repository_id AND r.workspace_id = {workspace_id} AND r.code_host_id = {code_host_id}
           AND r.host_repository_id = {repository_id} AND p.workspace_id = {workspace_id} AND p.number = {number}"
    )
    .statement()
    .await?;

    Ok(())
}

async fn sync_head(
    host: &CodeHost,
    installation_id: u64,
    repository: &Value,
    sha: &Value,
    pull_requests: &Value,
) -> laravel::Result<()> {
    let Some(sha) = sha.as_str().filter(|sha| valid_head_sha(sha)) else {
        return Ok(());
    };
    let Some(repository_id) = repository["id"].as_i64().filter(|id| *id > 0) else {
        return Ok(());
    };
    let path = repository["full_name"]
        .as_str()
        .filter(|path| repository_path(path).is_some());
    let numbers = Json(
        pull_requests
            .as_array()
            .into_iter()
            .flatten()
            .take(MAX_CHECK_SYNC_TARGETS as usize)
            .filter(|pull| pull["base"]["repo"]["id"].as_i64().is_none_or(|id| id == repository_id))
            .filter_map(|pull| i32::try_from(pull["number"].as_i64()?).ok())
            .filter(|number| *number > 0)
            .collect::<Vec<_>>(),
    );

    let workspace_id = host.workspace_id;
    let code_host_id = host.id;
    let targets = db::query!(
        "SELECT r.path, p.number FROM repositories r
         JOIN pull_requests p ON p.repository_id = r.id
         WHERE r.workspace_id = {workspace_id} AND r.code_host_id = {code_host_id}
           AND r.host_repository_id = {repository_id}
           AND p.workspace_id = {workspace_id}
           AND (p.head_sha = {sha} OR p.number IN (SELECT value::integer FROM jsonb_array_elements_text({numbers})))
         ORDER BY p.number LIMIT {MAX_CHECK_SYNC_TARGETS}"
    )
    .select_as::<(String, i32)>()
    .await?;

    for (stored_path, number) in targets {
        dispatch_sync(
            host,
            installation_id,
            repository_id,
            path.unwrap_or(&stored_path),
            number,
        )
        .await?;
    }
    Ok(())
}

async fn dispatch_sync(
    host: &CodeHost,
    installation_id: u64,
    repository_id: i64,
    path: &str,
    number: i32,
) -> laravel::Result<()> {
    if repository_id > 0 && number > 0 && repository_path(path).is_some() {
        SyncPullRequest {
            workspace_id: host.workspace_id,
            code_host_id: host.id,
            installation_id,
            repository_id,
            path: path.to_owned(),
            number,
        }
        .dispatch()
        .await?;
    }
    Ok(())
}
