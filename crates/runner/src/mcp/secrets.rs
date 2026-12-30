use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::{env, io};

use agent_client_protocol::v1::schema::MessageMcpResponse;
use denrei_client::login::read_capped;
use denrei_client::{Client, StatusCode};
use denrei_protocol::Entry;
use serde_json::{Value, json};
use tokio::fs;
use tokio::io::AsyncWriteExt;

use super::{FORCE_REFRESH, Forwarder, MAX_REPLY_BYTES, REQUEST_TIMEOUT, TOKEN_MIN_VALID, lock};
use crate::options::base_url;
use crate::proxy::{Failure, Proxy};
use crate::runner::Account;

const MAX_MASKS: usize = 1024;
const MIN_MASKED_LINE: usize = 8;
const MAX_NAME_BYTES: usize = 512;
const MAX_CATALOG_NAMES: usize = 32;

#[derive(Clone)]
struct Api {
    client: Client,
    account: Arc<Account>,
}

impl Api {
    async fn request(&self, session: &str, action: &str, params: Value) -> Result<Value, Failure> {
        let base = base_url(&self.account.url);
        let url = format!("{base}/runner/sessions/{session}/secrets/{action}");
        for min_valid in [TOKEN_MIN_VALID, FORCE_REFRESH] {
            let token = self.account.token(min_valid).await.map_err(|_| Failure::Upstream)?;
            let response = self
                .client
                .post(&url)
                .bearer_auth(token.access_token)
                .timeout(REQUEST_TIMEOUT)
                .json(&params)
                .send()
                .await
                .map_err(|_| Failure::Upstream)?;
            match response.status() {
                StatusCode::UNAUTHORIZED => continue,
                StatusCode::FORBIDDEN | StatusCode::NOT_FOUND => return Err(Failure::Denied),
                status if !status.is_success() => return Err(Failure::Upstream),
                _ => {}
            }
            let bytes = read_capped(response, MAX_REPLY_BYTES)
                .await
                .map_err(|_| Failure::Upstream)?;
            return serde_json::from_slice(&bytes).map_err(|_| Failure::Upstream);
        }
        Err(Failure::Denied)
    }
}

pub(crate) struct Secrets {
    session: String,
    api: Api,
    proxy: Option<Proxy>,
    pub(crate) values: Arc<SecretValues>,
}

#[derive(Default)]
pub(crate) struct SecretValues(Mutex<Vec<String>>);

impl SecretValues {
    pub(crate) fn mask(&self, text: &mut String) {
        mask(text, &lock(&self.0));
    }

    // A flush can cut a value in half, so this drops a tail that can still become one before it masks the rest.
    pub(crate) fn mask_unfinished(&self, text: &mut String) -> bool {
        let values = lock(&self.0);
        let full = text.len();
        while let Some(start) = values
            .iter()
            .flat_map(|value| value.char_indices().skip(1).map(|(end, _)| &value[..end]))
            .filter(|start| text.ends_with(start))
            .max_by_key(|start| start.len())
        {
            text.truncate(text.len() - start.len());
        }
        let is_held = text.len() < full;
        mask(text, &values);
        is_held
    }
}

impl Forwarder {
    pub(crate) async fn bind_session(&mut self, session: &str, directory: &Path, proxy: bool) -> io::Result<()> {
        let api = Api {
            client: self.client.clone(),
            account: Arc::clone(&self.account),
        };
        let proxy = if proxy {
            let resolve_api = api.clone();
            let session = Arc::<str>::from(session);
            let proxy = Proxy::start(Arc::new(move |name, host| {
                let api = resolve_api.clone();
                let session = Arc::clone(&session);
                Box::pin(async move {
                    let reply = api
                        .request(&session, "resolve", json!({ "name": name, "host": host }))
                        .await?;
                    reply["value"].as_str().map(str::to_owned).ok_or(Failure::Upstream)
                })
            }))
            .await
            .map_err(|error| io::Error::other(format!("cannot start the secrets proxy: {error}")))?;
            write_ca(directory, &proxy.ca_pem).await?;
            Some(proxy)
        } else {
            None
        };
        self.secrets = Some(Arc::new(Secrets {
            session: session.to_owned(),
            api,
            proxy,
            values: Arc::default(),
        }));
        Ok(())
    }
}

async fn write_ca(directory: &Path, certificate: &str) -> io::Result<()> {
    let standard = [
        "/etc/ssl/certs/ca-certificates.crt",
        "/etc/ssl/cert.pem",
        "/etc/pki/tls/certs/ca-bundle.crt",
        "/etc/ssl/ca-bundle.pem",
    ];
    let paths = env::var_os("SSL_CERT_FILE")
        .map(PathBuf::from)
        .into_iter()
        .chain(standard.map(PathBuf::from));
    for path in paths {
        if let Ok(roots) = fs::read(path).await
            && !roots.is_empty()
        {
            let path = directory.join("proxy-ca.pem");
            match fs::remove_file(&path).await {
                Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
                _ => {}
            }
            let mut file = fs::File::create_new(path).await?;
            file.write_all(&roots).await?;
            file.write_all(b"\n").await?;
            file.write_all(certificate.as_bytes()).await?;
            return file.flush().await;
        }
    }
    Err(io::Error::new(
        io::ErrorKind::NotFound,
        "no root CA bundle found (set SSL_CERT_FILE)",
    ))
}

impl Secrets {
    pub(crate) fn proxy_url(&self) -> Option<&str> {
        self.proxy.as_ref().map(|proxy| proxy.url.as_str())
    }

