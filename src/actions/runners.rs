use std::collections::{BTreeMap, HashMap};

use denrei_protocol::{Hello, RunnerQuota};
use laravel::db::{self, Transaction};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::mpsc;

use crate::actions::agent_sessions::{awaits_first_send, close_sessions};
use crate::actions::agents::find_active_agent;
use crate::actions::connections::revoke;
use crate::actions::members::lock_workspace;
use crate::actions::oauth::RUNNER_CLIENT_ID;
use crate::actions::runner_sessions::{agent_session, interrupt_lost_turns};
use crate::http::principal::is_active_member;
use crate::models::{AgentSession, Connection, Runner, SessionStatus};
use crate::runner::{AgentOptions, AgentState, CLOSE_UNAUTHENTICATED, Close, RunnerKey, RunnerRegistry};
use crate::sync::{Action, Change, record_change};

const MAX_OPEN_SESSIONS: i64 = 500;

#[derive(Serialize, Deserialize)]
pub struct AgentInfo {
    name: String,
    title: Option<String>,
    version: Option<String>,
}

#[derive(Serialize)]
pub struct RunnerView {
    runner_id: Uuid,
    name: String,
    agent_user_id: Uuid,
    agent_name: String,
    labels: BTreeMap<String, String>,
    agent_info: Option<AgentInfo>,
    agent_options: Option<AgentOptions>,
    state: AgentState,
    status_reason: Option<String>,
    status_changed_at: laravel::time::Timestamp,
}

#[derive(db::FromRow)]
pub struct AgentRow {
    pub id: Uuid,
    pub name: String,
}

#[derive(db::FromRow, Serialize)]
pub struct OpenSession {
    pub session_id: Uuid,
}

#[derive(db::FromRow)]
struct SweptRunner {
    id: Uuid,
    workspace_id: Uuid,
}

impl RunnerView {
    fn new(runner: Runner, agent: &AgentRow, registry: &RunnerRegistry) -> laravel::Result<Self> {
        let key = RunnerKey {
            workspace_id: runner.workspace_id,
            user_id: agent.id,
        };

        Ok(Self {
            runner_id: runner.id,
            name: runner.name,
            agent_user_id: agent.id,
            agent_name: agent.name.clone(),
            labels: serde_json::from_value(runner.labels)?,
            agent_info: runner.agent_info.map(serde_json::from_value).transpose()?,
            agent_options: registry.options_for_session(&key, None),
            state: registry.state(&key),
            status_reason: runner.status_reason,
            status_changed_at: runner.status_changed_at,
        })
    }
}

pub async fn runner_view(workspace_id: Uuid, runner_id: Uuid) -> laravel::Result<Option<RunnerView>> {
    let Some(runner) = Runner::first_where(Runner::workspace_id.eq(workspace_id) & Runner::id.eq(runner_id)).await?
    else {
        return Ok(None);
    };
    let Some(agent) = find_active_agent(workspace_id, runner.user_id).await? else {
        return Ok(None);
    };
    let agent = AgentRow {
        id: agent.id,
        name: agent.name,
    };
    let registry = laravel::resolve::<RunnerRegistry>().await?;

    RunnerView::new(runner, &agent, &registry).map(Some)
}

pub async fn active_agents(workspace_id: Uuid) -> laravel::Result<Vec<AgentRow>> {
    db::query!(
        "SELECT u.id, u.name FROM users u JOIN workspace_members m ON m.user_id = u.id WHERE m.workspace_id = {workspace_id} AND m.removed_at IS NULL AND u.kind = 'agent' ORDER BY u.name, u.id"
    )
    .select_as::<AgentRow>()
    .await
}

pub async fn runner_views(workspace_id: Uuid) -> laravel::Result<Vec<RunnerView>> {
    let agents: HashMap<Uuid, AgentRow> = active_agents(workspace_id)
        .await?
        .into_iter()
        .map(|agent| (agent.id, agent))
        .collect();
    let runners = Runner::query()
        .filter(Runner::workspace_id.eq(workspace_id))
        .order_by(Runner::name.asc())
        .order_by(Runner::id.asc())
        .get()
        .await?;
    let registry = laravel::resolve::<RunnerRegistry>().await?;

    runners
        .into_iter()
        .filter_map(|runner| {
            let agent = agents.get(&runner.user_id)?;

            Some(RunnerView::new(runner, agent, &registry))
        })
        .collect()
}

