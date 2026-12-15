use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use laravel::container::singleton;
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::mpsc;

const PING_EVERY: Duration = Duration::from_secs(15);
const HEARTBEAT_TIMEOUT: Duration = Duration::from_secs(30);
const INITIALIZE_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_SOCKETS_PER_CONNECTION: usize = 20;
const MAX_LABELS: usize = 16;
const MAX_HELLO_BYTES: usize = 2048;
const MAX_RESPONSE_ID_BYTES: usize = 128;
pub const CLOSE_UNAUTHENTICATED: u16 = 4401;
pub const CLOSE_AGENT_REMOVED: u16 = 4403;
pub const CLOSE_REPLACED: u16 = 4409;
pub const CLOSE_TOO_MANY: u16 = 4429;
const MAX_NAME_CHARS: usize = 64;
const MAX_LABEL_KEY_CHARS: usize = 32;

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
    pub initialize_timeout: Duration,
}

impl Default for RunnerConfig {
    fn default() -> Self {
        Self {
            ping_every: PING_EVERY,
            heartbeat_timeout: HEARTBEAT_TIMEOUT,
            initialize_timeout: INITIALIZE_TIMEOUT,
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

#[derive(Clone, Serialize)]
pub struct AgentChoice {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Default, Serialize)]
pub struct AgentOptions {
    pub models: Vec<AgentChoice>,
    pub efforts: Vec<AgentChoice>,
    pub modes: Vec<AgentChoice>,
}

struct RunnerHandle {
    generation: u64,
    close: mpsc::Sender<Close>,
    state: AgentState,
    options: Option<AgentOptions>,
}

#[derive(Default)]
pub struct RunnerRegistry {
    active: Mutex<HashMap<RunnerKey, RunnerHandle>>,
    starting: Mutex<HashSet<RunnerKey>>,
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

    pub fn start(&self, key: RunnerKey) {
        lock(&self.starting).insert(key);
    }

    pub fn register(&self, key: RunnerKey, close: mpsc::Sender<Close>) -> u64 {
        let generation = self.generations.fetch_add(1, Ordering::Relaxed) + 1;
        lock(&self.starting).remove(&key);
        let handle = RunnerHandle {
            generation,
            close,
            state: AgentState::Idle,
            options: None,
        };
        if let Some(replaced) = lock(&self.active).insert(key, handle) {
            let _ = replaced
                .close
                .try_send(Close::new(CLOSE_REPLACED, "replaced by a new connection"));
        }

        generation
    }

    pub fn close(&self, key: &RunnerKey, close: Close) {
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

    pub fn fail_start(&self, key: &RunnerKey) -> bool {
        lock(&self.starting).remove(key);

        !lock(&self.active).contains_key(key)
    }

    pub fn state(&self, key: &RunnerKey) -> AgentState {
        if let Some(handle) = lock(&self.active).get(key) {
            return handle.state;
        }

        if lock(&self.starting).contains(key) {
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

    pub fn options(&self, key: &RunnerKey) -> Option<AgentOptions> {
        lock(&self.active).get(key)?.options.clone()
    }

    pub fn set_options(&self, key: &RunnerKey, generation: u64, options: AgentOptions) -> bool {
        match lock(&self.active).get_mut(key) {
            Some(handle) if handle.generation == generation => {
                handle.options = Some(options);
                true
            }
            _ => false,
        }
    }
}

#[derive(Default)]
pub struct AcpTraffic {
    prompts: HashSet<String>,
    permissions: HashSet<String>,
}

impl AcpTraffic {
    pub fn host_sent(&mut self, message: &Value) {
        match (request_id(message), method(message)) {
            (Some(id), Some("session/prompt")) => {
                self.prompts.insert(id);
            }
            (Some(id), None) => {
                self.permissions.remove(&id);
            }
            _ => {}
        }
    }

    pub fn agent_sent(&mut self, message: &Value) {
        match (request_id(message), method(message)) {
            (Some(id), Some("session/request_permission")) => {
                self.permissions.insert(id);
            }
            (Some(id), None) => {
                self.prompts.remove(&id);
            }
            _ => {}
        }
    }

    pub fn state(&self) -> AgentState {
        if !self.permissions.is_empty() {
            AgentState::Asking
        } else if !self.prompts.is_empty() {
            AgentState::Working
        } else {
            AgentState::Idle
        }
    }
}

fn method(message: &Value) -> Option<&str> {
    message.get("method")?.as_str()
}

pub fn request_id(message: &Value) -> Option<String> {
    match message.get("id")? {
        id @ Value::Number(_) => Some(id.to_string()),
        id @ Value::String(text) if text.len() <= MAX_RESPONSE_ID_BYTES => Some(id.to_string()),
        _ => None,
    }
}

#[derive(Deserialize)]
pub struct RunnerHello {
    pub name: String,
    pub labels: Vec<String>,
}

impl RunnerHello {
    pub fn parse(header: &str) -> Result<Self, &'static str> {
        if header.len() > MAX_HELLO_BYTES {
            return Err("hello is too large");
        }

        let json = URL_SAFE_NO_PAD.decode(header).map_err(|_| "hello is not base64url")?;
        let hello: Self = serde_json::from_slice(&json).map_err(|_| "hello is not the expected JSON")?;

        if !is_name(&hello.name) {
            return Err("bad runner name");
        }
        if hello.labels.len() > MAX_LABELS {
            return Err("too many labels");
        }

        let mut keys = HashSet::new();
        for label in &hello.labels {
            let (key, value) = split_label(label).ok_or("bad label")?;
            if !keys.insert(key) {
                return Err("repeated label key");
            }
            if !is_label_key(key) || !is_label_value(value) {
                return Err("bad label");
            }
        }

        Ok(hello)
    }

    pub fn label_map(&self) -> BTreeMap<String, String> {
        self.labels
            .iter()
            .filter_map(|label| split_label(label))
            .map(|(key, value)| (key.to_owned(), value.to_owned()))
            .collect()
    }
}

fn split_label(label: &str) -> Option<(&str, &str)> {
    label.split_once('=')
}

fn is_name(name: &str) -> bool {
    let mut chars = name.chars();

    (1..=MAX_NAME_CHARS).contains(&name.chars().count())
        && chars.next().is_some_and(|first| first.is_ascii_alphanumeric())
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
}

fn is_label_key(key: &str) -> bool {
    let mut chars = key.chars();

    key.len() <= MAX_LABEL_KEY_CHARS
        && chars.next().is_some_and(|first| first.is_ascii_lowercase())
        && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '_' | '.' | '-'))
}

fn is_label_value(value: &str) -> bool {
    (1..=MAX_NAME_CHARS).contains(&value.len())
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '@' | '/' | ':' | '+' | '-'))
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
