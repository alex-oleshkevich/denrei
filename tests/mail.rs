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
