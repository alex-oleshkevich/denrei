use laravel::ErrorContext;
use laravel::config::Section;
use laravel::config::app::Environment;
use laravel::console::{Console, clap};

use crate::actions::runners::sweep_runners;
use crate::config::auth::{Auth, is_loopback};
use crate::hub::Hub;

#[derive(clap::Parser)]
#[command(name = "serve")]
pub struct Serve {
    /// The address to listen on, instead of the server configuration's.
    #[arg(long, value_name = "ADDRESS")]
    host: Option<String>,
    /// The port to listen on, instead of the server configuration's.
    #[arg(long, value_name = "PORT")]
    port: Option<u16>,
    /// Allow a non-loopback address in none mode, where nobody has to log in, and with APP_ENV=local or testing or
    /// APP_DEBUG=true.
    #[arg(long)]
    insecure_public: bool,
    /// Run the pending migrations before listening, and stop if one fails.
    #[arg(long)]
    migrate: bool,
}

#[laravel::console::command(long_running)]
impl Serve {
    async fn handle(
        self,
        app: &laravel::Application,
        auth: Section<Auth>,
        console: &mut Console,
    ) -> laravel::Result<u8> {
        let host = self.host.unwrap_or_else(|| app.config().server.host.clone());
        let port = self.port.unwrap_or(app.config().server.port);

        let app_config = &app.config().app;
        let checked = auth
            .check_bind(&host, self.insecure_public)
            .and_then(|()| check_debug_bind(&app_config.env, app_config.debug, &host, self.insecure_public));

        if let Err(message) = checked {
            console.error(message);
            return Ok(1);
        }

        if self.migrate {
            run_migrations().await?;
        }

        // Started outside any request, so the listener does not keep the first socket's request context.
        app.scope(async || {
            sweep_runners().await?;
            laravel::resolve::<Hub>().await?.start().await
        })
        .await?;

        app.clone()
            .serve((host.as_str(), port))
            .await
            .with_context(|| format!("failed to serve on `{host}:{port}`"))?;

        Ok(0)
    }
}

/// The framework gives a command no call into `migrate`, so this binary runs it as a child process.
pub async fn run_migrations() -> laravel::Result<()> {
    let status = tokio::process::Command::new(std::env::current_exe()?)
        .args(["migrate", "--force"])
        .status()
        .await?;

    if !status.success() {
        return Err(laravel::Error::msg(format!("migrate failed: {status}")));
    }

    Ok(())
}

/// Local and testing skip the framework's host check, and debug pages show internals.
pub fn check_debug_bind(
    environment: &Environment,
    is_debug: bool,
    host: &str,
    insecure_public: bool,
) -> Result<(), String> {
    let is_for_this_machine = matches!(environment, Environment::Local | Environment::Testing) || is_debug;

    if is_for_this_machine && !is_loopback(host) && !insecure_public {
        return Err(format!(
            "APP_ENV=local, APP_ENV=testing or APP_DEBUG=true is for this machine only, so serve refuses to listen on \
             `{host}`. Bind 127.0.0.1, set APP_ENV=production and APP_DEBUG=false, or pass --insecure-public."
        ));
    }

    Ok(())
}
