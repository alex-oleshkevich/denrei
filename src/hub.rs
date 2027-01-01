use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use laravel::config::database::Source;
use laravel::container::singleton;
use laravel::db;
use laravel::str::Uuid;
use laravel::task;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::OnceCell;
use tokio::sync::broadcast::{self, Receiver, Sender};
use tokio_postgres::tls::NoTlsStream;
use tokio_postgres::{AsyncMessage, Client, Config, Connection, NoTls, Socket};

use crate::actions::activity::activity_view;
use crate::actions::agent_memories::memory_view;
use crate::actions::agent_sessions::{session_entry_view, session_summary};
use crate::actions::agents::find_active_agent;
use crate::actions::apps::app_view;
use crate::actions::comments::comment_view;
use crate::actions::criteria::criteria_view;
use crate::actions::delivery_statuses::delivery_status_view;
use crate::actions::epic_comments::EpicCommentView;
use crate::actions::epics::epic_view;
use crate::actions::issues::{find_issue, issue_view};
use crate::actions::labels::{LabelView, find_label};
use crate::actions::mcp_servers::mcp_server_view;
use crate::actions::members::{InvitationView, member_view};
use crate::actions::projects::{ProjectScope, ProjectView};
use crate::actions::pull_requests::pull_requests_view;
use crate::actions::references::references_view;
use crate::actions::relations::relations_view;
use crate::actions::release_statuses::release_status_view;
use crate::actions::releases::release_view;
use crate::actions::runners::runner_view;
use crate::models::{Comment, EpicComment, Project, Workspace, WorkspaceInvitation};
use crate::page_rooms::{AgentEdit, Rooms};
use crate::runner::{RunnerKey, RunnerRegistry};

const WORKSPACE_BUFFER: usize = 256;
const LISTENER_RETRY: Duration = Duration::from_secs(1);
const RUNNER_WAKE_CHANNEL: &str = "runner_wake";
pub const SOCKETS_PER_USER: usize = 20;

#[derive(Deserialize)]
struct PageDocumentNotification {
    page_id: Uuid,
    revision: Option<i64>,
    agent_edit: Option<AgentEdit>,
}

#[derive(Serialize, Deserialize)]
pub struct Change {
    pub model: String,
    pub id: Uuid,
    pub action: String,
    #[serde(default)]
    pub data: Option<Value>,
}

#[derive(Deserialize)]
struct Notification {
    workspace_id: Uuid,
    writer_id: Option<Uuid>,
    sync_id: i64,
    changes: Vec<Change>,
}

/// The agent that made a delta, for open screens to show it.
#[derive(Serialize)]
pub struct AgentWriter {
    user_id: Uuid,
    name: String,
}

