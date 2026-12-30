use std::collections::HashMap;
use std::ops::Range;

use laravel::db;
use laravel::str::Uuid;
use laravel::validation::InvalidInput;
use serde::Serialize;

use crate::actions::pages::search_pages;
use crate::actions::projects::ProjectScope;
use crate::actions::relations::{LightIssue, contains_pattern};

pub const LINKS_PER_BODY: usize = 200;
const MAX_LINKED_CHARS: usize = 100_000;
const LINKED_FROM_RESULTS: i64 = 50;
const PAGE_SUGGESTIONS: usize = 15;
const EPIC_SUGGESTIONS: i64 = 5;
const TITLE_CANDIDATES: usize = 5;
const TITLE_MAX_CHARS: usize = 255;
const BARE_BRACKETS: (&str, &str) = ("[[", "]]");
const ESCAPED_BRACKETS: (&str, &str) = (r"\[\[", r"\]\]");

pub enum LinkSource {
    Page(Uuid),
    Issue(Uuid),
    Comment(Uuid),
    Epic(Uuid),
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkKind {
    Page,
    Epic,
}

#[derive(Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkState {
    Live,
    Trashed,
}

#[derive(Serialize)]
pub struct LinkTarget {
    id: Uuid,
    kind: LinkKind,
    title: String,
    home: String,
    state: LinkState,
}

#[derive(db::FromRow, Serialize)]
pub struct LinkedPage {
    page_id: Uuid,
    title: String,
    icon: Option<String>,
    home: String,
}

#[derive(db::FromRow, Serialize)]
pub struct LinkedEpic {
    epic_id: Uuid,
    title: String,
    home: String,
}

#[derive(Serialize)]
pub struct LinkedFrom {
    pub pages: Vec<LinkedPage>,
    pub issues: Vec<LightIssue>,
    pub epics: Vec<LinkedEpic>,
}

#[derive(db::FromRow)]
struct PageTargetRow {
    page_id: Uuid,
    title: String,
    home: String,
    is_trashed: bool,
}

#[derive(db::FromRow)]
struct EpicTargetRow {
    epic_id: Uuid,
    title: String,
    home: String,
}

#[derive(db::FromRow)]
struct TitleMatch {
    title_key: String,
    matches: i64,
    page_id: Uuid,
}

impl From<PageTargetRow> for LinkTarget {
    fn from(row: PageTargetRow) -> Self {
        Self {
            id: row.page_id,
            kind: LinkKind::Page,
            title: row.title,
            home: row.home,
            state: if row.is_trashed {
                LinkState::Trashed
            } else {
                LinkState::Live
            },
        }
    }
}

impl From<EpicTargetRow> for LinkTarget {
    fn from(row: EpicTargetRow) -> Self {
        Self {
            id: row.epic_id,
            kind: LinkKind::Epic,
            title: row.title,
            home: row.home,
            state: LinkState::Live,
        }
    }
}

pub async fn write_links(workspace_id: Uuid, source: LinkSource, text: &str) -> laravel::Result<()> {
    let (source_page_id, source_issue_id, source_comment_id, source_epic_id) = match source {
        LinkSource::Page(page_id) => (Some(page_id), None, None, None),
        LinkSource::Issue(issue_id) => (None, Some(issue_id), None, None),
        LinkSource::Comment(comment_id) => (None, None, Some(comment_id), None),
        LinkSource::Epic(epic_id) => (None, None, None, Some(epic_id)),
    };
    let limit = LINKS_PER_BODY as i64;

    // The extraction mirrors database/backfills/links.sql; tests/it/links.rs compares the two.
    db::query!(
        r#"WITH deleted AS (
               DELETE FROM links
               WHERE workspace_id = {workspace_id}
                 AND (source_page_id = {source_page_id}::uuid OR source_issue_id = {source_issue_id}::uuid
                      OR source_comment_id = {source_comment_id}::uuid OR source_epic_id = {source_epic_id}::uuid)
           ),
           prose AS (
               SELECT regexp_replace(regexp_replace({text}::text, '```.*?```', '', 'g'), '`[^`\n]*`', '', 'g') AS text
           ),
           candidates AS (
               SELECT m[1] AS kind, m[2] AS ref, NULL::text AS number
               FROM prose, regexp_matches(prose.text, '\[\[(page|issue):([^\[\]\s]+)\]\]', 'g') AS m
               UNION ALL
               SELECT 'key', m[1], m[2]
               FROM prose, regexp_matches(prose.text, '(?:^|[^A-Za-z0-9-])([A-Z][A-Z0-9]{{1,4}})-([1-9][0-9]{{0,8}})(?=$|[^A-Za-z0-9-])', 'g') AS m
           ),
           targets AS (
               SELECT pg.id AS target_page_id, NULL::uuid AS target_issue_id
               FROM candidates c
               JOIN pages pg ON pg.workspace_id = {workspace_id} AND pg.id::text = c.ref
               WHERE c.kind = 'page' AND pg.id IS DISTINCT FROM {source_page_id}::uuid
               UNION
               SELECT NULL::uuid, i.id
               FROM candidates c
               JOIN issues i ON i.workspace_id = {workspace_id} AND i.id::text = c.ref
               WHERE c.kind = 'issue' AND i.id IS DISTINCT FROM {source_issue_id}::uuid
               UNION
               SELECT NULL::uuid, i.id
               FROM candidates c
               JOIN projects p ON p.workspace_id = {workspace_id} AND p.key = c.ref
                JOIN issues i ON i.workspace_id = p.workspace_id AND i.project_id = p.id AND i.number = c.number::int
               WHERE c.kind = 'key' AND i.id IS DISTINCT FROM {source_issue_id}::uuid
           )
           INSERT INTO links (workspace_id, source_page_id, source_issue_id, source_comment_id, source_epic_id,
                              target_page_id, target_issue_id)
           SELECT {workspace_id}, {source_page_id}::uuid, {source_issue_id}::uuid, {source_comment_id}::uuid,
                  {source_epic_id}::uuid, target_page_id, target_issue_id
           FROM targets
           ORDER BY target_page_id, target_issue_id
           LIMIT {limit}"#
    )
    .statement()
    .await?;

    Ok(())
}

