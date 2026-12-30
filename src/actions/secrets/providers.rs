use std::collections::VecDeque;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use denrei_client::Url;
use denrei_client::guarded::guarded_client;
use denrei_client::login::read_capped;
use laravel::http::header::HeaderValue;
use laravel::str::{self, Uuid};
use laravel::{crypt, db};
use serde::Serialize;
use serde_json::Value;
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::{Mutex, OnceCell};
use tokio::time::{Instant, timeout};

use super::{MAX_VALUE, Match, check_placeholder, invalid, saved_action};
use crate::actions::mcp_servers::check_url;
use crate::actions::members::lock_workspace;
use crate::config::secrets::Secrets;
use crate::sync::{Action, Change, record_change};

const MAX_URL: usize = 2048;
const MAX_RESPONSE: usize = 256 * 1024;
const MAX_PROVIDERS: i64 = 100;
const TIMEOUT: Duration = Duration::from_secs(10);
const CACHE_TTL: Duration = Duration::from_secs(60);
const MAX_CACHE_ENTRIES: usize = 256;

struct CachedValue {
    provider: Provider,
    reference: String,
    expires: Instant,
    value: Arc<OnceCell<String>>,
}

static VALUES: Mutex<VecDeque<CachedValue>> = Mutex::const_new(VecDeque::new());

#[laravel::input]
#[validate(authenticated)]
pub struct ProviderInput {
    #[validate(required, max_length(100), not_regex(r"\p{Cc}"))]
    name: String,
    #[validate(required, one_of("vault", "1password"))]
    kind: String,
    url: Option<String>,
    #[validate(max_length(16384), not_regex(r"\p{Cc}"))]
    credentials: Option<String>,
}

#[derive(db::FromRow, Serialize)]
pub struct ProviderView {
    #[serde(rename = "id")]
    provider_id: Uuid,
    name: String,
    kind: String,
    url: Option<String>,
}

pub async fn providers(workspace_id: Uuid) -> laravel::Result<Vec<ProviderView>> {
    db::query!(
        "SELECT id AS provider_id,name,kind,url FROM secret_providers
        WHERE workspace_id={workspace_id} ORDER BY name LIMIT {MAX_PROVIDERS}"
    )
    .select_as::<ProviderView>()
    .await
}

#[derive(Clone, db::FromRow, Eq, PartialEq)]
struct Provider {
    provider_id: Uuid,
    kind: String,
    url: Option<String>,
    credentials: String,
}

async fn provider(workspace_id: Uuid, id: Uuid) -> laravel::Result<Provider> {
    db::query!("SELECT id AS provider_id,kind,url,credentials FROM secret_providers WHERE workspace_id={workspace_id} AND id={id}")
        .select_one_as::<Provider>()
        .await?
        .ok_or_else(|| laravel::abort(404))
}

