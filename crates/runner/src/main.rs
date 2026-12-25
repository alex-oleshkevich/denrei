use std::path::Path;
use std::process::ExitCode;

use clap::Parser;
use denrei_client::login::credentials_path;
use denrei_runner::options::{Cli, Command, RunOptions};
use denrei_runner::runner::{self, Timing};
use denrei_runner::{git, sandbox};
use tracing::{error, info};
use tracing_subscriber::EnvFilter;

const DEFAULT_LOG_LEVEL: &str = "info";
// At trace level these log whole frames and requests, credentials included.
const QUIET_TARGETS: [&str; 2] = ["tungstenite", "tokio_tungstenite"];
// rmcp logs upstream response bodies at ERROR level.
const SILENT_TARGETS: [&str; 1] = ["rmcp"];

#[expect(
    deprecated,
    reason = "the only ring provider rustls 0.23.48 offers, as the framework installs"
)]
fn install_crypto_provider() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

fn init_logging() {
    let filter = EnvFilter::try_from_env("LOG_LEVEL").unwrap_or_else(|_| EnvFilter::new(DEFAULT_LOG_LEVEL));
    let filter = QUIET_TARGETS
        .iter()
        .filter_map(|target| format!("{target}=warn").parse().ok())
        .fold(filter, EnvFilter::add_directive);
    let filter = SILENT_TARGETS
        .iter()
        .filter_map(|target| format!("{target}=off").parse().ok())
        .fold(filter, EnvFilter::add_directive);
    let builder = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(std::io::stderr);

    if std::env::var("LOG_FORMAT").is_ok_and(|format| format == "json") {
        builder.json().init();
    } else {
        builder.init();
    }
}

async fn check_host(options: &mut RunOptions) -> Result<(), String> {
    options.check_sandbox()?;
    runner::check_labels(options)?;
    let name = runner::name_or_host(options.name.as_deref()).await?;
    sandbox::prepare_host(options, &name).await?;
    options.name = Some(name);

    Ok(())
}

async fn start(mut options: RunOptions, credentials: &Path) -> i32 {
    if let Err(error) = check_host(&mut options).await {
        error!("{error}");
        return 2;
    }

    runner::run(&options, credentials, &Timing::default()).await
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    init_logging();
    install_crypto_provider();
    let cli = Cli::parse();

    // Git can start git-connect without HOME, so a missing credentials path stops only the other commands.
    let code = match (cli.command, credentials_path("runners.json")) {
        (Command::GitConnect { socket }, _) => match git::connect(&socket) {
            Ok(()) => 0,
            Err(error) => {
                error!(%error, "cannot reach the runner");
                1
            }
        },
        (_, Err(error)) => {
            error!(%error, "cannot find the credentials file");
            2
        }
        (Command::Login(options), Ok(credentials)) => runner::login(&options, &credentials).await,
        (Command::Run(options), Ok(credentials)) => {
            let code = start(options, &credentials).await;
            info!(exit_code = code, "runner exited");
            code
        }
    };

    ExitCode::from(u8::try_from(code).unwrap_or(1))
}
