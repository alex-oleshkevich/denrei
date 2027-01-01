use laravel::db::{self, Condition};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::validation::invalid;
use serde_json::json;

use crate::actions::agent_sessions::{
    answered_question_id, entry_change, find_session, session_change, waiting_prompts,
};
use crate::actions::members::lock_workspace;
use crate::actions::plans::grill::{MAX_QUESTION_CHARS, ensure_valid, is_line};
use crate::actions::plans::replies::{Author, Origin};
use crate::models::{AgentSession, AnswerOption, SessionEntry, SessionEntryKind, SessionStatus};
use crate::sync::{Action, record_change};

const MAX_ANSWER_CHARS: usize = 200;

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
        // A person can still remove a waiting answer, and that opens its question again.
        let waiting = waiting_prompts(workspace_id, session.id).await?;
        if waiting
            .iter()
            .any(|prompt| answered_question_id(&prompt.body).is_some())
        {
            return Err(laravel::abort_with(
                409,
                "Your last question has an answer that waits in the queue, and a person may have to send it. Do not ask \
                 again: finish what you can without it and end your turn.",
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
            & Condition::from(db::raw!("body ->> 'answer' IS NULL")),
    )
    .await
}

/// `None` opens the question again.
pub async fn set_answer(workspace_id: Uuid, question_id: Uuid, answer: Option<(&str, Uuid)>) -> laravel::Result<()> {
    let filter = SessionEntry::workspace_id.eq(workspace_id) & SessionEntry::id.eq(question_id);
    let mut question = SessionEntry::first_where(filter)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let mut body = question.body.take();
    body["answer"] = json!(answer.map(|(text, user_id)| {
        let mut shown: String = text.chars().take(MAX_ANSWER_CHARS).collect();
        if shown.len() < text.len() {
            shown.push('…');
        }

        json!({ "text": shown, "user_id": user_id })
    }));
    update!(question { body }).await?;

    Ok(())
}

pub fn has_open_question() -> Condition {
    db::raw!(
        "EXISTS (SELECT 1 FROM session_entries q WHERE q.workspace_id = agent_sessions.workspace_id AND q.session_id = agent_sessions.id AND q.kind = 'question' AND q.body ->> 'answer' IS NULL)"
    )
    .into()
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
