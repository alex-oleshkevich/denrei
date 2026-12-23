use std::collections::BTreeMap;
use std::fs::{self, DirBuilder, File, OpenOptions, Permissions};
use std::io::{self, BufRead, IsTerminal, Read, Write};
use std::net::Ipv4Addr;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use tokio::time::timeout;

use crate::client_without_redirects;

const REQUEST_TIMEOUT: Duration = Duration::from_secs(8);
const DEVICE_GRANT_TYPE: &str = "urn:ietf:params:oauth:grant-type:device_code";
const CREDENTIALS_MODE: u32 = 0o600;
const DIRECTORY_MODE: u32 = 0o700;
const SLOW_DOWN_STEP_SECONDS: u64 = 5;
const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);
const MAX_CALLBACK_BYTES: u64 = 8192;
const MAX_RESPONSE_BYTES: usize = 64 * 1024;
const VERIFIER_BYTES: usize = 32;
const STATE_BYTES: usize = 16;
const BLANK_LINE_BYTES: usize = 2;
const MISMATCH_MESSAGE: &str = "The sign-in answer did not match. Run the command again.";
const DENIED_MESSAGE: &str = "The sign-in was denied.";

pub type Credentials = BTreeMap<String, Credential>;

#[derive(Clone, Serialize, Deserialize)]
pub struct Credential {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: i64,
}

#[derive(Debug, thiserror::Error)]
pub enum LoginError {
    #[error(transparent)]
    Io(#[from] io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Http(#[from] reqwest::Error),
    #[error("not signed in")]
    NotSignedIn,
    #[error("{0}")]
    Message(String),
}

fn message(text: &str) -> LoginError {
    LoginError::Message(text.to_owned())
}

fn server_error(status: u16) -> LoginError {
    LoginError::Message(format!("The server answered {status}. Try again later."))
}

fn now_seconds() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX))
}

fn field(body: &Value, name: &str) -> Result<String, LoginError> {
    body[name]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| LoginError::Message(format!("The server's answer has no `{name}`.")))
}

async fn post(url: &str, path: &str, form: &[(&str, &str)]) -> Result<(u16, Value), LoginError> {
    let response = client_without_redirects()?
        .post(format!("{url}{path}"))
        .timeout(REQUEST_TIMEOUT)
        .form(form)
        .send()
        .await?;
    let status = response.status().as_u16();
    let body = read_capped(response, MAX_RESPONSE_BYTES).await?;

    Ok((status, serde_json::from_slice(&body).unwrap_or(Value::Null)))
}

pub async fn read_capped(mut response: reqwest::Response, max_bytes: usize) -> Result<Vec<u8>, LoginError> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        if body.len() + chunk.len() > max_bytes {
            return Err(message("The server's answer is too large."));
        }
        body.extend_from_slice(&chunk);
    }

    Ok(body)
}

fn credential_from(body: &Value) -> Result<Credential, LoginError> {
    Ok(Credential {
        access_token: field(body, "access_token")?,
        refresh_token: field(body, "refresh_token")?,
        expires_at: now_seconds() + body["expires_in"].as_i64().unwrap_or_default(),
    })
}

pub fn credentials_path(file_name: &str) -> Result<PathBuf, LoginError> {
    let config_home = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
        .ok_or_else(|| message("Set XDG_CONFIG_HOME or HOME."))?;

    Ok(config_home.join("denrei").join(file_name))
}

fn open_private(path: &Path, truncate: bool) -> io::Result<File> {
    let file = OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .truncate(truncate)
        .mode(CREDENTIALS_MODE)
        .open(path)?;
    file.set_permissions(Permissions::from_mode(CREDENTIALS_MODE))?;

    Ok(file)
}

pub fn prepare_directory(path: &Path) -> io::Result<()> {
    if let Some(directory) = path.parent() {
        DirBuilder::new()
            .recursive(true)
            .mode(DIRECTORY_MODE)
            .create(directory)?;
        fs::set_permissions(directory, Permissions::from_mode(DIRECTORY_MODE))?;
    }

    Ok(())
}

pub fn lock_credentials(path: &Path) -> Result<File, LoginError> {
    prepare_directory(path)?;
    let lock = open_private(&path.with_extension("lock"), false)?;
    lock.lock()?;

    Ok(lock)
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, LoginError> + Send + 'static,
) -> Result<T, LoginError> {
    tokio::task::spawn_blocking(work).await.map_err(io::Error::other)?
}

pub async fn read_credentials_async(path: &Path) -> Result<Credentials, LoginError> {
    let path = path.to_owned();

    blocking(move || read_credentials(&path)).await
}

pub fn read_credentials(path: &Path) -> Result<Credentials, LoginError> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(serde_json::from_str(&text)?),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Credentials::new()),
        Err(error) => Err(error.into()),
    }
}

pub fn write_credentials(path: &Path, credentials: &Credentials) -> io::Result<()> {
    let temporary = path.with_extension("tmp");
    open_private(&temporary, true)?.write_all(&serde_json::to_vec_pretty(credentials)?)?;

    fs::rename(temporary, path)
}

