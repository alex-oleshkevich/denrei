use std::collections::BTreeMap;
use std::fs::{self, DirBuilder, File, OpenOptions, Permissions};
use std::io::{self, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use laravel::console::clap::{self, Parser};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(8);
const CLIENT_ID: &str = "denrei-cli";
const DEVICE_GRANT_TYPE: &str = "urn:ietf:params:oauth:grant-type:device_code";
const CREDENTIALS_MODE: u32 = 0o600;
const DIRECTORY_MODE: u32 = 0o700;
const LOOPBACK_HOSTS: [&str; 3] = ["localhost", "127.0.0.1", "[::1]"];
const REFRESH_MARGIN_SECONDS: i64 = 60;
const SLOW_DOWN_STEP_SECONDS: u64 = 5;
const CLIENT_COMMANDS: [&str; 2] = ["login", "token"];

#[derive(Parser)]
#[command(name = "denrei")]
enum ClientCommand {
    /// Sign this machine in to a Denrei server with a device code.
    Login {
        /// Use the device code flow, for machines without a browser.
        #[arg(long, required = true)]
        device: bool,
        /// The server address, for example https://denrei.dev.
        url: String,
    },
    /// Print a valid access token, refreshing it first when it has expired.
    Token {
        /// The server address; optional when you are signed in to one server.
        #[arg(long)]
        url: Option<String>,
        /// Print an Authorization header as JSON, for Claude Code's headersHelper.
        #[arg(long)]
        headers: bool,
    },
}

#[derive(Debug, thiserror::Error)]
pub enum ClientError {
    #[error(transparent)]
    Io(#[from] io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Http(#[from] reqwest::Error),
    #[error("{0}")]
    Message(String),
}

#[derive(Serialize, Deserialize)]
pub struct Credential {
    access_token: String,
    refresh_token: String,
    expires_at: i64,
}

pub type Credentials = BTreeMap<String, Credential>;

pub fn run() -> Option<ExitCode> {
    let args: Vec<String> = std::env::args().collect();
    if !args.get(1).is_some_and(|name| CLIENT_COMMANDS.contains(&name.as_str())) {
        return None;
    }
    let command = ClientCommand::parse_from(&args);
    let outcome = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(ClientError::from)
        .and_then(|runtime| runtime.block_on(dispatch(command)));

    Some(match outcome {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            let _ = writeln!(io::stderr(), "{error}");

            ExitCode::FAILURE
        }
    })
}

#[expect(
    deprecated,
    reason = "the only ring provider rustls 0.23.48 offers, as the framework installs"
)]
fn install_crypto_provider() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

async fn dispatch(command: ClientCommand) -> Result<(), ClientError> {
    install_crypto_provider();
    match command {
        ClientCommand::Login { url, .. } => login(&clean_url(&url)?).await,
        ClientCommand::Token { url, headers } => token(url.as_deref().map(clean_url).transpose()?, headers).await,
    }
}

fn clean_url(url: &str) -> Result<String, ClientError> {
    let url = url.trim_end_matches('/');
    let is_loopback = |rest: &str| {
        LOOPBACK_HOSTS.iter().any(|host| {
            rest.strip_prefix(host)
                .is_some_and(|after| after.is_empty() || after.starts_with([':', '/']))
        })
    };

    if url.starts_with("https://") || url.strip_prefix("http://").is_some_and(is_loopback) {
        return Ok(url.to_owned());
    }

    Err(ClientError::Message(
        "The server address must start with https:// (http:// only for localhost).".to_owned(),
    ))
}

fn server_error(status: u16) -> ClientError {
    ClientError::Message(format!("The server answered {status}. Try again later."))
}

fn now_seconds() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| i64::try_from(elapsed.as_secs()).unwrap_or(i64::MAX))
}

fn field(body: &Value, name: &str) -> Result<String, ClientError> {
    body[name]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| ClientError::Message(format!("The server's answer has no `{name}`.")))
}

async fn post(url: &str, path: &str, form: &[(&str, &str)]) -> Result<(u16, Value), ClientError> {
    let response = reqwest::Client::new()
        .post(format!("{url}{path}"))
        .timeout(REQUEST_TIMEOUT)
        .form(form)
        .send()
        .await?;
    let status = response.status().as_u16();

    Ok((status, response.json().await.unwrap_or(Value::Null)))
}

