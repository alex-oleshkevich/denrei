use laravel::db::{self, AnyTransaction, Condition};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;
use unicode_segmentation::UnicodeSegmentation;

use crate::actions::epics::find_epic_in_project;
use crate::actions::files::claim_page_files;
use crate::actions::links::{LinkSource, link_page_titles, write_links};
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::actions::relations::SEARCH_QUERY_CHARS;
use crate::models::{Hue, Page};
use crate::sync::{Action, Change, record_change};

const TRASHED_PAGE_RETENTION_DAYS: i64 = 30;
const BLANK_PAGE_MAX_AGE_HOURS: i64 = 1;
const PAGES_PER_LIST: i64 = 1000;
const PAGE_SEARCH_RESULTS: i64 = 20;
const SEARCH_TERMS: usize = 8;
const SEARCH_MIN_WORD_CHARS: usize = 2;
const SEARCH_RANK_WINDOW: i64 = 200;
const ICON_MAX_CHARS: usize = 16;
const COMBINING_KEYCAP: char = '\u{20E3}';

#[derive(db::FromRow, Serialize)]
pub struct PageSummary {
    pub page_id: Uuid,
    project_id: Option<Uuid>,
    pub home: String,
    is_index: bool,
    pub title: String,
    icon: Option<String>,
    pub version: i32,
    author_id: Uuid,
    created_at: Timestamp,
    updated_at: Timestamp,
    deleted_at: Option<Timestamp>,
}

#[derive(db::FromRow, Serialize)]
pub struct PageEpic {
    epic_id: Uuid,
    project_id: Uuid,
    home: String,
    title: String,
    hue: Hue,
}

#[derive(Serialize)]
pub struct PageDetail {
    #[serde(flatten)]
    page: PageSummary,
    body: Option<String>,
    discardable: bool,
    epics: Vec<PageEpic>,
}

#[derive(Serialize)]
pub struct PageConflict {
    message: &'static str,
    version: i32,
    body: String,
}

