use laravel::config::{Env, Section};
use laravel::mail::{Email, SentMessage, Transport};
use lettre::address::Envelope;
use lettre::{AsyncSmtpTransport, AsyncTransport, Tokio1Executor};

/// Where the `smtp` mailer connects. Plain SMTP without login, which is what MailHog and a local relay speak.
// ponytail: no TLS or login; add `MAIL_USERNAME`/`MAIL_PASSWORD` and `starttls_relay` when a real provider is used.
#[derive(Debug, Clone, Section)]
pub struct Smtp {
    #[env("MAIL_HOST")]
    pub host: Option<String>,
    #[env("MAIL_PORT")]
    pub port: Option<u16>,
}

/// Only the `smtp` mailer needs a host and port, so a missing one stops startup there, naming the variable.
pub fn require_keys(env: &Env) {
    if env.get::<String>("MAIL_MAILER").as_deref() == Some("smtp") {
        let _: String = env.require("MAIL_HOST");
        let _: u16 = env.require("MAIL_PORT");
    }
}

/// Sends the rendered email over SMTP. Laravel Rust 0.2 ships no SMTP transport (mail.md "Writing a transport").
/// The framework renders the MIME message, so this only addresses the envelope and hands both to lettre.
pub struct SmtpTransport<Client> {
    client: Client,
}

impl SmtpTransport<AsyncSmtpTransport<Tokio1Executor>> {
    /// Startup already refused an smtp-mode app without its host and port.
    pub fn connect(config: &Smtp) -> laravel::Result<Self> {
        let (Some(host), Some(port)) = (config.host.as_deref(), config.port) else {
            return Err(laravel::Error::msg("MAIL_HOST and MAIL_PORT are not set"));
        };
        let client = AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(host)
            .port(port)
            .build();

        Ok(Self::new(client))
    }
}

impl<Client> SmtpTransport<Client> {
    /// Takes any lettre transport, so tests can pass its stub.
    pub const fn new(client: Client) -> Self {
        Self { client }
    }
}

impl<Client> Transport for SmtpTransport<Client>
where
    Client: AsyncTransport + Send + Sync + 'static,
    Client::Error: std::error::Error + Send + Sync + 'static,
{
    async fn send(&self, email: &Email) -> laravel::Result<SentMessage> {
        let from = Some(email.from().email().parse()?);
        // The MIME message has no `Bcc` header, so the envelope is the only place Bcc recipients go.
        let recipients = [email.to(), email.cc(), email.bcc()]
            .concat()
            .iter()
            .map(|address| address.email().parse())
            .collect::<Result<Vec<_>, _>>()?;
        let envelope = Envelope::new(from, recipients)?;

        self.client
            .send_raw(&envelope, &email.to_mime().await?)
            .await
            .map_err(|error| laravel::Error::msg(error.to_string()))?;

        Ok(SentMessage::new(email.id()))
    }
}