pub async fn link_targets(workspace_id: Uuid, ids: &[Uuid]) -> laravel::Result<Vec<LinkTarget>> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }

    let pages = db::query!(
        "SELECT p.id AS page_id, p.title, COALESCE(pr.key, 'wiki') AS home, p.deleted_at IS NOT NULL AS is_trashed \
         FROM pages p \
         LEFT JOIN projects pr ON pr.id = p.project_id \
         WHERE p.workspace_id = {workspace_id} AND p.id IN ({...ids})"
    )
    .select_as::<PageTargetRow>()
    .await?;
    let epics = db::query!(
        "SELECT e.id AS epic_id, e.title, pr.key AS home \
         FROM epics e \
         JOIN projects pr ON pr.id = e.project_id \
         WHERE e.workspace_id = {workspace_id} AND e.deleted_at IS NULL AND e.id IN ({...ids})"
    )
    .select_as::<EpicTargetRow>()
    .await?;

    Ok(pages
        .into_iter()
        .map(LinkTarget::from)
        .chain(epics.into_iter().map(LinkTarget::from))
        .collect())
}

pub async fn search_link_targets(
    workspace_id: Uuid,
    query: &str,
    scope: &ProjectScope,
) -> laravel::Result<Vec<LinkTarget>> {
    let (is_all, project_ids) = scope.sql_args();
    let pattern = contains_pattern(query);
    let limit = EPIC_SUGGESTIONS;

    let pages = search_pages(workspace_id, query, None, scope).await?;
    let epics = db::query!(
        "SELECT e.id AS epic_id, e.title, pr.key AS home \
         FROM epics e \
         JOIN projects pr ON pr.id = e.project_id \
         WHERE e.workspace_id = {workspace_id} AND e.deleted_at IS NULL AND e.title ILIKE {pattern} \
           AND ({is_all} OR e.project_id = ANY(string_to_array({project_ids}, ',')::uuid[])) \
         ORDER BY e.updated_at DESC, e.id \
         LIMIT {limit}"
    )
    .select_as::<EpicTargetRow>()
    .await?;

    Ok(pages
        .into_iter()
        .take(PAGE_SUGGESTIONS)
        .map(|page| LinkTarget {
            id: page.page_id,
            kind: LinkKind::Page,
            title: page.title,
            home: page.home,
            state: LinkState::Live,
        })
        .chain(epics.into_iter().map(LinkTarget::from))
        .collect())
}

pub async fn linked_from(workspace_id: Uuid, page_id: Uuid, scope: &ProjectScope) -> laravel::Result<LinkedFrom> {
    linked_to(workspace_id, Some(page_id), None, scope).await
}

pub async fn mentioned_in(workspace_id: Uuid, issue_id: Uuid, scope: &ProjectScope) -> laravel::Result<LinkedFrom> {
    linked_to(workspace_id, None, Some(issue_id), scope).await
}

