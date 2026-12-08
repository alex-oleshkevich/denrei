use std::process::ExitCode;

use clap::Parser;
use denrei_runner::options::Options;
use denrei_runner::runner::{self, Timing};
use tracing::{error, info};
use tracing_subscriber::EnvFilter;

const DEFAULT_LOG_LEVEL: &str = "info";

#[expect(
    deprecated,
    reason = "the only ring provider rustls 0.23.48 offers, as the framework installs"
)]
fn install_crypto_provider() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

fn init_logging() {
    let filter = EnvFilter::try_from_env("LOG_LEVEL").unwrap_or_else(|_| EnvFilter::new(DEFAULT_LOG_LEVEL));
    let builder = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(std::io::stderr);

    if std::env::var("LOG_FORMAT").is_ok_and(|format| format == "json") {
        builder.json().init();
    } else {
        builder.init();
    }
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    init_logging();
    install_crypto_provider();
    let options = Options::parse();

    let Ok(token) = std::env::var("DENREI_TOKEN") else {
        error!("set DENREI_TOKEN to an API key");
        return ExitCode::from(2);
    };

    let code = runner::run(&options, &token, &Timing::default()).await;

    info!(exit_code = code, "runner exited");

    ExitCode::from(u8::try_from(code).unwrap_or(1))
}