impl From<Page> for PageConflict {
    fn from(page: Page) -> Self {
        Self {
            message: "This page changed since you opened it.",
            version: page.version,
            body: page.body,
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewPage {
    pub project_id: Option<Uuid>,
    #[validate(max_length(255))]
    pub title: Option<String>,
    #[validate(max_length(100000))]
    pub body: Option<String>,
    pub icon: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct PageChange {
    #[validate(required, max_length(255))]
    pub title: Sometimes<String>,
    pub icon: Sometimes<Option<String>>,
    #[validate(max_length(100000))]
    pub body: Sometimes<String>,
    pub base_version: Option<i32>,
    pub project_id: Sometimes<Option<Uuid>>,
}

pub enum PageWrite {
    Saved(Page),
    Conflict(Page),
}

pub async fn find_page(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<Option<Page>> {
    Page::first_where(Page::workspace_id.eq(workspace_id) & Page::id.eq(page_id)).await
}

async fn require_page(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<Page> {
    find_page(workspace_id, page_id)
        .await?
        .ok_or_else(|| laravel::abort(404))
}

async fn record_page_change(
    tx: &mut AnyTransaction<'_>,
    workspace_id: Uuid,
    page_id: Uuid,
    action: Action,
) -> laravel::Result<()> {
    let changes = [Change {
        model: "pages",
        id: page_id,
        action,
    }];
    record_change(tx, workspace_id, &changes).await?;

    Ok(())
}

pub async fn page_summaries(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    trashed: bool,
) -> laravel::Result<Vec<PageSummary>> {
    let limit = PAGES_PER_LIST;

    match (project_id, trashed) {
        (Some(project_id), false) => {
            db::query!(
                "SELECT p.id AS page_id, p.project_id, COALESCE(pr.key, 'wiki') AS home, p.is_index, p.title, p.icon, \
                        p.version, p.author_id, p.created_at, p.updated_at, p.deleted_at \
                 FROM pages p \
                 LEFT JOIN projects pr ON pr.id = p.project_id \
                 WHERE p.workspace_id = {workspace_id} AND p.project_id = {project_id} AND p.deleted_at IS NULL \
                 ORDER BY p.updated_at DESC, p.id \
                 LIMIT {limit}"
            )
            .select_as::<PageSummary>()
            .await
        }
        (None, false) => {
            db::query!(
                "SELECT p.id AS page_id, p.project_id, COALESCE(pr.key, 'wiki') AS home, p.is_index, p.title, p.icon, \
                        p.version, p.author_id, p.created_at, p.updated_at, p.deleted_at \
                 FROM pages p \
                 LEFT JOIN projects pr ON pr.id = p.project_id \
                 WHERE p.workspace_id = {workspace_id} AND p.project_id IS NULL AND p.deleted_at IS NULL \
                 ORDER BY p.updated_at DESC, p.id \
                 LIMIT {limit}"
            )
            .select_as::<PageSummary>()
            .await
        }
        (_, true) => {
            db::query!(
                "SELECT p.id AS page_id, p.project_id, COALESCE(pr.key, 'wiki') AS home, p.is_index, p.title, p.icon, \
                        p.version, p.author_id, p.created_at, p.updated_at, p.deleted_at \
                 FROM pages p \
                 LEFT JOIN projects pr ON pr.id = p.project_id \
                 WHERE p.workspace_id = {workspace_id} AND p.project_id IS NOT DISTINCT FROM {project_id}::uuid \
                   AND p.deleted_at IS NOT NULL \
                 ORDER BY p.deleted_at DESC, p.id \
                 LIMIT {limit}"
            )
            .select_as::<PageSummary>()
            .await
        }
    }
}

pub async fn page_summary(workspace_id: Uuid, page: &Page) -> laravel::Result<PageSummary> {
    let home = match page.project_id {
        Some(project_id) => {
            find_project(workspace_id, project_id)
                .await?
                .ok_or_else(|| laravel::abort(404))?
                .key
        }
        None => "wiki".to_string(),
    };

    Ok(PageSummary {
        page_id: page.id,
        project_id: page.project_id,
        home,
        is_index: page.is_index,
        title: page.title.clone(),
        icon: page.icon.clone(),
        version: page.version,
        author_id: page.author_id,
        created_at: page.created_at,
        updated_at: page.updated_at,
        deleted_at: page.deleted_at,
    })
}

pub async fn page_detail(workspace_id: Uuid, page: &Page, known_version: Option<i32>) -> laravel::Result<PageDetail> {
    let page_id = page.id;
    let epics = db::query!(
        "SELECT e.id AS epic_id, e.project_id, pr.key AS home, e.title, e.hue \
         FROM epic_pages ep \
         JOIN epics e ON e.id = ep.epic_id \
         JOIN projects pr ON pr.id = e.project_id \
         WHERE ep.page_id = {page_id} AND ep.workspace_id = {workspace_id} \
         ORDER BY ep.created_at, e.id"
    )
    .select_as::<PageEpic>()
    .await?;
    let is_known = known_version == Some(page.version);

    Ok(PageDetail {
        page: page_summary(workspace_id, page).await?,
        body: (!is_known).then(|| page.body.clone()),
        discardable: page.discardable,
        epics,
    })
}

async fn find_index_page(workspace_id: Uuid, project_id: Option<Uuid>) -> laravel::Result<Option<Page>> {
    Page::first_where(Page::workspace_id.eq(workspace_id) & Page::project_id.eq(project_id) & Page::is_index.eq(true))
        .await
}

fn is_one_emoji(icon: &str) -> bool {
    let Some(first) = icon.chars().next() else {
        return false;
    };
    let starts_an_emoji = match first {
        '#' | '*' | '0'..='9' => icon.ends_with(COMBINING_KEYCAP),
        '\u{A9}' | '\u{AE}' | '\u{203C}' | '\u{2049}' | '\u{3030}' | '\u{303D}' | '\u{3297}' | '\u{3299}' => true,
        '\u{2122}'..='\u{2BFF}' | '\u{1F000}'..='\u{1FAFF}' => true,
        _ => false,
    };

    starts_an_emoji && icon.chars().count() <= ICON_MAX_CHARS && icon.graphemes(true).count() == 1
}

fn ensure_icon(icon: Option<&str>) -> laravel::Result<()> {
    if icon.is_some_and(|icon| !is_one_emoji(icon)) {
        return Err(InvalidInput::new().with("icon", "Pick one emoji.").into());
    }

    Ok(())
}

async fn ensure_project_exists(workspace_id: Uuid, project_id: Option<Uuid>) -> laravel::Result<()> {
    if let Some(project_id) = project_id
        && find_project(workspace_id, project_id).await?.is_none()
    {
        return Err(InvalidInput::new()
            .with("project_id", "This project does not exist.")
            .into());
    }

    Ok(())
}

pub async fn index_page(workspace_id: Uuid, user_id: Uuid, project_id: Option<Uuid>) -> laravel::Result<Page> {
    if let Some(page) = find_index_page(workspace_id, project_id).await? {
        return Ok(page);
    }

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        if let Some(project_id) = project_id {
            find_project(workspace_id, project_id)
                .await?
                .ok_or_else(|| laravel::abort(404))?;
        }
        let now = laravel::now().timestamp();
        let inserted = db::query!(
            "INSERT INTO pages (id, workspace_id, project_id, is_index, title, author_id, created_at, updated_at) \
             VALUES (gen_random_uuid(), {workspace_id}, {project_id}, true, 'Overview', {user_id}, {now}, {now}) \
             ON CONFLICT (workspace_id, project_id) WHERE is_index DO NOTHING \
             RETURNING id"
        )
        .scalar::<Uuid>()
        .await?;
        let page = find_index_page(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if inserted.is_some() {
            record_page_change(tx, workspace_id, page.id, Action::Insert).await?;
        }

        Ok(page)
    })
    .await
}

pub async fn create_page(
    workspace_id: Uuid,
    user_id: Uuid,
    input: NewPage,
    discardable: bool,
) -> laravel::Result<Page> {
    let title = input.title.as_deref().unwrap_or("Untitled");
    if title.is_empty() {
        return Err(InvalidInput::new().with("title", "Give the page a title.").into());
    }
    ensure_icon(input.icon.as_deref())?;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        ensure_project_exists(workspace_id, input.project_id).await?;
        let body = link_page_titles(workspace_id, input.body.as_deref().unwrap_or_default()).await?;

        let page = create!(Page {
            workspace_id: workspace_id,
            project_id: input.project_id,
            is_index: false,
            title: title,
            icon: input.icon.as_deref(),
            body: body.as_str(),
            version: 1,
            discardable: discardable,
            author_id: user_id,
        })
        .await?;
        if !page.body.is_empty() {
            claim_page_files(workspace_id, user_id, &page).await?;
            write_links(workspace_id, LinkSource::Page(page.id), &page.body).await?;
        }
        record_page_change(tx, workspace_id, page.id, Action::Insert).await?;

        Ok(page)
    })
    .await
}

pub async fn update_page(
    workspace_id: Uuid,
    user_id: Uuid,
    page_id: Uuid,
    change: PageChange,
) -> laravel::Result<PageWrite> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut page = require_page(workspace_id, page_id).await?;
        if page.deleted_at.is_some() {
            return Err(InvalidInput::new().with("page", "This page is in the trash.").into());
        }

        let mut version = page.version;
        let body = match change.body.present() {
            Some(body) => {
                let base_version = change.base_version.ok_or_else(|| {
                    InvalidInput::new().with("base_version", "Send the version this change is based on.")
                })?;
                if base_version != page.version {
                    return Ok(PageWrite::Conflict(page));
                }
                let body = link_page_titles(workspace_id, body).await?;
                if body != page.body {
                    version += 1;
                }
                body
            }
            None => page.body.clone(),
        };
        let title = change.title.present().unwrap_or(&page.title).clone();
        let icon = change.icon.present().unwrap_or(&page.icon).clone();
        if change.icon.present().is_some() {
            ensure_icon(icon.as_deref())?;
        }
        let project_id = change.project_id.present().copied().unwrap_or(page.project_id);
        if project_id != page.project_id {
            if page.is_index {
                return Err(InvalidInput::new()
                    .with("project_id", "The index page cannot be moved or trashed.")
                    .into());
            }
            ensure_project_exists(workspace_id, project_id).await?;
        }

        let is_body_changed = version != page.version;

        update!(page {
            title,
            icon,
            body,
            version,
            project_id,
            discardable: false
        })
        .await?;
        if is_body_changed {
            claim_page_files(workspace_id, user_id, &page).await?;
            write_links(workspace_id, LinkSource::Page(page.id), &page.body).await?;
        }
        record_page_change(tx, workspace_id, page.id, Action::Update).await?;

        Ok(PageWrite::Saved(page))
    })
    .await
}

