use laravel::config::logging::Logging;
use laravel::config::{self, Env};

/// rmcp logs the OAuth authorization code and upstream response bodies, and tungstenite logs whole frames, snapshot
/// credentials included, at trace level, so rmcp stays off and the others at warn whatever `LOG_LEVEL` says.
#[config::section]
fn logging(env: &Env) -> Logging {
    let mut logging = Logging::from_env(env);
    if let Ok(level) = format!("{},rmcp=off,tungstenite=warn,tokio_tungstenite=warn", logging.level).parse() {
        logging.level = level;
    }

    logging
}
