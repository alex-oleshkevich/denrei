use std::collections::HashSet;
use std::sync::LazyLock;

use laravel::db::{self, FromRow, Transaction};
use laravel::str::Uuid;
use laravel::validation::regex::Regex;
use serde::Serialize;

use crate::rules::strip_hidden_characters;
use crate::sync::{Action, Change, record_change};

const PULL_REQUESTS_PER_ISSUE: i64 = 50;
const ISSUES_PER_HOST_BATCH: i64 = 64;
const TITLE_LIMIT: usize = 1000;
const LINK_LIMIT: i64 = 10;

static TITLE_KEY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b([A-Za-z][A-Za-z0-9]{1,4})-([0-9]+)\b")
        .unwrap_or_else(|error| panic!("Invalid issue key pattern: {error}"))
});

pub(crate) fn pull_request_title(title: &str) -> (String, Vec<String>) {
    let title: String = strip_hidden_characters(title).chars().take(TITLE_LIMIT).collect();
    let mut seen = HashSet::new();
    let keys = TITLE_KEY
        .captures_iter(&title)
        .filter_map(|capture| {
            let (_, [project, number]) = capture.extract();
            let number = number.parse::<i32>().ok().filter(|number| *number > 0)?;
            let key = format!("{}-{number}", project.to_ascii_uppercase());
            seen.insert(key.clone()).then_some(key)
        })
        .collect();
    (title, keys)
}

#[derive(FromRow)]
pub(crate) struct IssueId {
    pub(crate) issue_id: Uuid,
}

pub(crate) async fn matching_issue_ids(workspace_id: Uuid, keys: &[String]) -> laravel::Result<Vec<IssueId>> {
    if keys.is_empty() {
        return Ok(Vec::new());
    }

    let keys = keys.join(",");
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

pub(crate) async fn delete_orphaned_pull_requests(workspace_id: Uuid) -> laravel::Result<()> {
    db::query!(
        "DELETE FROM pull_requests pr WHERE pr.workspace_id = {workspace_id}
         AND NOT EXISTS (SELECT 1 FROM pull_request_issues links WHERE links.pull_request_id = pr.id)"
    )
    .statement()
    .await?;
    Ok(())
}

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
             JOIN issues i ON i.id = links.issue_id AND i.workspace_id = {workspace_id} AND i.deleted_at IS NULL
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
