use laravel::db;
use laravel::str::Uuid;
use serde::Serialize;

use crate::actions::links::{LinkedEpic, LinkedPage};
use crate::actions::projects::find_project_by_key;
use crate::actions::relations::{LightIssue, SEARCH_QUERY_CHARS, contains_pattern};

const RESULTS_PER_KIND: i64 = 5;
const PROJECT_KEY_MIN_CHARS: usize = 2;
const PROJECT_KEY_MAX_CHARS: usize = 5;

#[derive(Serialize)]
pub struct SearchResults {
    issues: Vec<LightIssue>,
    epics: Vec<LinkedEpic>,
    pages: Vec<LinkedPage>,
    sessions: Vec<SessionHit>,
    releases: Vec<ReleaseHit>,
}

#[derive(db::FromRow, Serialize)]
struct ReleaseHit {
    release_id: Uuid,
    version: String,
    name: Option<String>,
    home: String,
}

#[derive(db::FromRow, Serialize)]
pub struct SessionHit {
    session_id: Uuid,
    title: String,
    project_key: Option<String>,
}

pub async fn search_workspace(
    workspace_id: Uuid,
    query: &str,
    project_key: Option<&str>,
) -> laravel::Result<SearchResults> {
    let query: String = query.chars().take(SEARCH_QUERY_CHARS).collect();
    let pattern = contains_pattern(&query);
    let limit = RESULTS_PER_KIND;

    let (key_project_id, number) = match issue_key(&query, project_key) {
        Some((key, number)) => (
            find_project_by_key(workspace_id, &key).await?.map(|project| project.id),
            Some(number),
        ),
        None => (None, None),
    };

    db::transaction(async |_tx| {
        // The framework caches prepared statements; a generic plan would scan the trigram index of every workspace.
        db::query!("SET LOCAL plan_cache_mode = force_custom_plan")
            .statement()
            .await?;

        let issues = db::query!(
            "SELECT i.id AS issue_id, i.project_id, p.key || '-' || i.number AS key, i.title, i.status_id, s.category, i.deleted_at \
             FROM issues i \
             JOIN projects p ON p.id = i.project_id \
             JOIN statuses s ON s.id = i.status_id \
             WHERE i.workspace_id = {workspace_id} AND i.deleted_at IS NULL \
               AND ((i.project_id = {key_project_id}::uuid AND i.number = {number}::int) OR i.title ILIKE {pattern}) \
             ORDER BY (i.project_id = {key_project_id}::uuid AND i.number = {number}::int) IS TRUE DESC, \
                      starts_with(lower(i.title), lower({query})) DESC, i.updated_at DESC, i.id \
             LIMIT {limit}"
        )
        .select_as::<LightIssue>()
        .await?;
        let epics = db::query!(
            "SELECT e.id AS epic_id, e.title, pr.key AS home \
             FROM epics e \
             JOIN projects pr ON pr.id = e.project_id \
             WHERE e.workspace_id = {workspace_id} AND pr.workspace_id = {workspace_id} \
               AND e.deleted_at IS NULL AND e.title ILIKE {pattern} \
             ORDER BY starts_with(lower(e.title), lower({query})) DESC, e.updated_at DESC, e.id \
             LIMIT {limit}"
        )
        .select_as::<LinkedEpic>()
        .await?;
        let pages = db::query!(
            "SELECT p.id AS page_id, p.title, p.icon, COALESCE(pr.key, 'wiki') AS home \
             FROM pages p \
             LEFT JOIN projects pr ON pr.id = p.project_id \
             WHERE p.workspace_id = {workspace_id} AND p.deleted_at IS NULL AND p.title ILIKE {pattern} \
             ORDER BY starts_with(lower(p.title), lower({query})) DESC, p.updated_at DESC, p.id \
             LIMIT {limit}"
        )
        .select_as::<LinkedPage>()
        .await?;
        let sessions = db::query!(
            "SELECT s.id AS session_id, s.title, pr.key AS project_key \
             FROM agent_sessions s \
             LEFT JOIN projects pr ON pr.id = s.project_id \
             WHERE s.workspace_id = {workspace_id} AND s.title ILIKE {pattern} \
             ORDER BY starts_with(lower(s.title), lower({query})) DESC, s.last_activity_at DESC, s.id \
             LIMIT {limit}"
        )
        .select_as::<SessionHit>()
        .await?;

        let releases = db::query!(
            "SELECT r.id AS release_id, r.version, r.name, p.key AS home
             FROM releases r JOIN projects p ON p.id = r.project_id
             WHERE r.workspace_id = {workspace_id} AND r.deleted_at IS NULL
               AND (r.version ILIKE {pattern} OR r.name ILIKE {pattern})
             ORDER BY starts_with(lower(r.version), lower({query})) DESC, r.updated_at DESC, r.id
             LIMIT {limit}"
        )
        .select_as::<ReleaseHit>()
        .await?;

        Ok(SearchResults {
            issues,
            epics,
            pages,
            sessions,
            releases,
        })
    })
    .await
}

fn issue_key(query: &str, project_key: Option<&str>) -> Option<(String, i32)> {
    let (key, number) = match query.trim().split_once('-') {
        Some((key, number)) => (key, number),
        None => (project_key?, query.trim()),
    };

    let key_chars = key.chars().count();
    let is_key = (PROJECT_KEY_MIN_CHARS..=PROJECT_KEY_MAX_CHARS).contains(&key_chars)
        && key.starts_with(|first: char| first.is_ascii_alphabetic())
        && key.chars().all(|character| character.is_ascii_alphanumeric());
    let is_number = !number.is_empty() && number.chars().all(|character| character.is_ascii_digit());
    if !is_key || !is_number {
        return None;
    }

    Some((key.to_uppercase(), number.parse().ok()?))
}
