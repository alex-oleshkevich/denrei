use std::collections::{BTreeMap, HashSet};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const HELLO: &str = "runner/hello";
pub const SESSION_PROMPT: &str = "session/prompt";
pub const SESSION_STEER: &str = "session/steer";
pub const SESSION_STOP: &str = "session/stop";
pub const SESSION_STATE: &str = "session/state";
pub const SESSION_ENTRIES: &str = "session/entries";
pub const MCP_CONFIG: &str = "mcp/config";
pub const MCP_STATUS: &str = "mcp/status";
pub const INVALID_PARAMS: i64 = -32602;
pub const METHOD_NOT_FOUND: i64 = -32601;
pub const MAX_MESSAGE_BYTES: usize = 5 * 1024 * 1024;
pub const MAX_RUNNING: u8 = 16;
pub const MAX_LIVE_SESSIONS: usize = 500;
pub const MAX_ENTRIES: usize = 100;
pub const MAX_ENTRY_ID_CHARS: usize = 200;
pub const MAX_BODY_BYTES: usize = 1_100_000;
pub const MAX_TITLE_CHARS: usize = 1_000;
pub const MAX_LOCATIONS: usize = 100;
pub const MAX_TIME_CHARS: usize = 64;
const MAX_NAME_CHARS: usize = 64;
const MAX_LABELS: usize = 16;
const MAX_LABEL_KEY_CHARS: usize = 32;
const MAX_ID_BYTES: usize = 128;

#[derive(Serialize, Deserialize)]
pub struct Hello {
    pub name: String,
    pub labels: Vec<String>,
    pub runner_version: String,
    pub max_running: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub running: Option<Vec<String>>,
}

impl Hello {
    pub fn validate(&self) -> Result<(), &'static str> {
        if !is_runner_name(&self.name) {
            return Err("bad runner name");
        }
        if self.labels.len() > MAX_LABELS {
            return Err("too many labels");
        }

        let mut keys = HashSet::new();
        for label in &self.labels {
            let (key, value) = label.split_once('=').ok_or("bad label")?;
            if !keys.insert(key) {
                return Err("repeated label key");
            }
            if !is_label_key(key) || !is_label_value(value) {
                return Err("bad label");
            }
        }

        if parse_version(&self.runner_version).is_none() {
            return Err("bad runner_version");
        }
        if !(1..=MAX_RUNNING).contains(&self.max_running) {
            return Err("max_running must be 1 to 16");
        }
        if self
            .running
            .as_ref()
            .is_some_and(|running| running.len() > MAX_LIVE_SESSIONS)
        {
            return Err("too many running sessions");
        }

        Ok(())
    }

    pub fn label_map(&self) -> BTreeMap<String, String> {
        self.labels
            .iter()
            .filter_map(|label| label.split_once('='))
            .map(|(key, value)| (key.to_owned(), value.to_owned()))
            .collect()
    }
}

#[derive(Serialize, Deserialize)]
pub struct Prompt {
    pub session_id: String,
    pub prompt_id: String,
    pub text: String,
    pub files: Vec<PromptFile>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    #[serde(default)]
    pub project_id: Option<String>,
}

#[derive(Serialize, Deserialize)]
pub struct McpConfig {
    pub revision: i64,
    pub allow_private_urls: bool,
    pub servers: Vec<McpServerConfig>,
}

#[derive(Serialize, Deserialize)]
pub struct McpServerConfig {
    pub handle: String,
    pub url: String,
    pub headers: BTreeMap<String, String>,
    pub project_ids: Option<Vec<String>>,
    pub tools: Option<Vec<String>>,
}

