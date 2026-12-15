use std::sync::LazyLock;

use app::mail::SmtpTransport;
use laravel::config::mail::MailerConfig;
use laravel::mail::{self, Mailable, Message};
use laravel::testing::prelude::*;
use lettre::transport::stub::AsyncStubTransport;

struct Hello;

impl Mailable for Hello {
    fn build(&self) -> laravel::Result<Message> {
        Ok(Message::new().subject("Hello").text("Welcome"))
    }
}

// Only one test uses the stub, so sharing it through a static is safe.
static STUB: LazyLock<AsyncStubTransport> = LazyLock::new(AsyncStubTransport::new_ok);

fn app_with_a_stub_smtp() -> Application {
    app::testing::configure()
        .with_config(|config, _| {
            config.mail.add_mailer("stub", MailerConfig::custom("stub"));
        })
        .with_services(|app| {
            app.mail()
                .extend("stub", async |_, _| Ok(SmtpTransport::new(STUB.clone())));
        })
        .create()
}

// GIVEN an email with To, Cc and Bcc recipients
// WHEN the SMTP transport sends it
// THEN every recipient is in the envelope, and the message carries no Bcc header
#[laravel::test(app = app_with_a_stub_smtp)]
async fn the_envelope_holds_every_recipient_and_the_message_hides_bcc(app: Application) {
    let _ = app;

    mail::mailer("stub")
        .to("to@example.com")
        .cc("cc@example.com")
        .bcc("hidden@example.com")
        .send(Hello)
        .await
        .expect("a sent email");

    let sent = STUB.messages().await;
    let (envelope, raw) = &sent[0];
    let recipients: Vec<String> = envelope.to().iter().map(ToString::to_string).collect();

    assert_eq!(recipients, ["to@example.com", "cc@example.com", "hidden@example.com"]);
    assert!(raw.contains("Subject: Hello"), "{raw}");
    assert!(!raw.to_lowercase().contains("hidden@example.com"), "{raw}");
}

// GIVEN a display name with a line break
// WHEN the email is rendered
// THEN the framework refuses it before any transport sees it, so a header can't be injected
#[laravel::test]
async fn a_line_break_in_a_display_name_never_reaches_the_transport(app: Application) {
    let _ = app;

    let result = mail::to(("to@example.com", "Ada\r\nBcc: evil@example.com"))
        .send(Hello)
        .await;

    assert!(result.is_err());
}

// GIVEN the smtp mailer without MAIL_HOST
// WHEN the application starts
// THEN startup fails and names the variable
#[test]
fn smtp_mode_without_a_host_stops_startup() {
    let error = app::testing::configure()
        .with_envs([("MAIL_MAILER", "smtp"), ("MAIL_HOST", ""), ("MAIL_PORT", "1025")])
        .try_create()
        .unwrap_err()
        .to_string();

    assert!(error.contains("MAIL_HOST"), "{error}");
}