pub enum Event {
    Delta {
        sync_id: i64,
        agent: Option<AgentWriter>,
        changes: Vec<Change>,
    },
    Resync(&'static str),
}

#[derive(Default)]
struct Registry {
    listening: OnceCell<()>,
    channels: Mutex<HashMap<Uuid, Sender<Arc<Event>>>>,
    sockets: Mutex<HashMap<Uuid, usize>>,
}

#[derive(Clone)]
pub struct Hub(Arc<Registry>);

/// Holds one of the user's socket slots and the workspace's broadcast receiver until dropped.
pub struct Subscription {
    hub: Hub,
    workspace_id: Uuid,
    user_id: Uuid,
    pub events: Receiver<Arc<Event>>,
}

#[singleton]
async fn hub() -> laravel::Result<Hub> {
    Ok(Hub(Arc::default()))
}

struct Listener {
    _client: Client,
    connection: Connection<Socket, NoTlsStream>,
}

async fn listen(hub: Hub, mut listener: Listener) {
    loop {
        match std::future::poll_fn(|cx| listener.connection.poll_message(cx)).await {
            Some(Ok(AsyncMessage::Notification(notification))) if notification.channel() == "runner_mcp" => {
                if let Ok(workspace_id) = notification.payload().parse::<Uuid>() {
                    wake_runners(Some(workspace_id)).await;
                }
            }
            // A room may merge or save here, which every other notification would wait for.
            Some(Ok(AsyncMessage::Notification(notification))) if notification.channel() == "page_document" => {
                task::spawn(refresh_room(notification.payload().to_owned()));
            }
            Some(Ok(AsyncMessage::Notification(notification))) => {
                handle_notification(&hub, notification.channel(), notification.payload()).await;
            }
            Some(Ok(_)) => {}
            ended => {
                if let Some(Err(error)) = ended {
                    tracing::error!(%error, "the sync listener failed");
                }
                listener = reconnect().await;
                hub.resync_everyone("reconnected");
                task::spawn(refresh_rooms());
                wake_every_runner().await;
                wake_runners(None).await;
            }
        }
    }
}

/// A missed NOTIFY leaves runners on a stale snapshot, so a reconnect wakes every workspace.
async fn wake_runners(workspace_id: Option<Uuid>) {
    match laravel::resolve::<RunnerRegistry>().await {
        Ok(registry) => registry.wake_mcp(workspace_id),
        Err(error) => tracing::error!(%error, "could not wake the runners"),
    }
}

async fn reconnect() -> Listener {
    loop {
        match connect().await {
            Ok(listener) => return listener,
            Err(error) => {
                tracing::error!(%error, "the sync listener could not reconnect");
                tokio::time::sleep(LISTENER_RETRY).await;
            }
        }
    }
}

async fn handle_notification(hub: &Hub, channel: &str, payload: &str) {
    let (failure, handled) = match channel {
        RUNNER_WAKE_CHANNEL => ("could not wake a runner", wake_runner(payload).await),
        _ => ("could not publish a sync notification", hub.publish(payload).await),
    };
    if let Err(error) = handled {
        tracing::error!(channel, failure, error = %format_args!("{error:#}"), "a notification failed");
    }
}

async fn wake_runner(payload: &str) -> laravel::Result<()> {
    let key = payload
        .split_once(':')
        .and_then(|(workspace_id, user_id)| {
            Some(RunnerKey {
                workspace_id: workspace_id.parse().ok()?,
                user_id: user_id.parse().ok()?,
            })
        })
        .ok_or_else(|| laravel::Error::msg("a runner wake needs a workspace and an agent"))?;
    laravel::resolve::<RunnerRegistry>().await?.wake(&key);

    Ok(())
}

async fn refresh_room(payload: String) {
    let refreshed: laravel::Result<()> = async {
        let PageDocumentNotification {
            page_id,
            revision,
            agent_edit,
        } = serde_json::from_str(&payload)?;
        let rooms = laravel::resolve::<Rooms>().await?;
        rooms.changed(page_id, revision).await?;
        if let Some(agent_edit) = agent_edit {
            rooms.show_agent_edit(page_id, agent_edit);
        }

        Ok(())
    }
    .await;
    if let Err(error) = refreshed {
        tracing::error!(error = %format_args!("{error:#}"), "could not refresh a page room");
    }
}

// A change sent while the listener was down is lost, so every room reads its document again.
async fn refresh_rooms() {
    match laravel::resolve::<Rooms>().await {
        Ok(rooms) => rooms.refresh_all().await,
        Err(error) => tracing::error!(%error, "could not refresh the page rooms after reconnecting"),
    }
}

// A wake sent while the listener was down is lost, so every runner looks for work again.
async fn wake_every_runner() {
    match laravel::resolve::<RunnerRegistry>().await {
        Ok(registry) => registry.wake_all(),
        Err(error) => tracing::error!(%error, "could not wake the runners after reconnecting"),
    }
}

impl Hub {
    pub async fn start(&self) -> laravel::Result<()> {
        self.0
            .listening
            .get_or_try_init(|| async {
                task::spawn(listen(self.clone(), connect().await?));

                Ok(())
            })
            .await
            .copied()
    }

