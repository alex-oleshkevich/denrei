use std::collections::HashSet;

use laravel::db::Json;
use laravel::queue::{Attempt, Queueable, job};
use laravel::str::{Uuid, uuid};
use laravel::time::ToSpan;
use laravel::{cache, db};

use crate::actions::agent_sessions::{Wake, wake_agent, wake_session};
use crate::actions::members::lock_workspace;
use crate::actions::pull_requests::{
    active_installation, is_from_fork, matching_issue_ids, pull_request_title, queue_checks_event,
};
use crate::http::github::{self, GithubCheckRun, GithubCommitStatus, GithubPullRequest, GithubRateLimit};
use crate::models::{PullRequest, PullRequestChecks, PullRequestState};
use crate::sync::{Action, Change, record_change};

const SYNC_LOCK_MINUTES: i64 = 10;
const LOCK_RETRY_SECONDS: i64 = 1;
const DEBOUNCE_SECONDS: i64 = 5;
const MAX_DEBOUNCE_SECONDS: i64 = 20;
const MAX_INSPECTED_FAILED_RUNS: usize = 20;
const BILLING_FAILURE_PREFIX: &str = "The job was not started because";

#[derive(Queueable)]
pub struct SyncPullRequest {
    pub workspace_id: Uuid,
    pub code_host_id: Uuid,
    pub installation_id: u64,
    pub repository_id: i64,
    pub path: String,
    pub number: i32,
}

// Laravel checks max_wait on dispatch, so leave a full debounce window for the last delivery.
#[job(
    debounce_for = DEBOUNCE_SECONDS.seconds(),
    max_wait = (MAX_DEBOUNCE_SECONDS - DEBOUNCE_SECONDS).seconds(),
    retry_for = 2.hours(), max_errors = 5,
    backoff = [10.seconds(), 30.seconds(), 2.minutes()]
)]
impl SyncPullRequest {
    fn debounce_id(&self) -> String {
        format!("{}:{}:{}", self.code_host_id, self.repository_id, self.number)
    }

    #[tracing::instrument(skip_all, fields(workspace_id = %self.workspace_id, installation_id = self.installation_id))]
    pub async fn handle(self, attempt: &Attempt) -> laravel::Result<()> {
        if self.number <= 0 || self.repository_id <= 0 || github::repository_path(&self.path).is_none() {
            return Ok(());
        }

        if let Err(error) = self.sync(attempt).await {
            if let Some(GithubRateLimit(seconds)) = error.downcast_ref::<GithubRateLimit>() {
                attempt.release((*seconds).seconds());
            } else {
                return Err(error);
            }
        }

        Ok(())
    }
}

impl SyncPullRequest {
    async fn sync(&self, attempt: &Attempt) -> laravel::Result<()> {
        let installation_id = self.installation_id.to_string();
        if !active_installation(self.workspace_id, self.code_host_id, &installation_id).await? {
            return Ok(());
        }

        let lock = cache::lock(
            &format!("github-sync:{}", self.debounce_id()),
            SYNC_LOCK_MINUTES.minutes(),
        )?;
        let synced = lock
            .get(async || {
                let pull =
                    fetch_pull_request(self.installation_id, &self.path, self.repository_id, self.number).await?;
                let (title, keys) = pull_request_title(&pull.title);
                let first_issue_id = matching_issue_ids(self.workspace_id, &keys).await?.first().copied();
                let commit = if first_issue_id.is_none() {
                    None
                } else {
                    github::commit_checks(self.installation_id, &pull.base.repo.full_name, &pull.head.sha).await?
                };
                let checks = commit.as_ref().and_then(|(runs, status)| {
                    rollup_checks(
                        runs.iter().map(|run| (run.status.as_str(), run.conclusion.as_deref())),
                        status.total_count,
                        &status.state,
                    )
                });

                db::transaction(async |tx| {
                    lock_workspace(self.workspace_id).await?;
                    if !active_installation(self.workspace_id, self.code_host_id, &installation_id).await? {
                        return Ok(());
                    }

                    let issue_ids = matching_issue_ids(self.workspace_id, &keys).await?;
                    let is_news = pull.state == "open" && !self.has_checks(&pull.head.sha, checks).await?;
                    let changes = self.replace_links(&pull, &title, issue_ids.clone(), checks).await?;
                    if is_news {
                        queue_checks_event(self.workspace_id, &issue_ids, &pull, &title, checks).await?;
                    }
                    if !changes.is_empty() {
                        record_change(tx, self.workspace_id, &changes).await?;
                    }
                    Ok(())
                })
                .await?;

                // After the commit, so a failed annotation request keeps the links and retries only the wake.
                if let Some((issue_id, (runs, status))) = first_issue_id.zip(commit.as_ref())
                    && self.is_ci_failed(&pull, issue_id, runs, status).await?
                {
                    self.wake(&pull, &title, &keys).await?;
                }

                Ok::<_, laravel::Error>(())
            })
            .await?;
        if synced.is_none() {
            attempt.release(LOCK_RETRY_SECONDS.seconds());
        }
        Ok(())
    }

