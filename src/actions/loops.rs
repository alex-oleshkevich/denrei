use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use laravel::time::tz::TimeZone;
use laravel::validation::{InvalidInput, Sometimes, invalid};
use serde::Serialize;

use crate::actions::agent_sessions::{MemberRef, NewSession, start_session};
use crate::actions::agents::find_active_agent;
use crate::actions::issues::{ensure_active_member, ensure_user_kind};
use crate::actions::members::lock_workspace;
use crate::actions::projects::{ProjectView, ensure_project};
use crate::actions::recurrence::Recurrence;
use crate::http::principal::{active_member, is_active_member};
use crate::models::{Hue, Loop, MemberPolicy, SessionStatus, User, UserKind, VersionScheme, Workspace};
use crate::rules::NoHiddenCharacters;
use crate::runner::{RunnerKey, RunnerRegistry};
use crate::sync::{Action, Change, record_change};

const MAX_LOOPS: u64 = 200;
const DUE_BATCH: u64 = 100;
const DUE_GRACE_MINUTES: i64 = 11;
const UPCOMING_RUNS: usize = 3;
const MAX_TITLE_CHARS: usize = 256;
const STARTS_YEARS_BACK: i32 = 1;
const STARTS_YEARS_AHEAD: i32 = 2;
const PREVIEW_STARTS_YEARS: i16 = 50;
const DEFAULT_RECURRENCE: &str = "FREQ=DAILY;BYHOUR=9;BYMINUTE=0";
const IN_FLIGHT: &str = "EXISTS (
    SELECT 1 FROM agent_sessions s
    WHERE s.workspace_id = l.workspace_id AND s.loop_id = l.id AND s.closed_at IS NULL
      AND (s.status IN ('running', 'asking')
           OR (EXISTS (SELECT 1 FROM session_entries e WHERE e.session_id = s.id AND e.kind = 'prompt' AND e.sent_at IS NULL)
               AND NOT EXISTS (SELECT 1 FROM session_entries h WHERE h.session_id = s.id AND h.kind = 'stop' AND h.body ->> 'holds_queue' = 'true')))
)";

#[derive(Serialize)]
pub struct LastRun {
    session_id: Uuid,
    status: SessionStatus,
    started_at: Timestamp,
    is_runner_offline: bool,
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
    project: Option<ProjectView>,
    owner: MemberRef,
    last_run: Option<LastRun>,
    is_in_flight: bool,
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
    agent_id: Option<Uuid>,
    agent_name: Option<String>,
    project_id: Option<Uuid>,
    project_key: Option<String>,
    project_name: Option<String>,
    project_hue: Option<Hue>,
    close_on_merge: Option<bool>,
    version_scheme: Option<VersionScheme>,
    calver_format: Option<String>,
    require_passed_criteria: Option<bool>,
    wake_on_ci_errors: Option<bool>,
    owner_id: Uuid,
    owner_name: String,
    last_session_id: Option<Uuid>,
    last_status: Option<SessionStatus>,
    last_started_at: Option<Timestamp>,
    last_runner_user_id: Option<Uuid>,
    is_in_flight: bool,
}

impl LoopRow {
    fn into_view(self, workspace_id: Uuid, registry: &RunnerRegistry) -> LoopView {
        let project = match (
            self.project_id,
            self.project_key,
            self.project_name,
            self.project_hue,
            self.close_on_merge,
            self.version_scheme,
            self.calver_format,
            self.require_passed_criteria,
            self.wake_on_ci_errors,
        ) {
            (
                Some(project_id),
                Some(key),
                Some(name),
                Some(hue),
                Some(close_on_merge),
                Some(version_scheme),
                Some(calver_format),
                Some(require_passed_criteria),
                Some(wake_on_ci_errors),
            ) => Some(ProjectView {
                project_id,
                key,
                name,
                hue,
                close_on_merge,
                version_scheme,
                calver_format,
                require_passed_criteria,
                wake_on_ci_errors,
            }),
            _ => None,
        };
        let last_run = match (self.last_session_id, self.last_status, self.last_started_at) {
            (Some(session_id), Some(status), Some(started_at)) => Some(LastRun {
                session_id,
                status,
                started_at,
                is_runner_offline: self
                    .last_runner_user_id
                    .is_some_and(|user_id| !registry.accepts_work(&RunnerKey { workspace_id, user_id })),
            }),
            _ => None,
        };

        LoopView {
            loop_id: self.loop_id,
            title: self.title,
            description: self.description,
            instructions: self.instructions,
            has_instructions: self.has_instructions,
            recurrence: self.recurrence,
            starts_on: self.starts_on,
            enabled: self.enabled,
            next_run_at: self.next_run_at,
            upcoming_runs: Vec::new(),
            agent: self
                .agent_id
                .zip(self.agent_name)
                .map(|(user_id, name)| MemberRef { user_id, name }),
            project,
            owner: MemberRef {
                user_id: self.owner_id,
                name: self.owner_name,
            },
            last_run,
            is_in_flight: self.is_in_flight,
        }
    }
}

