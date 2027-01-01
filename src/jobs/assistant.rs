use std::time::{Duration, Instant};

use laravel::db;
use laravel::model::{create, update};
use laravel::queue::{Queueable, job};
use laravel::str::{Uuid, uuid7};
use serde_json::{Value, json};

use crate::actions::agent_sessions::{
    CONTEXT_PLAN_ID, entry_change, find_session, page_note, session_change, waiting_prompts,
};
use crate::actions::agents::{agent_setting, find_active_agent};
use crate::actions::loops::today_in_timezone;
use crate::actions::members::lock_workspace;
use crate::actions::pages::find_page;
use crate::actions::plans::note::{message_note, plan_note, references_note, selection_note};
use crate::actions::plans::{find_plan, insert_draft, pin_waiting_prompts, plan_change};
use crate::actions::projects::{ProjectScope, find_project};
use crate::actions::references::plan_references;
use crate::actions::session_questions::resting_status;
use crate::actions::{assistant_code, inference, web_fetch};
use crate::http::agent_skill::PLANNING_GUIDE;
use crate::http::mcp::assistant;
use crate::http::principal::is_active_member;
use crate::jobs::email_agent_stopped::EmailAgentStopped;
use crate::models::{
    AgentSession, AiProvider, Mockup, Plan, PlanItem, PlanItemKind, SessionEntry, SessionEntryKind, SessionErrorReason,
    SessionStatus, User, UserKind, Workspace,
};
use crate::sync::{Action, record_change};

const PROMPT: &str = include_str!("../../resources/assistant-prompt.md");
const HISTORY: u64 = 40;
// A plan's first draft reads, then writes the outline, the board and several screens, each in a round of its own.
const MAX_ROUNDS: usize = 24;
const MAX_TOOL_BYTES: usize = 128 * 1024;
const UPDATE_INTERVAL: Duration = Duration::from_millis(150);
const TURN_TIMEOUT: Duration = Duration::from_secs(540);
const STOP_CHECK: Duration = Duration::from_secs(1);
const RECOVERY_BATCH: i64 = 100;