pub async fn trash_page(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut page = require_page(workspace_id, page_id).await?;
        if page.is_index {
            return Err(InvalidInput::new()
                .with("page", "The index page cannot be moved or trashed.")
                .into());
        }
        if page.deleted_at.is_some() {
            return Ok(());
        }

        let deleted_at = Some(laravel::now().timestamp());
        update!(page { deleted_at }).await?;
        record_page_change(tx, workspace_id, page.id, Action::Update).await
    })
    .await
}

pub async fn restore_page(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<Page> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut page = require_page(workspace_id, page_id).await?;
        if page.deleted_at.is_none() {
            return Ok(page);
        }

        let deleted_at: Option<Timestamp> = None;
        update!(page { deleted_at }).await?;
        record_page_change(tx, workspace_id, page.id, Action::Update).await?;

        Ok(page)
    })
    .await
}

pub async fn delete_page_forever(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let page = require_page(workspace_id, page_id).await?;
        if page.deleted_at.is_none() {
            return Err(InvalidInput::new()
                .with("page", "Move the page to the trash first.")
                .into());
        }

        Page::query().filter(Page::id.eq(page.id)).delete().await?;
        record_page_change(tx, workspace_id, page.id, Action::Delete).await
    })
    .await
}

pub async fn discard_page(workspace_id: Uuid, user_id: Uuid, page_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let page = require_page(workspace_id, page_id).await?;
        let is_blank = page.discardable
            && page.author_id == user_id
            && page.title == "Untitled"
            && page.body.is_empty()
            && page.icon.is_none();
        if !is_blank {
            return Ok(());
        }

        Page::query().filter(Page::id.eq(page.id)).delete().await?;
        record_page_change(tx, workspace_id, page.id, Action::Delete).await
    })
    .await
}

