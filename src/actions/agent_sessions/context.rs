use laravel::db;
use laravel::str::Uuid;
use serde_json::{Value, json};

use super::{CONTEXT_PLAN_ID, PAGE_ID, PLAN_ITEM_IDS, SELECTED_TEXT, find_session};
use crate::actions::pages::find_page;
use crate::http::principal::is_active_member;
use crate::models::{AgentSession, Mockup, Plan, PlanItem, PlanItemKind, SessionEntry, SessionEntryKind, Workspace};

pub(super) const SNAPSHOT_FIELDS: [&str; 8] = [
    CONTEXT_PLAN_ID,
    "context_author_id",
    PLAN_ITEM_IDS,
    PAGE_ID,
    "page_project_id",
    "page_parent_id",
    SELECTED_TEXT,
    "plan_project_id",
];

tokio::task_local! { pub(crate) static ASSISTANT_WRITE_PROMPT: (Uuid, Uuid); }

pub(crate) async fn check_write_context(workspace: &Workspace) -> laravel::Result<()> {
    let Ok((workspace_id, prompt_id)) = ASSISTANT_WRITE_PROMPT.try_with(|scope| *scope) else {
        return Ok(());
    };
    if workspace.id != workspace_id || workspace.deleted_at.is_some() {
        return Err(unavailable("The workspace is no longer accessible."));
    }
    // Keep Assistant validation out of every workspace lock caller's future.
    Box::pin(check_prompt_context(workspace_id, prompt_id)).await
}

async fn check_prompt_context(workspace_id: Uuid, prompt_id: Uuid) -> laravel::Result<()> {
    let prompt = SessionEntry::first_where(
        SessionEntry::workspace_id.eq(workspace_id)
            & SessionEntry::id.eq(prompt_id)
            & SessionEntry::kind.eq(SessionEntryKind::Prompt),
    )
    .await?
    .ok_or_else(|| unavailable("The original message is no longer available."))?;
    let session = find_session(workspace_id, prompt.session_id)
        .await?
        .ok_or_else(|| unavailable("The original chat is no longer available."))?;
    if !is_active_member(workspace_id, session.agent_id).await? {
        return Err(unavailable("The Assistant no longer has access to the workspace."));
    }
    turn_context(&session, &prompt).await?;

    Ok(())
}

pub(super) async fn inherit_answer_context(
    session: &AgentSession,
    question: &SessionEntry,
    body: &mut Value,
) -> laravel::Result<()> {
    let (workspace_id, session_id) = (session.workspace_id, session.id);
    let filter = SessionEntry::workspace_id.eq(workspace_id)
        & SessionEntry::session_id.eq(session_id)
        & SessionEntry::kind.eq(SessionEntryKind::Prompt)
        & SessionEntry::sent_at.is_not_null();
    let source = if let Some(source_id) = question.body["prompt_entry_id"]
        .as_str()
        .and_then(|id| id.parse::<Uuid>().ok())
    {
        Some(
            SessionEntry::first_where(filter & SessionEntry::id.eq(source_id))
                .await?
                .ok_or_else(|| unavailable("The message that prompted this question is no longer available."))?,
        )
    } else {
        let question_id = question.id;
        let source_id = db::query!(
            "SELECT p.id FROM session_entries p JOIN session_entries q ON q.workspace_id = p.workspace_id AND q.session_id = p.session_id
             WHERE p.workspace_id = {workspace_id} AND p.session_id = {session_id} AND q.id = {question_id} AND p.kind = 'prompt'
             AND (p.sent_at, p.id) < (q.sent_at, q.id) ORDER BY p.sent_at DESC, p.id DESC LIMIT 1"
        ).scalar::<Uuid>().await?;
        if let Some(source_id) = source_id {
            SessionEntry::first_where(filter & SessionEntry::id.eq(source_id)).await?
        } else {
            None
        }
    };
    body[CONTEXT_PLAN_ID] = Value::Null;
    if let Some(source) = source {
        for field in SNAPSHOT_FIELDS {
            if let Some(value) = source.body.get(field) {
                body[field] = value.clone();
            }
        }
        let legacy_plan_id = session.plan_id.filter(|_| source.body.get("plan_project_id").is_some());
        body[CONTEXT_PLAN_ID] = json!(target_plan_id(&source.body, legacy_plan_id));
        if body["context_author_id"].is_null() {
            body["context_author_id"] = json!(source.author_id);
        }
    }

    Ok(())
}

#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub(crate) struct ContextUnavailable(pub String);

fn unavailable(message: &'static str) -> laravel::Error {
    laravel::Error::new(409, ContextUnavailable(message.to_owned()))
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
                & PlanItem::kind.ne(PlanItemKind::Epic)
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

fn target_plan_id(body: &Value, fallback: Option<Uuid>) -> Option<Uuid> {
    match (body["attached_plan_id"].as_str(), body.get(CONTEXT_PLAN_ID)) {
        (Some(id), _) => id.parse::<Uuid>().ok(),
        (None, Some(board)) => board.as_str().and_then(|id| id.parse::<Uuid>().ok()),
        (None, None) if body["page_id"].is_string() => None,
        (None, None) => fallback,
    }
}

pub(crate) async fn turn_context(session: &AgentSession, prompt: &SessionEntry) -> laravel::Result<Option<Plan>> {
    let body = &prompt.body;
    let plan_id = target_plan_id(body, session.plan_id);
    let page_id = body["page_id"].as_str().and_then(|id| id.parse().ok());
    if page_id.is_some() || plan_id.is_some() {
        let author_id = body["context_author_id"]
            .as_str()
            .and_then(|id| id.parse::<Uuid>().ok())
            .or(prompt.author_id)
            .ok_or_else(|| unavailable("The sender no longer has access to this context."))?;
        let workspace_id = session.workspace_id;
        if !is_active_member(workspace_id, author_id).await? {
            return Err(unavailable("The sender no longer has access to this context."));
        }
        if let Some(answerer_id) = prompt.author_id.filter(|id| *id != author_id)
            && !is_active_member(workspace_id, answerer_id).await?
        {
            return Err(unavailable("The answerer no longer has access to this context."));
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
    if body.get(CONTEXT_PLAN_ID).is_some() {
        check_board_selection(&plan, body).await?;
    }

    Ok(Some(plan))
}
