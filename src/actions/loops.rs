use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use laravel::validation::{InvalidInput, Sometimes, invalid};
use serde::Serialize;

use crate::actions::agent_sessions::{MemberRef, NewSession, start_session};
use crate::actions::agents::find_active_agent;
use crate::actions::issues::{ensure_active_member, ensure_user_kind};
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::actions::recurrence::{Recurrence, today_in};
use crate::http::principal::is_active_member;
use crate::models::{Hue, Loop, SessionStatus, UserKind, Workspace};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

const MAX_LOOPS: u64 = 200;
const MAX_LISTED_LOOPS: i64 = 500;
const DUE_BATCH: u64 = 100;
const UPCOMING_RUNS: usize = 3;
const MAX_TITLE_CHARS: usize = 256;
const STARTS_YEARS_BACK: i32 = 1;
const STARTS_YEARS_AHEAD: i32 = 2;
const DEFAULT_RECURRENCE: &str = "FREQ=DAILY;BYHOUR=9;BYMINUTE=0";
const IN_FLIGHT: &str = "EXISTS (
    SELECT 1 FROM agent_sessions s
    WHERE s.workspace_id = l.workspace_id AND s.loop_id = l.id AND s.closed_at IS NULL
      AND (s.status IN ('running', 'asking')
           OR EXISTS (SELECT 1 FROM session_entries e WHERE e.session_id = s.id AND e.kind = 'prompt' AND e.sent_at IS NULL))
)";

#[derive(Serialize)]
struct LoopProject {
    project_id: Uuid,
    key: String,
    name: String,
    hue: Hue,
}

#[derive(Serialize)]
pub struct LastRun {
    session_id: Uuid,
    status: SessionStatus,
    started_at: Timestamp,
}

#[derive(Serialize)]
pub struct LoopView {
    loop_id: Uuid,
    title: String,
    description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    instructions: Option<String>,
    has_instructions: bool,
    recurrence: String,
    starts_on: Date,
    enabled: bool,
    next_run_at: Option<Timestamp>,
    upcoming_runs: Vec<Timestamp>,
    agent: Option<MemberRef>,
    project: Option<LoopProject>,
    owner: MemberRef,
    last_run: Option<LastRun>,
    is_in_flight: bool,
    updated_at: Timestamp,
}

#[derive(db::FromRow)]
struct LoopRow {
    loop_id: Uuid,
    title: String,
    description: Option<String>,
    instructions: Option<String>,
    has_instructions: bool,
    recurrence: String,
    starts_on: Date,
    enabled: bool,
    next_run_at: Option<Timestamp>,
    updated_at: Timestamp,
    agent_id: Option<Uuid>,
    agent_name: Option<String>,
    project_id: Option<Uuid>,
    project_key: Option<String>,
    project_name: Option<String>,
    project_hue: Option<Hue>,
    owner_id: Uuid,
    owner_name: String,
    last_session_id: Option<Uuid>,
    last_status: Option<SessionStatus>,
    last_started_at: Option<Timestamp>,
    is_in_flight: bool,
}

impl From<LoopRow> for LoopView {
    fn from(row: LoopRow) -> Self {
        let project = match (row.project_id, row.project_key, row.project_name, row.project_hue) {
            (Some(project_id), Some(key), Some(name), Some(hue)) => Some(LoopProject {
                project_id,
                key,
                name,
                hue,
            }),
            _ => None,
        };
        let last_run = match (row.last_session_id, row.last_status, row.last_started_at) {
            (Some(session_id), Some(status), Some(started_at)) => Some(LastRun {
                session_id,
                status,
                started_at,
            }),
            _ => None,
        };

        Self {
            loop_id: row.loop_id,
            title: row.title,
            description: row.description,
            instructions: row.instructions,
            has_instructions: row.has_instructions,
            recurrence: row.recurrence,
            starts_on: row.starts_on,
            enabled: row.enabled,
            next_run_at: row.next_run_at,
            upcoming_runs: Vec::new(),
            agent: row
                .agent_id
                .zip(row.agent_name)
                .map(|(user_id, name)| MemberRef { user_id, name }),
            project,
            owner: MemberRef {
                user_id: row.owner_id,
                name: row.owner_name,
            },
            last_run,
            is_in_flight: row.is_in_flight,
            updated_at: row.updated_at,
        }
    }
}

