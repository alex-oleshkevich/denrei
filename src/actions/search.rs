use std::collections::HashMap;

use laravel::db;
use laravel::str::Uuid;
use serde::Serialize;

use crate::actions::links::{LinkedEpic, LinkedPage};
use crate::actions::pages::search_tsquery;
use crate::actions::projects::find_project_by_key;
use crate::actions::relations::{LightIssue, SEARCH_QUERY_CHARS, contains_pattern};

const RESULTS_PER_KIND: i64 = 5;
const PROJECT_KEY_MIN_CHARS: usize = 2;
const PROJECT_KEY_MAX_CHARS: usize = 5;
const MATCH_MARK: char = '\u{1}';
// A phone row shows about 45 characters, so the matched word must start well inside them.
const SNIPPET_LEAD_CHARS: usize = 24;
const SNIPPET_CHARS: usize = 160;

#[derive(Serialize)]
pub struct SearchResults {
    issues: Vec<IssueHit>,
    epics: Vec<LinkedEpic>,
    pages: Vec<LinkedPage>,
    sessions: Vec<SessionHit>,
    releases: Vec<ReleaseHit>,
}

#[derive(Serialize)]
pub struct IssueHit {
    #[serde(flatten)]
    issue: LightIssue,
    text_match: Option<TextMatch>,
}

#[derive(Serialize)]
pub struct TextMatch {
    comment_id: Option<Uuid>,
    snippet: String,
}

#[derive(db::FromRow)]
struct TextMatchRow {
    issue_id: Uuid,
    comment_id: Option<Uuid>,
    snippet: String,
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