    async fn wake(&self, pull: &GithubPullRequest, title: &str, keys: &[String]) -> laravel::Result<()> {
        db::transaction(async |tx| {
            lock_workspace(self.workspace_id).await?;
            let installation_id = self.installation_id.to_string();
            if !active_installation(self.workspace_id, self.code_host_id, &installation_id).await? {
                return Ok(());
            }

            let Some(&issue_id) = matching_issue_ids(self.workspace_id, keys).await?.first() else {
                return Ok(());
            };
            let changes = wake_agent(tx, self.workspace_id, issue_id, pull, title, &Wake::CiFailure).await?;
            if !changes.is_empty() {
                record_change(tx, self.workspace_id, &changes).await?;
            }
            Ok(())
        })
        .await
    }

    async fn is_ci_failed(
        &self,
        pull: &GithubPullRequest,
        issue_id: Uuid,
        runs: &[GithubCheckRun],
        status: &GithubCommitStatus,
    ) -> laravel::Result<bool> {
        let is_unfinished = (status.total_count > 0 && status.state == "pending")
            || runs.iter().any(|run| {
                matches!(
                    run.status.as_str(),
                    "queued" | "in_progress" | "waiting" | "requested" | "pending"
                )
            });
        if pull.state != "open" || pull.draft || is_from_fork(&pull.head, pull.base.repo.id) || is_unfinished {
            return Ok(false);
        }

        if status.total_count > 0 && matches!(status.state.as_str(), "failure" | "error") {
            return Ok(true);
        }

        let failed_ids: Vec<i64> = runs
            .iter()
            .filter(|run| matches!(run.conclusion.as_deref(), Some("failure" | "timed_out")))
            .map(|run| run.id)
            .take(MAX_INSPECTED_FAILED_RUNS)
            .collect();
        if failed_ids.is_empty()
            || wake_session(self.workspace_id, issue_id, pull, &Wake::CiFailure)
                .await?
                .is_none()
        {
            return Ok(false);
        }

        for run_id in failed_ids {
            let annotations =
                github::check_run_annotations(self.installation_id, &pull.base.repo.full_name, run_id).await?;
            let is_billing_failure = annotations.iter().any(|annotation| {
                annotation
                    .message
                    .as_deref()
                    .is_some_and(|message| message.starts_with(BILLING_FAILURE_PREFIX))
            });
            if !is_billing_failure {
                return Ok(true);
            }
        }

        Ok(false)
    }

    /// A sync that read the pull request before it reopened can store the old checks again, with the closed state.
    async fn has_checks(&self, head_sha: &str, checks: Option<PullRequestChecks>) -> laravel::Result<bool> {
        let Some(pull_request_id) = self.existing_id().await? else {
            return Ok(false);
        };

        PullRequest::query()
            .filter(
                PullRequest::id.eq(pull_request_id)
                    & PullRequest::head_sha.eq(head_sha)
                    & PullRequest::checks.eq(checks)
                    & PullRequest::state.is_in([PullRequestState::Open, PullRequestState::Draft]),
            )
            .exists()
            .await
    }

    async fn existing_id(&self) -> laravel::Result<Option<Uuid>> {
        let Self {
            workspace_id,
            code_host_id,
            repository_id: host_repository_id,
            number,
            ..
        } = *self;
        db::query!(
            "SELECT p.id FROM pull_requests p JOIN repositories r ON r.id = p.repository_id
             WHERE r.workspace_id = {workspace_id} AND r.code_host_id = {code_host_id}
               AND r.host_repository_id = {host_repository_id}
               AND p.workspace_id = {workspace_id} AND p.number = {number}"
        )
        .scalar::<Uuid>()
        .await
    }