#[laravel::input(fills = Loop)]
#[validate(authenticated)]
pub struct LoopChange {
    #[validate(min_length(1), max_length(256), NoHiddenCharacters)]
    pub title: Sometimes<String>,
    #[validate(min_length(1), max_length(2000))]
    pub description: Sometimes<Option<String>>,
    #[fill(skip)]
    #[validate(max_length(100000))]
    pub instructions: Sometimes<Option<String>>,
    pub project_id: Sometimes<Option<Uuid>>,
    pub agent_id: Sometimes<Option<Uuid>>,
    pub owner_id: Sometimes<Uuid>,
    #[validate(min_length(1), max_length(500))]
    pub recurrence: Sometimes<String>,
    pub starts_on: Sometimes<Date>,
    pub enabled: Sometimes<bool>,
}

pub async fn find_loop(workspace_id: Uuid, loop_id: Uuid) -> laravel::Result<Loop> {
    Loop::query()
        .filter(Loop::workspace_id.eq(workspace_id) & Loop::id.eq(loop_id))
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))
}

pub async fn loop_views(workspace_id: Uuid) -> laravel::Result<Vec<LoopView>> {
    let rows = loop_rows(workspace_id, None).await?;

    Ok(rows.into_iter().map(LoopView::from).collect())
}

pub async fn loop_view(workspace_id: Uuid, loop_id: Uuid) -> laravel::Result<Option<LoopView>> {
    let Some(row) = loop_rows(workspace_id, Some(loop_id)).await?.pop() else {
        return Ok(None);
    };
    let workspace = Workspace::find_or_fail(workspace_id).await?;
    let recurrence = recurrence_after(&row.recurrence, row.starts_on, row.next_run_at, &workspace.timezone)?;
    let upcoming_runs = recurrence.upcoming(laravel::now().timestamp(), UPCOMING_RUNS);
    let mut view = LoopView::from(row);
    view.upcoming_runs = upcoming_runs;

    Ok(Some(view))
}

pub async fn create_loop(workspace_id: Uuid, user_id: Uuid, change: LoopChange) -> laravel::Result<Uuid> {
    db::transaction(async |tx| {
        let workspace = lock_workspace(workspace_id).await?;
        ensure_room_for_a_loop(workspace_id).await?;

        let fields = resolve_loop_change(&workspace, None, user_id, &change).await?;
        let new_loop = create!(Loop {
            workspace_id,
            owner_id: fields.owner_id,
            title: change.title.present().map_or("Untitled loop", String::as_str),
            recurrence: fields.recurrence,
            starts_on: fields.starts_on,
            instructions: fields.instructions,
            next_run_at: fields.next_run_at,
            ..&change
        })
        .await?;
        let loop_id = new_loop.id;

        record_change(tx, workspace_id, &[loop_change(loop_id, Action::Insert)]).await?;

        Ok(loop_id)
    })
    .await
}

pub async fn duplicate_loop(workspace_id: Uuid, user_id: Uuid, loop_id: Uuid) -> laravel::Result<Uuid> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let original = find_loop(workspace_id, loop_id).await?;
        ensure_room_for_a_loop(workspace_id).await?;
        let title: String = format!("{} (copy)", original.title)
            .chars()
            .take(MAX_TITLE_CHARS)
            .collect();
        let copy = create!(Loop {
            owner_id: user_id,
            title,
            ..original.replicate().except((Loop::enabled, Loop::next_run_at))
        })
        .await?;

        record_change(tx, workspace_id, &[loop_change(copy.id, Action::Insert)]).await?;

        Ok(copy.id)
    })
    .await
}

pub async fn update_loop(workspace_id: Uuid, loop_id: Uuid, change: LoopChange) -> laravel::Result<()> {
    db::transaction(async |tx| {
        let workspace = lock_workspace(workspace_id).await?;
        let mut current = find_loop(workspace_id, loop_id).await?;
        let fields = resolve_loop_change(&workspace, Some(&current), current.owner_id, &change).await?;
        let instructions = fields.instructions.to_owned();
        let next_run_at = fields.next_run_at;
        update!(current {
            instructions,
            next_run_at,
            ..change
        })
        .await?;

        record_change(tx, workspace_id, &[loop_change(loop_id, Action::Update)]).await
    })
    .await?;

    Ok(())
}