#[laravel::input(fills = Loop)]
#[validate(authenticated)]
pub struct LoopChange {
    #[fill(skip)]
    #[validate(max_length(256), NoHiddenCharacters)]
    pub title: Sometimes<Option<String>>,
    #[validate(max_length(2000))]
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

async fn find_loop(workspace_id: Uuid, loop_id: Uuid) -> laravel::Result<Loop> {
    Loop::first_where(Loop::workspace_id.eq(workspace_id) & Loop::id.eq(loop_id))
        .await?
        .ok_or_else(|| laravel::abort(404))
}

pub async fn loop_views(workspace_id: Uuid) -> laravel::Result<Vec<LoopView>> {
    let rows = loop_rows(workspace_id, None).await?;

    let registry = laravel::resolve::<RunnerRegistry>().await?;

    Ok(rows
        .into_iter()
        .map(|row| row.into_view(workspace_id, &registry))
        .collect())
}

pub async fn loop_view(workspace: &Workspace, loop_id: Uuid) -> laravel::Result<LoopView> {
    let row = loop_rows(workspace.id, Some(loop_id))
        .await?
        .pop()
        .ok_or_else(|| laravel::abort(404))?;
    let recurrence = Recurrence::with_anchor(&row.recurrence, row.starts_on, row.next_run_at, &workspace.timezone)?;
    let upcoming_runs = recurrence.upcoming(laravel::now().timestamp(), UPCOMING_RUNS);
    let registry = laravel::resolve::<RunnerRegistry>().await?;
    let mut view = row.into_view(workspace.id, &registry);
    view.upcoming_runs = upcoming_runs;

    Ok(view)
}

pub async fn create_loop(workspace_id: Uuid, user: &User, change: LoopChange) -> laravel::Result<Uuid> {
    db::transaction(async |tx| {
        let workspace = lock_workspace(workspace_id).await?;
        authorize_change(workspace_id, user, user.id, change.owner_id.present().copied()).await?;
        ensure_room_for_a_loop(workspace_id).await?;

        let fields = resolve_loop_change(&workspace, None, user.id, &change).await?;
        let title = change.title.present().and_then(Option::as_deref);
        let new_loop = create!(Loop {
            workspace_id,
            owner_id: fields.owner_id,
            title: title.unwrap_or("Untitled loop"),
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

pub async fn duplicate_loop(workspace_id: Uuid, user: &User, loop_id: Uuid) -> laravel::Result<Uuid> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let original = find_loop(workspace_id, loop_id).await?;
        authorize_change(workspace_id, user, original.owner_id, None).await?;
        ensure_room_for_a_loop(workspace_id).await?;
        let title: String = format!("{} (copy)", original.title)
            .chars()
            .take(MAX_TITLE_CHARS)
            .collect();
        let copy = create!(Loop {
            owner_id: user.id,
            title,
            ..original.replicate().except((Loop::enabled, Loop::next_run_at))
        })
        .await?;

        record_change(tx, workspace_id, &[loop_change(copy.id, Action::Insert)]).await?;

        Ok(copy.id)
    })
    .await
}

pub async fn update_loop(workspace_id: Uuid, user: &User, loop_id: Uuid, change: LoopChange) -> laravel::Result<()> {
    db::transaction(async |tx| {
        let workspace = lock_workspace(workspace_id).await?;
        let mut current = find_loop(workspace_id, loop_id).await?;
        authorize_change(workspace_id, user, current.owner_id, change.owner_id.present().copied()).await?;
        let title = match change.title.present() {
            Some(None) => invalid!(title => "The title field is required."),
            Some(Some(title)) => title.clone(),
            None => current.title.clone(),
        };
        let fields = resolve_loop_change(&workspace, Some(&current), current.owner_id, &change).await?;
        let instructions = fields.instructions.to_owned();
        let next_run_at = fields.next_run_at;
        update!(current {
            title,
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
        Some(instructions) => instructions.as_deref().unwrap_or_default().trim(),
        None => current.map_or("", |loop_| loop_.instructions.as_str()),
    };
    let current_agent_id = current.and_then(|loop_| loop_.agent_id);
    let agent_id = change.agent_id.present().copied().unwrap_or(current_agent_id);
    let owner_id = change.owner_id.present().copied().unwrap_or(current_owner_id);
    let current_recurrence = current.map_or(DEFAULT_RECURRENCE, |loop_| loop_.recurrence.as_str());
    let recurrence = change.recurrence.present().map_or(current_recurrence, String::as_str);
    let current_starts_on = match current {
        Some(loop_) => loop_.starts_on,
        None => today_in_timezone(&workspace.timezone)?,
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
    let schedule = (is_schedule_changed || is_turning_on)
        .then(|| Recurrence::parse(recurrence, starts_on, &workspace.timezone))
        .transpose()?;
    if enabled {
        ensure_can_run(agent_id, instructions)?;
    }

    let next_run_at = if !enabled {
        None
    } else if let Some(schedule) = schedule {
        let Some(next) = schedule.next_after(laravel::now().timestamp()) else {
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

pub async fn delete_loop(workspace_id: Uuid, user: &User, loop_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let existing = find_loop(workspace_id, loop_id).await?;
        authorize_change(workspace_id, user, existing.owner_id, None).await?;
        Loop::query().filter(Loop::id.eq(existing.id)).delete().await?;

        record_change(tx, workspace_id, &[loop_change(loop_id, Action::Delete)]).await
    })
    .await?;

    Ok(())
}

pub async fn run_loop(workspace_id: Uuid, user: &User, loop_id: Uuid) -> laravel::Result<Uuid> {
    db::transaction(async |_| {
        lock_workspace(workspace_id).await?;
        let loop_ = find_loop(workspace_id, loop_id).await?;
        authorize_change(workspace_id, user, loop_.owner_id, None).await?;

        start_run(loop_).await
    })
    .await
}

async fn authorize_change(
    workspace_id: Uuid,
    user: &User,
    owner_id: Uuid,
    new_owner: Option<Uuid>,
) -> laravel::Result<()> {
    let member = active_member(workspace_id, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let can_manage = MemberPolicy::manage(user, &member);
    if user.id != owner_id && !can_manage {
        return Err(laravel::abort(403));
    }
    if new_owner.is_some_and(|new_owner| new_owner != user.id) && !can_manage {
        invalid!(owner_id => "Only a workspace owner or admin can give a loop to someone else.");
    }

    Ok(())
}

pub fn preview_recurrence(timezone: &str, rule: &str, starts_on: Date) -> laravel::Result<Vec<Timestamp>> {
    if (starts_on.year() - today_in_timezone(timezone)?.year()).abs() > PREVIEW_STARTS_YEARS {
        invalid!(starts_on => "Choose a start date within 50 years of today.");
    }
    let recurrence = Recurrence::parse(rule, starts_on, timezone)?;

    Ok(recurrence.upcoming(laravel::now().timestamp(), UPCOMING_RUNS))
}

pub async fn reschedule_loops(workspace_id: Uuid, timezone: &str) -> laravel::Result<Vec<Change>> {
    let enabled_loops = Loop::query()
        .filter(Loop::workspace_id.eq(workspace_id) & Loop::enabled.eq(true))
        .get()
        .await?;
    let mut changes = Vec::with_capacity(enabled_loops.len());

    for mut enabled_loop in enabled_loops {
        let next_run_at = Recurrence::parse(&enabled_loop.recurrence, enabled_loop.starts_on, timezone)?
            .next_after(laravel::now().timestamp());
        let enabled = next_run_at.is_some();
        let loop_id = enabled_loop.id;
        update!(enabled_loop { enabled, next_run_at }).await?;
        changes.push(loop_change(loop_id, Action::Update));
    }

    Ok(changes)
}

pub async fn run_due_loops() -> laravel::Result<()> {
    let now = laravel::now().timestamp();
    let mut last_id = Uuid::nil();

    loop {
        // A loop that fails stays due, so only the id cursor ends the tick.
        let due = Loop::query()
            .filter(Loop::enabled.eq(true) & Loop::next_run_at.le(now) & Loop::id.gt(last_id))
            .order_by(Loop::id.asc())
            .limit(DUE_BATCH)
            .get()
            .await?;
        if due.is_empty() {
            return Ok(());
        }

        for due_loop in due {
            let (loop_id, workspace_id) = (due_loop.id, due_loop.workspace_id);
            last_id = loop_id;
            if let Err(error) = run_due_loop(due_loop, now).await {
                tracing::warn!(%loop_id, %workspace_id, %error, "loop run failed");
            }
        }
    }
}

async fn run_due_loop(due_loop: Loop, now: Timestamp) -> laravel::Result<()> {
    let (loop_id, workspace_id) = (due_loop.id, due_loop.workspace_id);
    db::transaction(async |tx| {
        let workspace = lock_workspace(workspace_id).await?;
        let mut current = find_loop(workspace_id, loop_id).await?;
        if !current.enabled || current.next_run_at != due_loop.next_run_at {
            return Ok(());
        }
        let oldest_due = now.checked_sub(DUE_GRACE_MINUTES.minutes())?;
        let is_fresh = current.next_run_at.is_some_and(|due_at| due_at >= oldest_due);
        let members_active = are_agent_and_owner_active(&current).await?;
        let next_run_at = if members_active {
            Recurrence::with_anchor(
                &current.recurrence,
                current.starts_on,
                current.next_run_at,
                &workspace.timezone,
            )?
            .next_after(now)
        } else {
            None
        };
        let enabled = next_run_at.is_some();
        update!(current { next_run_at, enabled }).await?;
        record_change(tx, workspace_id, &[loop_change(loop_id, Action::Update)]).await?;

        if !is_fresh {
            tracing::warn!(%loop_id, %workspace_id, "loop run was too old to start");
        } else if members_active
            && !is_loop_in_flight(workspace_id, loop_id).await?
            && let Err(error) = start_run(current).await
        {
            tracing::warn!(%loop_id, %workspace_id, %error, "loop run skipped");
        }

        Ok(())
    })
    .await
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
        "SELECT l.id AS loop_id, l.title, l.description, {instructions} AS instructions, l.recurrence, l.starts_on, l.enabled, l.next_run_at, \
                l.instructions <> '' AS has_instructions, \
                l.agent_id, agent.name AS agent_name, \
                l.project_id, p.key AS project_key, p.name AS project_name, p.hue AS project_hue, p.close_on_merge, p.version_scheme, p.calver_format, p.require_passed_criteria, p.wake_on_ci_errors, \
                l.owner_id, owner.name AS owner_name, \
                last_run.id AS last_session_id, last_run.status AS last_status, last_run.started_at AS last_started_at, \
                runner.user_id AS last_runner_user_id, \
                {IN_FLIGHT} AS is_in_flight \
         FROM loops l \
         JOIN users owner ON owner.id = l.owner_id \
         LEFT JOIN users agent ON agent.id = l.agent_id \
         LEFT JOIN projects p ON p.id = l.project_id \
         LEFT JOIN LATERAL ( \
             SELECT s.id, s.status, s.started_at, s.agent_id FROM agent_sessions s \
             WHERE s.loop_id = l.id ORDER BY s.started_at DESC, s.id DESC LIMIT 1 \
         ) last_run ON true \
         LEFT JOIN runners runner ON runner.workspace_id = l.workspace_id AND runner.user_id = last_run.agent_id \
         WHERE l.workspace_id = $1 AND ($2::uuid IS NULL OR l.id = $2) \
         ORDER BY l.title, l.id"
    );
    db::default_connection()?
        .query(db::AssertSqlSafe(sql))
        .bind(workspace_id)
        .bind(loop_id)
        .select_as::<LoopRow>()
        .await
}

fn ensure_can_run(agent_id: Option<Uuid>, instructions: &str) -> laravel::Result<Uuid> {
    let Some(agent_id) = agent_id else {
        invalid!(agent_id => "Choose the agent that runs this loop.");
    };
    if instructions.is_empty() {
        invalid!(instructions => "Write the instructions.");
    }

    Ok(agent_id)
}

fn today_in_timezone(timezone: &str) -> laravel::Result<Date> {
    Ok(laravel::now()
        .timestamp()
        .to_zoned_datetime(TimeZone::get(timezone)?)
        .date())
}

fn ensure_starts_on_is_near(starts_on: Date, timezone: &str) -> laravel::Result<()> {
    let today = today_in_timezone(timezone)?;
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

fn loop_change(loop_id: Uuid, action: Action) -> Change {
    Change {
        model: "loops",
        id: loop_id,
        action,
    }
}