pub async fn sweep_runners() -> laravel::Result<()> {
    db::transaction(async |tx| {
        db::query!(
            tx,
            "UPDATE session_entries SET dispatched_at = NULL WHERE kind = 'prompt' AND sent_at IS NULL AND dispatched_at IS NOT NULL"
        )
        .statement()
        .await?;
        db::query!(
            tx,
            "UPDATE session_entries SET dispatched_at = NULL WHERE kind = 'stop' AND body ->> 'is_pending' = 'true' AND dispatched_at IS NOT NULL"
        )
        .statement()
        .await?;
        let mut swept = db::query!(
            tx,
            "UPDATE runners SET status = 'disconnected', status_reason = 'host restarted', status_changed_at = now() WHERE status = 'online' RETURNING id, workspace_id"
        )
        .update_returning_all_as::<SweptRunner>()
        .await?
        .into_iter()
        .map(|runner| (runner, Action::Update))
        .collect::<Vec<_>>();
        let orphaned = db::query!(
            tx,
            "DELETE FROM runners r WHERE NOT EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = r.workspace_id AND m.user_id = r.user_id AND m.removed_at IS NULL) RETURNING r.id, r.workspace_id"
        )
        .delete_returning_all_as::<SweptRunner>()
        .await?;
        swept.extend(orphaned.into_iter().map(|runner| (runner, Action::Delete)));

        let mut by_workspace: HashMap<Uuid, Vec<Change>> = HashMap::new();
        for (runner, action) in swept {
            by_workspace.entry(runner.workspace_id).or_default().push(Change {
                model: "runners",
                id: runner.id,
                action,
            });
        }
        for (workspace_id, changes) in by_workspace {
            record_change(tx, workspace_id, &changes).await?;
        }

        Ok(())
    })
    .await
}

pub async fn update_options(key: &RunnerKey, generation: u64, options: AgentOptions) -> laravel::Result<()> {
    if !options.is_valid() {
        return Ok(());
    }
    let session_id = match &options.session_id {
        None => None,
        Some(session_id) => match agent_session(key, session_id).await? {
            Some(session) => Some(session.id),
            None => return Ok(()),
        },
    };
    let registry = laravel::resolve::<RunnerRegistry>().await?;
    if !registry.set_options(key, generation, session_id, options) {
        return Ok(());
    }

    publish_state(key).await
}

pub async fn delete_agent_runners(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    agent_id: Uuid,
) -> laravel::Result<Vec<Change>> {
    let deleted = db::query!(
        tx,
        "DELETE FROM runners WHERE workspace_id = {workspace_id} AND user_id = {agent_id} RETURNING id, workspace_id"
    )
    .delete_returning_all_as::<SweptRunner>()
    .await?;
    let mut changes = close_sessions(workspace_id, AgentSession::agent_id.eq(agent_id)).await?;
    changes.extend(deleted.into_iter().map(|runner| Change {
        model: "runners",
        id: runner.id,
        action: Action::Delete,
    }));

    Ok(changes)
}

pub async fn delete_runner(workspace_id: Uuid, runner_id: Uuid) -> laravel::Result<i64> {
    let (sync_id, key) = db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let runner = Runner::first_where(Runner::workspace_id.eq(workspace_id) & Runner::id.eq(runner_id))
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        Runner::query().filter(Runner::id.eq(runner_id)).delete().await?;
        revoke(
            Connection::workspace_id.eq(workspace_id)
                & Connection::user_id.eq(runner.user_id)
                & Connection::client_id.eq(RUNNER_CLIENT_ID),
        )
        .await?;
        let started = AgentSession::agent_id.eq(runner.user_id) & !awaits_first_send();
        let mut changes = close_sessions(workspace_id, started).await?;
        changes.push(Change {
            model: "runners",
            id: runner_id,
            action: Action::Delete,
        });
        let key = RunnerKey {
            workspace_id,
            user_id: runner.user_id,
        };

        Ok((record_change(tx, workspace_id, &changes).await?, key))
    })
    .await?;
    laravel::resolve::<RunnerRegistry>()
        .await?
        .close(&key, Close::new(CLOSE_UNAUTHENTICATED, "runner deleted"));

    Ok(sync_id)
}

