use laravel::db::{FromRow, Json};
use laravel::queue::{Queueable, job};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::{Error, db};
use serde_json::{Value, json};

use crate::actions::members::lock_workspace;
use crate::actions::pull_requests::{matching_issue_ids, pull_request_title};
use crate::http::github::repository_path;
use crate::models::{CodeHost, CodeHostState, User, UserKind};
use crate::rules::strip_hidden_characters;
use crate::sync::{Action, Change, record_change};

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
        })
    }
}

#[derive(FromRow)]
struct ActivityId {
    id: Uuid,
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
        let active_host = CodeHost::id.eq(self.code_host_id)
            & CodeHost::workspace_id.eq(workspace_id)
            & CodeHost::installation_id.eq(self.installation_id.as_str())
            & CodeHost::state.eq(CodeHostState::Active);

        db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            if CodeHost::query()
                .filter(active_host)
                .lock_for_update()
                .first()
                .await?
                .is_none()
            {
                return Ok(());
            }

            let issue_ids = matching_issue_ids(workspace_id, &keys).await?;
            if issue_ids.is_empty() {
                return Ok(());
            }
            let issue_ids = issue_ids
                .iter()
                .map(|row| row.issue_id.to_string())
                .collect::<Vec<_>>()
                .join(",");
            let actor_id: Uuid = User::query()
                .filter(User::email.eq("github@service.invalid") & User::kind.eq(UserKind::Service))
                .value(User::id)
                .await?
                .ok_or_else(|| Error::msg("The GitHub service account is missing."))?;
            let kind = self.kind.as_str();
            let created_at = self.created_at;
            let data = Json(json!({
                "login": self.login, "path": self.path, "number": self.number,
                "title": title, "event_key": self.event_key,
            }));

            let inserted = tx
                .query(
                    "INSERT INTO activity (id, workspace_id, issue_id, actor_id, kind, data, created_at)
                 SELECT gen_random_uuid(), $1, issue_id, $2, $3, $4, $5
                 FROM unnest(string_to_array($6, ',')::uuid[]) AS link(issue_id)
                 ON CONFLICT (issue_id, (data->>'event_key')) WHERE data ? 'event_key' DO NOTHING
                 RETURNING id",
                )
                .bind(workspace_id)
                .bind(actor_id)
                .bind(kind)
                .bind(data)
                .bind(created_at)
                .bind(issue_ids)
                .insert_returning_all_as::<ActivityId>()
                .await?;

            if !inserted.is_empty() {
                let changes = inserted
                    .into_iter()
                    .map(|row| Change {
                        model: "activity",
                        id: row.id,
                        action: Action::Insert,
                    })
                    .collect::<Vec<_>>();
                record_change(tx, workspace_id, &changes).await?;
            }
            Ok(())
        })
        .await
    }
}
