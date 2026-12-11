use std::collections::{BTreeMap, HashMap};

use laravel::db::{self, Transaction};
use laravel::model::{create, update};
use laravel::str::{self, Uuid};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::mpsc;

use crate::actions::agent_sessions::close_agent_sessions;
use crate::actions::agents::find_active_agent;
use crate::actions::members::lock_workspace;
use crate::models::{Runner, User, UserKind, WorkspaceMember};
use crate::runner::{
    AgentChoice, AgentOptions, AgentState, CLOSE_TOO_MANY, Close, RunnerHello, RunnerKey, RunnerRegistry,
};
use crate::sync::{Action, Change, record_change};

const MAX_RUNNERS_PER_WORKSPACE: u64 = 200;
const MAX_INFO_CHARS: usize = 100;
const MAX_CHOICES: usize = 50;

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
            agent_options: registry.options(&key),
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
    let mut changes = close_agent_sessions(tx, workspace_id, agent_id).await?;
    changes.extend(deleted.into_iter().map(|runner| Change {
        model: "runners",
        id: runner.id,
        action: Action::Delete,
    }));

    Ok(changes)
}

pub async fn delete_runner(workspace_id: Uuid, runner_id: Uuid) -> laravel::Result<i64> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let runner = Runner::first_where(Runner::workspace_id.eq(workspace_id) & Runner::id.eq(runner_id))
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let key = RunnerKey {
            workspace_id,
            user_id: runner.user_id,
        };
        let registry = laravel::resolve::<RunnerRegistry>().await?;
        if runner.status != "disconnected" || registry.state(&key) != AgentState::Disconnected {
            return Err(laravel::abort(409));
        }
        Runner::query().filter(Runner::id.eq(runner_id)).delete().await?;
        let mut changes = close_agent_sessions(tx, workspace_id, runner.user_id).await?;
        changes.push(Change {
            model: "runners",
            id: runner_id,
            action: Action::Delete,
        });

        record_change(tx, workspace_id, &changes).await
    })
    .await
}

pub fn agent_info(result: &Value) -> Option<AgentInfo> {
    let info = result.get("agentInfo")?;

    Some(AgentInfo {
        name: info_text(info.get("name"))??,
        title: info_text(info.get("title"))?,
        version: info_text(info.get("version"))?,
    })
}

pub fn agent_options(reply: &Value) -> AgentOptions {
    let entries = reply
        .pointer("/result/configOptions")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);

    AgentOptions {
        models: choices(entries, "model"),
        efforts: choices(entries, "thought_level"),
        modes: choices(entries, "mode"),
    }
}

fn choices(entries: &[Value], category: &str) -> Vec<AgentChoice> {
    let Some(entry) = entries
        .iter()
        .find(|entry| entry["category"] == category && entry["type"] == "select")
    else {
        return Vec::new();
    };
    let options = entry["options"].as_array().map_or(&[][..], Vec::as_slice);

    options
        .iter()
        .flat_map(|option| match option["options"].as_array() {
            Some(group) => group.as_slice(),
            None => std::slice::from_ref(option),
        })
        .filter_map(choice)
        .take(MAX_CHOICES)
        .collect()
}

fn choice(option: &Value) -> Option<AgentChoice> {
    let id = info_text(option.get("value"))??;
    let name = info_text(option.get("name"))??;

    (!id.is_empty() && !name.is_empty()).then_some(AgentChoice { id, name })
}

fn info_text(value: Option<&Value>) -> Option<Option<String>> {
    let Some(text) = value.and_then(Value::as_str) else {
        return Some(None);
    };
    if text.chars().any(char::is_control) {
        return None;
    }

    Some(Some(text.chars().take(MAX_INFO_CHARS).collect()))
}

async fn find_runner(key: &RunnerKey) -> laravel::Result<Option<Runner>> {
    Runner::first_where(Runner::workspace_id.eq(key.workspace_id) & Runner::user_id.eq(key.user_id)).await
}

async fn has_room(workspace_id: Uuid) -> laravel::Result<bool> {
    let in_workspace = Runner::query()
        .filter(Runner::workspace_id.eq(workspace_id))
        .count()
        .await?;

    Ok(in_workspace < MAX_RUNNERS_PER_WORKSPACE)
}