impl McpConfig {
    /// The servers a session in `project_id` gets. A session with no project gets only the servers for all projects.
    pub fn servers_for_project<'a>(
        &'a self,
        project_id: Option<&'a str>,
    ) -> impl Iterator<Item = &'a McpServerConfig> + 'a {
        self.servers
            .iter()
            .filter(move |server| match (&server.project_ids, project_id) {
                (None, _) => true,
                (Some(project_ids), Some(project_id)) => project_ids.iter().any(|id| id == project_id),
                (Some(_), None) => false,
            })
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum McpStatusKind {
    AuthFailed,
    Unreachable,
}

#[derive(Serialize, Deserialize)]
pub struct McpStatus {
    pub handle: String,
    pub kind: McpStatusKind,
    pub revision: i64,
    pub error: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum SteerOutcome {
    Injected,
    Refused,
}

#[derive(Serialize, Deserialize)]
pub struct SteerReply {
    pub session_id: String,
    pub prompt_id: String,
    pub outcome: SteerOutcome,
}

#[derive(Serialize, Deserialize)]
pub struct Stop {
    pub session_id: String,
}

#[derive(Serialize, Deserialize)]
pub struct PromptFile {
    pub file_id: String,
    pub name: String,
    pub mime: String,
    pub size_bytes: i64,
}

#[derive(Serialize, Deserialize)]
pub struct SessionState {
    pub session_id: String,
    pub state: State,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_reason: Option<ErrorReason>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stop_reason: Option<StopReason>,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum State {
    Idle,
    Running,
    Error,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum ErrorReason {
    TurnFailed,
    AgentCrashed,
    UsageLimit,
    ContextFull,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum StopReason {
    EndTurn,
    Cancelled,
    MaxTokens,
    MaxTurnRequests,
    Refusal,
    Interrupted,
}

#[derive(Serialize, Deserialize)]
pub struct Entries {
    pub session_id: String,
    pub entries: Vec<Entry>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Entry {
    pub entry_id: String,
    pub kind: EntryKind,
    pub body: Value,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum EntryKind {
    Reply,
    Thought,
    Tool,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReplyBody {
    pub text: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ThoughtBody {
    pub text: String,
    pub started_at: String,
    pub ended_at: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ToolBody {
    pub tool: ToolCall,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct ToolCall {
    pub title: String,
    pub kind: ToolKind,
    pub status: ToolStatus,
    pub content: Vec<ToolContent>,
    pub locations: Vec<ToolLocation>,
    pub is_truncated: bool,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum ToolKind {
    Read,
    Edit,
    Delete,
    Move,
    Search,
    Execute,
    Think,
    Fetch,
    SwitchMode,
    Other,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum ToolStatus {
    Pending,
    InProgress,
    Completed,
    Failed,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ToolContent {
    Text {
        text: String,
    },
    Diff {
        path: String,
        old_text: Option<String>,
        new_text: String,
    },
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct ToolLocation {
    pub path: String,
    pub line: Option<u32>,
}

impl Entries {
    pub fn validate(&self) -> Result<Vec<Entry>, &'static str> {
        if self.entries.len() > MAX_ENTRIES {
            return Err("too many entries");
        }

        let mut seen = HashSet::new();

        self.entries
            .iter()
            .map(|entry| {
                if seen.insert(entry.entry_id.as_str()) {
                    entry.validate()
                } else {
                    Err("invalid entry_id")
                }
            })
            .collect()
    }
}

impl Entry {
    fn validate(&self) -> Result<Self, &'static str> {
        if !(1..=MAX_ENTRY_ID_CHARS).contains(&self.entry_id.chars().count()) || self.entry_id.contains('\0') {
            return Err("invalid entry_id");
        }

        let body = match self.kind {
            EntryKind::Reply => clean(&self.body, |_: &ReplyBody| true)?,
            EntryKind::Thought => clean(&self.body, |thought: &ThoughtBody| {
                is_time(&thought.started_at) && thought.ended_at.as_deref().is_none_or(is_time)
            })?,
            EntryKind::Tool => clean(&self.body, |body: &ToolBody| {
                body.tool.title.chars().count() <= MAX_TITLE_CHARS && body.tool.locations.len() <= MAX_LOCATIONS
            })?,
        };

        Ok(Self {
            entry_id: self.entry_id.clone(),
            kind: self.kind,
            body,
        })
    }
}

fn clean<T: Serialize + DeserializeOwned>(body: &Value, is_valid: impl Fn(&T) -> bool) -> Result<Value, &'static str> {
    let typed = T::deserialize(body).map_err(|_| "invalid entry")?;
    if !is_valid(&typed) {
        return Err("invalid entry");
    }

    let clean = serde_json::to_value(&typed).map_err(|_| "invalid entry")?;
    if contains_nul(&clean) {
        return Err("invalid entry");
    }
    if clean.to_string().len() > MAX_BODY_BYTES {
        return Err("entry too large");
    }

    Ok(clean)
}

fn contains_nul(value: &Value) -> bool {
    match value {
        Value::String(text) => text.contains('\0'),
        Value::Array(items) => items.iter().any(contains_nul),
        Value::Object(fields) => fields.values().any(contains_nul),
        _ => false,
    }
}

fn is_time(text: &str) -> bool {
    text.chars().count() <= MAX_TIME_CHARS
}

#[derive(Deserialize)]
pub struct Incoming {
    pub jsonrpc: String,
    pub id: Option<Value>,
    pub method: Option<String>,
    pub params: Option<Value>,
    pub result: Option<Value>,
    pub error: Option<RpcError>,
}

#[derive(Serialize, Deserialize)]
pub struct RpcError {
    pub code: i64,
    pub message: String,
}

pub fn request(id: u64, method: &str, params: &impl Serialize) -> String {
    json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }).to_string()
}

pub fn notification(method: &str, params: &impl Serialize) -> String {
    json!({ "jsonrpc": "2.0", "method": method, "params": params }).to_string()
}

pub fn reply(id: &Value, result: &impl Serialize) -> String {
    json!({ "jsonrpc": "2.0", "id": id, "result": result }).to_string()
}

pub fn error(id: &Value, code: i64, message: &str) -> String {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } }).to_string()
}

pub fn is_valid_id(id: &Value) -> bool {
    match id {
        Value::Number(_) => true,
        Value::String(text) => text.len() <= MAX_ID_BYTES,
        _ => false,
    }
}

pub fn is_runner_name(name: &str) -> bool {
    let mut chars = name.chars();

    (1..=MAX_NAME_CHARS).contains(&name.chars().count())
        && chars.next().is_some_and(|first| first.is_ascii_alphanumeric())
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
}

pub fn parse_version(text: &str) -> Option<[u64; 3]> {
    let parts: Vec<u64> = text
        .split('.')
        .map(|part| {
            if part.bytes().all(|byte| byte.is_ascii_digit()) {
                part.parse().ok()
            } else {
                None
            }
        })
        .collect::<Option<_>>()?;

    parts.try_into().ok()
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
