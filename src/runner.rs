use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use denrei_protocol::MAX_LIVE_SESSIONS;
pub use denrei_protocol::{AgentChoice, AgentOptions};
use laravel::container::singleton;
use laravel::db::{self, Transaction};
use laravel::str::Uuid;
use serde::Serialize;
use tokio::sync::{Notify, mpsc};

const PING_EVERY: Duration = Duration::from_secs(15);
const HEARTBEAT_TIMEOUT: Duration = Duration::from_secs(30);
const HELLO_TIMEOUT: Duration = Duration::from_secs(10);
const RELEASE_EVERY: Duration = Duration::from_secs(10 * 60);
const MAX_SOCKETS_PER_CONNECTION: usize = 20;
pub const CLOSE_UNAUTHENTICATED: u16 = 4401;
pub const CLOSE_AGENT_REMOVED: u16 = 4403;
pub const CLOSE_REPLACED: u16 = 4409;
pub const CLOSE_UPGRADE: u16 = 4426;
pub const CLOSE_TOO_MANY: u16 = 4429;
pub const MIN_RUNNER_VERSION: [u64; 3] = [0, 4, 0];

pub struct Close {
    pub code: u16,
    pub reason: String,
}

impl Close {
    pub fn new(code: u16, reason: impl Into<String>) -> Self {
        Self {
            code,
            reason: reason.into(),
        }
    }
}

pub struct RunnerConfig {
    pub ping_every: Duration,
    pub heartbeat_timeout: Duration,
    pub hello_timeout: Duration,
    pub release_every: Duration,
}

impl Default for RunnerConfig {
    fn default() -> Self {
        Self {
            ping_every: PING_EVERY,
            heartbeat_timeout: HEARTBEAT_TIMEOUT,
            hello_timeout: HELLO_TIMEOUT,
            release_every: RELEASE_EVERY,
        }
    }
}

#[singleton]
async fn runner_config() -> laravel::Result<RunnerConfig> {
    Ok(RunnerConfig::default())
}

#[derive(Clone, PartialEq, Eq, Hash)]
pub struct RunnerKey {
    pub workspace_id: Uuid,
    pub user_id: Uuid,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentState {
    Starting,
    Idle,
    Working,
    Asking,
    Disconnected,
}

#[derive(Clone, Default)]
pub struct Wakers {
    pub prompts: Arc<Notify>,
    pub mcp: Arc<Notify>,
}

type OpenSockets = HashMap<RunnerKey, Vec<(u64, mpsc::Sender<Close>)>>;

struct RunnerHandle {
    generation: u64,
    close: mpsc::Sender<Close>,
    wakers: Wakers,
    state: AgentState,
    options: Option<AgentOptions>,
    session_options: BTreeMap<Uuid, AgentOptions>,
}

#[derive(Default)]
pub struct RunnerRegistry {
    active: Mutex<HashMap<RunnerKey, RunnerHandle>>,
    open: Mutex<OpenSockets>,
    sockets: Mutex<HashMap<Uuid, usize>>,
    generations: AtomicU64,
}

#[singleton]
async fn runner_registry() -> laravel::Result<RunnerRegistry> {
    Ok(RunnerRegistry::default())
}

impl RunnerRegistry {
    pub fn open_socket(&self, connection_id: Uuid) -> bool {
        let mut sockets = lock(&self.sockets);
        let open = sockets.entry(connection_id).or_default();
        if *open >= MAX_SOCKETS_PER_CONNECTION {
            return false;
        }
        *open += 1;

        true
    }

    pub fn close_socket(&self, connection_id: Uuid) {
        let mut sockets = lock(&self.sockets);
        if let Some(open) = sockets.get_mut(&connection_id) {
            *open -= 1;
            if *open == 0 {
                sockets.remove(&connection_id);
            }
        }
    }

    pub fn start(&self, key: RunnerKey, close: mpsc::Sender<Close>) -> u64 {
        let socket_id = self.generations.fetch_add(1, Ordering::Relaxed) + 1;
        lock(&self.open).entry(key).or_default().push((socket_id, close));

        socket_id
    }

    pub fn forget(&self, key: &RunnerKey, socket_id: u64) {
        let mut open = lock(&self.open);
        if let Some(sockets) = open.get_mut(key) {
            sockets.retain(|(id, _)| *id != socket_id);
            if sockets.is_empty() {
                open.remove(key);
            }
        }
    }

