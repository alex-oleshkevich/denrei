use std::io::Write;
use std::process::ExitCode;

use clap::Parser;
use denrei_runner::options::Options;
use denrei_runner::runner::{self, Timing};

#[expect(
    deprecated,
    reason = "the only ring provider rustls 0.23.48 offers, as the framework installs"
)]
fn install_crypto_provider() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    install_crypto_provider();
    let options = Options::parse();

    let Ok(token) = std::env::var("DENREI_TOKEN") else {
        let _ = writeln!(std::io::stderr(), "set DENREI_TOKEN to an API key");
        return ExitCode::from(2);
    };

    let code = runner::run(&options, &token, &Timing::default()).await;

    ExitCode::from(u8::try_from(code).unwrap_or(1))
}
