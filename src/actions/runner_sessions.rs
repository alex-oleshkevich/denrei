use std::collections::HashSet;

use denrei_client::protocol::{
    Entries, EntryKind, ErrorReason, Prompt, PromptFile, SESSION_STATE, SessionState, State, StopReason,
};
use laravel::db;
use laravel::model::{create, row, update};
use laravel::str::Uuid;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::actions::agent_sessions::{entry_change, session_change};
use crate::actions::members::lock_workspace;
use crate::actions::runners::{refresh_state, running_count};
use crate::models::{AgentSession, SessionEntry, SessionEntryKind, SessionErrorReason, SessionStatus};
use crate::runner::RunnerKey;
use crate::sync::{Action, record_change};

#[derive(db::FromRow)]
struct QueuedPrompt {
    id: Uuid,
    session_id: Uuid,
    body: Value,
    model: Option<String>,
    effort: Option<String>,
}

#[derive(Deserialize)]
struct PromptBody {
    text: String,
    attachments: Vec<PromptFile>,
}

pub async fn dispatch(key: &RunnerKey, max_running: u8, in_flight: &HashSet<Uuid>) -> laravel::Result<Vec<Prompt>> {
    let (workspace_id, agent_id) = (key.workspace_id, key.user_id);

    db::transaction(async |_| {
        lock_workspace(workspace_id).await?;
        let busy = running_count(key).await? as usize + in_flight.len();
        let free = usize::from(max_running).saturating_sub(busy);
        if free == 0 {
            return Ok(Vec::new());
        }

        let limit = (free + in_flight.len()) as i64;
        let queued = db::query!(
            "SELECT * FROM (SELECT DISTINCT ON (e.session_id) e.id, e.session_id, e.body, s.model, s.effort FROM session_entries e JOIN agent_sessions s ON s.id = e.session_id WHERE s.workspace_id = {workspace_id} AND s.agent_id = {agent_id} AND s.status IN ('idle', 'error') AND e.kind = 'prompt' AND e.sent_at IS NULL ORDER BY e.session_id, e.id) q ORDER BY q.id LIMIT {limit}"
        )
        .select_as::<QueuedPrompt>()
        .await?;

        queued
            .into_iter()
            .filter(|row| !in_flight.contains(&row.session_id))
            .take(free)
            .map(into_prompt)
            .collect::<laravel::Result<Vec<_>>>()
    })
    .await
}

pub async fn accept_prompt(key: &RunnerKey, generation: u64, session_id: Uuid, prompt_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(key.workspace_id).await?;
        let Some(mut session) = agent_session(key, &session_id.to_string()).await? else {
            return Ok(());
        };
        if !dequeue(&session, prompt_id).await? {
            return Ok(());
        }

        set_status(&mut session, SessionStatus::Running, None).await?;
        let changes = [
            entry_change(prompt_id, Action::Update),
            session_change(session.id, Action::Update),
        ];
        record_change(tx, key.workspace_id, &changes).await?;

        Ok(())
    })
    .await?;

    refresh_state(key, generation).await
}

pub async fn fail_prompt(key: &RunnerKey, generation: u64, session_id: Uuid, prompt_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(key.workspace_id).await?;
        let Some(mut session) = agent_session(key, &session_id.to_string()).await? else {
            return Ok(());
        };
        if !dequeue(&session, prompt_id).await? {
            return Ok(());
        }

        set_status(&mut session, SessionStatus::Error, Some(SessionErrorReason::TurnFailed)).await?;
        let error = insert_error(&session, ErrorReason::TurnFailed, None).await?;
        let changes = [
            entry_change(prompt_id, Action::Update),
            session_change(session.id, Action::Update),
            entry_change(error.id, Action::Insert),
        ];
        record_change(tx, key.workspace_id, &changes).await?;

        Ok(())
    })
    .await?;

    refresh_state(key, generation).await
}

pub async fn store_entries(key: &RunnerKey, entries: Entries) -> laravel::Result<Result<(), &'static str>> {
    let validated = match entries.validate() {
        Ok(validated) => validated,
        Err(reason) => return Ok(Err(reason)),
    };

    db::transaction(async |tx| {
        lock_workspace(key.workspace_id).await?;
        let Some(mut session) = agent_session(key, &entries.session_id).await? else {
            return Ok(Err("unknown session"));
        };
        if validated.is_empty() {
            return Ok(Ok(()));
        }

        let session_id = session.id;
        let acp_ids: Vec<String> = validated.iter().map(|entry| entry.entry_id.clone()).collect();
        let rows = validated.iter().map(|entry| {
            row!(SessionEntry {
                id: laravel::str::uuid7(),
                workspace_id: key.workspace_id,
                session_id,
                kind: entry_kind(entry.kind),
                acp_id: entry.entry_id.as_str(),
                body: entry.body.clone(),
                sent_at: laravel::now(),
            })
        });
        SessionEntry::upsert(
            rows,
            (SessionEntry::session_id, SessionEntry::acp_id),
            (SessionEntry::kind, SessionEntry::body),
        )
        .await?;

        let entry_ids: Vec<Uuid> = SessionEntry::query()
            .filter(SessionEntry::session_id.eq(session.id) & SessionEntry::acp_id.is_in(acp_ids))
            .order_by(SessionEntry::id.asc())
            .pluck(SessionEntry::id)
            .await?;
        update!(session {
            last_activity_at: laravel::now(),
        })
        .await?;

        let mut changes: Vec<_> = entry_ids
            .into_iter()
            .map(|entry_id| entry_change(entry_id, Action::Update))
            .collect();
        changes.push(session_change(session.id, Action::Update));
        record_change(tx, key.workspace_id, &changes).await?;

        Ok(Ok(()))
    })
    .await
}

