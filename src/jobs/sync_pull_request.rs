use std::collections::HashSet;
use std::sync::LazyLock;

use laravel::db::FromRow;
use laravel::queue::{Attempt, Queueable, job};
use laravel::str::{Uuid, uuid};
use laravel::time::ToSpan;
use laravel::validation::regex::Regex;
use laravel::{cache, db};

use crate::actions::members::lock_workspace;
use crate::http::github::{self, GithubPullRequest, GithubRateLimit};
use crate::models::{CodeHost, CodeHostState, PullRequestChecks};
use crate::rules::strip_hidden_characters;
use crate::sync::{Action, Change, record_change};

const TITLE_LIMIT: usize = 1000;
const LINK_LIMIT: i64 = 10;
const SYNC_LOCK_SECONDS: i64 = 120;
const LOCK_RETRY_SECONDS: i64 = 1;
const DEBOUNCE_SECONDS: i64 = 5;
const MAX_DEBOUNCE_SECONDS: i64 = 20;

static TITLE_KEY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b([A-Za-z][A-Za-z0-9]{1,4})-([0-9]+)\b")
        .unwrap_or_else(|error| panic!("Invalid issue key pattern: {error}"))
});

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

        let lock = cache::lock(
            &format!("github-sync:{}", self.debounce_id()),
            SYNC_LOCK_SECONDS.seconds(),
        )?;
        match lock.get(|| self.sync()).await {
            Ok(Some(())) => {}
            Ok(None) => attempt.release(LOCK_RETRY_SECONDS.seconds()),
            Err(error) => {
                if let Some(GithubRateLimit(seconds)) = error.downcast_ref::<GithubRateLimit>() {
                    attempt.release((*seconds).seconds());
                } else {
                    return Err(error);
                }
            }
        }

        Ok(())
    }
}

impl SyncPullRequest {
    async fn sync(&self) -> laravel::Result<()> {
        let installation_id = self.installation_id.to_string();
        let active_host = CodeHost::id.eq(self.code_host_id)
            & CodeHost::workspace_id.eq(self.workspace_id)
            & CodeHost::installation_id.eq(installation_id.as_str())
            & CodeHost::state.eq(CodeHostState::Active);
        if !CodeHost::query().filter(active_host.clone()).exists().await? {
            return Ok(());
        }

        let pull = github::pull_request(self.installation_id, &self.path, self.number).await?;
        if pull.number != self.number
            || pull.base.repo.id != self.repository_id
            || github::repository_path(&pull.base.repo.full_name).is_none()
            || !github::valid_head_sha(&pull.head.sha)
        {
            return Err(laravel::Error::msg("GitHub returned invalid pull request data."));
        }

        let (check_runs, status) =
            github::commit_checks(self.installation_id, &pull.base.repo.full_name, &pull.head.sha).await?;
        let checks = rollup_checks(
            check_runs
                .iter()
                .map(|run| (run.status.as_str(), run.conclusion.as_deref())),
            status.total_count,
            &status.state,
        );

        db::transaction(async |tx| {
            lock_workspace(self.workspace_id).await?;
            if CodeHost::query()
                .filter(active_host)
                .lock_for_update()
                .first()
                .await?
                .is_none()
            {
                return Ok(());
            }

            let changes = self.replace_links(&pull, checks).await?;
            if !changes.is_empty() {
                record_change(tx, self.workspace_id, &changes).await?;
            }
            Ok(())
        })
        .await
    }

    async fn replace_links(
        &self,
        pull: &GithubPullRequest,
        checks: Option<PullRequestChecks>,
    ) -> laravel::Result<Vec<Change>> {
        let Self {
            workspace_id,
            code_host_id,
            repository_id: host_repository_id,
            number,
            ..
        } = *self;
        let title = strip_hidden_characters(&pull.title);
        let issue_ids = matching_issue_ids(workspace_id, &title).await?;

        let existing_id = if issue_ids.is_empty() {
            let id = db::query!(
                "SELECT p.id FROM pull_requests p JOIN repositories r ON r.id = p.repository_id
                 WHERE r.workspace_id = {workspace_id} AND r.code_host_id = {code_host_id}
                   AND r.host_repository_id = {host_repository_id}
                   AND p.workspace_id = {workspace_id} AND p.number = {number}"
            )
            .scalar::<Uuid>()
            .await?;
            if id.is_none() {
                return Ok(Vec::new());
            }
            id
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
                let title: String = title.chars().take(TITLE_LIMIT).collect();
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
                .select_as::<IssueId>()
                .await?;
        if issue_ids.is_empty() {
            db::query!("DELETE FROM pull_requests WHERE workspace_id = {workspace_id} AND id = {pull_request_id}")
                .statement()
                .await?;
        } else {
            let ids = issue_ids
                .iter()
                .map(|row| row.issue_id.to_string())
                .collect::<Vec<_>>()
                .join(",");
            db::query!(
                "INSERT INTO pull_request_issues (pull_request_id, issue_id)
                 SELECT {pull_request_id}, unnest(string_to_array({ids}, ',')::uuid[])"
            )
            .statement()
            .await?;
        }

        let changed = removed
            .into_iter()
            .chain(issue_ids)
            .map(|row| row.issue_id)
            .collect::<HashSet<_>>();
        Ok(changed
            .into_iter()
            .map(|id| Change {
                model: "issues",
                id,
                action: Action::Update,
            })
            .collect())
    }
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

#[derive(FromRow)]
struct IssueId {
    issue_id: Uuid,
}

async fn matching_issue_ids(workspace_id: Uuid, title: &str) -> laravel::Result<Vec<IssueId>> {
    let keys = parse_title_keys(title).join(",");
    db::query!(
        "SELECT i.id AS issue_id
         FROM unnest(string_to_array({keys}, ',')) WITH ORDINALITY AS candidate(key, position)
         JOIN projects p ON p.workspace_id = {workspace_id} AND p.key = split_part(candidate.key, '-', 1)
         JOIN issues i ON i.workspace_id = {workspace_id} AND i.project_id = p.id
            AND i.number = split_part(candidate.key, '-', 2)::integer
         WHERE i.deleted_at IS NULL ORDER BY candidate.position LIMIT {LINK_LIMIT}"
    )
    .select_as::<IssueId>()
    .await
}

pub fn parse_title_keys(title: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    TITLE_KEY
        .captures_iter(title)
        .filter_map(|capture| {
            let (_, [project, number]) = capture.extract();
            let number = number.parse::<i32>().ok().filter(|number| *number > 0)?;
            let key = format!("{}-{number}", project.to_ascii_uppercase());
            seen.insert(key.clone()).then_some(key)
        })
        .collect()
}
