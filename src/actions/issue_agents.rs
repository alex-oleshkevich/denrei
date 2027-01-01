use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};

use laravel::db;
use laravel::model::update;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;
use serde_json::Value;

use crate::actions::agent_sessions::{
    SessionSummary, answered_question_id, attached_file_ids, entry_change, find_session, insert_prompt, reopen,
    session_change, summaries,
};
use crate::actions::agents::find_active_agent;
use crate::actions::files::attach_files_to_entry;
use crate::actions::members::lock_workspace;
use crate::actions::runners::active_agents;
use crate::jobs::assistant::RunAssistant;
use crate::models::{AgentSession, File, Issue, SessionEntry, SessionEntryKind, SessionStatus};
use crate::sync::{Action, record_change};

const MAX_ISSUE_AGENTS: usize = 20;
const MAX_ISSUE_SESSIONS: u64 = 500;
const MAX_RERUN_PROMPTS: u64 = 1000;
const MAX_QUESTION_CHARS: usize = 300;
const MAX_REPLY_TAIL_CHARS: i32 = 2000;

#[derive(Serialize)]
pub struct IssueAgent {
    #[serde(flatten)]
    summary: SessionSummary,
    since: Timestamp,
    question: Option<String>,
    is_waiting: bool,
    can_run_again: bool,
}

#[derive(Default, db::FromRow)]
struct SessionFacts {
    session_id: Uuid,
    has_waiting_prompt: bool,
    is_held: bool,
    reply_tail: Option<String>,
    open_question: Option<String>,
    answered_at: Option<Timestamp>,
    run_started_at: Option<Timestamp>,
    has_unanswered_prompt: bool,
    has_output: bool,
    has_error: bool,
}

pub async fn issue_agents(workspace_id: Uuid, issue: &Issue) -> laravel::Result<Vec<IssueAgent>> {
    let mut sessions = AgentSession::query()
        .filter(AgentSession::workspace_id.eq(workspace_id) & AgentSession::issue_id.eq(issue.id))
        .order_by(AgentSession::id.desc())
        .limit(MAX_ISSUE_SESSIONS)
        .get()
        .await?;
    let active_ids: HashSet<Uuid> = active_agents(workspace_id)
        .await?
        .into_iter()
        .map(|agent| agent.id)
        .collect();
    // Both sorts are stable, so each agent keeps its running session, else its open one, else its newest.
    sessions.sort_by_key(|session| (!is_running(session), session.status == SessionStatus::Closed));
    let mut seen_agent_ids = HashSet::new();
    sessions.retain(|session| active_ids.contains(&session.agent_id) && seen_agent_ids.insert(session.agent_id));
    sessions.sort_by_key(|session| (issue.delegate_id != Some(session.agent_id), Reverse(session.id)));
    sessions.truncate(MAX_ISSUE_AGENTS);

    let session_ids: Vec<Uuid> = sessions.iter().map(|session| session.id).collect();
    let mut facts = session_facts(workspace_id, &session_ids).await?;
    let states: Vec<_> = sessions
        .iter()
        .map(|session| {
            let facts = facts.remove(&session.id).unwrap_or_default();
            let can_run_again = can_run_again(session, &facts);
            let is_waiting = !is_running(session)
                && session.status != SessionStatus::Closed
                && facts.has_waiting_prompt
                && !facts.is_held;
            let since = facts
                .run_started_at
                .filter(|_| is_running(session))
                .unwrap_or(session.last_activity_at);
            let question = match session.status {
                SessionStatus::Asking => facts.open_question,
                SessionStatus::Idle => facts.reply_tail.and_then(|reply| closing_question(&reply)),
                _ => None,
            };

            (since, question, is_waiting, can_run_again)
        })
        .collect();

    Ok(summaries(workspace_id, sessions)
        .await?
        .into_iter()
        .zip(states)
        .map(|(summary, (since, question, is_waiting, can_run_again))| IssueAgent {
            summary,
            since,
            question,
            is_waiting,
            can_run_again,
        })
        .collect())
}