    pub fn register(&self, key: RunnerKey, close: mpsc::Sender<Close>) -> u64 {
        let generation = self.generations.fetch_add(1, Ordering::Relaxed) + 1;
        let handle = RunnerHandle {
            generation,
            close,
            wakers: Wakers::default(),
            state: AgentState::Idle,
            options: None,
            session_options: BTreeMap::new(),
        };
        if let Some(replaced) = lock(&self.active).insert(key, handle) {
            let _ = replaced
                .close
                .try_send(Close::new(CLOSE_REPLACED, "replaced by a new connection"));
        }

        generation
    }

    pub fn wakers(&self, key: &RunnerKey, generation: u64) -> Option<Wakers> {
        lock(&self.active)
            .get(key)
            .filter(|handle| handle.generation == generation)
            .map(|handle| handle.wakers.clone())
    }

    pub fn wake_mcp(&self, workspace_id: Option<Uuid>) {
        for (key, handle) in lock(&self.active).iter() {
            if workspace_id.is_none_or(|workspace_id| key.workspace_id == workspace_id) {
                handle.wakers.mcp.notify_one();
            }
        }
    }

    pub fn wake(&self, key: &RunnerKey) {
        if let Some(handle) = lock(&self.active).get(key) {
            handle.wakers.prompts.notify_one();
        }
    }

    pub fn wake_all(&self) {
        for handle in lock(&self.active).values() {
            handle.wakers.prompts.notify_one();
        }
    }

    pub fn close(&self, key: &RunnerKey, close: Close) {
        if let Some(sockets) = lock(&self.open).get(key) {
            for (_, sender) in sockets {
                let _ = sender.try_send(Close::new(close.code, close.reason.clone()));
            }
        }
        if let Some(handle) = lock(&self.active).get(key) {
            let _ = handle.close.try_send(close);
        }
    }

    pub fn unregister(&self, key: &RunnerKey, generation: u64) -> bool {
        let mut active = lock(&self.active);
        if active.get(key).is_none_or(|handle| handle.generation != generation) {
            return false;
        }
        active.remove(key);

        true
    }

    pub fn state(&self, key: &RunnerKey) -> AgentState {
        if let Some(handle) = lock(&self.active).get(key) {
            return handle.state;
        }

        if lock(&self.open).contains_key(key) {
            return AgentState::Starting;
        }

        AgentState::Disconnected
    }

    pub fn accepts_work(&self, key: &RunnerKey) -> bool {
        !matches!(self.state(key), AgentState::Starting | AgentState::Disconnected)
    }

    pub fn set_state(&self, key: &RunnerKey, generation: u64, state: AgentState) -> bool {
        match lock(&self.active).get_mut(key) {
            Some(handle) if handle.generation == generation => {
                handle.state = state;
                true
            }
            _ => false,
        }
    }

    pub fn options_for_session(&self, key: &RunnerKey, session_id: Option<Uuid>) -> Option<AgentOptions> {
        let active = lock(&self.active);
        let handle = active.get(key)?;

        session_id
            .and_then(|session_id| handle.session_options.get(&session_id))
            .or(handle.options.as_ref())
            .cloned()
    }

    pub fn set_options(
        &self,
        key: &RunnerKey,
        generation: u64,
        session_id: Option<Uuid>,
        options: AgentOptions,
    ) -> bool {
        let mut active = lock(&self.active);
        let Some(handle) = active.get_mut(key).filter(|handle| handle.generation == generation) else {
            return false;
        };
        let Some(session_id) = session_id else {
            return handle.options.replace(options.clone()) != Some(options);
        };

        let is_changed = handle.session_options.get(&session_id) != Some(&options);
        handle.session_options.insert(session_id, options);
        if handle.session_options.len() > MAX_LIVE_SESSIONS {
            handle.session_options.pop_first();
        }

        is_changed
    }
}

/// Postgres sends the notification when the transaction commits, so the wake never beats the row it announces.
pub async fn notify_runner(tx: &mut Transaction<'_>, key: &RunnerKey) -> laravel::Result<()> {
    let payload = format!("{}:{}", key.workspace_id, key.user_id);
    db::query!(tx, "SELECT pg_notify('runner_wake', {payload})")
        .statement()
        .await?;

    Ok(())
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