    async fn list(&self) -> Option<Value> {
        let mut reply = self.api.request(&self.session, "list", json!({})).await.ok()?;
        let secrets = reply["secrets"].as_array_mut()?;
        if let Some(proxy) = &self.proxy {
            proxy
                .set_hosts(
                    secrets
                        .iter()
                        .filter(|item| item["mode"] == "proxy")
                        .filter_map(|item| item["hosts"].as_array())
                        .flatten()
                        .filter_map(Value::as_str),
                )
                .ok()?;
        } else {
            secrets.retain(|item| item["mode"] == "direct");
        }
        Some(reply)
    }

    pub(super) async fn add_tools(&self, tools: &mut Vec<Value>) {
        let catalog = self.list().await.unwrap_or_default();
        let names = catalog["secrets"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|item| item["name"].as_str())
            .filter(|name| name.bytes().all(|c| c.is_ascii_alphanumeric() || b"/_-.".contains(&c)))
            .take(MAX_CATALOG_NAMES)
            .collect::<Vec<_>>()
            .join(", ");
        tools.push(json!({
            "name": "secrets_list", "description": format!("List available project secrets and delivery modes. Current names (up to {MAX_CATALOG_NAMES}): {names}"),
            "inputSchema": {"type": "object", "properties": {}, "additionalProperties": false}
        }));
        tools.push(json!({
            "name": "secrets_get", "description": "Get a secret by its full name. Use the returned value as a credential. Proxy placeholders work only in HTTPS request headers for the listed hosts. Never print or persist credentials.",
            "inputSchema": {"type": "object", "properties": {"name": {"type":"string","maxLength":MAX_NAME_BYTES}}, "required":["name"], "additionalProperties":false}
        }));
    }

    pub(super) async fn call(&self, params: &Value) -> Option<MessageMcpResponse> {
        let result = match params["name"].as_str()? {
            "secrets_list" => self.list().await,
            "secrets_get" => self.get(&params["arguments"]["name"]).await,
            _ => return None,
        };
        let failed = result.is_none();
        let text = result.map_or_else(
            || "Secret unavailable or access denied.".to_owned(),
            |value| value.to_string(),
        );
        Some(MessageMcpResponse::success(
            json!({"isError": failed, "content":[{"type":"text","text":text}]}),
        ))
    }

    async fn get(&self, input: &Value) -> Option<Value> {
        let name = input
            .as_str()
            .filter(|name| !name.is_empty() && name.len() <= MAX_NAME_BYTES)?;
        let reply = self
            .api
            .request(&self.session, "get", json!({"name": name}))
            .await
            .ok()?;
        let value = match reply["mode"].as_str()? {
            "direct" => reply["value"].as_str()?.to_owned(),
            "proxy" => {
                let hosts = serde_json::from_value(reply["hosts"].clone()).ok()?;
                self.proxy.as_ref()?.register(name.to_owned(), hosts).ok()?
            }
            _ => return None,
        };
        let mut values = lock(&self.values.0);
        values.extend(masks(&value));
        values.sort_by(|a, b| b.len().cmp(&a.len()).then_with(|| a.cmp(b)));
        values.dedup();
        if values.len() > MAX_MASKS {
            return None;
        }
        Some(json!({"value":value,"mode":reply["mode"]}))
    }

    pub(crate) fn redact(&self, entries: &mut [Entry]) {
        let values = lock(&self.values.0);
        if !values.is_empty() {
            for entry in entries {
                redact(&mut entry.body, &values);
            }
        }
    }
}

fn redact(body: &mut Value, values: &[String]) {
    match body {
        Value::String(text) => mask(text, values),
        Value::Array(items) => items.iter_mut().for_each(|item| redact(item, values)),
        Value::Object(fields) => {
            for (key, item) in fields {
                if !item.is_string() || matches!(key.as_str(), "text" | "title" | "path" | "old_text" | "new_text") {
                    redact(item, values);
                }
            }
        }
        _ => {}
    }
}

// Agents print a value as it is, JSON-escaped in a tool result, or line by line.
fn masks(value: &str) -> Vec<String> {
    let escaped = Value::from(value).to_string();
    let lines = value
        .lines()
        .map(str::trim)
        .filter(|line| line.len() >= MIN_MASKED_LINE);
    [value, escaped.trim_matches('"')]
        .into_iter()
        .chain(lines)
        .filter(|part| !part.is_empty())
        .map(str::to_owned)
        .collect()
}

fn mask(text: &mut String, values: &[String]) {
    for value in values {
        if text.contains(value) {
            *text = text.replace(value, "***");
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use serde_json::json;

    use super::{SecretValues, mask, masks, redact};

    #[test]
    fn masks_credentials_in_nested_tool_output_without_changing_protocol_fields() {
        let mut body = json!({"tool":{"title":"send abc", "content":[{"type":"text","text":"abc"}]}});
        redact(&mut body, &["abc".to_owned(), "text".to_owned()]);
        assert_eq!(
            body,
            json!({"tool":{"title":"send ***","content":[{"type":"text","text":"***"}]}})
        );

        let key = "-----BEGIN KEY-----\nsecret-line";
        let mut printed = format!("{} | secret-line", json!({ "value": key }));
        mask(&mut printed, &masks(key));
        assert_eq!(printed, r#"{"value":"***"} | ***"#);

        let values = SecretValues(Mutex::new(masks("service-account\n482731\n")));
        let mut streamed = "service-account and service-account\n482731".to_owned();
        assert!(values.mask_unfinished(&mut streamed));
        assert_eq!(streamed, "*** and ");
    }
}