        let mut issues = db::query!(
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
        .await?
        .into_iter()
        .map(|issue| IssueHit { issue, text_match: None })
        .collect::<Vec<_>>();

        let room = limit - issues.len() as i64;
        if let Some(tsquery) = issue_text_query(&query).filter(|_| room > 0) {
            let hits = text_hits(workspace_id, &query, &tsquery, &issues, room).await?;
            issues.extend(hits);
        }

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

async fn text_hits(
    workspace_id: Uuid,
    query: &str,
    tsquery: &str,
    found: &[IssueHit],
    limit: i64,
) -> laravel::Result<Vec<IssueHit>> {
    // A one-word title match is a substring match, already found; skipping the title vector keeps common words fast.
    let is_phrase = !query.chars().all(char::is_alphanumeric);
    let mut found_ids: Vec<String> = found.iter().map(|hit| hit.issue.issue_id.to_string()).collect();
    let excluded = found_ids.join(",");
    let mut issues = db::query!(
        "SELECT i.id AS issue_id, i.project_id, p.key || '-' || i.number AS key, i.title, i.status_id, s.category, i.deleted_at \
         FROM issues i \
         JOIN projects p ON p.id = i.project_id \
         JOIN statuses s ON s.id = i.status_id \
         WHERE i.workspace_id = {workspace_id} AND i.deleted_at IS NULL \
           AND (to_tsvector('simple', coalesce(i.title, '')) || to_tsvector('simple', coalesce(i.description, ''))) @@ to_tsquery('simple', {tsquery}) \
           AND i.id <> ALL(string_to_array({excluded}, ',')::uuid[]) \
         ORDER BY ({is_phrase} AND to_tsvector('simple', i.title) @@ to_tsquery('simple', {tsquery})) DESC, i.updated_at DESC, i.id \
         LIMIT {limit}"
    )
    .select_as::<LightIssue>()
    .await?;

    let room = limit - issues.len() as i64;
    if room > 0 {
        found_ids.extend(issues.iter().map(|issue| issue.issue_id.to_string()));
        let excluded = found_ids.join(",");
        // ANY(ARRAY(..)) keeps the comment index in use; with IN, LIMIT can make the planner test every issue's comments.
        let commented = db::query!(
            "SELECT i.id AS issue_id, i.project_id, p.key || '-' || i.number AS key, i.title, i.status_id, s.category, i.deleted_at \
             FROM issues i \
             JOIN projects p ON p.id = i.project_id \
             JOIN statuses s ON s.id = i.status_id \
             WHERE i.workspace_id = {workspace_id} AND i.deleted_at IS NULL \
               AND i.id = ANY(ARRAY(SELECT issue_id FROM comments \
                                    WHERE workspace_id = {workspace_id} AND deleted_at IS NULL \
                                      AND to_tsvector('simple', coalesce(body, '')) @@ to_tsquery('simple', {tsquery}))) \
               AND i.id <> ALL(string_to_array({excluded}, ',')::uuid[]) \
             ORDER BY i.updated_at DESC, i.id \
             LIMIT {room}"
        )
        .select_as::<LightIssue>()
        .await?;
        issues.extend(commented);
    }

    let issue_ids: Vec<Uuid> = issues.iter().map(|issue| issue.issue_id).collect();
    let mut matches = text_matches(workspace_id, &issue_ids, tsquery).await?;

    Ok(issues
        .into_iter()
        .map(|issue| IssueHit {
            text_match: matches.remove(&issue.issue_id),
            issue,
        })
        .collect())
}

pub fn issue_text_query(query: &str) -> Option<String> {
    if issue_key(query, None).is_some() {
        return None;
    }

    search_tsquery(query)
}

// An IN over a UNION ALL lets both GIN indexes answer; each expression must equal its index expression.
pub fn has_text(workspace_id: Uuid, tsquery: &str) -> db::Condition {
    db::raw!(
        "issues.id IN (SELECT i.id FROM issues i \
         WHERE i.workspace_id = {workspace_id} \
           AND (to_tsvector('simple', coalesce(i.title, '')) || to_tsvector('simple', coalesce(i.description, ''))) @@ to_tsquery('simple', {tsquery}) \
         UNION ALL \
         SELECT c.issue_id FROM comments c \
         WHERE c.workspace_id = {workspace_id} AND c.deleted_at IS NULL \
           AND to_tsvector('simple', coalesce(c.body, '')) @@ to_tsquery('simple', {tsquery}))"
    )
    .into()
}

// An issue whose title alone matches needs no snippet. Links become their label before marks and tags are removed.
pub async fn text_matches(
    workspace_id: Uuid,
    issue_ids: &[Uuid],
    tsquery: &str,
) -> laravel::Result<HashMap<Uuid, TextMatch>> {
    let issue_ids = issue_ids.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",");
    let links = r"!?\[([^][]*)\]\((?:[^()]|\([^()]*\))*\)";
    let marks = r"\[\[[a-z]+:[^]]*\]\]|\(?file:[0-9a-fA-F-]{36}\)?|</?[a-zA-Z][^>]*>";
    let options = format!("HighlightAll=true, StartSel=\"{MATCH_MARK}\", StopSel=\"\"");
    let rows = db::query!(
        "SELECT i.id AS issue_id, c.id AS comment_id, \
                ts_headline('simple', \
                            translate(regexp_replace(regexp_replace(COALESCE(c.body, i.description), {links}, '\\1', 'g'), \
                                                     {marks}, ' ', 'g'), '*`', ''), \
                            to_tsquery('simple', {tsquery}), {options}) AS snippet \
         FROM issues i \
         CROSS JOIN LATERAL (SELECT (to_tsvector('simple', coalesce(i.title, '')) || to_tsvector('simple', coalesce(i.description, ''))) \
                                    @@ to_tsquery('simple', {tsquery}) AS in_description) d \
         LEFT JOIN LATERAL (SELECT id, body FROM comments \
                            WHERE issue_id = i.id AND workspace_id = i.workspace_id AND deleted_at IS NULL \
                              AND NOT d.in_description \
                              AND to_tsvector('simple', coalesce(body, '')) @@ to_tsquery('simple', {tsquery}) \
                            ORDER BY created_at DESC, id LIMIT 1) c ON true \
         WHERE i.workspace_id = {workspace_id} AND i.id = ANY(string_to_array({issue_ids}, ',')::uuid[]) \
           AND NOT to_tsvector('simple', i.title) @@ to_tsquery('simple', {tsquery}) \
           AND (d.in_description OR c.id IS NOT NULL)"
    )
    .select_as::<TextMatchRow>()
    .await?;

    Ok(rows
        .into_iter()
        .map(|row| {
            let text_match = TextMatch {
                comment_id: row.comment_id,
                snippet: snippet(&row.snippet),
            };

            (row.issue_id, text_match)
        })
        .collect())
}

fn snippet(marked: &str) -> String {
    let words: Vec<&str> = marked.split_whitespace().collect();
    let mut start = words.iter().position(|word| word.contains(MATCH_MARK)).unwrap_or(0);
    let mut lead_chars = 0;
    while start > 0 && lead_chars + words[start - 1].chars().count() < SNIPPET_LEAD_CHARS {
        lead_chars += words[start - 1].chars().count() + 1;
        start -= 1;
    }

    let text = words[start..].join(" ").replace(MATCH_MARK, "");
    let text = text.trim_start_matches(['#', '>', '*', '+', '-', ' ']);
    let cut = if start > 0 { "…" } else { "" };

    cut.chars().chain(text.chars().take(SNIPPET_CHARS)).collect()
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
