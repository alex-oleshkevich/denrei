use laravel::ErrorContext;
use laravel::config::Section;
use laravel::console::{Console, clap};

use crate::config::auth::Auth;

/// Serve the application. Replaces the framework's `serve` to add the bind check for none mode.
/// Unlike the framework's serve, it does not refuse a captured console: the check is framework-internal.
#[derive(clap::Parser)]
#[command(name = "serve")]
pub struct Serve {
    /// The address to listen on, instead of the server configuration's.
    #[arg(long, value_name = "ADDRESS")]
    host: Option<String>,
    /// The port to listen on, instead of the server configuration's.
    #[arg(long, value_name = "PORT")]
    port: Option<u16>,
    /// Allow a non-loopback address in none mode, where nobody has to log in.
    #[arg(long)]
    insecure_public: bool,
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

        if let Err(message) = auth.check_bind(&host, self.insecure_public) {
            console.error(message);
            return Ok(1);
        }

        app.clone()
            .serve((host.as_str(), port))
            .await
            .with_context(|| format!("failed to serve on `{host}:{port}`"))?;

        Ok(0)
    }
}
