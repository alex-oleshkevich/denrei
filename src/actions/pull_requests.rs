use std::collections::HashSet;
use std::sync::LazyLock;

use laravel::db::{self, FromRow, Json, Transaction};
use laravel::str::Uuid;
use laravel::validation::Sometimes;
use laravel::validation::regex::Regex;
use serde::Serialize;

use crate::actions::issues::{IssueChange, update_issue};
use crate::actions::projects::ProjectScope;
use crate::actions::workspaces::in_live_workspace;
use crate::models::{CodeHost, CodeHostState, User, UserKind};
use crate::rules::strip_hidden_characters;
use crate::sync::{Action, Change, record_change};

const PULL_REQUESTS_PER_ISSUE: i64 = 50;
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

pub(crate) async fn github_user_id() -> laravel::Result<Uuid> {
    User::query()
        .filter(User::email.eq("github@service.invalid") & User::kind.eq(UserKind::Service))
        .value(User::id)
        .await?
        .ok_or_else(|| laravel::Error::msg("The GitHub service account is missing."))
}

pub(crate) async fn active_installation(
    workspace_id: Uuid,
    code_host_id: Uuid,
    installation_id: &str,
) -> laravel::Result<bool> {
    CodeHost::query()
        .filter(
            CodeHost::id.eq(code_host_id)
                & CodeHost::workspace_id.eq(workspace_id)
                & CodeHost::installation_id.eq(installation_id)
                & CodeHost::state.eq(CodeHostState::Active)
                & in_live_workspace("code_hosts.workspace_id"),
        )
        .exists()
        .await
}

pub(crate) async fn matching_issue_ids(workspace_id: Uuid, keys: &[String]) -> laravel::Result<Vec<Uuid>> {
    if keys.is_empty() {
        return Ok(Vec::new());
    }

    let keys = Json(keys);
    db::query!(
        "SELECT i.id
         FROM jsonb_array_elements_text({keys}) WITH ORDINALITY AS candidate(key, position)
         JOIN projects p ON p.workspace_id = {workspace_id} AND p.key = split_part(candidate.key, '-', 1)
         JOIN issues i ON i.workspace_id = {workspace_id} AND i.project_id = p.id
            AND i.number = split_part(candidate.key, '-', 2)::integer
         WHERE i.deleted_at IS NULL ORDER BY candidate.position LIMIT {LINK_LIMIT}"
    )
    .select_as::<Uuid>()
    .await
}

pub(crate) async fn close_merged_issue(workspace_id: Uuid, issue_id: Uuid, actor_id: Uuid) -> laravel::Result<()> {
    // Pull request states sync later, so a recorded merge counts while the stored state still says open.
    let target = db::query!(
        "SELECT i.project_id, done.id FROM issues i
         JOIN projects p ON p.id = i.project_id AND p.workspace_id = {workspace_id} AND p.close_on_merge
         JOIN statuses current ON current.id = i.status_id
         JOIN statuses done ON done.project_id = p.id AND done.category = 'completed'
         WHERE i.workspace_id = {workspace_id} AND i.id = {issue_id}
           AND current.category NOT IN ('completed', 'canceled', 'duplicate')
           AND NOT EXISTS (
               SELECT 1 FROM pull_request_issues links
               JOIN pull_requests pr ON pr.id = links.pull_request_id AND pr.workspace_id = {workspace_id}
               JOIN repositories r ON r.id = pr.repository_id AND r.workspace_id = {workspace_id}
               WHERE links.issue_id = i.id AND pr.state IN ('open', 'draft') AND NOT EXISTS (
                   SELECT 1 FROM activity merged
                   WHERE merged.issue_id = i.id AND merged.kind = 'pull_request.merged'
                     AND starts_with(merged.data->>'event_key', concat(r.host_repository_id, ':', pr.number, ':'))
               )
           )
         ORDER BY done.sort_order, done.id LIMIT 1"
    )
    .select_as::<(Uuid, Uuid)>()
    .await?;
    let Some(&(project_id, status_id)) = target.first() else {
        return Ok(());
    };

    let change = IssueChange {
        status_id: Sometimes::Present(status_id),
        ..IssueChange::default()
    };
    update_issue(workspace_id, actor_id, project_id, issue_id, change, &ProjectScope::All).await?;
    Ok(())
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
    record_change(
        tx,
        workspace_id,
        &[Change {
            model: "code_hosts",
            id: code_host_id,
            action: Action::Update,
        }],
    )
    .await?;
    Ok(())
}