pub async fn open_sessions(key: &RunnerKey) -> laravel::Result<Vec<OpenSession>> {
    let (workspace_id, agent_id) = (key.workspace_id, key.user_id);

    db::query!(
        "SELECT id AS session_id FROM agent_sessions WHERE workspace_id = {workspace_id} AND agent_id = {agent_id} AND closed_at IS NULL ORDER BY started_at DESC, id DESC LIMIT {MAX_OPEN_SESSIONS}"
    )
    .select_as::<OpenSession>()
    .await
}

pub async fn connection_is_live(held: &Connection) -> laravel::Result<bool> {
    let Some(connection) = Connection::find(held.id).await? else {
        return Ok(false);
    };
    let is_open = connection.revoked_at.is_none()
        && connection
            .expires_at
            .is_none_or(|expires_at| expires_at > laravel::now().timestamp());
    if !is_open {
        return Ok(false);
    }

    match connection.granted_by {
        Some(granter) => is_active_member(connection.workspace_id, granter).await,
        None => Ok(false),
    }
}

async fn find_runner(key: &RunnerKey) -> laravel::Result<Option<Runner>> {
    Runner::first_where(Runner::workspace_id.eq(key.workspace_id) & Runner::user_id.eq(key.user_id)).await
}

pub async fn connect(key: &RunnerKey, connection: &Connection, hello: &Hello) -> laravel::Result<Result<(), Close>> {
    db::transaction(async |tx| {
        lock_workspace(key.workspace_id).await?;
        if !connection_is_live(connection).await? {
            return Ok(Err(Close::new(CLOSE_UNAUTHENTICATED, "token revoked or expired")));
        }

        let change = match find_runner(key).await? {
            Some(mut runner) if runner.name != hello.name => {
                update!(runner {
                    name: hello.name.as_str(),
                })
                .await?;

                Some(Change {
                    model: "runners",
                    id: runner.id,
                    action: Action::Update,
                })
            }
            Some(_) => None,
            None => {
                let runner = create!(Runner {
                    workspace_id: key.workspace_id,
                    user_id: key.user_id,
                    name: hello.name.as_str(),
                    labels: json!(hello.label_map()),
                    status: "disconnected",
                    status_changed_at: laravel::now(),
                })
                .await?;

                Some(Change {
                    model: "runners",
                    id: runner.id,
                    action: Action::Insert,
                })
            }
        };
        record_change(tx, key.workspace_id, change.as_slice()).await?;

        Ok(Ok(()))
    })
    .await
}

pub async fn register(key: &RunnerKey, hello: &Hello, close: mpsc::Sender<Close>) -> laravel::Result<Option<u64>> {
    let registry = laravel::resolve::<RunnerRegistry>().await?;

    db::transaction(async |tx| {
        lock_workspace(key.workspace_id).await?;
        let Some(mut runner) = find_runner(key).await? else {
            return Ok(None);
        };
        update!(runner {
            labels: json!(hello.label_map()),
            agent_info: None::<Value>,
            status: "online",
            status_reason: None::<String>,
            status_changed_at: laravel::now(),
        })
        .await?;
        let mut changes = vec![Change {
            model: "runners",
            id: runner.id,
            action: Action::Update,
        }];
        if let Some(running) = &hello.running {
            changes.extend(interrupt_lost_turns(key, running).await?);
        }
        release_dispatched(key).await?;
        record_change(tx, key.workspace_id, &changes).await?;
        let is_working = running_count(key).await? > 0;

        let generation = registry.register(key.clone(), close.clone());
        if is_working {
            registry.set_state(key, generation, AgentState::Working);
        }

        Ok(Some(generation))
    })
    .await
}

