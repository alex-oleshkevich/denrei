use laravel::db::{self, FromRow, Transaction};
use laravel::str::Uuid;
use serde::Serialize;

use crate::sync::{Action, Change, record_change};

const PULL_REQUESTS_PER_ISSUE: i64 = 50;
const ISSUES_PER_HOST_BATCH: i64 = 64;

#[derive(FromRow, Serialize)]
struct PullRequestView {
    pull_request_id: Uuid,
    state: String,
    checks: Option<String>,
    path: String,
    number: i32,
    title: String,
    link: String,
    code_host_state: String,
}

#[derive(Serialize)]
pub struct IssuePullRequests {
    issue_id: Uuid,
    pull_requests: Vec<PullRequestView>,
}

pub async fn pull_requests_view(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<IssuePullRequests> {
    let pull_requests = db::query!(
        "SELECT pr.id AS pull_request_id, pr.state, pr.checks, r.path, pr.number, pr.title,
                'https://github.com/' || r.path || '/pull/' || pr.number AS link, c.state AS code_host_state
         FROM pull_request_issues links
         JOIN pull_requests pr ON pr.id = links.pull_request_id AND pr.workspace_id = {workspace_id}
         JOIN repositories r ON r.id = pr.repository_id AND r.workspace_id = {workspace_id}
         JOIN code_hosts c ON c.id = r.code_host_id AND c.workspace_id = {workspace_id}
         WHERE links.issue_id = {issue_id}
         ORDER BY pr.created_at DESC, pr.id DESC LIMIT {PULL_REQUESTS_PER_ISSUE}"
    )
    .select_as::<PullRequestView>()
    .await?;

    Ok(IssuePullRequests {
        issue_id,
        pull_requests,
    })
}

pub async fn record_code_host_change(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    code_host_id: Uuid,
) -> laravel::Result<()> {
    #[derive(FromRow)]
    struct LinkedIssue {
        issue_id: Uuid,
    }

    let mut after_issue_id = None::<Uuid>;
    loop {
        let linked_issues = db::query!(
            &mut *tx,
            "SELECT DISTINCT links.issue_id
             FROM repositories r
             JOIN pull_requests pr ON pr.repository_id = r.id AND pr.workspace_id = {workspace_id}
             JOIN pull_request_issues links ON links.pull_request_id = pr.id
             JOIN issues i ON i.id = links.issue_id AND i.workspace_id = {workspace_id}
             WHERE r.workspace_id = {workspace_id} AND r.code_host_id = {code_host_id}
             AND ({after_issue_id}::uuid IS NULL OR links.issue_id > {after_issue_id})
             ORDER BY links.issue_id LIMIT {ISSUES_PER_HOST_BATCH}"
        )
        .select_as::<LinkedIssue>()
        .await?;
        let Some(last) = linked_issues.last() else {
            break;
        };
        after_issue_id = Some(last.issue_id);
        let changes: Vec<_> = linked_issues
            .into_iter()
            .map(|issue| Change {
                model: "issue_pull_requests",
                id: issue.issue_id,
                action: Action::Update,
            })
            .collect();
        record_change(tx, workspace_id, &changes).await?;
        if changes.len() < ISSUES_PER_HOST_BATCH as usize {
            break;
        }
    }

    Ok(())
}
