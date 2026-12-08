use std::collections::BTreeMap;

use laravel::db;
use laravel::model::{create, update};
use laravel::str::{self, Uuid};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::mpsc;

use crate::actions::agents::find_active_agent;
use crate::actions::members::lock_workspace;
use crate::models::{Runner, User, UserKind, WorkspaceMember};
use crate::runner::{AgentState, CLOSE_TOO_MANY, Close, RunnerHello, RunnerKey, RunnerRegistry};
use crate::sync::{Action, Change, record_change};

const MAX_RUNNERS_PER_AGENT: u64 = 20;
const MAX_RUNNERS_PER_WORKSPACE: u64 = 200;
const MAX_INFO_CHARS: usize = 100;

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
    state: AgentState,
    status_reason: Option<String>,
    status_changed_at: laravel::time::Timestamp,
}

pub async fn runner_view(workspace_id: Uuid, runner_id: Uuid) -> laravel::Result<Option<RunnerView>> {
    let Some(runner) = Runner::first_where(Runner::workspace_id.eq(workspace_id) & Runner::id.eq(runner_id)).await?
    else {
        return Ok(None);
    };
    let Some(agent) = find_active_agent(workspace_id, runner.user_id).await? else {
        return Ok(None);
    };
    let key = RunnerKey {
        workspace_id,
        user_id: agent.id,
        name: runner.name.clone(),
    };
    let state = laravel::resolve::<RunnerRegistry>().await?.state(&key);

    Ok(Some(RunnerView {
        runner_id,
        name: runner.name,
        agent_user_id: agent.id,
        agent_name: agent.name,
        labels: serde_json::from_value(runner.labels)?,
        agent_info: runner.agent_info.map(serde_json::from_value).transpose()?,
        state,
        status_reason: runner.status_reason,
        status_changed_at: runner.status_changed_at,
    }))
}

pub fn agent_info(result: &Value) -> Option<AgentInfo> {
    let info = result.get("agentInfo")?;

    Some(AgentInfo {
        name: info_text(info.get("name"))??,
        title: info_text(info.get("title"))?,
        version: info_text(info.get("version"))?,
    })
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
    Runner::first_where(
        Runner::workspace_id.eq(key.workspace_id)
            & Runner::user_id.eq(key.user_id)
            & Runner::name.eq(key.name.as_str()),
    )
    .await
}

async fn has_room(workspace_id: Uuid, agent_id: Option<Uuid>) -> laravel::Result<bool> {
    let in_workspace = Runner::query()
        .filter(Runner::workspace_id.eq(workspace_id))
        .count()
        .await?;
    let of_agent = match agent_id {
        Some(agent_id) => {
            Runner::query()
                .filter(Runner::workspace_id.eq(workspace_id) & Runner::user_id.eq(agent_id))
                .count()
                .await?
        }
        None => 0,
    };

    Ok(in_workspace < MAX_RUNNERS_PER_WORKSPACE && of_agent < MAX_RUNNERS_PER_AGENT)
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
                let key = RunnerKey {
                    workspace_id,
                    user_id,
                    name: hello.name.clone(),
                };
                find_runner(&key).await?
            }
            None => None,
        };
        if existing.is_none() && !has_room(workspace_id, agent_id).await? {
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
        let key = RunnerKey {
            workspace_id,
            user_id,
            name: hello.name.clone(),
        };
        if existing.is_none() {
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
) -> laravel::Result<(u64, Uuid)> {
    let registry = laravel::resolve::<RunnerRegistry>().await?;
    let agent_info = info.map(serde_json::to_value).transpose()?;

    let runner_id = db::transaction(async |tx| {
        lock_workspace(key.workspace_id).await?;
        let mut runner = find_runner(key).await?.ok_or_else(|| laravel::abort(404))?;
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

        Ok(runner.id)
    })
    .await?;

    Ok((registry.register(key.clone(), close), runner_id))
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
