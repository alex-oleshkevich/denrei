use laravel::db;
use laravel::queue::{Attempt, Queueable, job};
use laravel::str::Uuid;
use laravel::time::ToSpan;
use serde_json::Value;

use crate::actions::agent_sessions::{Wake, wake_agent, wake_session};
use crate::actions::members::lock_workspace;
use crate::actions::pull_requests::{active_installation, matching_issue_ids, pull_request_title};
use crate::http::github::{self, GithubRateLimit, GithubReviewComment};
use crate::jobs::sync_pull_request::fetch_pull_request;
use crate::models::CodeHost;
use crate::rules::strip_hidden_characters;
use crate::sync::record_change;

const MAX_SUMMARY_CHARS: usize = 10_000;
const MAX_COMMENT_CHARS: usize = 4_000;
const MAX_REVIEW_CHARS: usize = 60_000;
const LINE_BREAKS: [char; 7] = ['\n', '\r', '\u{b}', '\u{c}', '\u{85}', '\u{2028}', '\u{2029}'];

#[derive(Queueable)]
pub struct WakeForReview {
    workspace_id: Uuid,
    code_host_id: Uuid,
    installation_id: u64,
    repository_id: i64,
    path: String,
    number: i32,
    review_id: u64,
    login: String,
    summary: String,
}

impl WakeForReview {
    pub(crate) fn from_delivery(host: &CodeHost, installation_id: u64, payload: &Value) -> Option<Self> {
        let review = &payload["review"];
        let is_feedback = payload["action"] == "submitted"
            && matches!(review["state"].as_str(), Some("changes_requested" | "commented"));
        if !is_feedback || review["user"]["type"] != "User" {
            return None;
        }
        let (_, keys) = pull_request_title(payload["pull_request"]["title"].as_str()?);
        if keys.is_empty() {
            return None;
        }

        let path = payload["repository"]["full_name"].as_str()?;
        github::repository_path(path)?;
        let number = payload["pull_request"]["number"].as_i64()?;
        let summary = review["body"].as_str().unwrap_or_default();

        Some(Self {
            workspace_id: host.workspace_id,
            code_host_id: host.id,
            installation_id,
            repository_id: payload["repository"]["id"].as_i64().filter(|id| *id > 0)?,
            path: path.to_owned(),
            number: i32::try_from(number).ok().filter(|number| *number > 0)?,
            review_id: review["id"].as_u64().filter(|id| *id > 0)?,
            login: review["user"]["login"]
                .as_str()
                .filter(|login| github::valid_login(login))?
                .to_owned(),
            // One character over the cap shows that the summary was cut.
            summary: summary.chars().take(MAX_SUMMARY_CHARS + 1).collect(),
        })
    }
}

#[job(retry_for = 2.hours(), max_errors = 5, backoff = [10.seconds(), 30.seconds(), 2.minutes()])]
impl WakeForReview {
    #[tracing::instrument(skip_all, fields(workspace_id = %self.workspace_id, installation_id = self.installation_id))]
    pub async fn handle(self, attempt: &Attempt) -> laravel::Result<()> {
        if let Err(error) = self.wake().await {
            if let Some(GithubRateLimit(seconds)) = error.downcast_ref::<GithubRateLimit>() {
                attempt.release((*seconds).seconds());
            } else {
                return Err(error);
            }
        }

        Ok(())
    }
}

impl WakeForReview {
    // The order matters: nothing of the review is read before the author is known to have write access.
    async fn wake(&self) -> laravel::Result<()> {
        let installation_id = self.installation_id.to_string();
        if !active_installation(self.workspace_id, self.code_host_id, &installation_id).await? {
            return Ok(());
        }

        let pull = fetch_pull_request(self.installation_id, &self.path, self.repository_id, self.number).await?;
        let is_from_fork = pull.head.repo.as_ref().is_none_or(|repo| repo.id != pull.base.repo.id);
        // A draft pull request is "open" too.
        if pull.state != "open" || is_from_fork {
            return Ok(());
        }
        let (title, keys) = pull_request_title(&pull.title);
        let Some(&issue_id) = matching_issue_ids(self.workspace_id, &keys).await?.first() else {
            return Ok(());
        };
        let review = |text| Wake::Review {
            review_id: self.review_id,
            login: self.login.clone(),
            text,
        };
        let is_wakeable = wake_session(self.workspace_id, issue_id, &pull, &review(String::new()))
            .await?
            .is_some();
        let path = pull.base.repo.full_name.as_str();
        if !is_wakeable || !github::can_write(self.installation_id, path, &self.login).await? {
            return Ok(());
        }

        let (comments, may_have_more) =
            github::review_comments(self.installation_id, path, self.number, self.review_id).await?;
        // Thread replies alone wake nobody: the agent's own replies look like a person's.
        let has_only_replies = comments.iter().all(|comment| comment.in_reply_to_id.is_some());
        let is_unread = comments.is_empty() && may_have_more;
        if strip_hidden_characters(&self.summary).trim().is_empty() && has_only_replies && !is_unread {
            return Ok(());
        }
        let url = format!("https://github.com/{path}/pull/{}", self.number);
        let wake = review(quoted_review(&self.summary, &comments, may_have_more, &url));

        db::transaction(async |tx| {
            lock_workspace(self.workspace_id).await?;
            if !active_installation(self.workspace_id, self.code_host_id, &installation_id).await? {
                return Ok(());
            }

            let changes = wake_agent(tx, self.workspace_id, issue_id, &pull, &title, &wake).await?;
            if !changes.is_empty() {
                record_change(tx, self.workspace_id, &changes).await?;
            }
            Ok(())
        })
        .await
    }
}

// Every line of outside text starts with "> ", so it cannot pose as part of the prompt around it.
fn quote(text: &str) -> String {
    text.replace("\r\n", "\n")
        .split(LINE_BREAKS)
        .map(|line| format!("> {}", strip_hidden_characters(&line.replace('\t', "    "))))
        .collect::<Vec<_>>()
        .join("\n")
}

fn quoted_review(summary: &str, comments: &[GithubReviewComment], may_have_more: bool, url: &str) -> String {
    let cut = |text: &str, limit: usize| text.chars().take(limit).collect::<String>();
    let mut is_cut = may_have_more
        || summary.chars().count() > MAX_SUMMARY_CHARS
        || comments
            .iter()
            .any(|comment| comment.body.chars().count() > MAX_COMMENT_CHARS);

    let summary = (!summary.is_empty()).then(|| quote(&cut(summary, MAX_SUMMARY_CHARS)));
    let comments = comments.iter().map(|comment| {
        let line = comment.line.or(comment.original_line);
        let place = line.map_or_else(|| comment.path.clone(), |line| format!("{}:{line}", comment.path));
        format!("{}\n{}", quote(&place), quote(&cut(&comment.body, MAX_COMMENT_CHARS)))
    });

    let mut text = String::new();
    let mut length = 0;
    for block in summary.into_iter().chain(comments) {
        length += block.chars().count();
        if length > MAX_REVIEW_CHARS {
            is_cut = true;
            break;
        }
        text.push_str(&block);
        text.push_str("\n\n");
    }
    if is_cut {
        text.push_str(&format!(
            "Parts of the review may be missing here. Read all of it at {url}"
        ));
    }

    text.trim_end().to_owned()
}