pub async fn apply_state(key: &RunnerKey, generation: u64, state: SessionState) -> laravel::Result<bool> {
    let is_applied = db::transaction(async |tx| {
        lock_workspace(key.workspace_id).await?;
        let Some(mut session) = agent_session(key, &state.session_id).await? else {
            return Ok(false);
        };

        let mut changes = vec![session_change(session.id, Action::Update)];
        match state.state {
            State::Running => set_status(&mut session, SessionStatus::Running, None).await?,
            State::Idle => {
                set_status(&mut session, SessionStatus::Idle, None).await?;
                let stop_reason = state
                    .stop_reason
                    .filter(|reason| !matches!(reason, StopReason::EndTurn | StopReason::Cancelled));
                if stop_reason.is_some() {
                    let error = insert_error(&session, ErrorReason::TurnFailed, stop_reason).await?;
                    changes.push(entry_change(error.id, Action::Insert));
                }
            }
            State::Error => {
                let reason = state.error_reason.unwrap_or(ErrorReason::TurnFailed);
                set_status(&mut session, SessionStatus::Error, Some(error_reason(reason))).await?;
                let error = insert_error(&session, reason, None).await?;
                changes.push(entry_change(error.id, Action::Insert));
            }
        }
        record_change(tx, key.workspace_id, &changes).await?;

        Ok(true)
    })
    .await?;

    if !is_applied {
        tracing::warn!(method = SESSION_STATE, "runner message for an unknown session");
        return Ok(false);
    }
    refresh_state(key, generation).await?;

    Ok(true)
}

async fn agent_session(key: &RunnerKey, session_id: &str) -> laravel::Result<Option<AgentSession>> {
    let Ok(session_id) = Uuid::parse_str(session_id) else {
        return Ok(None);
    };

    AgentSession::first_where(
        AgentSession::workspace_id.eq(key.workspace_id)
            & AgentSession::agent_id.eq(key.user_id)
            & AgentSession::id.eq(session_id)
            & AgentSession::closed_at.is_null(),
    )
    .await
}

async fn dequeue(session: &AgentSession, prompt_id: Uuid) -> laravel::Result<bool> {
    let queued = SessionEntry::first_where(
        SessionEntry::id.eq(prompt_id)
            & SessionEntry::session_id.eq(session.id)
            & SessionEntry::kind.eq(SessionEntryKind::Prompt)
            & SessionEntry::sent_at.is_null(),
    )
    .await?;
    let Some(mut prompt) = queued else {
        return Ok(false);
    };
    update!(prompt {
        sent_at: laravel::now(),
    })
    .await?;

    Ok(true)
}

async fn set_status(
    session: &mut AgentSession,
    status: SessionStatus,
    error_reason: Option<SessionErrorReason>,
) -> laravel::Result<()> {
    update!(session {
        status,
        error_reason,
        last_activity_at: laravel::now(),
    })
    .await?;

    Ok(())
}

async fn insert_error(
    session: &AgentSession,
    reason: ErrorReason,
    stop_reason: Option<StopReason>,
) -> laravel::Result<SessionEntry> {
    let mut body = json!({ "reason": reason, "resets_at": null });
    if let Some(stop_reason) = stop_reason {
        body["stop_reason"] = json!(stop_reason);
    }

    create!(SessionEntry {
        workspace_id: session.workspace_id,
        session_id: session.id,
        kind: SessionEntryKind::Error,
        body,
        sent_at: laravel::now(),
    })
    .await
}

fn into_prompt(queued: QueuedPrompt) -> laravel::Result<Prompt> {
    let body: PromptBody = serde_json::from_value(queued.body)?;

    Ok(Prompt {
        session_id: queued.session_id.to_string(),
        prompt_id: queued.id.to_string(),
        text: body.text,
        files: body.attachments,
        model: queued.model,
        effort: queued.effort,
    })
}

fn entry_kind(kind: EntryKind) -> SessionEntryKind {
    match kind {
        EntryKind::Reply => SessionEntryKind::Reply,
        EntryKind::Thought => SessionEntryKind::Thought,
        EntryKind::Tool => SessionEntryKind::Tool,
    }
}

fn error_reason(reason: ErrorReason) -> SessionErrorReason {
    match reason {
        ErrorReason::TurnFailed => SessionErrorReason::TurnFailed,
        ErrorReason::AgentCrashed => SessionErrorReason::AgentCrashed,
        ErrorReason::UsageLimit => SessionErrorReason::UsageLimit,
        ErrorReason::ContextFull => SessionErrorReason::ContextFull,
    }
}