    async fn replace_links(
        &self,
        pull: &GithubPullRequest,
        title: &str,
        issue_ids: Vec<Uuid>,
        checks: Option<PullRequestChecks>,
    ) -> laravel::Result<Vec<Change>> {
        let Self {
            workspace_id,
            code_host_id,
            repository_id: host_repository_id,
            number,
            ..
        } = *self;
        let existing_id = if issue_ids.is_empty() {
            let Some(id) = self.existing_id().await? else {
                return Ok(Vec::new());
            };
            Some(id)
        } else {
            None
        };

        let new_id = uuid();
        let path = pull.base.repo.full_name.as_str();
        let repository_id = db::query!(
            "INSERT INTO repositories (id, workspace_id, code_host_id, host_repository_id, path, created_at, updated_at)
             VALUES ({new_id}, {workspace_id}, {code_host_id}, {host_repository_id}, {path}, now(), now())
             ON CONFLICT (code_host_id, host_repository_id) DO UPDATE SET path = EXCLUDED.path, updated_at = now()
             WHERE repositories.workspace_id = EXCLUDED.workspace_id RETURNING id"
        )
        .scalar::<Uuid>()
        .await?
        .ok_or_else(|| laravel::Error::msg("The GitHub repository belongs to another workspace."))?;

        let pull_request_id = match existing_id {
            Some(id) => id,
            None => {
                let new_id = uuid();
                let head_sha = pull.head.sha.as_str();
                let state = match (pull.state.as_str(), pull.merged, pull.draft) {
                    ("closed", true, _) => "merged",
                    ("closed", false, _) => "closed",
                    ("open", _, true) => "draft",
                    ("open", _, false) => "open",
                    _ => return Err(laravel::Error::msg("GitHub returned an invalid pull request state.")),
                };
                db::query!(
                    "INSERT INTO pull_requests (id, workspace_id, repository_id, number, title, state, head_sha, checks, created_at, updated_at)
                     VALUES ({new_id}, {workspace_id}, {repository_id}, {number}, {title}, {state}, {head_sha}, {checks}, now(), now())
                     ON CONFLICT (repository_id, number) DO UPDATE SET title = EXCLUDED.title,
                         state = EXCLUDED.state, head_sha = EXCLUDED.head_sha, checks = EXCLUDED.checks, updated_at = now()
                     WHERE pull_requests.workspace_id = EXCLUDED.workspace_id RETURNING id"
                )
                .scalar::<Uuid>()
                .await?
                .ok_or_else(|| laravel::Error::msg("The GitHub pull request belongs to another workspace."))?
            }
        };

        let removed =
            db::query!("DELETE FROM pull_request_issues WHERE pull_request_id = {pull_request_id} RETURNING issue_id")
                .select_as::<Uuid>()
                .await?;
        if issue_ids.is_empty() {
            db::query!("DELETE FROM pull_requests WHERE workspace_id = {workspace_id} AND id = {pull_request_id}")
                .statement()
                .await?;
        } else {
            let ids = Json(&issue_ids);
            db::query!(
                "INSERT INTO pull_request_issues (pull_request_id, issue_id)
                 SELECT {pull_request_id}, value::uuid FROM jsonb_array_elements_text({ids})"
            )
            .statement()
            .await?;
        }

        let changed = removed.into_iter().chain(issue_ids).collect::<HashSet<_>>();
        Ok(changed
            .into_iter()
            .map(|id| Change {
                model: "issue_pull_requests",
                id,
                action: Action::Update,
            })
            .collect())
    }
}

pub(crate) async fn fetch_pull_request(
    installation_id: u64,
    path: &str,
    repository_id: i64,
    number: i32,
) -> laravel::Result<GithubPullRequest> {
    let pull = github::pull_request(installation_id, path, number).await?;
    if pull.number != number
        || pull.base.repo.id != repository_id
        || github::repository_path(&pull.base.repo.full_name).is_none()
        || !github::valid_head_sha(&pull.head.sha)
    {
        return Err(laravel::Error::msg("GitHub returned invalid pull request data."));
    }

    Ok(pull)
}

pub fn rollup_checks<'a>(
    check_runs: impl IntoIterator<Item = (&'a str, Option<&'a str>)>,
    total_statuses: usize,
    status: &str,
) -> Option<PullRequestChecks> {
    let mut result = match (total_statuses, status) {
        (0, _) => None,
        (_, "failure" | "error") => return Some(PullRequestChecks::Failing),
        (_, "pending") => Some(PullRequestChecks::Running),
        (_, "success") => Some(PullRequestChecks::Passing),
        _ => None,
    };

    for (status, conclusion) in check_runs {
        match (status, conclusion) {
            (_, Some("stale")) => {}
            (_, Some("failure" | "timed_out" | "cancelled" | "action_required" | "startup_failure")) => {
                return Some(PullRequestChecks::Failing);
            }
            ("queued" | "in_progress" | "waiting" | "requested" | "pending", _) => {
                result = Some(PullRequestChecks::Running);
            }
            (_, Some("success" | "neutral" | "skipped")) => {
                result.get_or_insert(PullRequestChecks::Passing);
            }
            _ => {}
        }
    }
    result
}