pub async fn connect(workspace_id: Uuid, hello: &RunnerHello) -> laravel::Result<Result<RunnerKey, Close>> {
    let registry = laravel::resolve::<RunnerRegistry>().await?;

    let connected = db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let name = hello.agent.as_str();
        let agent_id = db::query!(
            "SELECT u.id FROM users u JOIN workspace_members m ON m.user_id = u.id WHERE m.workspace_id = {workspace_id} AND m.removed_at IS NULL AND u.kind = 'agent' AND u.name = {name}"
        )
        .scalar::<Uuid>()
        .await?;
        let existing = match agent_id {
            Some(user_id) => {
                let key = RunnerKey { workspace_id, user_id };
                find_runner(&key).await?
            }
            None => None,
        };
        if existing.is_none() && !has_room(workspace_id).await? {
            return Ok(Err(Close::new(CLOSE_TOO_MANY, "too many runners")));
        }

        let mut changes = Vec::new();
        let user_id = match agent_id {
            Some(user_id) => user_id,
            None => {
                let agent = create!(User {
                    name,
                    email: format!("agent-{}@agents.invalid", str::uuid()),
                    kind: UserKind::Agent,
                })
                .await?;
                create!(WorkspaceMember {
                    workspace_id,
                    user_id: agent.id,
                    role: "member",
                })
                .await?;
                changes.push(Change {
                    model: "workspace_members",
                    id: agent.id,
                    action: Action::Insert,
                });

                agent.id
            }
        };
        let key = RunnerKey { workspace_id, user_id };
        if let Some(mut runner) = existing {
            if runner.name != hello.name {
                update!(runner {
                    name: hello.name.as_str(),
                })
                .await?;
                changes.push(Change {
                    model: "runners",
                    id: runner.id,
                    action: Action::Update,
                });
            }
        } else {
            let runner = create!(Runner {
                workspace_id,
                user_id,
                name: hello.name.as_str(),
                labels: json!(hello.label_map()),
                status: "disconnected",
                status_changed_at: laravel::now(),
            })
            .await?;
            changes.push(Change {
                model: "runners",
                id: runner.id,
                action: Action::Insert,
            });
        }
        record_change(tx, workspace_id, &changes).await?;

        Ok(Ok(key))
    })
    .await?;

    if let Ok(key) = &connected {
        registry.start(key.clone());
    }

    Ok(connected)
}

pub async fn register(
    key: &RunnerKey,
    hello: &RunnerHello,
    info: Option<AgentInfo>,
    close: mpsc::Sender<Close>,
) -> laravel::Result<Option<(u64, Uuid)>> {
    let registry = laravel::resolve::<RunnerRegistry>().await?;
    let agent_info = info.map(serde_json::to_value).transpose()?;

    let runner_id = db::transaction(async |tx| {
        lock_workspace(key.workspace_id).await?;
        let Some(mut runner) = find_runner(key).await? else {
            return Ok(None);
        };
        update!(runner {
            labels: json!(hello.label_map()),
            agent_info,
            status: "online",
            status_reason: None::<String>,
            status_changed_at: laravel::now(),
        })
        .await?;
        let changes = [Change {
            model: "runners",
            id: runner.id,
            action: Action::Update,
        }];
        record_change(tx, key.workspace_id, &changes).await?;

        Ok(Some(runner.id))
    })
    .await?;

    Ok(runner_id.map(|runner_id| (registry.register(key.clone(), close), runner_id)))
}

pub async fn disconnect(
    key: &RunnerKey,
    generation: Option<u64>,
    reason: &str,
    is_removed: bool,
) -> laravel::Result<()> {
    let registry = laravel::resolve::<RunnerRegistry>().await?;

    db::transaction(async |tx| {
        lock_workspace(key.workspace_id).await?;
        let owns_runner = match generation {
            Some(generation) => registry.unregister(key, generation),
            None => registry.fail_start(key),
        };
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

pub async fn publish_state(workspace_id: Uuid, runner_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        let changes = [Change {
            model: "runners",
            id: runner_id,
            action: Action::Update,
        }];
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}
