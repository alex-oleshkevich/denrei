use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const HELLO: &str = "runner/hello";
pub const INVALID_PARAMS: i64 = -32602;
pub const METHOD_NOT_FOUND: i64 = -32601;
pub const MAX_MESSAGE_BYTES: usize = 5 * 1024 * 1024;
pub const MAX_RUNNING: u8 = 16;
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
