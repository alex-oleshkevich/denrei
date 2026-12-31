use laravel::db;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::validation::invalid;
use serde_json::json;

use crate::actions::agent_sessions::{entry_change, find_session, session_change};
use crate::actions::members::lock_workspace;
use crate::actions::plans::grill::{MAX_QUESTION_CHARS, ensure_valid, is_line};
use crate::actions::plans::replies::{Author, Origin};
use crate::models::{AgentSession, AnswerOption, SessionEntry, SessionEntryKind, SessionStatus};
use crate::sync::{Action, record_change};

pub async fn ask_question(
    author: &Author,
    session_id: Option<Uuid>,
    question: &str,
    options: Vec<AnswerOption>,
    recommended: Option<usize>,
) -> laravel::Result<()> {
    if !is_line(question, MAX_QUESTION_CHARS) {
        invalid!(question => "Ask one line of at most 500 characters.");
    }
    let recommended = if options.is_empty() {
        None
    } else {
        Some(ensure_valid(&options, recommended)?)
    };
    let body = json!({ "question": question, "options": options, "recommended": recommended, "answer": null });
    let workspace_id = author.workspace_id;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let session = asking_session(author, session_id).await?;
        if session.plan_id.is_some() {
            return Err(laravel::abort_with(
                409,
                "In a plan's chat, ask with plan_write and options.",
            ));
        }
        if open_question(workspace_id, session.id).await?.is_some() {
            return Err(laravel::abort_with(
                409,
                "You already asked a question. End your turn and wait for the answer.",
            ));
        }
        let entry = create!(SessionEntry {
            workspace_id,
            session_id: session.id,
            kind: SessionEntryKind::Question,
            body: body.clone(),
            sent_at: laravel::now(),
        })
        .await?;
        let changes = [
            entry_change(entry.id, Action::Insert),
            session_change(session.id, Action::Update),
        ];
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

pub async fn open_question(workspace_id: Uuid, session_id: Uuid) -> laravel::Result<Option<SessionEntry>> {
    SessionEntry::first_where(
        SessionEntry::workspace_id.eq(workspace_id)
            & SessionEntry::session_id.eq(session_id)
            & SessionEntry::kind.eq(SessionEntryKind::Question)
            & db::Condition::from(db::raw!("body ->> 'answer' IS NULL")),
    )
    .await
}

/// The status of a session with no turn running.
pub async fn resting_status(session: &AgentSession) -> laravel::Result<SessionStatus> {
    let question = open_question(session.workspace_id, session.id).await?;

    Ok(question.map_or(SessionStatus::Idle, |_| SessionStatus::Asking))
}

async fn asking_session(author: &Author, session_id: Option<Uuid>) -> laravel::Result<AgentSession> {
    let Author {
        workspace_id,
        agent_id,
        origin,
    } = *author;
    match origin {
        Origin::Prompt { prompt_entry_id, .. } => {
            let prompt = SessionEntry::first_where(
                SessionEntry::workspace_id.eq(workspace_id) & SessionEntry::id.eq(prompt_entry_id),
            )
            .await?
            .ok_or_else(|| laravel::abort(404))?;

            find_session(workspace_id, prompt.session_id)
                .await?
                .ok_or_else(|| laravel::abort(404))
        }
        Origin::Runner => {
            let mut filter = AgentSession::workspace_id.eq(workspace_id)
                & AgentSession::agent_id.eq(agent_id)
                & AgentSession::status.eq(SessionStatus::Running)
                & AgentSession::closed_at.is_null();
            if let Some(session_id) = session_id {
                filter &= AgentSession::id.eq(session_id);
            }
            let mut running = AgentSession::query().filter(filter).limit(2).get().await?.into_iter();

            match (running.next(), running.next()) {
                (Some(session), None) => Ok(session),
                (Some(_), Some(_)) => Err(laravel::abort_with(
                    409,
                    "You have several running sessions. Pass `session`: the id in the path of your working folder.",
                )),
                (None, _) if session_id.is_some() => {
                    Err(laravel::abort_with(409, "You have no running session with this id."))
                }
                (None, _) => Err(laravel::abort_with(409, "You have no running session.")),
            }
        }
        Origin::Outside => Err(laravel::abort_with(
            409,
            "Only an agent in a running Denrei session can ask here. Use an issue or a comment.",
        )),
    }
}