pub async fn save_provider(
    workspace_id: Uuid,
    provider_id: Option<Uuid>,
    input: ProviderInput,
) -> laravel::Result<Uuid> {
    let ProviderInput {
        name,
        kind,
        url,
        credentials,
    } = input;
    match (kind.as_str(), url.as_deref()) {
        ("vault", Some(address)) if address.len() <= MAX_URL => {
            check_url(address, laravel::config().section::<Secrets>().allow_private_urls)?;
            let url = Url::parse(address).map_err(|_| laravel::abort(422))?;
            if !url.username().is_empty()
                || url.password().is_some()
                || url.query().is_some()
                || url.fragment().is_some()
            {
                return Err(invalid(
                    "url",
                    "Use a Vault base URL without credentials, query or fragment.",
                ));
            }
        }
        ("1password", None) => {}
        _ => return Err(invalid("kind", "Choose Vault with an HTTPS address or 1Password.")),
    }
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let old = match provider_id {
            Some(id) => Some(provider(workspace_id, id).await?),
            None => None,
        };
        if old.as_ref().is_some_and(|p| p.kind != kind) {
            return Err(invalid("kind", "A provider cannot change kind."));
        }
        let credentials = match credentials {
            Some(token) => crypt::encrypt(token)?,
            None => {
                old.filter(|p| p.url == url)
                    .ok_or_else(|| invalid("credentials", "Supply a token for this address."))?
                    .credentials
            }
        };

        let id = provider_id.unwrap_or_else(str::uuid);
        let valid = db::query!(
            "SELECT count(*) < {MAX_PROVIDERS} AND count(*) FILTER (WHERE name={name})=0
             FROM secret_providers WHERE workspace_id={workspace_id} AND id <> {id}"
        )
        .scalar::<bool>()
        .await?;
        if valid != Some(true) {
            return Err(invalid("name", "Check the provider limit and duplicate names."));
        }

        db::query!(
            tx,
            "INSERT INTO secret_providers (id,workspace_id,name,kind,url,credentials)
            VALUES ({id},{workspace_id},{name},{kind},{url},{credentials})
            ON CONFLICT (id) DO UPDATE SET name=excluded.name,url=excluded.url,credentials=excluded.credentials,updated_at=now()
            WHERE secret_providers.workspace_id={workspace_id}"
        )
        .statement()
        .await?;
        record_change(tx, workspace_id, &[provider_change(id, saved_action(provider_id))]).await?;

        Ok(id)
    })
    .await
}

pub async fn delete_provider(workspace_id: Uuid, provider_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let deleted = db::query!(
            tx,
            "DELETE FROM secret_providers WHERE id={provider_id} AND workspace_id={workspace_id}
             AND NOT EXISTS(SELECT 1 FROM project_secrets WHERE provider_id={provider_id})"
        )
        .delete()
        .await?;
        if deleted == 0 {
            provider(workspace_id, provider_id).await?;
            return Err(laravel::abort_with(
                409,
                "Secrets still use this provider. Move or delete those secrets first.",
            ));
        }
        record_change(tx, workspace_id, &[provider_change(provider_id, Action::Delete)]).await?;

        Ok(())
    })
    .await
}

fn provider_change(provider_id: Uuid, action: Action) -> Change {
    Change {
        model: "secret_providers",
        id: provider_id,
        action,
    }
}

pub(super) fn validate_reference(kind: &str, reference: &str) -> laravel::Result<()> {
    let path = match kind {
        "vault" => reference
            .split_once('#')
            .filter(|(path, key)| path.contains('/') && !key.is_empty() && !key.contains('#'))
            .map(|(path, _)| path),
        "1password" => reference.strip_prefix("op://").filter(|s| s.split('/').count() >= 3),
        _ => None,
    };
    if reference.len() > MAX_URL
        || reference.chars().any(char::is_control)
        || path.is_none_or(|path| {
            path.contains(['?', '#', '%', '\\']) || path.split('/').any(|s| matches!(s, "" | "." | ".."))
        })
    {
        return Err(invalid(
            "source",
            "Use mount/path#field for Vault KV v2 or op://vault/item/field for 1Password.",
        ));
    }
    Ok(())
}

pub async fn check_provider(workspace_id: Uuid, id: Uuid) -> laravel::Result<()> {
    provider(workspace_id, id).await?.fetch(None).await?;
    Ok(())
}

impl Match {
    pub(super) async fn value(&self, workspace_id: Uuid, use_cache: bool) -> laravel::Result<String> {
        let source: String = crypt::decrypt(self.source.as_deref().ok_or_else(|| laravel::abort(404))?)?;
        let Some(id) = self.provider_id else { return Ok(source) };
        check_placeholder(&source, &self.scope, self.pattern.as_deref())?;
        let provider = provider(workspace_id, id).await?;
        let reference = if source.contains("{environment}") {
            let name = self
                .environment
                .as_deref()
                .filter(|s| !s.contains(['/', '#', '?', '%', '\\']))
                .ok_or_else(|| invalid("scope", "Select a matching environment with a safe path segment."))?;
            source.replace("{environment}", name)
        } else {
            source
        };
        validate_reference(&provider.kind, &reference)?;
        if !use_cache {
            return provider.fetch(Some(&reference)).await;
        }

        let value = cached(&provider, &reference).await;
        value
            .get_or_try_init(|| provider.fetch(Some(&reference)))
            .await
            .cloned()
    }
}