struct ResolvedLoopChange<'a> {
    owner_id: Uuid,
    recurrence: &'a str,
    starts_on: Date,
    instructions: &'a str,
    next_run_at: Option<Timestamp>,
}

async fn resolve_loop_change<'a>(
    workspace: &Workspace,
    current: Option<&'a Loop>,
    current_owner_id: Uuid,
    change: &'a LoopChange,
) -> laravel::Result<ResolvedLoopChange<'a>> {
    let instructions = match change.instructions.present() {
        Some(instructions) => instructions.as_deref().unwrap_or_default(),
        None => current.map_or("", |loop_| loop_.instructions.as_str()),
    };
    let current_agent_id = current.and_then(|loop_| loop_.agent_id);
    let agent_id = change.agent_id.present().copied().unwrap_or(current_agent_id);
    let owner_id = change.owner_id.present().copied().unwrap_or(current_owner_id);
    let current_recurrence = current.map_or(DEFAULT_RECURRENCE, |loop_| loop_.recurrence.as_str());
    let recurrence = change.recurrence.present().map_or(current_recurrence, String::as_str);
    let current_starts_on = match current {
        Some(loop_) => loop_.starts_on,
        None => today_in(&workspace.timezone, laravel::now().timestamp())?,
    };
    let starts_on = change.starts_on.present().copied().unwrap_or(current_starts_on);
    let was_enabled = current.is_some_and(|loop_| loop_.enabled);
    let enabled = change.enabled.present().copied().unwrap_or(was_enabled);

    if let Some(Some(project_id)) = change.project_id.present().copied()
        && Some(project_id) != current.and_then(|loop_| loop_.project_id)
    {
        ensure_project(workspace.id, project_id).await?;
    }
    let is_turning_on = enabled && !was_enabled;
    if (agent_id != current_agent_id || is_turning_on)
        && let Some(agent_id) = agent_id
        && find_active_agent(workspace.id, agent_id).await?.is_none()
    {
        invalid!(agent_id => "The agent does not exist in this workspace.");
    }
    if owner_id != current_owner_id || (is_turning_on && current.is_some()) {
        ensure_active_member(workspace.id, owner_id, "owner_id").await?;
        ensure_user_kind(owner_id, UserKind::Human, "owner_id").await?;
    }
    if starts_on != current_starts_on {
        ensure_starts_on_is_near(starts_on, &workspace.timezone)?;
    }
    let is_schedule_changed = recurrence != current_recurrence || starts_on != current_starts_on;
    if is_schedule_changed {
        Recurrence::parse(recurrence, starts_on, &workspace.timezone)?;
    }
    if enabled {
        ensure_can_run(agent_id, instructions)?;
    }

    let next_run_at = if !enabled {
        None
    } else if is_schedule_changed || is_turning_on {
        let Some(next) = next_run(recurrence, starts_on, None, &workspace.timezone)? else {
            invalid!(recurrence => "This schedule has no upcoming run.");
        };

        Some(next)
    } else {
        current.and_then(|loop_| loop_.next_run_at)
    };

    Ok(ResolvedLoopChange {
        owner_id,
        recurrence,
        starts_on,
        instructions,
        next_run_at,
    })
}

pub async fn delete_loop(workspace_id: Uuid, loop_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let existing = find_loop(workspace_id, loop_id).await?;
        Loop::query().filter(Loop::id.eq(existing.id)).delete().await?;

        record_change(tx, workspace_id, &[loop_change(loop_id, Action::Delete)]).await
    })
    .await?;

    Ok(())
}

pub async fn run_loop(workspace_id: Uuid, loop_id: Uuid) -> laravel::Result<Uuid> {
    let loop_ = find_loop(workspace_id, loop_id).await?;
    ensure_active_member(workspace_id, loop_.owner_id, "owner_id").await?;

    start_run(loop_).await
}

pub async fn preview_recurrence(workspace_id: Uuid, rule: &str, starts_on: Date) -> laravel::Result<Vec<Timestamp>> {
    let workspace = Workspace::find_or_fail(workspace_id).await?;
    ensure_starts_on_is_near(starts_on, &workspace.timezone)?;
    let recurrence = Recurrence::parse(rule, starts_on, &workspace.timezone)?;

    Ok(recurrence.upcoming(laravel::now().timestamp(), UPCOMING_RUNS))
}

