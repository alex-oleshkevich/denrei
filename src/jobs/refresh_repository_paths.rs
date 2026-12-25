use laravel::queue::{Queueable, job};
use laravel::str::Uuid;

use crate::actions::pull_requests::active_installation;
use crate::actions::repositories::follow_renames;
use crate::http::github::installation_repositories;

const DEBOUNCE_SECONDS: i64 = 2;
const MAX_WAIT_SECONDS: i64 = 10;

// A freed name can pass to a stranger, so the stored paths follow GitHub's fixed repository ids.
#[derive(Queueable)]
pub struct RefreshRepositoryPaths {
    pub workspace_id: Uuid,
    pub code_host_id: Uuid,
    pub installation_id: u64,
}

#[job(
    debounce_for = DEBOUNCE_SECONDS.seconds(), max_wait = MAX_WAIT_SECONDS.seconds(),
    retry_for = 2.hours(), max_errors = 5,
    backoff = [10.seconds(), 30.seconds(), 2.minutes()]
)]
impl RefreshRepositoryPaths {
    fn debounce_id(&self) -> String {
        self.code_host_id.to_string()
    }

    #[tracing::instrument(skip_all, fields(workspace_id = %self.workspace_id, installation_id = self.installation_id))]
    pub async fn handle(self) -> laravel::Result<()> {
        let installation_id = self.installation_id.to_string();
        if !active_installation(self.workspace_id, self.code_host_id, &installation_id).await? {
            return Ok(());
        }
        let current = installation_repositories(self.installation_id).await?;

        follow_renames(self.workspace_id, self.code_host_id, current).await
    }
}