async fn cached(provider: &Provider, reference: &str) -> Arc<OnceCell<String>> {
    let mut cache = VALUES.lock().await;
    let now = Instant::now();
    cache.retain(|entry| entry.expires > now);
    if let Some(entry) = cache
        .iter()
        .find(|entry| entry.provider == *provider && entry.reference == reference)
    {
        return Arc::clone(&entry.value);
    }
    if cache.len() >= MAX_CACHE_ENTRIES {
        cache.pop_front();
    }
    let value = Arc::default();
    cache.push_back(CachedValue {
        provider: provider.clone(),
        reference: reference.to_owned(),
        expires: now + CACHE_TTL,
        value: Arc::clone(&value),
    });
    value
}

fn unavailable() -> laravel::Error {
    invalid(
        "provider",
        "Cannot read from the secret provider. Check the connection, permissions and reference.",
    )
}

impl Provider {
    async fn fetch(&self, reference: Option<&str>) -> laravel::Result<String> {
        let token: String = crypt::decrypt(&self.credentials)?;
        let value = timeout(TIMEOUT, async {
            match &self.url {
                Some(base) => vault(base, &token, reference).await,
                None => one_password(&token, reference).await,
            }
        })
        .await
        .map_err(|_| unavailable())??;
        if reference.is_some() && (value.is_empty() || value.len() > MAX_VALUE) {
            return Err(unavailable());
        }
        Ok(value)
    }
}

async fn vault(base: &str, token: &str, reference: Option<&str>) -> laravel::Result<String> {
    let mut url = Url::parse(base).map_err(|_| unavailable())?;
    let allow_private_urls = laravel::config().section::<Secrets>().allow_private_urls;
    check_url(base, allow_private_urls)?;
    let mut segments = url.path_segments_mut().map_err(|_| unavailable())?;
    segments.pop_if_empty().push("v1");
    let field = if let Some(reference) = reference {
        let (path, key) = reference.split_once('#').ok_or_else(unavailable)?;
        let (mount, tail) = path.split_once('/').ok_or_else(unavailable)?;
        segments.push(mount).push("data").extend(tail.split('/'));
        Some(key)
    } else {
        segments.extend(["auth", "token", "lookup-self"]);
        None
    };
    drop(segments);
    let mut token = HeaderValue::from_str(token).map_err(|_| unavailable())?;
    token.set_sensitive(true);
    let response = guarded_client(allow_private_urls)
        .map_err(|_| unavailable())?
        .get(url)
        .header("X-Vault-Token", token)
        .send()
        .await
        .map_err(|_| unavailable())?;
    if !response.status().is_success() {
        return Err(unavailable());
    }
    let Some(key) = field else { return Ok(String::new()) };
    let body = read_capped(response, MAX_RESPONSE).await.map_err(|_| unavailable())?;
    let json: Value = serde_json::from_slice(&body).map_err(|_| unavailable())?;
    json["data"]["data"][key]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(unavailable)
}

async fn one_password(token: &str, reference: Option<&str>) -> laravel::Result<String> {
    let mut command = Command::new("op");
    match reference {
        Some(reference) => command.args(["read", "--no-newline", reference]),
        None => command.args(["user", "get", "--me"]),
    };
    let mut child = command
        .env_remove("OP_CONNECT_HOST")
        .env_remove("OP_CONNECT_TOKEN")
        .env("OP_SERVICE_ACCOUNT_TOKEN", token)
        .kill_on_drop(true)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| unavailable())?;
    let mut value = String::new();
    child
        .stdout
        .take()
        .ok_or_else(unavailable)?
        .take(MAX_VALUE as u64 + 1)
        .read_to_string(&mut value)
        .await
        .map_err(|_| unavailable())?;
    if value.len() > MAX_VALUE || !child.wait().await.map_err(|_| unavailable())?.success() {
        return Err(unavailable());
    }
    Ok(value)
}