pub async fn reschedule_loops(workspace_id: Uuid, timezone: &str) -> laravel::Result<Vec<Change>> {
    let enabled_loops = Loop::query()
        .filter(Loop::workspace_id.eq(workspace_id) & Loop::enabled.eq(true))
        .get()
        .await?;
    let mut changes = Vec::with_capacity(enabled_loops.len());

    for mut enabled_loop in enabled_loops {
        let next_run_at = next_run(&enabled_loop.recurrence, enabled_loop.starts_on, None, timezone)?;
        let enabled = next_run_at.is_some();
        let loop_id = enabled_loop.id;
        update!(enabled_loop { enabled, next_run_at }).await?;
        changes.push(loop_change(loop_id, Action::Update));
    }

    Ok(changes)
}

pub async fn run_due_loops() -> laravel::Result<()> {
    let due = Loop::query()
        .filter(Loop::enabled.eq(true) & Loop::next_run_at.le(laravel::now().timestamp()))
        .order_by(Loop::next_run_at.asc())
        .limit(DUE_BATCH)
        .get()
        .await?;

    for due_loop in due {
        let (loop_id, workspace_id) = (due_loop.id, due_loop.workspace_id);
        if let Err(error) = run_due_loop(due_loop).await {
            tracing::warn!(%loop_id, %workspace_id, %error, "loop run failed");
        }
    }

    Ok(())
}

async fn run_due_loop(due_loop: Loop) -> laravel::Result<()> {
    let Some(seen) = due_loop.next_run_at else {
        return Ok(());
    };
    let (loop_id, workspace_id, updated_at) = (due_loop.id, due_loop.workspace_id, due_loop.updated_at);
    let can_run = are_agent_and_owner_active(&due_loop).await?;
    let next_run_at = if can_run {
        let workspace = Workspace::find_or_fail(workspace_id).await?;

        next_run(
            &due_loop.recurrence,
            due_loop.starts_on,
            Some(seen),
            &workspace.timezone,
        )?
    } else {
        None
    };
    let enabled = next_run_at.is_some();
    let now = laravel::now().timestamp();

    // The claim advances this occurrence before `start_session` opens its own transaction.
    let is_claimed = db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let claimed = db::query!(
            tx,
            "UPDATE loops SET next_run_at = {next_run_at}, enabled = {enabled}, updated_at = {now}
             WHERE workspace_id = {workspace_id} AND id = {loop_id} AND enabled
               AND next_run_at = {seen} AND updated_at = {updated_at}"
        )
        .update()
        .await?;
        if claimed == 0 {
            return Ok(false);
        }
        record_change(tx, workspace_id, &[loop_change(loop_id, Action::Update)]).await?;

        Ok(true)
    })
    .await?;
    if !is_claimed || !can_run {
        return Ok(());
    }

    match start_run(due_loop).await {
        Ok(_) => Ok(()),
        Err(error) if error.status() == 409 => Ok(()),
        Err(error) => Err(error),
    }
}

async fn are_agent_and_owner_active(due_loop: &Loop) -> laravel::Result<bool> {
    let Some(agent_id) = due_loop.agent_id else {
        return Ok(false);
    };
    Ok(is_active_member(due_loop.workspace_id, due_loop.owner_id).await?
        && find_active_agent(due_loop.workspace_id, agent_id).await?.is_some())
}

async fn start_run(loop_: Loop) -> laravel::Result<Uuid> {
    let agent_id = ensure_can_run(loop_.agent_id, &loop_.instructions)?;

    start_session(
        loop_.workspace_id,
        loop_.owner_id,
        NewSession {
            project_id: loop_.project_id,
            agent_id,
            text: loop_.instructions,
            file_ids: Vec::new(),
            model: None,
            effort: None,
            title: Some(loop_.title),
            loop_id: Some(loop_.id),
        },
    )
    .await
}

pub(super) async fn is_loop_in_flight(workspace_id: Uuid, loop_id: Uuid) -> laravel::Result<bool> {
    let sql = format!("SELECT {IN_FLIGHT} FROM loops l WHERE l.workspace_id = $1 AND l.id = $2");
    db::default_connection()?
        .query(db::AssertSqlSafe(sql))
        .bind(workspace_id)
        .bind(loop_id)
        .scalar::<bool>()
        .await?
        .ok_or_else(|| laravel::abort(404))
}