async fn linked_to(
    workspace_id: Uuid,
    target_page_id: Option<Uuid>,
    target_issue_id: Option<Uuid>,
    scope: &ProjectScope,
) -> laravel::Result<LinkedFrom> {
    let limit = LINKED_FROM_RESULTS;
    let (is_all, project_ids) = scope.sql_args();

    let pages = db::query!(
        "SELECT p.id AS page_id, p.title, p.icon, COALESCE(pr.key, 'wiki') AS home \
         FROM pages p \
         LEFT JOIN projects pr ON pr.id = p.project_id \
         WHERE p.workspace_id = {workspace_id} AND p.deleted_at IS NULL \
           AND ({is_all} OR p.project_id = ANY(string_to_array({project_ids}, ',')::uuid[])) \
           AND p.id IN (SELECT l.source_page_id FROM links l \
                        WHERE l.workspace_id = {workspace_id} \
                          AND (l.target_page_id = {target_page_id}::uuid OR l.target_issue_id = {target_issue_id}::uuid)) \
         ORDER BY p.updated_at DESC, p.id \
         LIMIT {limit}"
    )
    .select_as::<LinkedPage>()
    .await?;
    let issues = db::query!(
        "SELECT i.id AS issue_id, i.project_id, pr.key || '-' || i.number AS key, i.title, i.status_id, s.category, \
                i.deleted_at \
         FROM issues i \
         JOIN projects pr ON pr.id = i.project_id \
         JOIN statuses s ON s.id = i.status_id \
         WHERE i.workspace_id = {workspace_id} AND i.deleted_at IS NULL \
           AND ({is_all} OR i.project_id = ANY(string_to_array({project_ids}, ',')::uuid[])) \
           AND i.id IS DISTINCT FROM {target_issue_id}::uuid \
           AND i.id IN (SELECT l.source_issue_id FROM links l \
                        WHERE l.workspace_id = {workspace_id} \
                          AND (l.target_page_id = {target_page_id}::uuid OR l.target_issue_id = {target_issue_id}::uuid) \
                        UNION \
                        SELECT c.issue_id FROM links l JOIN comments c ON c.id = l.source_comment_id \
                        WHERE l.workspace_id = {workspace_id} \
                          AND (l.target_page_id = {target_page_id}::uuid OR l.target_issue_id = {target_issue_id}::uuid)) \
         ORDER BY i.created_at DESC, i.id \
         LIMIT {limit}"
    )
    .select_as::<LightIssue>()
    .await?;
    let epics = db::query!(
        "SELECT e.id AS epic_id, e.title, pr.key AS home \
         FROM epics e \
         JOIN projects pr ON pr.id = e.project_id \
         WHERE e.workspace_id = {workspace_id} AND e.deleted_at IS NULL \
           AND ({is_all} OR e.project_id = ANY(string_to_array({project_ids}, ',')::uuid[])) \
           AND e.id IN (SELECT l.source_epic_id FROM links l \
                        WHERE l.workspace_id = {workspace_id} \
                          AND (l.target_page_id = {target_page_id}::uuid OR l.target_issue_id = {target_issue_id}::uuid)) \
         ORDER BY e.updated_at DESC, e.id \
         LIMIT {limit}"
    )
    .select_as::<LinkedEpic>()
    .await?;

    Ok(LinkedFrom { pages, issues, epics })
}

pub async fn resolve_page_titles(
    workspace_id: Uuid,
    text: &str,
    field: &str,
    scope: &ProjectScope,
) -> laravel::Result<String> {
    let spans = title_spans(text, ("[[page:", "]]"));
    if spans.is_empty() {
        return Ok(text.to_owned());
    }
    if spans.len() > LINKS_PER_BODY {
        return Err(InvalidInput::new()
            .with(field, format!("Link at most {LINKS_PER_BODY} pages by title."))
            .into());
    }

    let keys: Vec<String> = spans.iter().map(|span| text[span.clone()].to_lowercase()).collect();
    let found = pages_by_title(workspace_id, &keys, scope).await?;

    let mut resolved = String::with_capacity(text.len());
    let mut copied = 0;
    for (span, key) in spans.iter().zip(&keys) {
        let Some(page_id) = found.get(key).filter(|row| row.matches == 1).map(|row| row.page_id) else {
            return Err(no_single_page(workspace_id, field, &text[span.clone()], scope).await);
        };

        resolved.push_str(&text[copied..span.start]);
        resolved.push_str(&page_id.to_string());
        copied = span.end;
    }
    resolved.push_str(&text[copied..]);

    Ok(resolved)
}

pub async fn link_page_titles(
    workspace_id: Uuid,
    text: &str,
    scope: &ProjectScope,
    field: &str,
) -> laravel::Result<String> {
    let spans = bare_title_spans(text);
    if spans.is_empty() {
        return Ok(text.to_owned());
    }

    let keys: Vec<String> = spans
        .iter()
        .map(|span| {
            let title = text[span.clone()].trim();
            if is_escaped(text, span) {
                unescape(title)
            } else {
                title.to_owned()
            }
            .to_lowercase()
        })
        .collect();
    let found = pages_by_title(workspace_id, &keys, scope).await?;

    let mut linked = String::with_capacity(text.len());
    let mut copied = 0;
    for (span, key) in spans.iter().zip(&keys) {
        let Some(row) = found.get(key).filter(|row| row.matches == 1) else {
            continue;
        };

        let (open, close) = if is_escaped(text, span) {
            ESCAPED_BRACKETS
        } else {
            BARE_BRACKETS
        };
        linked.push_str(&text[copied..span.start - open.len()]);
        linked.push_str(&format!("[[page:{}]]", row.page_id));
        copied = span.end + close.len();
    }
    linked.push_str(&text[copied..]);
    if linked.chars().count() > MAX_LINKED_CHARS {
        return Err(InvalidInput::new()
            .with(field, "Keep it under 100,000 characters once page titles are linked.")
            .into());
    }

    Ok(linked)
}