// A name is a member's own text, so it cannot start a line of the system prompt.
fn on_one_line(name: &str) -> String {
    name.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[derive(Queueable)]
pub struct RunAssistant {
    pub workspace_id: Uuid,
    pub session_id: Uuid,
}

#[derive(Debug, thiserror::Error)]
#[error("{0}")]
struct ContextUnavailable(&'static str);

fn unavailable(message: &'static str) -> laravel::Error {
    laravel::Error::new(409, ContextUnavailable(message))
}

async fn check_board_selection(plan: &Plan, body: &Value) -> laravel::Result<()> {
    let Some(items) = body["plan_item_ids"].as_array() else {
        return Ok(());
    };
    let missing = || unavailable("A selected board item was moved, deleted, or is no longer accessible.");
    let (mut item_ids, mut parts) = (Vec::new(), Vec::new());
    for item in items {
        let item = item.as_str().ok_or_else(missing)?;
        if let Some((id, part)) = item.split_once('/') {
            parts.push((id.parse::<Uuid>().map_err(|_| missing())?, part));
        } else {
            item_ids.push(item.parse::<Uuid>().map_err(|_| missing())?);
        }
    }

    let part_mockup_ids: Vec<Uuid> = parts.iter().map(|(id, _)| *id).collect();
    let rows = PlanItem::query()
        .filter(
            PlanItem::workspace_id.eq(plan.workspace_id)
                & PlanItem::plan_id.eq(plan.id)
                & PlanItem::deleted_at.is_null()
                & PlanItem::kind.is_not_in([PlanItemKind::Epic, PlanItemKind::Fact])
                & (PlanItem::id.is_in(item_ids.clone()) | PlanItem::mockup_id.is_in(part_mockup_ids)),
        )
        .get()
        .await?;
    let mockup_ids: Vec<Uuid> = rows.iter().filter_map(|row| row.mockup_id).collect();
    let mockups = Mockup::query()
        .filter(
            Mockup::workspace_id.eq(plan.workspace_id)
                & Mockup::plan_id.eq(plan.id)
                & Mockup::deleted_at.is_null()
                & Mockup::id.is_in(mockup_ids),
        )
        .get()
        .await?;
    let items_exist = item_ids.into_iter().all(|id| {
        rows.iter().any(|row| {
            row.id == id
                && match row.kind {
                    PlanItemKind::Draft => row.x.is_some(),
                    PlanItemKind::Screen => mockups.iter().any(|mockup| row.mockup_id == Some(mockup.id)),
                    _ => true,
                }
        })
    });
    let parts_exist = parts.into_iter().all(|(id, part)| {
        mockups
            .iter()
            .any(|mockup| mockup.id == id && mockup.parts.as_ref().is_some_and(|parts| parts.0.contains_key(part)))
    });
    if !items_exist || !parts_exist {
        return Err(missing());
    }

    Ok(())
}

async fn turn_context(session: &AgentSession, prompt: &SessionEntry) -> laravel::Result<Option<Plan>> {
    let body = &prompt.body;
    let board_id = body.get(CONTEXT_PLAN_ID);
    let plan_id = match (body["attached_plan_id"].as_str(), board_id) {
        (Some(id), _) => id.parse::<Uuid>().ok(),
        (None, Some(board)) => board.as_str().and_then(|id| id.parse::<Uuid>().ok()),
        (None, None) if body["page_id"].is_string() => None,
        (None, None) => session.plan_id,
    };
    let page_id = body["page_id"].as_str().and_then(|id| id.parse().ok());
    if page_id.is_some() || plan_id.is_some() {
        let author_id = body["context_author_id"]
            .as_str()
            .and_then(|id| id.parse::<Uuid>().ok())
            .or(prompt.author_id)
            .ok_or_else(|| unavailable("The sender no longer has access to this context."))?;
        if !is_active_member(session.workspace_id, author_id).await? {
            return Err(unavailable("The sender no longer has access to this context."));
        }
    }

    if let Some(page_id) = page_id {
        let page = find_page(session.workspace_id, page_id).await?;
        if page.is_none_or(|page| {
            page.deleted_at.is_some()
                || session.project_id.is_some_and(|id| page.project_id != Some(id))
                || body
                    .get("page_project_id")
                    .is_some_and(|id| *id != json!(page.project_id))
                || body
                    .get("page_parent_id")
                    .is_some_and(|id| *id != json!(page.parent_id))
        }) {
            return Err(unavailable(
                "The selected page was moved, deleted, or is no longer accessible.",
            ));
        }
    }
    let Some(plan_id) = plan_id else {
        return Ok(None);
    };
    let plan = Plan::first_where(
        Plan::workspace_id.eq(session.workspace_id) & Plan::id.eq(plan_id) & Plan::deleted_at.is_null(),
    )
    .await?
    .filter(|plan| {
        body.get("plan_project_id")
            .is_none_or(|id| *id == json!(plan.project_id))
    })
    .ok_or_else(|| unavailable("The selected plan was moved, deleted, or is no longer accessible."))?;
    if board_id.is_some() {
        check_board_selection(&plan, body).await?;
    }

    Ok(Some(plan))
}

impl RunAssistant {
    pub async fn enqueue(session: &AgentSession) -> laravel::Result<()> {
        let job = Self {
            workspace_id: session.workspace_id,
            session_id: session.id,
        };
        db::after_commit(async move || {
            job.dispatch().await?;
            Ok(())
        })
        .await
    }

    async fn claim(&self) -> laravel::Result<Option<(AgentSession, SessionEntry)>> {
        let workspace_id = self.workspace_id;
        let session_id = self.session_id;
        db::transaction(async |tx| {
            if lock_workspace(workspace_id).await?.deleted_at.is_some() {
                return Ok(None);
            }
            let Some(mut session) = find_session(workspace_id, session_id).await? else {
                return Ok(None);
            };
            let is_resting = matches!(
                session.status,
                SessionStatus::Idle | SessionStatus::Asking | SessionStatus::Error
            );
            if session.provider_id.is_none() || !is_resting {
                return Ok(None);
            }
            if SessionEntry::query()
                .filter(
                    SessionEntry::workspace_id.eq(workspace_id)
                        & SessionEntry::session_id.eq(session_id)
                        & SessionEntry::kind.eq(SessionEntryKind::Stop)
                        & db::Condition::from(db::raw!("body ->> 'holds_queue' = 'true'")),
                )
                .exists()
                .await?
            {
                return Ok(None);
            }
            let Some(mut prompt) = waiting_prompts(workspace_id, session_id).await?.into_iter().next() else {
                return Ok(None);
            };
            update!(prompt {
                sent_at: laravel::now()
            })
            .await?;
            update!(session {
                status: SessionStatus::Running,
                error_reason: None::<SessionErrorReason>,
                last_activity_at: laravel::now()
            })
            .await?;
            record_change(
                tx,
                workspace_id,
                &[
                    entry_change(prompt.id, Action::Update),
                    session_change(session_id, Action::Update),
                ],
            )
            .await?;
            Ok(Some((session, prompt)))
        })
        .await
    }

    async fn active(&self, prompt_id: Uuid) -> laravel::Result<bool> {
        let workspace_id = self.workspace_id;
        let session_id = self.session_id;
        let current = db::query!(
            "SELECT e.id FROM agent_sessions s JOIN session_entries e ON e.session_id = s.id AND e.workspace_id = s.workspace_id
             JOIN workspaces w ON w.id = s.workspace_id AND w.deleted_at IS NULL
             WHERE s.workspace_id = {workspace_id} AND s.id = {session_id} AND s.status = 'running'
             AND e.kind = 'prompt' AND e.sent_at IS NOT NULL ORDER BY e.sent_at DESC, e.id DESC LIMIT 1"
        ).scalar::<Uuid>().await?;
        Ok(current == Some(prompt_id))
    }

    async fn stopped(&self, prompt_id: Uuid) -> laravel::Result<()> {
        loop {
            tokio::time::sleep(STOP_CHECK).await;
            if !self.active(prompt_id).await? {
                return Ok(());
            }
        }
    }

    async fn reply(&self, prompt: &SessionEntry, id: Uuid, text: String) -> laravel::Result<()> {
        let workspace_id = self.workspace_id;
        let session_id = self.session_id;
        db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            if !self.active(prompt.id).await? {
                return Err(laravel::abort(409));
            }
            let body = json!({"text":text});
            let action = if let Some(mut entry) =
                SessionEntry::first_where(SessionEntry::workspace_id.eq(workspace_id) & SessionEntry::id.eq(id)).await?
            {
                update!(entry { body }).await?;
                Action::Update
            } else {
                create!(SessionEntry {
                    id,
                    workspace_id,
                    session_id,
                    kind: SessionEntryKind::Reply,
                    body,
                    sent_at: laravel::now()
                })
                .await?;
                Action::Insert
            };
            record_change(tx, workspace_id, &[entry_change(id, action)]).await?;
            Ok(())
        })
        .await
    }

    async fn mark_tool_write(&self, prompt_id: Uuid) -> laravel::Result<()> {
        let workspace_id = self.workspace_id;
        let session_id = self.session_id;
        db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            if !self.active(prompt_id).await? {
                return Err(laravel::abort(409));
            }
            let mut prompt = SessionEntry::first_where(
                SessionEntry::workspace_id.eq(workspace_id)
                    & SessionEntry::session_id.eq(session_id)
                    & SessionEntry::id.eq(prompt_id),
            )
            .await?
            .ok_or_else(|| laravel::abort(404))?;
            if prompt.body["tool_write_started"].as_bool() == Some(true) {
                return Ok(());
            }
            let mut body = prompt.body.take();
            body["tool_write_started"] = json!(true);
            update!(prompt { body }).await?;
            record_change(tx, workspace_id, &[entry_change(prompt_id, Action::Update)]).await?;
            Ok(())
        })
        .await
    }

    async fn attach_plan(&self, prompt: &SessionEntry) -> laravel::Result<Plan> {
        let workspace_id = self.workspace_id;
        db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            if !self.active(prompt.id).await? {
                return Err(laravel::abort(409));
            }
            let mut session = find_session(workspace_id, self.session_id)
                .await?
                .ok_or_else(|| laravel::abort(404))?;
            if let Some(plan_id) = session.plan_id {
                return find_plan(workspace_id, plan_id, &ProjectScope::All, false).await;
            }
            let mut prompt = SessionEntry::first_where(
                SessionEntry::workspace_id.eq(workspace_id)
                    & SessionEntry::session_id.eq(session.id)
                    & SessionEntry::id.eq(prompt.id),
            )
            .await?
            .ok_or_else(|| laravel::abort(404))?;
            let mut body = prompt.body.take();
            let author_id = prompt.author_id.ok_or_else(|| laravel::abort(403))?;
            let text = body["text"].as_str().unwrap_or_default();
            let plan = insert_draft(workspace_id, author_id, session.project_id, text).await?;
            body["plan_project_id"] = json!(plan.project_id);
            body["attached_plan_id"] = json!(plan.id);
            update!(prompt { body }).await?;
            update!(session { plan_id: Some(plan.id) }).await?;
            pin_waiting_prompts(&plan).await?;
            record_change(
                tx,
                workspace_id,
                &[
                    plan_change(plan.id, Action::Insert),
                    session_change(session.id, Action::Update),
                    entry_change(prompt.id, Action::Update),
                ],
            )
            .await?;

            Ok(plan)
        })
        .await
    }

    async fn plan_instructions(plan: &Plan) -> laravel::Result<String> {
        let references = plan_references(&[plan.id]).await?.remove(&plan.id).unwrap_or_default();
        let parts = [
            Some(plan_note(plan.id, &plan.title, "Follow the planning guide below")),
            references_note(&references)?,
            Some(
                "You cannot clone a repository. Read code only with the repository tools, if you have them.".to_owned(),
            ),
            Some(PLANNING_GUIDE.to_owned()),
        ];

        Ok(parts.into_iter().flatten().collect::<Vec<_>>().join("\n\n"))
    }

    async fn chat_note(&self, session: &AgentSession, prompt: &SessionEntry) -> laravel::Result<String> {
        let workspace = Workspace::find_or_fail(self.workspace_id).await?;
        let project = match session.project_id {
            Some(project_id) => find_project(self.workspace_id, project_id).await?,
            None => None,
        };
        let project = project.map_or_else(
            || "none".to_owned(),
            |project| format!("{} ({})", project.key, on_one_line(&project.name)),
        );
        let person = match prompt.author_id {
            Some(author_id) => User::find(author_id).await?,
            None => None,
        };
        let person = person.map_or_else(|| "unknown".to_owned(), |person| on_one_line(&person.name));
        let agent = User::find_or_fail(session.agent_id).await?;

        Ok(format!(
            "# This chat\n\nToday: {}\nWorkspace: {}\nProject: {project}\nPerson who asked: {person}\nYour name: {}",
            today_in_timezone(&workspace.timezone)?,
            on_one_line(&workspace.name),
            on_one_line(&agent.name),
        ))
    }

    async fn messages(
        &self,
        session: &AgentSession,
        prompt: &SessionEntry,
        plan: Option<&Plan>,
    ) -> laravel::Result<Vec<Value>> {
        let history = SessionEntry::query()
            .filter(
                SessionEntry::workspace_id.eq(self.workspace_id)
                    & SessionEntry::session_id.eq(self.session_id)
                    & SessionEntry::kind.is_in([
                        SessionEntryKind::Prompt,
                        SessionEntryKind::Reply,
                        SessionEntryKind::Question,
                    ])
                    & SessionEntry::sent_at.is_not_null(),
            )
            .order_by(SessionEntry::sent_at.desc())
            .order_by(SessionEntry::id.desc())
            .limit(HISTORY)
            .get()
            .await?;
        let mut system = format!("{PROMPT}\n{}", self.chat_note(session, prompt).await?);
        if let Some(plan) = plan {
            system = format!("{system}\n\n{}", Self::plan_instructions(plan).await?);
        }
        let mut messages = vec![json!({"role":"system","content":system})];
        for entry in history.into_iter().rev() {
            let role = if entry.kind == SessionEntryKind::Prompt {
                "user"
            } else {
                "assistant"
            };
            let text = entry.body["text"].as_str().or_else(|| entry.body["question"].as_str());
            let text = text.unwrap_or_default();
            let is_plan_prompt = entry.kind == SessionEntryKind::Prompt && plan.is_some();
            let id_note = is_plan_prompt.then(|| message_note(entry.id));
            let is_current = entry.id == prompt.id;
            let selected: Vec<String> = if is_current {
                serde_json::from_value(entry.body["plan_item_ids"].clone()).unwrap_or_default()
            } else {
                Vec::new()
            };
            let parts = [
                id_note,
                selection_note(&selected),
                is_current.then(|| page_note(&entry.body)).flatten(),
                (is_current
                    && entry.body.get(CONTEXT_PLAN_ID) == Some(&Value::Null)
                    && entry.body["page_id"].is_null()
                    && plan.is_none())
                .then(|| {
                    "[This message has no active object. Ask which object the person means if its target is unclear.]"
                        .to_owned()
                }),
                Some(text.to_owned()),
            ];
            let content = parts.into_iter().flatten().collect::<Vec<_>>().join("\n\n");
            messages.push(json!({"role":role,"content":content}));
        }
        Ok(messages)
    }

    async fn can_read_code(session: &AgentSession) -> laravel::Result<bool> {
        Ok(agent_setting(session.workspace_id, session.agent_id)
            .await?
            .is_some_and(|s| s.can_read_code && s.provider_id == session.provider_id))
    }

    async fn tools(session: &AgentSession, plan: Option<&Plan>) -> laravel::Result<Vec<Value>> {
        let mut tools = assistant::tools(session, plan.is_some()).await?;
        tools.push(web_fetch::tool());
        if Self::can_read_code(session).await? {
            tools.extend(assistant_code::tools());
        }

        Ok(tools)
    }

    /// What the model reads back for one of its tool calls.
    async fn tool_result(
        &self,
        prompt: &SessionEntry,
        plan: &mut Option<Plan>,
        call: &Value,
    ) -> laravel::Result<String> {
        let prompt_id = prompt.id;
        let name = call["function"]["name"].as_str().ok_or_else(|| laravel::abort(502))?;
        let Ok(arguments) = serde_json::from_str(call["function"]["arguments"].as_str().unwrap_or_default()) else {
            return Ok("Invalid JSON arguments. Retry with a JSON object.".to_owned());
        };
        let session = find_session(self.workspace_id, self.session_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let is_write = assistant::writes(name)?;
        let result = if name == assistant::PLAN_START {
            if arguments != json!({}) {
                return Ok("Call plan_start with an empty object.".to_owned());
            }
            match plan.as_ref() {
                Some(plan) => Ok((json!({ "plan_id": plan.id }), false)),
                None if session.plan_id.is_none() => self.attach_plan(prompt).await.map(|draft| {
                    let plan_id = draft.id;
                    *plan = Some(draft);
                    (json!({ "plan_id": plan_id }), false)
                }),
                None => Err(laravel::abort(409)),
            }
        } else if name.starts_with("repository_") {
            if !Self::can_read_code(&session).await? {
                return Err(laravel::abort(403));
            }
            assistant_code::call(&session, prompt_id, name, arguments)
                .await
                .map(|value| (value, false))
        } else if name == "web_fetch" {
            let person = if prompt.body["direct_human"].as_bool() == Some(true) {
                match prompt.author_id {
                    Some(id) => User::find(id).await?.is_some_and(|user| user.kind == UserKind::Human),
                    None => false,
                }
            } else {
                false
            };
            let text = if person {
                prompt.body["text"].as_str().unwrap_or_default()
            } else {
                ""
            };
            Ok((web_fetch::call(&arguments, text).await, false))
        } else {
            if is_write {
                self.mark_tool_write(prompt_id).await?;
            }
            let unread = if is_write {
                "The reply was too large to read. Read the item to see if the change was saved before you retry."
            } else {
                "Result too large. Narrow the request."
            };
            assistant::call(&session, prompt_id, plan.as_ref(), name, arguments)
                .await
                .map(|reply| reply.unwrap_or_else(|| (json!(unread), false)))
        };
        let (content, is_refused) = match result {
            Ok((value, is_refused)) => (value.to_string(), is_refused),
            Err(_) => ("Tool unavailable or access denied.".to_owned(), true),
        };
        if content.len() > MAX_TOOL_BYTES {
            // A model that is told to try again would make the change twice.
            let note = match (is_write, is_refused) {
                (true, false) => "The change was saved. The reply was too large and is left out.",
                (true, true) => "The change was not saved. Read the item again before you retry.",
                (false, _) => "Result too large. Narrow the request.",
            };
            return Ok(note.to_owned());
        }

        Ok(content)
    }

    async fn run(&self, session: &mut AgentSession, prompt: &SessionEntry) -> laravel::Result<(i64, i64)> {
        let mut plan = turn_context(session, prompt).await?;
        let workspace_id = self.workspace_id;
        let provider = AiProvider::first_where(
            AiProvider::workspace_id.eq(workspace_id)
                & AiProvider::id.eq(session.provider_id.ok_or_else(|| laravel::abort(409))?),
        )
        .await?
        .ok_or_else(|| laravel::abort(404))?;
        let model = session.model.as_deref().ok_or_else(|| laravel::abort(409))?;
        let mut messages = self.messages(session, prompt, plan.as_ref()).await?;
        let mut tools = Self::tools(session, plan.as_ref()).await?;
        let mut input = 0;
        let mut output = 0;
        for _ in 0..MAX_ROUNDS {
            if find_active_agent(workspace_id, session.agent_id).await?.is_none() || !self.active(prompt.id).await? {
                return Err(laravel::abort(409));
            }
            let id = uuid7();
            let mut last = Instant::now();
            let mut text = String::new();
            let request = inference::infer(
                &provider,
                model,
                session.effort.as_deref(),
                &messages,
                &tools,
                |delta| {
                    text.push_str(&delta);
                    let update = (last.elapsed() >= UPDATE_INTERVAL).then(|| {
                        last = Instant::now();
                        text.clone()
                    });
                    async move {
                        if let Some(content) = update {
                            self.reply(prompt, id, content).await?;
                        }
                        Ok(())
                    }
                },
            );
            let turn = tokio::select! {
                result = request => result?,
                stopped = self.stopped(prompt.id) => {
                    stopped?;
                    return Err(laravel::abort(409));
                }
            };
            input += turn.input_tokens;
            output += turn.output_tokens;
            if !text.is_empty() {
                self.reply(prompt, id, text).await?;
            }
            let Some(calls) = turn.message["tool_calls"].as_array() else {
                return Ok((input, output));
            };
            messages.push(turn.message.clone());
            for call in calls {
                if !self.active(prompt.id).await? || find_active_agent(workspace_id, session.agent_id).await?.is_none()
                {
                    return Err(laravel::abort(409));
                }
                turn_context(session, prompt).await?;
                let content = self.tool_result(prompt, &mut plan, call).await?;
                messages.push(json!({"role":"tool","tool_call_id":call["id"],"content":content}));
            }
            if let Some(draft) = &plan
                && session.plan_id.is_none()
                && prompt.body[CONTEXT_PLAN_ID].is_null()
            {
                session.plan_id = Some(draft.id);
                let instructions = Self::plan_instructions(draft).await?;
                let source = message_note(prompt.id);
                let system = messages[0]["content"].as_str().unwrap_or_default();
                messages[0]["content"] = json!(format!("{system}\n\n{instructions}\n\nCurrent user message: {source}"));
                tools = Self::tools(session, plan.as_ref()).await?;
            }
        }
        Err(laravel::abort(502))
    }
}