fn is_trash_expired() -> Condition {
    let cutoff = laravel::now().minus(TRASHED_PAGE_RETENTION_DAYS.days()).timestamp();

    Page::deleted_at.lt(cutoff)
}

fn is_blank_page_expired() -> Condition {
    let cutoff = laravel::now().minus(BLANK_PAGE_MAX_AGE_HOURS.hours()).timestamp();

    Page::discardable.eq(true) & Page::created_at.lt(cutoff)
}

pub async fn purge_trashed_pages() -> laravel::Result<()> {
    delete_expired_pages(is_trash_expired).await
}

pub async fn discard_blank_pages() -> laravel::Result<()> {
    delete_expired_pages(is_blank_page_expired).await
}

async fn delete_expired_pages(is_expired: fn() -> Condition) -> laravel::Result<()> {
    let mut workspace_ids = Page::query().filter(is_expired()).pluck(Page::workspace_id).await?;
    workspace_ids.sort();
    workspace_ids.dedup();

    for workspace_id in workspace_ids {
        db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            let expired = Page::query()
                .filter(Page::workspace_id.eq(workspace_id) & is_expired())
                .pluck(Page::id)
                .await?;
            if expired.is_empty() {
                return Ok(());
            }

            Page::query().filter(Page::id.is_in(&expired)).delete().await?;
            let changes: Vec<Change> = expired
                .into_iter()
                .map(|page_id| Change {
                    model: "pages",
                    id: page_id,
                    action: Action::Delete,
                })
                .collect();
            record_change(tx, workspace_id, &changes).await?;

            Ok(())
        })
        .await?;
    }

    Ok(())
}