pub async fn store(path: &Path, key: &str, credential: Credential) -> Result<(), LoginError> {
    let path = path.to_owned();
    let key = key.to_owned();

    blocking(move || {
        let _lock = lock_credentials(&path)?;
        let mut credentials = read_credentials(&path)?;
        credentials.insert(key, credential);
        write_credentials(&path, &credentials)?;

        Ok(())
    })
    .await
}

pub async fn token(
    path: &Path,
    key: &str,
    url: &str,
    client_id: &str,
    min_valid: Duration,
) -> Result<Credential, LoginError> {
    let lock_path = path.to_owned();
    let (lock, mut credentials) = blocking(move || {
        let lock = lock_credentials(&lock_path)?;
        let credentials = read_credentials(&lock_path)?;

        Ok((lock, credentials))
    })
    .await?;
    let current = credentials.get(key).ok_or(LoginError::NotSignedIn)?;
    let min_valid_seconds = i64::try_from(min_valid.as_secs()).unwrap_or(i64::MAX);
    if current.expires_at - now_seconds() >= min_valid_seconds {
        return Ok(current.clone());
    }

    let (status, body) = post(
        url,
        "/oauth/token",
        &[
            ("grant_type", "refresh_token"),
            ("client_id", client_id),
            ("refresh_token", &current.refresh_token),
        ],
    )
    .await?;
    if body["error"].as_str() == Some("invalid_grant") {
        return Err(LoginError::NotSignedIn);
    }
    if status != 200 {
        return Err(server_error(status));
    }
    let refreshed = credential_from(&body)?;
    credentials.insert(key.to_owned(), refreshed.clone());
    let write_path = path.to_owned();
    blocking(move || {
        let _lock = lock;

        Ok(write_credentials(&write_path, &credentials)?)
    })
    .await?;

    Ok(refreshed)
}

pub async fn device_flow(url: &str, client_id: &str) -> Result<Credential, LoginError> {
    let resource = format!("{url}/mcp");
    let (status, started) = post(
        url,
        "/oauth/device_authorization",
        &[("client_id", client_id), ("resource", &resource)],
    )
    .await?;
    if status != 200 {
        return Err(server_error(status));
    }
    let device_code = field(&started, "device_code")?;
    let mut interval = started["interval"].as_u64().unwrap_or(SLOW_DOWN_STEP_SECONDS);
    writeln!(
        io::stdout(),
        "Open {} and enter the code {}. Only enter a code you started yourself.",
        field(&started, "verification_uri")?,
        field(&started, "user_code")?
    )?;

    loop {
        tokio::time::sleep(Duration::from_secs(interval)).await;
        let (status, body) = post(
            url,
            "/oauth/token",
            &[
                ("grant_type", DEVICE_GRANT_TYPE),
                ("client_id", client_id),
                ("device_code", &device_code),
            ],
        )
        .await?;
        if status == 200 {
            return credential_from(&body);
        }
        match body["error"].as_str() {
            Some("authorization_pending") => {}
            Some("slow_down") => interval += SLOW_DOWN_STEP_SECONDS,
            Some("access_denied") => return Err(message("The login was denied.")),
            _ => return Err(message("The code expired. Run the command again.")),
        }
    }
}

fn random_token(bytes: usize) -> Result<String, LoginError> {
    let mut buffer = vec![0; bytes];
    getrandom::fill(&mut buffer).map_err(|error| LoginError::Message(error.to_string()))?;

    Ok(URL_SAFE_NO_PAD.encode(buffer))
}

pub async fn browser_flow(
    url: &str,
    client_id: &str,
    open: impl FnOnce(&str) -> io::Result<()>,
) -> Result<Credential, LoginError> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
    let redirect_uri = format!("http://127.0.0.1:{}/callback", listener.local_addr()?.port());
    let verifier = random_token(VERIFIER_BYTES)?;
    let state = random_token(STATE_BYTES)?;
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let resource = format!("{url}/mcp");
    let authorize_url = Url::parse_with_params(
        &format!("{url}/oauth/authorize"),
        [
            ("response_type", "code"),
            ("client_id", client_id),
            ("redirect_uri", redirect_uri.as_str()),
            ("state", state.as_str()),
            ("code_challenge", challenge.as_str()),
            ("code_challenge_method", "S256"),
            ("resource", resource.as_str()),
        ],
    )
    .map_err(|error| LoginError::Message(error.to_string()))?;
    writeln!(io::stdout(), "Open {authorize_url} to sign in.")?;
    let _ = open(authorize_url.as_str());

    let code = timeout(LOGIN_TIMEOUT, wait_for_callback(&listener, &state))
        .await
        .map_err(|_| message("The sign-in timed out. Run the command again."))??;

    exchange_code(url, client_id, &code, &verifier, &redirect_uri).await
}