async fn loop_rows(workspace_id: Uuid, loop_id: Option<Uuid>) -> laravel::Result<Vec<LoopRow>> {
    let instructions = if loop_id.is_some() {
        "l.instructions"
    } else {
        "NULL::text"
    };
    let sql = format!(
        "SELECT l.id AS loop_id, l.title, l.description, {instructions} AS instructions, l.recurrence, l.starts_on, l.enabled, l.next_run_at, l.updated_at, \
                btrim(l.instructions) <> '' AS has_instructions, \
                l.agent_id, agent.name AS agent_name, \
                l.project_id, p.key AS project_key, p.name AS project_name, p.hue AS project_hue, \
                l.owner_id, owner.name AS owner_name, \
                last_run.id AS last_session_id, last_run.status AS last_status, last_run.started_at AS last_started_at, \
                {IN_FLIGHT} AS is_in_flight \
         FROM loops l \
         JOIN users owner ON owner.id = l.owner_id \
         LEFT JOIN users agent ON agent.id = l.agent_id \
         LEFT JOIN projects p ON p.id = l.project_id \
         LEFT JOIN LATERAL ( \
             SELECT s.id, s.status, s.started_at FROM agent_sessions s \
             WHERE s.loop_id = l.id ORDER BY s.started_at DESC, s.id DESC LIMIT 1 \
         ) last_run ON true \
         WHERE l.workspace_id = $1 AND ($2::uuid IS NULL OR l.id = $2) \
         ORDER BY l.title, l.id \
         LIMIT $3"
    );
    db::default_connection()?
        .query(db::AssertSqlSafe(sql))
        .bind(workspace_id)
        .bind(loop_id)
        .bind(MAX_LISTED_LOOPS)
        .select_as::<LoopRow>()
        .await
}

// `rrule` iterates from its anchor, so a running loop anchors on its last run to stay short; COUNT counts from `starts_on`.
fn recurrence_after(
    rule: &str,
    starts_on: Date,
    previous_run: Option<Timestamp>,
    timezone: &str,
) -> laravel::Result<Recurrence> {
    match previous_run {
        Some(previous_run) if !rule.contains("COUNT=") => Recurrence::parse_after_run(rule, previous_run, timezone),
        _ => Recurrence::parse(rule, starts_on, timezone),
    }
}

fn next_run(
    rule: &str,
    starts_on: Date,
    previous_run: Option<Timestamp>,
    timezone: &str,
) -> laravel::Result<Option<Timestamp>> {
    let recurrence = recurrence_after(rule, starts_on, previous_run, timezone)?;

    Ok(recurrence.next_after(laravel::now().timestamp()))
}

fn ensure_can_run(agent_id: Option<Uuid>, instructions: &str) -> laravel::Result<Uuid> {
    let Some(agent_id) = agent_id else {
        invalid!(agent_id => "Choose the agent that runs this loop.");
    };
    if instructions.trim().is_empty() {
        invalid!(instructions => "Write the instructions.");
    }

    Ok(agent_id)
}

fn ensure_starts_on_is_near(starts_on: Date, timezone: &str) -> laravel::Result<()> {
    let today = today_in(timezone, laravel::now().timestamp())?;
    let earliest = today.checked_sub(STARTS_YEARS_BACK.years())?;
    let latest = today.checked_add(STARTS_YEARS_AHEAD.years())?;
    if starts_on < earliest || starts_on > latest {
        invalid!(starts_on => "Choose a start date within the last year or the next two years.");
    }

    Ok(())
}

async fn ensure_room_for_a_loop(workspace_id: Uuid) -> laravel::Result<()> {
    if Loop::query()
        .filter(Loop::workspace_id.eq(workspace_id))
        .count()
        .await?
        >= MAX_LOOPS
    {
        return Err(InvalidInput::new()
            .with("title", format!("A workspace has at most {MAX_LOOPS} loops."))
            .into());
    }

    Ok(())
}

async fn ensure_project(workspace_id: Uuid, project_id: Uuid) -> laravel::Result<()> {
    if find_project(workspace_id, project_id).await?.is_none() {
        invalid!(project_id => "The project does not exist in this workspace.");
    }

    Ok(())
}

fn loop_change(loop_id: Uuid, action: Action) -> Change {
    Change {
        model: "loops",
        id: loop_id,
        action,
    }
}