pub async fn release_dispatched(key: &RunnerKey) -> laravel::Result<()> {
    let (workspace_id, agent_id) = (key.workspace_id, key.user_id);

    db::query!(
        "UPDATE session_entries SET dispatched_at = NULL WHERE workspace_id = {workspace_id} AND kind = 'prompt' AND sent_at IS NULL AND dispatched_at IS NOT NULL AND session_id IN (SELECT id FROM agent_sessions WHERE workspace_id = {workspace_id} AND agent_id = {agent_id})"
    )
    .statement()
    .await?;
    db::query!(
        "UPDATE session_entries SET dispatched_at = NULL WHERE workspace_id = {workspace_id} AND kind = 'stop' AND body ->> 'is_pending' = 'true' AND dispatched_at IS NOT NULL AND session_id IN (SELECT id FROM agent_sessions WHERE workspace_id = {workspace_id} AND agent_id = {agent_id})"
    )
    .statement()
    .await?;

    Ok(())
}

pub async fn disconnect(key: &RunnerKey, generation: u64, reason: &str, is_removed: bool) -> laravel::Result<()> {
    let registry = laravel::resolve::<RunnerRegistry>().await?;

    db::transaction(async |tx| {
        lock_workspace(key.workspace_id).await?;
        let owns_runner = registry.unregister(key, generation);
        if owns_runner {
            release_dispatched(key).await?;
        }
        let Some(mut runner) = find_runner(key).await?.filter(|_| owns_runner) else {
            return Ok(());
        };

        let action = if is_removed {
            Runner::query().filter(Runner::id.eq(runner.id)).delete().await?;

            Action::Delete
        } else {
            update!(runner {
                status: "disconnected",
                status_reason: reason,
                status_changed_at: laravel::now(),
            })
            .await?;

            Action::Update
        };
        let changes = [Change {
            model: "runners",
            id: runner.id,
            action,
        }];
        record_change(tx, key.workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

pub async fn running_count(key: &RunnerKey) -> laravel::Result<u64> {
    AgentSession::query()
        .filter(
            AgentSession::workspace_id.eq(key.workspace_id)
                & AgentSession::agent_id.eq(key.user_id)
                & AgentSession::status.is_in([SessionStatus::Running, SessionStatus::Asking]),
        )
        .count()
        .await
}

pub async fn refresh_state(key: &RunnerKey, generation: u64) -> laravel::Result<()> {
    let registry = laravel::resolve::<RunnerRegistry>().await?;
    let state = if running_count(key).await? > 0 {
        AgentState::Working
    } else {
        AgentState::Idle
    };
    if registry.state(key) == state || !registry.set_state(key, generation, state) {
        return Ok(());
    }

    publish_state(key).await
}

pub async fn publish_state(key: &RunnerKey) -> laravel::Result<()> {
    let Some(runner) = find_runner(key).await? else {
        return Ok(());
    };

    db::transaction(async |tx| {
        let changes = [Change {
            model: "runners",
            id: runner.id,
            action: Action::Update,
        }];
        record_change(tx, key.workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

pub async fn update_quota(key: &RunnerKey, generation: u64, quota: RunnerQuota) -> laravel::Result<()> {
    if quota.validate().is_err() {
        return Ok(());
    }
    let windows: Vec<_> = quota
        .windows
        .into_iter()
        .map(|window| {
            let resets_at = window.resets_at.and_then(|time| time.parse::<Timestamp>().ok());

            json!({ "name": window.name, "used_percent": window.used_percent,
            "resets_at": resets_at, "state": window.state })
        })
        .collect();
    let registry = laravel::resolve::<RunnerRegistry>().await?;

    db::transaction(async |tx| {
        lock_workspace(key.workspace_id).await?;
        if registry.wakers(key, generation).is_none() {
            return Ok(());
        }
        let Some(mut runner) = find_runner(key).await? else {
            return Ok(());
        };
        update!(runner {
            quotas: json!({ "windows": windows }),
            quotas_reported_at: laravel::now(),
        })
        .await?;
        record_change(
            tx,
            key.workspace_id,
            &[Change {
                model: "runners",
                id: runner.id,
                action: Action::Update,
            }],
        )
        .await?;

        Ok(())
    })
    .await
}
