use std::io::{self, Write};
use std::path::Path;
use std::process::ExitCode;
use std::time::Duration;

pub use denrei_client::login::{Credentials, lock_credentials, prepare_directory, write_credentials};
use denrei_client::login::{LoginError, credentials_path, device_flow, read_credentials_async, store, token};
use laravel::console::clap::{self, Parser};
use serde_json::json;

const CLIENT_ID: &str = "denrei-cli";
const CREDENTIALS_FILE: &str = "credentials.json";
const LOOPBACK_HOSTS: [&str; 3] = ["localhost", "127.0.0.1", "[::1]"];
const REFRESH_MARGIN: Duration = Duration::from_secs(60);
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

pub fn run() -> Option<ExitCode> {
    let args: Vec<String> = std::env::args().collect();
    if !args.get(1).is_some_and(|name| CLIENT_COMMANDS.contains(&name.as_str())) {
        return None;
    }
    let command = ClientCommand::parse_from(&args);
    let outcome = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(LoginError::from)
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

async fn dispatch(command: ClientCommand) -> Result<(), LoginError> {
    install_crypto_provider();
    match command {
        ClientCommand::Login { url, .. } => login(&clean_url(&url)?).await,
        ClientCommand::Token { url, headers } => print_token(url.as_deref().map(clean_url).transpose()?, headers).await,
    }
}

fn clean_url(url: &str) -> Result<String, LoginError> {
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

    Err(LoginError::Message(
        "The server address must start with https:// (http:// only for localhost).".to_owned(),
    ))
}

async fn login(url: &str) -> Result<(), LoginError> {
    let credential = device_flow(url, CLIENT_ID).await?;
    store(&credentials_path(CREDENTIALS_FILE)?, url, credential).await?;
    writeln!(io::stdout(), "Signed in to {url}.")?;

    Ok(())
}

pub fn render_token(access_token: &str, headers: bool) -> String {
    if headers {
        json!({ "Authorization": format!("Bearer {access_token}") }).to_string()
    } else {
        access_token.to_owned()
    }
}

async fn print_token(url: Option<String>, headers: bool) -> Result<(), LoginError> {
    let output = token_at(&credentials_path(CREDENTIALS_FILE)?, url, headers).await?;
    writeln!(io::stdout(), "{output}")?;

    Ok(())
}

pub async fn token_at(path: &Path, url: Option<String>, headers: bool) -> Result<String, LoginError> {
    let url = match url {
        Some(url) => url,
        None => {
            let credentials = read_credentials_async(path).await?;
            match credentials.keys().collect::<Vec<_>>().as_slice() {
                [only] => (*only).clone(),
                _ => {
                    return Err(LoginError::Message(
                        "Pass --url: you are signed in to zero or several servers.".to_owned(),
                    ));
                }
            }
        }
    };
    let credential = token(path, &url, &url, CLIENT_ID, REFRESH_MARGIN)
        .await
        .map_err(|error| match error {
            LoginError::NotSignedIn => {
                LoginError::Message(format!("Not signed in. Run `denrei login --device {url}`."))
            }
            other => other,
        })?;

    Ok(render_token(&credential.access_token, headers))
}
