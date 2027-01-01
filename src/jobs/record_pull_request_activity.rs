use laravel::db;
use laravel::queue::{Queueable, job};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Deserialize;
use serde_json::Value;

use crate::actions::activity::record_activity;
use crate::actions::members::lock_workspace;
use crate::actions::pull_requests::{
    PullRequestHead, active_installation, close_merged_issue, github_user_id, matching_issue_ids, pull_request_data,
    pull_request_title,
};
use crate::http::github::{GithubHead, repository_path};
use crate::models::{Activity, CodeHost};
use crate::rules::strip_hidden_characters;
use crate::sync::record_change;

const LOGIN_LIMIT: usize = 39;

#[derive(Queueable)]
pub struct RecordPullRequestActivity {
    workspace_id: Uuid,
    code_host_id: Uuid,
    installation_id: String,
    kind: String,
    event_key: String,
    login: String,
    path: String,
    number: i32,
    title: String,
    created_at: Timestamp,
    /// Jobs that an older version queued have none.
    #[serde(default)]
    head: Option<PullRequestHead>,
}

impl RecordPullRequestActivity {
    pub(crate) fn from_delivery(host: &CodeHost, event: &str, payload: &Value) -> Option<Self> {
        let pull = &payload["pull_request"];
        let review = &payload["review"];
        let (kind, login, time) = match (event, payload["action"].as_str()?) {
            ("pull_request", "opened") => (
                "pull_request.opened",
                pull["user"]["login"].as_str(),
                &pull["created_at"],
            ),
            ("pull_request", "reopened") => (
                "pull_request.reopened",
                payload["sender"]["login"].as_str(),
                &pull["updated_at"],
            ),
            ("pull_request", "closed") => match pull["merged"].as_bool()? {
                true => (
                    "pull_request.merged",
                    pull["merged_by"]["login"]
                        .as_str()
                        .or_else(|| payload["sender"]["login"].as_str()),
                    &pull["merged_at"],
                ),
                false => (
                    "pull_request.closed",
                    payload["sender"]["login"].as_str(),
                    &pull["closed_at"],
                ),
            },
            ("pull_request_review", "submitted") if review["state"].as_str() == Some("approved") => (
                "pull_request.approved",
                review["user"]["login"].as_str(),
                &review["submitted_at"],
            ),
            _ => return None,
        };

        let repository_id = payload["repository"]["id"].as_i64().filter(|id| *id > 0)?;
        let path = payload["repository"]["full_name"].as_str()?;
        repository_path(path)?;
        let number = payload["number"].as_i64().or_else(|| pull["number"].as_i64())?;
        let number = i32::try_from(number).ok().filter(|number| *number > 0)?;
        let created_at: Timestamp = time.as_str()?.parse().ok()?;
        let event_key = if kind == "pull_request.approved" {
            review["id"].as_u64().filter(|id| *id > 0)?.to_string()
        } else {
            format!("{repository_id}:{number}:{kind}:{created_at}")
        };
        let login = strip_hidden_characters(login?).chars().take(LOGIN_LIMIT).collect();
        let (title, keys) = pull_request_title(pull["title"].as_str()?);
        if keys.is_empty() {
            return None;
        }
        let head = GithubHead::deserialize(&pull["head"])
            .ok()
            .and_then(|head| PullRequestHead::new(&head, repository_id, pull["draft"].as_bool()?));

        Some(Self {
            workspace_id: host.workspace_id,
            code_host_id: host.id,
            installation_id: host.installation_id.clone(),
            kind: kind.to_owned(),
            event_key,
            login,
            path: path.to_owned(),
            number,
            title,
            created_at,
            head,
        })
    }

    pub(crate) fn is_merge(&self) -> bool {
        self.kind == "pull_request.merged"
    }
}

#[job(retry_for = 2.hours(), max_errors = 5, backoff = [10.seconds(), 30.seconds(), 2.minutes()])]
impl RecordPullRequestActivity {
    #[tracing::instrument(skip_all, fields(workspace_id = %self.workspace_id, code_host_id = %self.code_host_id))]
    pub async fn handle(self) -> laravel::Result<()> {
        let (title, keys) = pull_request_title(&self.title);
        if keys.is_empty() {
            return Ok(());
        }

        let workspace_id = self.workspace_id;
        db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            if !active_installation(workspace_id, self.code_host_id, &self.installation_id).await? {
                return Ok(());
            }

            let issue_ids = matching_issue_ids(workspace_id, &keys).await?;
            if issue_ids.is_empty() {
                return Ok(());
            }
            let actor_id = github_user_id().await?;
            let place = (self.path.as_str(), self.number);
            let data = pull_request_data(&self.login, place, &title, &self.event_key, self.head.as_ref());

            let mut changes = Vec::new();
            for issue_id in issue_ids {
                let recorded = record_activity(
                    workspace_id,
                    issue_id,
                    actor_id,
                    None,
                    &self.kind,
                    data.clone(),
                    Some(self.created_at),
                )
                .await?;
                let Some(change) = recorded else {
                    continue;
                };
                // Only a first delivery closes, so a redelivery cannot undo a reopen.
                if self.is_merge() && close_merged_issue(workspace_id, issue_id, actor_id).await? {
                    let mut data = data.clone();
                    data["blocked_by_criteria"] = Value::Bool(true);
                    Activity::query()
                        .filter(Activity::workspace_id.eq(workspace_id) & Activity::id.eq(change.id))
                        .update()
                        .data(data)
                        .await?;
                }
                changes.push(change);
            }
            if !changes.is_empty() {
                record_change(tx, workspace_id, &changes).await?;
            }
            Ok(())
        })
        .await
    }
}