fn credential_from(body: &Value) -> Result<Credential, ClientError> {
    Ok(Credential {
        access_token: field(body, "access_token")?,
        refresh_token: field(body, "refresh_token")?,
        expires_at: now_seconds() + body["expires_in"].as_i64().unwrap_or_default(),
    })
}

fn credentials_path() -> Result<PathBuf, ClientError> {
    let config_home = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
        .ok_or_else(|| ClientError::Message("Set XDG_CONFIG_HOME or HOME.".to_owned()))?;

    Ok(config_home.join("denrei").join("credentials.json"))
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

pub fn lock_credentials(path: &Path) -> Result<File, ClientError> {
    prepare_directory(path)?;
    let lock = open_private(&path.with_extension("lock"), false)?;
    lock.lock()?;

    Ok(lock)
}

fn read_credentials(path: &Path) -> Result<Credentials, ClientError> {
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

async fn login(url: &str) -> Result<(), ClientError> {
    let resource = format!("{url}/mcp");
    let (status, started) = post(
        url,
        "/oauth/device_authorization",
        &[("client_id", CLIENT_ID), ("resource", &resource)],
    )
    .await?;
    if status != 200 {
        return Err(server_error(status));
    }
    let device_code = field(&started, "device_code")?;
    let mut interval = started["interval"].as_u64().unwrap_or(SLOW_DOWN_STEP_SECONDS);
    let mut stdout = io::stdout();
    writeln!(
        stdout,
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
                ("client_id", CLIENT_ID),
                ("device_code", &device_code),
            ],
        )
        .await?;
        if status == 200 {
            let path = credentials_path()?;
            let _lock = lock_credentials(&path)?;
            let mut credentials = read_credentials(&path)?;
            credentials.insert(url.to_owned(), credential_from(&body)?);
            write_credentials(&path, &credentials)?;
            writeln!(stdout, "Signed in to {url}.")?;

            return Ok(());
        }
        match body["error"].as_str() {
            Some("authorization_pending") => {}
            Some("slow_down") => interval += SLOW_DOWN_STEP_SECONDS,
            Some("access_denied") => return Err(ClientError::Message("The login was denied.".to_owned())),
            _ => {
                return Err(ClientError::Message(
                    "The code expired. Run the command again.".to_owned(),
                ));
            }
        }
    }
}

pub fn render_token(access_token: &str, headers: bool) -> String {
    if headers {
        json!({ "Authorization": format!("Bearer {access_token}") }).to_string()
    } else {
        access_token.to_owned()
    }
}

async fn token(url: Option<String>, headers: bool) -> Result<(), ClientError> {
    let output = token_at(&credentials_path()?, url, headers).await?;
    writeln!(io::stdout(), "{output}")?;

    Ok(())
}

pub async fn token_at(path: &Path, url: Option<String>, headers: bool) -> Result<String, ClientError> {
    let _lock = lock_credentials(path)?;
    let mut credentials = read_credentials(path)?;
    let url = match (url, credentials.len()) {
        (Some(url), _) => url,
        (None, 1) => credentials.keys().next().cloned().unwrap_or_default(),
        _ => {
            return Err(ClientError::Message(
                "Pass --url: you are signed in to zero or several servers.".to_owned(),
            ));
        }
    };
    let not_signed_in = || ClientError::Message(format!("Not signed in. Run `denrei login --device {url}`."));
    let current = credentials.get(&url).ok_or_else(not_signed_in)?;

    if current.expires_at - now_seconds() < REFRESH_MARGIN_SECONDS {
        let (status, body) = post(
            &url,
            "/oauth/token",
            &[
                ("grant_type", "refresh_token"),
                ("client_id", CLIENT_ID),
                ("refresh_token", &current.refresh_token),
            ],
        )
        .await?;
        if body["error"].as_str() == Some("invalid_grant") {
            return Err(not_signed_in());
        }
        if status != 200 {
            return Err(server_error(status));
        }
        credentials.insert(url.clone(), credential_from(&body)?);
        write_credentials(path, &credentials)?;
    }

    let access_token = &credentials.get(&url).ok_or_else(not_signed_in)?.access_token;

    Ok(render_token(access_token, headers))
}
