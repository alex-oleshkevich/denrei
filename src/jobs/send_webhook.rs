use laravel::queue::{Attempt, Queueable, job};
use laravel::str::Uuid;

use crate::actions::webhook_deliveries::{give_up, send_delivery};

#[derive(Queueable)]
pub struct SendWebhook {
    pub delivery_id: Uuid,
    /// Send again starts a new job, which counts on from the attempts made before it.
    #[serde(default)]
    pub earlier_attempts: u32,
}

#[job(
    queue = "webhooks",
    tries = 7,
    timeout = 30.seconds(),
    backoff = [1.minutes(), 5.minutes(), 30.minutes(), 2.hours(), 6.hours(), 12.hours()],
)]
impl SendWebhook {
    async fn handle(self, attempt: &Attempt) -> laravel::Result<()> {
        send_delivery(self.delivery_id, self.earlier_attempts, attempt.number()).await
    }

    async fn failed(self, _error: &laravel::Error) -> laravel::Result<()> {
        give_up(self.delivery_id).await
    }
}