    pub fn join(&self, workspace_id: Uuid, user_id: Uuid) -> Option<Subscription> {
        let mut sockets = lock(&self.0.sockets);
        let open = sockets.entry(user_id).or_default();
        if *open >= SOCKETS_PER_USER {
            return None;
        }
        *open += 1;

        let events = lock(&self.0.channels)
            .entry(workspace_id)
            .or_insert_with(|| broadcast::channel(WORKSPACE_BUFFER).0)
            .subscribe();

        Some(Subscription {
            hub: self.clone(),
            workspace_id,
            user_id,
            events,
        })
    }

    fn resync_everyone(&self, reason: &'static str) {
        for channel in lock(&self.0.channels).values() {
            let _ = channel.send(Arc::new(Event::Resync(reason)));
        }
    }

    async fn publish(&self, payload: &str) -> laravel::Result<()> {
        let Notification {
            workspace_id,
            writer_id,
            sync_id,
            mut changes,
        } = serde_json::from_str(payload)?;
        let Some(channel) = lock(&self.0.channels).get(&workspace_id).cloned() else {
            return Ok(());
        };

        for change in &mut changes {
            change.data = match (change.action.as_str(), change.model.as_str()) {
                ("D", _) | (_, "loops") => None,
                _ => load(&change.model, change.id, workspace_id).await?,
            };
        }
        let agent = writing_agent(workspace_id, writer_id, &changes).await?;
        let _ = channel.send(Arc::new(Event::Delta {
            sync_id,
            agent,
            changes,
        }));

        Ok(())
    }
}

impl Drop for Subscription {
    fn drop(&mut self) {
        {
            let mut channels = lock(&self.hub.0.channels);
            // Our own receiver is still alive here. `join` takes `sockets` before `channels`, so never hold both here.
            if channels
                .get(&self.workspace_id)
                .is_some_and(|channel| channel.receiver_count() <= 1)
            {
                channels.remove(&self.workspace_id);
            }
        }

        let mut sockets = lock(&self.hub.0.sockets);
        if let Some(open) = sockets.get_mut(&self.user_id) {
            *open -= 1;
            if *open == 0 {
                sockets.remove(&self.user_id);
            }
        }
    }
}

/// LISTEN needs a connection of its own, not one from the app's pool. Naming the current database keeps a test's database copy.
async fn connect() -> laravel::Result<Listener> {
    let Source::Url(url) = db::default_connection()?.configuration().source.clone() else {
        return Err(laravel::Error::msg("live sync needs a database URL"));
    };
    let database = db::query!("SELECT current_database()")
        .scalar::<String>()
        .await?
        .ok_or_else(|| laravel::Error::msg("the database has no name"))?;
    let mut config = url.parse::<Config>()?;
    config.dbname(&database);

    let (client, mut connection) = config.connect(NoTls).await?;
    {
        let mut listening = std::pin::pin!(
            client.batch_execute("LISTEN sync; LISTEN runner_wake; LISTEN runner_mcp; LISTEN page_document")
        );
        loop {
            tokio::select! {
                result = &mut listening => {
                    result?;
                    break;
                }
                message = std::future::poll_fn(|cx| connection.poll_message(cx)) => {
                    if !matches!(message, Some(Ok(_))) {
                        return Err(laravel::Error::msg("the sync listener closed while subscribing"));
                    }
                }
            }
        }
    }

    Ok(Listener {
        _client: client,
        connection,
    })
}

// An activity actor comes first: a request also saves what other people typed. Its own user names the rest.
async fn writing_agent(
    workspace_id: Uuid,
    writer_id: Option<Uuid>,
    changes: &[Change],
) -> laravel::Result<Option<AgentWriter>> {
    let activity_actor = changes
        .iter()
        .filter(|change| change.model == "activity")
        .find_map(|change| change.data.as_ref()?["actor_id"].as_str()?.parse::<Uuid>().ok());
    let Some(actor_id) = activity_actor.or(writer_id) else {
        return Ok(None);
    };
    let agent = find_active_agent(workspace_id, actor_id).await?;

    Ok(agent.map(|user| AgentWriter {
        user_id: user.id,
        name: user.name,
    }))
}

async fn load(model: &str, id: Uuid, workspace_id: Uuid) -> laravel::Result<Option<Value>> {
    Ok(match model {
        "workspaces" if id == workspace_id => Workspace::first_where(Workspace::id.eq(id))
            .await?
            .map(|workspace| json!({ "id": workspace.id, "name": workspace.name, "slug": workspace.slug })),
        "workspace_members" => member_view(workspace_id, id)
            .await?
            .map(serde_json::to_value)
            .transpose()?,
        "workspace_invitations" => WorkspaceInvitation::first_where(
            WorkspaceInvitation::workspace_id.eq(workspace_id) & WorkspaceInvitation::id.eq(id),
        )
        .await?
        .as_ref()
        .map(InvitationView::from)
        .map(serde_json::to_value)
        .transpose()?,
        "projects" => Project::query()
            .with(Project::repositories)
            .filter(Project::workspace_id.eq(workspace_id) & Project::id.eq(id))
            .first()
            .await?
            .as_ref()
            .map(ProjectView::from)
            .map(serde_json::to_value)
            .transpose()?,
        "issues" => match find_issue(workspace_id, id).await? {
            Some(issue) => Some(serde_json::to_value(issue_view(&issue).await?)?),
            None => None,
        },
        "activity" => activity_view(workspace_id, id)
            .await?
            .map(serde_json::to_value)
            .transpose()?,
        "labels" => find_label(workspace_id, id)
            .await?
            .as_ref()
            .map(LabelView::from)
            .map(serde_json::to_value)
            .transpose()?,
        "comments" => load_comment(workspace_id, id).await?,
        "epic_comments" => EpicComment::first_where(
            EpicComment::workspace_id.eq(workspace_id) & EpicComment::id.eq(id) & EpicComment::deleted_at.is_null(),
        )
        .await?
        .map(EpicCommentView::from)
        .map(serde_json::to_value)
        .transpose()?,
        "mcp_servers" => mcp_server_view(workspace_id, id)
            .await?
            .map(serde_json::to_value)
            .transpose()?,
        "runners" => runner_view(workspace_id, id)
            .await?
            .map(serde_json::to_value)
            .transpose()?,
        "agent_sessions" => session_summary(workspace_id, id)
            .await?
            .map(serde_json::to_value)
            .transpose()?,
        "session_entries" => session_entry_view(workspace_id, id).await?,
        "apps" => return app_view(workspace_id, id).await.and_then(serialize_live_row),
        "epics" => epic_view(workspace_id, id)
            .await?
            .map(serde_json::to_value)
            .transpose()?,
        "delivery_statuses" => {
            return delivery_status_view(workspace_id, id)
                .await
                .and_then(serialize_live_row);
        }
        "release_statuses" => release_status_view(workspace_id, id)
            .await?
            .map(serde_json::to_value)
            .transpose()?,
        "releases" => return release_view(workspace_id, id).await.and_then(serialize_live_row),
        "agent_memories" => memory_view(workspace_id, id)
            .await?
            .map(serde_json::to_value)
            .transpose()?,
        "acceptance_criteria" => Some(serde_json::to_value(criteria_view(workspace_id, id).await?)?),
        "references" => Some(serde_json::to_value(references_view(workspace_id, id).await?)?),
        "issue_relations" => Some(serde_json::to_value(
            relations_view(workspace_id, id, &ProjectScope::All).await?,
        )?),
        "issue_pull_requests" => Some(serde_json::to_value(pull_requests_view(workspace_id, id).await?)?),
        _ => None,
    })
}

fn serialize_live_row(row: Option<impl Serialize>) -> laravel::Result<Option<Value>> {
    Ok(row.map(serde_json::to_value).transpose()?)
}

async fn load_comment(workspace_id: Uuid, comment_id: Uuid) -> laravel::Result<Option<Value>> {
    let comment = Comment::first_where(
        Comment::workspace_id.eq(workspace_id) & Comment::id.eq(comment_id) & Comment::deleted_at.is_null(),
    )
    .await?;

    Ok(match comment {
        Some(comment) => Some(serde_json::to_value(comment_view(comment).await?)?),
        None => None,
    })
}

pub(crate) fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