pub async fn run_again(workspace_id: Uuid, session_id: Uuid, user_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut session = find_session(workspace_id, session_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if find_active_agent(workspace_id, session.agent_id).await?.is_none() {
            return Err(laravel::abort_with(409, "The agent was removed from this workspace."));
        }
        let facts = session_facts(workspace_id, &[session.id])
            .await?
            .remove(&session.id)
            .unwrap_or_default();
        if !can_run_again(&session, &facts) {
            return Err(laravel::abort_with(409, "There is nothing to run again."));
        }
        let prompts = unanswered_prompts(&session, facts.answered_at).await?;
        reopen(&mut session).await?;
        let mut changes = vec![session_change(session.id, Action::Update)];
        if session.provider_id.is_some() {
            for (queue_position, mut prompt) in (0..).zip(prompts) {
                let mut body = prompt.body.take();
                if let Value::Object(fields) = &mut body {
                    fields.remove("usage_recorded");
                }
                update!(prompt {
                    body,
                    queue_position,
                    sent_at: None::<Timestamp>,
                    dispatched_at: None::<Timestamp>,
                })
                .await?;
                changes.push(entry_change(prompt.id, Action::Update));
            }
            RunAssistant::enqueue(&session).await?;
            return record_change(tx, workspace_id, &changes).await.map(|_| ());
        }

        let file_ids: Vec<Uuid> = prompts
            .iter()
            .flat_map(|prompt| attached_file_ids(&prompt.body))
            .collect();
        let mut files = File::query()
            .filter(File::workspace_id.eq(workspace_id) & File::id.is_in(file_ids))
            .get()
            .await?;

        for (queue_position, prompt) in (0..).zip(prompts) {
            let file_ids = attached_file_ids(&prompt.body);
            let attached: Vec<File> = files.extract_if(.., |file| file_ids.contains(&file.id)).collect();
            let mut body = prompt.body;
            if let Value::Object(fields) = &mut body {
                fields.remove("usage_recorded");
            }
            // A new row, because the runner refuses a prompt id it has seen.
            let entry = insert_prompt(workspace_id, &session, user_id, body, queue_position, None).await?;
            attach_files_to_entry(entry.id, &attached).await?;
            changes.push(entry_change(entry.id, Action::Insert));
        }
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

fn is_running(session: &AgentSession) -> bool {
    session.status == SessionStatus::Running
}

fn can_run_again(session: &AgentSession, facts: &SessionFacts) -> bool {
    matches!(session.status, SessionStatus::Error | SessionStatus::Closed)
        && !facts.has_waiting_prompt
        && facts.has_unanswered_prompt
        && facts.has_error
        && !facts.has_output
}

// "Unanswered" is what was sent after the last reply or Stop. A steer joins a run, so it does not start one.
async fn session_facts(workspace_id: Uuid, session_ids: &[Uuid]) -> laravel::Result<HashMap<Uuid, SessionFacts>> {
    let session_ids = session_ids.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",");
    let rows = db::query!(
        "SELECT s.id AS session_id,
             EXISTS (SELECT 1 FROM session_entries w WHERE w.workspace_id = {workspace_id} AND w.session_id = s.id AND w.kind = 'prompt' AND w.sent_at IS NULL) AS has_waiting_prompt,
             EXISTS (SELECT 1 FROM session_entries h WHERE h.workspace_id = {workspace_id} AND h.session_id = s.id AND h.kind = 'stop' AND h.body ->> 'holds_queue' = 'true') AS is_held,
             CASE WHEN answer.kind = 'reply' THEN right(answer.body ->> 'text', {MAX_REPLY_TAIL_CHARS}::int) END AS reply_tail,
             answer.sent_at AS answered_at,
             (SELECT q.body ->> 'question' FROM session_entries q WHERE q.workspace_id = {workspace_id} AND q.session_id = s.id AND q.kind = 'question' AND q.body ->> 'answer' IS NULL LIMIT 1) AS open_question,
             run.sent_at AS run_started_at,
             unanswered.has_unanswered_prompt,
             unanswered.has_output,
             unanswered.has_error
         FROM agent_sessions s
         LEFT JOIN LATERAL (
             SELECT a.kind, a.body, a.sent_at FROM session_entries a
             WHERE a.workspace_id = {workspace_id} AND a.session_id = s.id AND a.kind IN ('reply', 'stop')
             ORDER BY a.sent_at DESC, a.id DESC LIMIT 1
         ) answer ON true
         LEFT JOIN LATERAL (
             SELECT r.sent_at FROM session_entries r
             WHERE r.workspace_id = {workspace_id} AND r.session_id = s.id AND r.kind = 'prompt' AND r.sent_at IS NOT NULL AND r.steer IS NULL
             ORDER BY r.sent_at DESC, r.id DESC LIMIT 1
         ) run ON true
         LEFT JOIN LATERAL (
             SELECT coalesce(bool_or(u.kind = 'prompt'), false) AS has_unanswered_prompt,
                 coalesce(bool_or(u.kind IN ('thought', 'tool') OR (u.kind = 'prompt' AND u.body ->> 'tool_write_started' = 'true')), false) AS has_output,
                 coalesce(bool_or(u.kind = 'error'), false) AS has_error
             FROM session_entries u
             WHERE u.workspace_id = {workspace_id} AND u.session_id = s.id AND u.sent_at > coalesce(answer.sent_at, '-infinity')
         ) unanswered ON true
         WHERE s.workspace_id = {workspace_id} AND s.id = ANY(string_to_array({session_ids}, ',')::uuid[])"
    )
    .select_as::<SessionFacts>()
    .await?;

    Ok(rows.into_iter().map(|facts| (facts.session_id, facts)).collect())
}

// The prompts to send again, in the order they went out.
async fn unanswered_prompts(
    session: &AgentSession,
    answered_at: Option<Timestamp>,
) -> laravel::Result<Vec<SessionEntry>> {
    let mut unanswered = SessionEntry::workspace_id.eq(session.workspace_id)
        & SessionEntry::session_id.eq(session.id)
        & SessionEntry::kind.eq(SessionEntryKind::Prompt)
        & SessionEntry::sent_at.is_not_null();
    if let Some(answered_at) = answered_at {
        unanswered &= SessionEntry::sent_at.gt(answered_at);
    }
    let mut prompts = SessionEntry::query()
        .filter(unanswered)
        .order_by(SessionEntry::sent_at.asc())
        .order_by(SessionEntry::id.asc())
        .limit(MAX_RERUN_PROMPTS)
        .get()
        .await?;
    // A question has one answer, the last one that a person gave.
    let last_answers: HashMap<Uuid, Uuid> = prompts
        .iter()
        .filter_map(|prompt| Some((answered_question_id(&prompt.body)?, prompt.id)))
        .collect();
    // An earlier run's copies repeat their originals.
    let mut seen = HashSet::new();
    prompts.retain(|prompt| {
        if let Some(question_id) = answered_question_id(&prompt.body) {
            return last_answers.get(&question_id) == Some(&prompt.id);
        }
        let text = prompt.body["text"].as_str().map(str::to_owned);

        seen.insert((text, attached_file_ids(&prompt.body)))
    });

    Ok(prompts)
}

fn closing_question(markdown: &str) -> Option<String> {
    let line = markdown.lines().rev().map(str::trim).find(|line| !line.is_empty())?;
    let line = line.trim_end_matches(['*', '_', '`', '"']);
    if !line.ends_with('?') {
        return None;
    }
    let start = [". ", "! ", "? "]
        .iter()
        .filter_map(|end| line.rfind(end))
        .max()
        .map_or(0, |at| at + 2);
    let question = line[start..].trim_start_matches(['#', '>', '-', '*', '_', ' ']);

    Some(question.chars().take(MAX_QUESTION_CHARS).collect())
}