fn search_tsquery(query: &str) -> Option<String> {
    let terms: Vec<String> = query
        .chars()
        .take(SEARCH_QUERY_CHARS)
        .collect::<String>()
        .split(|character: char| !character.is_alphanumeric())
        .filter(|word| word.chars().count() >= SEARCH_MIN_WORD_CHARS)
        .take(SEARCH_TERMS)
        .map(|word| format!("{word}:*"))
        .collect();

    (!terms.is_empty()).then(|| terms.join(" & "))
}

pub async fn search_pages(
    workspace_id: Uuid,
    query: &str,
    home: Option<Option<Uuid>>,
) -> laravel::Result<Vec<PageSummary>> {
    let is_home_filtered = home.is_some();
    let project_id = home.flatten();
    let limit = PAGE_SEARCH_RESULTS;

    let Some(tsquery) = search_tsquery(query) else {
        return db::query!(
            "SELECT p.id AS page_id, p.project_id, COALESCE(pr.key, 'wiki') AS home, p.is_index, p.title, p.icon, \
                    p.version, p.author_id, p.created_at, p.updated_at, p.deleted_at \
             FROM pages p \
             LEFT JOIN projects pr ON pr.id = p.project_id \
             WHERE p.workspace_id = {workspace_id} AND p.deleted_at IS NULL \
               AND (NOT {is_home_filtered} OR p.project_id IS NOT DISTINCT FROM {project_id}::uuid) \
             ORDER BY p.updated_at DESC, p.id \
             LIMIT {limit}"
        )
        .select_as::<PageSummary>()
        .await;
    };
    let window = SEARCH_RANK_WINDOW;

    db::query!(
        "WITH hits AS ( \
             SELECT p.id, p.project_id, p.is_index, p.title, p.body, p.icon, p.version, p.author_id, p.created_at, \
                    p.updated_at, p.deleted_at \
             FROM pages p \
             WHERE p.workspace_id = {workspace_id} AND p.deleted_at IS NULL \
               AND (NOT {is_home_filtered} OR p.project_id IS NOT DISTINCT FROM {project_id}::uuid) \
               AND (setweight(to_tsvector('simple', p.title), 'A') || setweight(to_tsvector('simple', p.body), 'B')) \
                   @@ to_tsquery('simple', {tsquery}) \
             ORDER BY p.updated_at DESC \
             LIMIT {window}) \
         SELECT h.id AS page_id, h.project_id, COALESCE(pr.key, 'wiki') AS home, h.is_index, h.title, h.icon, \
                h.version, h.author_id, h.created_at, h.updated_at, h.deleted_at \
         FROM hits h \
         LEFT JOIN projects pr ON pr.id = h.project_id \
         ORDER BY ts_rank(setweight(to_tsvector('simple', h.title), 'A') || setweight(to_tsvector('simple', h.body), 'B'), \
                          to_tsquery('simple', {tsquery})) DESC, h.updated_at DESC, h.id \
         LIMIT {limit}"
    )
    .select_as::<PageSummary>()
    .await
}