#[job(queue = "assistant", tries = 1, timeout = 10.minutes())]
impl RunAssistant {
    pub async fn handle(self) -> laravel::Result<()> {
        let Some((mut session, prompt)) = self.claim().await? else {
            return Ok(());
        };
        let result = tokio::time::timeout(TURN_TIMEOUT, self.run(&mut session, &prompt))
            .await
            .unwrap_or_else(|_| Err(laravel::abort(504)));
        self.finish(session, prompt.id, result).await
    }
}

impl RunAssistant {
    async fn finish(
        &self,
        mut session: AgentSession,
        prompt_id: Uuid,
        result: laravel::Result<(i64, i64)>,
    ) -> laravel::Result<()> {
        let workspace_id = self.workspace_id;
        let session_id = self.session_id;
        db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            if !self.active(prompt_id).await? {
                return Ok(());
            }
            let mut changes = vec![session_change(session_id, Action::Update)];
            match result {
                Ok((input, output)) => {
                    let input_tokens = session.input_tokens.unwrap_or_default().saturating_add(input);
                    let output_tokens = session.output_tokens.unwrap_or_default().saturating_add(output);
                    let status = resting_status(&session).await?;
                    update!(session {
                        status,
                        input_tokens,
                        output_tokens,
                        last_activity_at: laravel::now()
                    })
                    .await?;
                }
                Err(error) => {
                    let status = error.status().as_u16();
                    tracing::warn!(provider_id = ?session.provider_id, %session_id, status, "assistant turn failed");
                    let problem = match status {
                        401 | 403 => "access",
                        400 | 404 | 422 => "configuration",
                        429 => "rate_limit",
                        504 => "timeout",
                        503 => "interrupted",
                        _ => "failed",
                    };
                    let mut body = json!({"reason":"turn_failed","resets_at":null,"provider_error":problem});
                    if let Some(context) = error.downcast_ref::<ContextUnavailable>() {
                        body["context_error"] = json!(context.0);
                    }
                    let entry = create!(SessionEntry {
                        workspace_id,
                        session_id,
                        kind: SessionEntryKind::Error,
                        body,
                        sent_at: laravel::now()
                    })
                    .await?;
                    changes.push(entry_change(entry.id, Action::Insert));
                    update!(session {
                        status: SessionStatus::Error,
                        error_reason: SessionErrorReason::TurnFailed,
                        last_activity_at: laravel::now()
                    })
                    .await?;
                }
            }
            record_change(tx, workspace_id, &changes).await?;
            EmailAgentStopped::dispatch_for(&session).await?;
            if !waiting_prompts(workspace_id, session_id).await?.is_empty() {
                Self::enqueue(&session).await?;
            }
            Ok(())
        })
        .await
    }
}

// A killed worker cannot run a failure hook. Never replay a turn that may already have written data.
pub async fn recover_interrupted_turns() -> laravel::Result<()> {
    let turns = db::query!(
        "SELECT s.workspace_id, s.id, p.id FROM agent_sessions s
         JOIN workspaces w ON w.id = s.workspace_id AND w.deleted_at IS NULL
         JOIN LATERAL (
            SELECT id, sent_at FROM session_entries WHERE workspace_id = s.workspace_id AND session_id = s.id
            AND kind = 'prompt' AND sent_at IS NOT NULL ORDER BY sent_at DESC, id DESC LIMIT 1
         ) p ON true WHERE s.provider_id IS NOT NULL AND s.status = 'running'
         AND p.sent_at < now() - interval '10 minutes' ORDER BY p.sent_at LIMIT {RECOVERY_BATCH}"
    )
    .select_as::<(Uuid, Uuid, Uuid)>()
    .await?;
    for (workspace_id, session_id, prompt_id) in turns {
        if let Some(session) = find_session(workspace_id, session_id).await? {
            RunAssistant {
                workspace_id,
                session_id,
            }
            .finish(session, prompt_id, Err(laravel::abort(503)))
            .await?;
        }
    }
    Ok(())
}