fn is_escaped(text: &str, span: &Range<usize>) -> bool {
    text[..span.start].ends_with(ESCAPED_BRACKETS.0)
}

// The editor serializes a typed "[[Title]]" as "\[\[Title\]\]", with markdown escapes inside the title too.
fn unescape(title: &str) -> String {
    let mut plain = String::with_capacity(title.len());
    let mut chars = title.chars();
    while let Some(character) = chars.next() {
        if character == '\\' {
            plain.extend(chars.next());
        } else {
            plain.push(character);
        }
    }

    plain
}

async fn pages_by_title(
    workspace_id: Uuid,
    keys: &[String],
    scope: &ProjectScope,
) -> laravel::Result<HashMap<String, TitleMatch>> {
    let (is_all, project_ids) = scope.sql_args();
    let rows = db::query!(
        "SELECT lower(p.title) AS title_key, count(*) AS matches, (array_agg(p.id))[1] AS page_id \
         FROM pages p \
         WHERE p.workspace_id = {workspace_id} AND p.deleted_at IS NULL AND lower(p.title) IN ({...keys}) \
           AND ({is_all} OR p.project_id = ANY(string_to_array({project_ids}, ',')::uuid[])) \
         GROUP BY lower(p.title)"
    )
    .select_as::<TitleMatch>()
    .await?;

    Ok(rows.into_iter().map(|row| (row.title_key.clone(), row)).collect())
}

async fn no_single_page(workspace_id: Uuid, field: &str, title: &str, scope: &ProjectScope) -> laravel::Error {
    let candidates = match search_pages(workspace_id, title, None, scope).await {
        Ok(pages) => pages,
        Err(error) => return error,
    };
    let names: Vec<String> = candidates
        .iter()
        .take(TITLE_CANDIDATES)
        .map(|page| format!("{} ({})", page.title, page.home))
        .collect();
    let mut message = format!("No single page is titled '{title}'.");
    if !names.is_empty() {
        message.push_str(&format!(" Candidates: {}.", names.join(", ")));
    }

    InvalidInput::new().with(field, message).into()
}

fn bare_title_spans(text: &str) -> Vec<Range<usize>> {
    let mut spans: Vec<Range<usize>> = title_spans(text, BARE_BRACKETS)
        .into_iter()
        .chain(title_spans(text, ESCAPED_BRACKETS))
        .collect();
    spans.sort_by_key(|span| span.start);

    spans
        .into_iter()
        .filter(|span| {
            let title = &text[span.clone()];
            !title.contains(':') || title.contains(char::is_whitespace)
        })
        .take(LINKS_PER_BODY)
        .collect()
}

fn title_spans(text: &str, (opener, closer): (&str, &str)) -> Vec<Range<usize>> {
    let mut spans = Vec::new();
    let mut at = 0;

    while at < text.len() {
        let rest = &text[at..];

        if let Some(length) = code_length(rest) {
            at += length;
        } else if let Some(length) = rest
            .strip_prefix(opener)
            .and_then(|after_open| title_length(after_open, closer))
        {
            let start = at + opener.len();
            spans.push(start..start + length);
            at = start + length;
        } else {
            at += rest.chars().next().map_or(1, char::len_utf8);
        }
    }

    spans
}

fn code_length(rest: &str) -> Option<usize> {
    let fence = if rest.starts_with("```") { "```" } else { "`" };
    let inner = rest.strip_prefix(fence)?;
    let end = inner.find(fence)?;
    if fence == "`" && inner[..end].contains('\n') {
        return None;
    }

    Some(fence.len() * 2 + end)
}

fn title_length(after_open: &str, closer: &str) -> Option<usize> {
    let window = after_open
        .char_indices()
        .nth(TITLE_MAX_CHARS + closer.len())
        .map_or(after_open.len(), |(index, _)| index);
    let end = after_open[..window].find(closer)?;
    let title = &after_open[..end];
    let is_title = !title.is_empty()
        && title.chars().count() <= TITLE_MAX_CHARS
        && !title.contains(['[', ']', '\n'])
        && title.parse::<Uuid>().is_err();

    is_title.then_some(end)
}