async fn wait_for_callback(listener: &TcpListener, state: &str) -> Result<String, LoginError> {
    let (sender, mut receiver) = mpsc::channel(1);
    if io::stdin().is_terminal() {
        writeln!(
            io::stdout(),
            "If your browser is on another device, sign-in ends on a page that does not load. \
             Copy that page's address, paste it here within a minute and press Enter."
        )?;
        let (state, sender) = (state.to_owned(), sender.clone());
        // A blocked read on Tokio's stdin would keep the process from exiting.
        std::thread::spawn(move || read_pasted_callback(&state, &sender));
    }

    loop {
        tokio::select! {
            accepted = listener.accept() => {
                let Ok((stream, _)) = accepted else { continue };
                tokio::spawn(handle_connection(stream, state.to_owned(), sender.clone()));
            }
            Some(outcome) = receiver.recv() => return outcome.map_err(message),
        }
    }
}

#[derive(Debug, PartialEq)]
pub enum Callback {
    Code(String),
    Denied,
    Mismatch,
}

pub fn read_callback(address: &str, state: &str) -> Option<Callback> {
    let callback = Url::parse(address)
        .ok()
        .filter(|callback| callback.path() == "/callback")?;
    let param = |name: &str| {
        callback
            .query_pairs()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.into_owned())
    };

    Some(if param("state").as_deref() != Some(state) {
        Callback::Mismatch
    } else if param("error").is_some() {
        Callback::Denied
    } else {
        param("code").map_or(Callback::Mismatch, Callback::Code)
    })
}

fn read_pasted_callback(state: &str, outcomes: &mpsc::Sender<Result<String, &'static str>>) {
    let mut line = Vec::new();
    loop {
        line.clear();
        let mut input = io::stdin().lock().take(MAX_CALLBACK_BYTES);
        let Ok(1..) = input.read_until(b'\n', &mut line) else {
            return;
        };
        let reason = match read_callback(&String::from_utf8_lossy(&line), state) {
            Some(Callback::Code(code)) => {
                let _ = outcomes.blocking_send(Ok(code));
                return;
            }
            Some(Callback::Denied) => {
                let _ = outcomes.blocking_send(Err(DENIED_MESSAGE));
                return;
            }
            Some(Callback::Mismatch) => "That address does not belong to this sign-in.",
            None => "That is not the address of the page that did not load.",
        };
        let _ = writeln!(io::stdout(), "{reason} Paste it again:");
    }
}

async fn handle_connection(mut stream: TcpStream, state: String, outcomes: mpsc::Sender<Result<String, &'static str>>) {
    let Ok(Ok(target)) = timeout(REQUEST_TIMEOUT, read_request_target(&mut stream)).await else {
        return;
    };
    let Some(callback) = read_callback(&format!("http://127.0.0.1{target}"), &state) else {
        respond(&mut stream, "404 Not Found", "Not found.").await;
        return;
    };
    let outcome = match callback {
        Callback::Code(code) => Ok(code),
        Callback::Denied => Err(DENIED_MESSAGE),
        Callback::Mismatch => Err(MISMATCH_MESSAGE),
    };
    match &outcome {
        Ok(_) => respond(&mut stream, "200 OK", "Signed in. You can close this tab.").await,
        Err(text) => respond(&mut stream, "400 Bad Request", text).await,
    }
    let _ = outcomes.send(outcome).await;
}

async fn read_request_target(stream: &mut TcpStream) -> io::Result<String> {
    let mut reader = BufReader::new(stream.take(MAX_CALLBACK_BYTES));
    let mut request_line = String::new();
    reader.read_line(&mut request_line).await?;
    let mut line = String::new();
    while reader.read_line(&mut line).await? > BLANK_LINE_BYTES {
        line.clear();
    }

    match request_line.split_whitespace().collect::<Vec<_>>().as_slice() {
        ["GET", target, ..] => Ok((*target).to_owned()),
        _ => Err(io::ErrorKind::InvalidData.into()),
    }
}

async fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.shutdown().await;
}

pub async fn exchange_code(
    url: &str,
    client_id: &str,
    code: &str,
    verifier: &str,
    redirect_uri: &str,
) -> Result<Credential, LoginError> {
    let (status, body) = post(
        url,
        "/oauth/token",
        &[
            ("grant_type", "authorization_code"),
            ("client_id", client_id),
            ("code", code),
            ("code_verifier", verifier),
            ("redirect_uri", redirect_uri),
        ],
    )
    .await?;
    match status {
        200 => credential_from(&body),
        400..=499 => Err(message("The sign-in was refused. Run the command again.")),
        _ => Err(server_error(status)),
    }
}

pub async fn user_name(url: &str, access_token: &str) -> Result<String, LoginError> {
    let response = client_without_redirects()?
        .get(format!("{url}/api/me"))
        .timeout(REQUEST_TIMEOUT)
        .bearer_auth(access_token)
        .send()
        .await?;
    let status = response.status().as_u16();
    if status != 200 {
        return Err(server_error(status));
    }

    let body = read_capped(response, MAX_RESPONSE_BYTES).await?;

    field(&serde_json::from_slice(&body)?, "name")
}

pub fn open_browser(url: &str) -> io::Result<()> {
    let opener = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };

    Command::new(opener).arg(url).spawn().map(|_| ())
}