pub async fn favorite_pages(workspace_id: Uuid, user_id: Uuid) -> laravel::Result<Vec<PageSummary>> {
    let limit = PAGES_PER_LIST;

    db::query!(
        "SELECT p.id AS page_id, p.project_id, COALESCE(pr.key, 'wiki') AS home, p.is_index, p.title, p.icon, \
                p.version, p.author_id, p.created_at, p.updated_at, p.deleted_at \
         FROM page_favorites f \
         JOIN pages p ON p.id = f.page_id \
         LEFT JOIN projects pr ON pr.id = p.project_id \
         WHERE f.workspace_id = {workspace_id} AND f.user_id = {user_id} AND p.workspace_id = {workspace_id} \
           AND p.deleted_at IS NULL \
         ORDER BY f.created_at, p.id \
         LIMIT {limit}"
    )
    .select_as::<PageSummary>()
    .await
}

pub async fn set_favorite(workspace_id: Uuid, user_id: Uuid, page_id: Uuid, is_favorite: bool) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        require_page(workspace_id, page_id).await?;

        let action = if is_favorite {
            let now = laravel::now().timestamp();
            db::query!(
                "INSERT INTO page_favorites (user_id, page_id, workspace_id, created_at) \
                 VALUES ({user_id}, {page_id}, {workspace_id}, {now}) ON CONFLICT DO NOTHING"
            )
            .statement()
            .await?;
            Action::Insert
        } else {
            db::query!("DELETE FROM page_favorites WHERE user_id = {user_id} AND page_id = {page_id}")
                .statement()
                .await?;
            Action::Delete
        };
        let changes = [Change {
            model: "page_favorites",
            id: page_id,
            action,
        }];
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

pub async fn epic_pages(workspace_id: Uuid, epic_id: Uuid) -> laravel::Result<Vec<PageSummary>> {
    let limit = PAGES_PER_LIST;

    db::query!(
        "SELECT p.id AS page_id, p.project_id, COALESCE(pr.key, 'wiki') AS home, p.is_index, p.title, p.icon, \
                p.version, p.author_id, p.created_at, p.updated_at, p.deleted_at \
         FROM epic_pages ep \
         JOIN pages p ON p.id = ep.page_id \
         LEFT JOIN projects pr ON pr.id = p.project_id \
         WHERE ep.workspace_id = {workspace_id} AND ep.epic_id = {epic_id} AND p.workspace_id = {workspace_id} \
         ORDER BY ep.created_at, p.id \
         LIMIT {limit}"
    )
    .select_as::<PageSummary>()
    .await
}

pub async fn attach_epic_page(
    workspace_id: Uuid,
    project_id: Uuid,
    epic_id: Uuid,
    page_id: Uuid,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        find_epic_in_project(workspace_id, project_id, epic_id).await?;
        require_page(workspace_id, page_id).await?;
        let now = laravel::now().timestamp();
        db::query!(
            "INSERT INTO epic_pages (epic_id, page_id, workspace_id, created_at) \
             VALUES ({epic_id}, {page_id}, {workspace_id}, {now}) ON CONFLICT DO NOTHING"
        )
        .statement()
        .await?;
        record_epic_pages_change(tx, workspace_id, epic_id, Action::Insert).await
    })
    .await
}

pub async fn detach_epic_page(
    workspace_id: Uuid,
    project_id: Uuid,
    epic_id: Uuid,
    page_id: Uuid,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        find_epic_in_project(workspace_id, project_id, epic_id).await?;
        require_page(workspace_id, page_id).await?;
        db::query!("DELETE FROM epic_pages WHERE epic_id = {epic_id} AND page_id = {page_id}")
            .statement()
            .await?;
        record_epic_pages_change(tx, workspace_id, epic_id, Action::Delete).await
    })
    .await
}

async fn record_epic_pages_change(
    tx: &mut AnyTransaction<'_>,
    workspace_id: Uuid,
    epic_id: Uuid,
    action: Action,
) -> laravel::Result<()> {
    let changes = [Change {
        model: "epic_pages",
        id: epic_id,
        action,
    }];
    record_change(tx, workspace_id, &changes).await?;

    Ok(())
}
