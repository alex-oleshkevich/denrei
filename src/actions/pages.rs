use std::ops::Range;
use std::sync::Arc;

use denrei_document::{Block, TooComplex, apply, read};
use laravel::db::{self, Condition, Transaction};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::{Uuid, uuid};
use laravel::task;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use rmcp::schemars;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use unicode_segmentation::UnicodeSegmentation;
use yrs::{ReadTxn, StateVector, StickyIndex, Transact};

use crate::actions::activity::{Subject, record_subject_activity};
use crate::actions::epics::find_epic_in_project;
use crate::actions::files::claim_page_files;
use crate::actions::links::{LinkSource, link_page_titles, write_links};
use crate::actions::members::lock_workspace;
use crate::actions::projects::{ProjectScope, find_project};
use crate::actions::relations::SEARCH_QUERY_CHARS;
use crate::actions::trash::TRASH_RETENTION_DAYS;
use crate::models::{Activity, Hue, Page, User, UserKind};
use crate::page_rooms::{AgentEdit, Room, Rooms, Snapshot, is_over_limit, yrs_document};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

const BLANK_PAGE_MAX_AGE_HOURS: i64 = 1;
const PAGES_PER_LIST: i64 = 1000;
const PAGE_SEARCH_RESULTS: i64 = 20;
const SEARCH_TERMS: usize = 8;
const SEARCH_MIN_WORD_CHARS: usize = 2;
const SEARCH_RANK_WINDOW: i64 = 200;
const ICON_MAX_CHARS: usize = 16;
const TITLE_MAX_CHARS: usize = 255;
const UNTITLED: &str = "Untitled";
const COPY_SUFFIX: &str = " (copy)";
const COMBINING_KEYCAP: char = '\u{20E3}';
pub const MAX_BODY_CHARS: usize = 100_000;
// The table's check holds the same number.
pub const MAX_STATE_BYTES: usize = 4 * 1024 * 1024;
const DOCUMENT_RETENTION_DAYS: i64 = 7;
const QUOTED_EDIT_CHARS: usize = 80;
// The notification that carries them holds 8,000 bytes.
const MAX_SHOWN_CHANGES: usize = 32;

#[derive(db::FromRow, Serialize)]
pub struct PageSummary {
    pub page_id: Uuid,
    project_id: Option<Uuid>,
    pub parent_id: Option<Uuid>,
    sort_order: f64,
    pub home: String,
    pub title: String,
    icon: Option<String>,
    pub version: i32,
    author_id: Uuid,
    created_at: Timestamp,
    updated_at: Timestamp,
    pub deleted_at: Option<Timestamp>,
}

#[derive(db::FromRow, Serialize)]
pub struct PageEpic {
    epic_id: Uuid,
    project_id: Uuid,
    home: String,
    title: String,
    hue: Hue,
}

#[derive(db::FromRow, Serialize)]
pub struct PageCrumb {
    page_id: Uuid,
    title: String,
    icon: Option<String>,
}

#[derive(Serialize)]
pub struct PageDetail {
    #[serde(flatten)]
    page: PageSummary,
    pub body: Option<String>,
    discardable: bool,
    full_width: bool,
    epics: Vec<PageEpic>,
    ancestors: Vec<PageCrumb>,
    children: Vec<PageCrumb>,
}

#[derive(db::FromRow)]
struct SiblingGap {
    before: f64,
    after: Option<f64>,
    tied: i64,
}

impl SiblingGap {
    fn midpoint(&self) -> f64 {
        self.after
            .map_or(self.before + 1.0, |after| (self.before + after) / 2.0)
    }

    fn is_used_up(&self) -> bool {
        let midpoint = self.midpoint();

        self.tied > 1 || midpoint <= self.before || self.after.is_some_and(|after| midpoint >= after)
    }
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
    pub parent_id: Option<Uuid>,
    #[validate(max_length(255), NoHiddenCharacters)]
    pub title: Option<String>,
    #[validate(max_length(100000))]
    pub body: Option<String>,
    pub icon: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct PageChange {
    #[validate(required, max_length(255), NoHiddenCharacters)]
    pub title: Sometimes<String>,
    pub icon: Sometimes<Option<String>>,
    #[validate(max_length(100000))]
    pub body: Sometimes<Option<String>>,
    pub base_version: Option<i32>,
    pub project_id: Sometimes<Option<Uuid>>,
    pub parent_id: Sometimes<Option<Uuid>>,
    pub after_page_id: Sometimes<Option<Uuid>>,
    pub full_width: Sometimes<bool>,
}

pub enum PageWrite {
    Saved(Page),
    Conflict(Page),
}

fn scoped_page(workspace_id: Uuid, page_id: Uuid) -> db::Builder<Page> {
    Page::query().filter(Page::workspace_id.eq(workspace_id) & Page::id.eq(page_id))
}

pub async fn find_page(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<Option<Page>> {
    Page::first_where(Page::workspace_id.eq(workspace_id) & Page::id.eq(page_id)).await
}

async fn require_page(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<Page> {
    find_page(workspace_id, page_id)
        .await?
        .ok_or_else(|| laravel::abort(404))
}

fn is_blank(page: &Page) -> bool {
    page.title == UNTITLED && page.body.is_empty() && page.icon.is_none()
}

/// A page enters the activity log when it first gets a title, icon or body.
async fn is_unannounced(page: &Page) -> laravel::Result<bool> {
    Ok(is_blank(page)
        && !Activity::query()
            .filter(Activity::workspace_id.eq(page.workspace_id) & Activity::page_id.eq(page.id))
            .exists()
            .await?)
}

fn page_edits(before: &Page, after: &Page) -> Vec<(&'static str, Value)> {
    let title = json!({ "field": "title", "from": before.title, "to": after.title });
    let icon = json!({ "field": "icon", "from": before.icon, "to": after.icon });
    let place = |page: &Page| json!({ "project_id": page.project_id, "parent_id": page.parent_id });
    let (from, to) = (place(before), place(after));

    [
        (before.title != after.title, "page.changed", title),
        (before.icon != after.icon, "page.changed", icon),
        (before.body != after.body, "page.changed", json!({ "field": "body" })),
        (from != to, "page.moved", json!({ "from": from, "to": to })),
    ]
    .into_iter()
    .filter(|(is_changed, ..)| *is_changed)
    .map(|(_, kind, data)| (kind, data))
    .collect()
}

async fn record_page_edits(
    tx: &mut Transaction<'_>,
    editor_ids: &[Uuid],
    was_unannounced: bool,
    before: &Page,
    after: &Page,
) -> laravel::Result<()> {
    let mut changes = page_changes(&[after.id], Action::Update);
    if was_unannounced {
        if let Some(&editor_id) = editor_ids.first().filter(|_| !is_blank(after)) {
            let subject = Subject::Page(after.id);
            changes.push(
                record_subject_activity(after.workspace_id, subject, editor_id, "page.created", json!({})).await?,
            );
        }
    } else {
        for &editor_id in editor_ids {
            for (kind, data) in page_edits(before, after) {
                let subject = Subject::Page(after.id);
                changes.push(record_subject_activity(after.workspace_id, subject, editor_id, kind, data).await?);
            }
        }
    }
    record_change(tx, after.workspace_id, &changes).await?;

    Ok(())
}

fn page_changes(page_ids: &[Uuid], action: Action) -> Vec<Change> {
    page_ids
        .iter()
        .map(|&id| Change {
            model: "pages",
            id,
            action,
        })
        .collect()
}

async fn record_page_changes(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    page_ids: &[Uuid],
    action: Action,
) -> laravel::Result<()> {
    record_change(tx, workspace_id, &page_changes(page_ids, action)).await?;

    Ok(())
}

/// What a changed body brings with it: its files and its links.
async fn record_body(workspace_id: Uuid, editor_ids: &[Uuid], page: &Page) -> laravel::Result<()> {
    for &editor_id in editor_ids {
        claim_page_files(workspace_id, editor_id, page).await?;
    }

    write_links(workspace_id, LinkSource::Page(page.id), &page.body).await
}

#[derive(db::FromRow)]
pub struct StoredDocument {
    pub id: Uuid,
    pub state: Vec<u8>,
    pub revision: i64,
}

pub struct PageSave {
    pub edits: u64,
    pub revision: i64,
    pub is_too_long: bool,
    pub is_trashed: bool,
}

async fn read_markdown(markdown: String) -> laravel::Result<Block> {
    task::spawn_blocking(move || read(&markdown))
        .await?
        .map_err(|TooComplex| {
            InvalidInput::new()
                .with("body", "Nest lists and quotes less deeply.")
                .into()
        })
}

/// The document's new state, and the places where its text changed.
fn new_state(document: &Block, stored: Option<&[u8]>) -> laravel::Result<(Vec<u8>, Vec<Range<StickyIndex>>)> {
    let (doc, fragment) = match stored {
        Some(stored) => {
            let (doc, fragment) = yrs_document(stored)?;
            // The body lacks the text over the limit, so writing it here would delete that text.
            if is_over_limit(&doc, &fragment) {
                return Err(InvalidInput::new()
                    .with(
                        "body",
                        "This page is too long to save. A person must shorten it in the editor first.",
                    )
                    .into());
            }
            (doc, fragment)
        }
        None => {
            let doc = yrs::Doc::new();
            let fragment = doc.get_or_insert_xml_fragment("default");
            (doc, fragment)
        }
    };
    let changed = apply(&fragment, &mut doc.transact_mut(), document);

    Ok((
        doc.transact().encode_state_as_update_v1(&StateVector::default()),
        changed,
    ))
}

async fn write_state(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    page_id: Uuid,
    state: Vec<u8>,
    agent_edit: Option<AgentEdit>,
) -> laravel::Result<i64> {
    let now = laravel::now().timestamp();
    let revision = db::query!(
        tx,
        "UPDATE page_documents SET state = {state}, revision = revision + 1, updated_at = {now} \
         WHERE workspace_id = {workspace_id} AND page_id = {page_id} \
         RETURNING revision"
    )
    .scalar::<i64>()
    .await?
    .ok_or_else(|| laravel::Error::msg("the page document is gone"))?;
    // Tells the rooms of every process, once the transaction commits.
    let payload = serde_json::json!({ "page_id": page_id, "revision": revision, "agent_edit": agent_edit }).to_string();
    db::query!(tx, "SELECT pg_notify('page_document', {payload})")
        .statement()
        .await?;

    Ok(revision)
}

async fn lock_document(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    page_id: Uuid,
) -> laravel::Result<Option<StoredDocument>> {
    db::query!(
        tx,
        "SELECT id, state, revision FROM page_documents \
         WHERE workspace_id = {workspace_id} AND page_id = {page_id} FOR UPDATE"
    )
    .select_one_as::<StoredDocument>()
    .await
}

/// Applies a new body to the stored document, so that what people typed since its last save merges.
async fn apply_to_document(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    writer_id: Uuid,
    page_id: Uuid,
    body: &str,
) -> laravel::Result<()> {
    let document = read_markdown(body.to_owned()).await?;
    let Some(stored) = lock_document(tx, workspace_id, page_id).await? else {
        return Ok(());
    };
    let (state, mut changed) = task::spawn_blocking(move || new_state(&document, Some(&stored.state))).await??;
    changed.truncate(MAX_SHOWN_CHANGES);
    let is_agent = User::first_where(User::id.eq(writer_id) & User::kind.eq(UserKind::Agent))
        .await?
        .is_some();
    let agent_edit = is_agent.then_some(AgentEdit {
        user_id: writer_id,
        ranges: changed,
    });
    write_state(tx, workspace_id, page_id, state, agent_edit).await?;

    Ok(())
}

/// The page's document, built from the body when there is none. Opening changes neither text nor version.
pub async fn open_page_document(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<Option<StoredDocument>> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let Some(page) = find_page(workspace_id, page_id)
            .await?
            .filter(|page| page.deleted_at.is_none())
        else {
            return Ok(None);
        };

        let now = laravel::now().timestamp();
        let stored = db::query!(
            tx,
            "UPDATE page_documents SET updated_at = {now} \
             WHERE workspace_id = {workspace_id} AND page_id = {page_id} RETURNING id, state, revision"
        )
        .select_one_as::<StoredDocument>()
        .await?;
        if stored.is_some() {
            return Ok(stored);
        }

        let body = page.body;
        let Some((state, _)) =
            task::spawn_blocking(move || read(&body).ok().map(|document| new_state(&document, None)))
                .await?
                .transpose()?
        else {
            return Ok(None);
        };
        let id = uuid();
        let inserted = state.clone();
        db::query!(
            tx,
            "INSERT INTO page_documents (id, workspace_id, page_id, state, created_at, updated_at) \
             VALUES ({id}, {workspace_id}, {page_id}, {inserted}, {now}, {now})"
        )
        .statement()
        .await?;

        Ok(Some(StoredDocument { id, state, revision: 1 }))
    })
    .await
}

pub async fn stored_page_document(
    workspace_id: Uuid,
    page_id: Uuid,
) -> laravel::Result<Option<(StoredDocument, bool)>> {
    let is_trashed =
        db::query!("SELECT deleted_at IS NOT NULL FROM pages WHERE workspace_id = {workspace_id} AND id = {page_id}")
            .scalar::<bool>()
            .await?;
    let stored = db::query!(
        "SELECT id, state, revision FROM page_documents WHERE workspace_id = {workspace_id} AND page_id = {page_id}"
    )
    .select_one_as::<StoredDocument>()
    .await?;

    Ok(stored.zip(is_trashed))
}

/// Writes what people typed in an open page and is not saved yet. The save takes its own locks, so call it first.
pub async fn save_open_page(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<()> {
    laravel::resolve::<Rooms>()
        .await?
        .save_open(workspace_id, page_id)
        .await
}

/// Saves a room's document and, when its markdown differs, the page's body. `None` when the document is gone.
pub async fn save_page_document(room: &Arc<Room>) -> laravel::Result<Option<PageSave>> {
    let (workspace_id, page_id) = (room.workspace_id, room.page_id);

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let Some(stored) = lock_document(tx, workspace_id, page_id)
            .await?
            .filter(|stored| stored.id == room.document_id)
        else {
            return Ok(None);
        };
        let mut page = require_page(workspace_id, page_id).await?;
        if stored.revision != room.revision() {
            room.merge(stored.state, stored.revision).await?;
        }

        let Snapshot {
            state,
            body,
            editor_ids,
            edits,
        } = room.encode().await?;
        let is_too_long = body.chars().count() > MAX_BODY_CHARS;
        let revision = write_state(tx, workspace_id, page_id, state, None).await?;
        let is_trashed = page.deleted_at.is_some();

        let target = scoped_page(workspace_id, page_id);
        if !is_too_long && body != page.body {
            let was_unannounced = is_unannounced(&page).await?;
            let before = page.clone();
            page.body = body;
            page.version += 1;
            target
                .update()
                .body(page.body.clone())
                .version(page.version)
                .discardable(false)
                .await?;
            record_body(workspace_id, &editor_ids, &page).await?;
            record_page_edits(tx, &editor_ids, was_unannounced, &before, &page).await?;
        } else if page.discardable && !body.is_empty() {
            target.update().discardable(false).await?;
        }

        Ok(Some(PageSave {
            edits,
            revision,
            is_too_long,
            is_trashed,
        }))
    })
    .await
}

pub async fn delete_stale_page_documents() -> laravel::Result<()> {
    let cutoff = laravel::now().minus(DOCUMENT_RETENTION_DAYS.days()).timestamp();
    let mut last_id = Uuid::nil();

    while let Some(stored) = db::query!(
        "SELECT id, state, revision FROM page_documents \
         WHERE updated_at < {cutoff} AND id > {last_id} ORDER BY id LIMIT 1"
    )
    .select_one_as::<StoredDocument>()
    .await?
    {
        last_id = stored.id;
        // Only the document has the text over the body's limit.
        let is_over_limit = task::spawn_blocking(move || {
            yrs_document(&stored.state).map(|(doc, fragment)| is_over_limit(&doc, &fragment))
        })
        .await??;
        if !is_over_limit {
            db::query!("DELETE FROM page_documents WHERE id = {last_id} AND updated_at < {cutoff}")
                .statement()
                .await?;
        }
    }

    Ok(())
}

#[derive(Deserialize, schemars::JsonSchema)]
pub struct TextEdit {
    /// Text of the body as it is now. It must occur exactly once.
    pub old_text: String,
    pub new_text: String,
}

fn edited(body: &str, edits: &[TextEdit]) -> laravel::Result<String> {
    let mut body = body.to_owned();

    for edit in edits {
        let found = body.matches(&edit.old_text).count();
        if found != 1 {
            let quoted: String = edit.old_text.chars().take(QUOTED_EDIT_CHARS).collect();
            return Err(InvalidInput::new()
                .with(
                    "edits",
                    format!("{quoted:?} occurs {found} times in the body. It must occur exactly once."),
                )
                .into());
        }
        body = body.replacen(&edit.old_text, &edit.new_text, 1);
    }

    Ok(body)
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
                "SELECT p.id AS page_id, p.project_id, p.parent_id, p.sort_order, COALESCE(pr.key, 'wiki') AS home, p.title, p.icon, \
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
                "SELECT p.id AS page_id, p.project_id, p.parent_id, p.sort_order, COALESCE(pr.key, 'wiki') AS home, p.title, p.icon, \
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
                "SELECT p.id AS page_id, p.project_id, p.parent_id, p.sort_order, COALESCE(pr.key, 'wiki') AS home, p.title, p.icon, \
                        p.version, p.author_id, p.created_at, p.updated_at, p.deleted_at \
                 FROM pages p \
                 LEFT JOIN projects pr ON pr.id = p.project_id \
                 WHERE p.workspace_id = {workspace_id} AND p.project_id IS NOT DISTINCT FROM {project_id}::uuid \
                   AND p.deleted_at IS NOT NULL \
                   AND (p.parent_id IS NULL OR EXISTS ( \
                       SELECT 1 FROM pages parent \
                       WHERE parent.id = p.parent_id AND parent.workspace_id = {workspace_id} \
                         AND parent.deleted_at IS NULL)) \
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
        parent_id: page.parent_id,
        sort_order: page.sort_order,
        home,
        title: page.title.clone(),
        icon: page.icon.clone(),
        version: page.version,
        author_id: page.author_id,
        created_at: page.created_at,
        updated_at: page.updated_at,
        deleted_at: page.deleted_at,
    })
}

pub async fn page_detail(workspace_id: Uuid, page: &Page) -> laravel::Result<PageDetail> {
    let page_id = page.id;
    let epics = db::query!(
        "SELECT e.id AS epic_id, e.project_id, pr.key AS home, e.title, e.hue \
         FROM epic_pages ep \
         JOIN epics e ON e.id = ep.epic_id \
         JOIN projects pr ON pr.id = e.project_id \
         WHERE ep.page_id = {page_id} AND ep.workspace_id = {workspace_id} AND e.deleted_at IS NULL \
         ORDER BY ep.created_at, e.id"
    )
    .select_as::<PageEpic>()
    .await?;
    let ancestors = db::query!(
        "WITH RECURSIVE chain AS ( \
             SELECT id, parent_id, title, icon, 0 AS depth FROM pages \
             WHERE workspace_id = {workspace_id} AND id = {page_id} \
             UNION ALL \
             SELECT p.id, p.parent_id, p.title, p.icon, c.depth + 1 FROM pages p \
             JOIN chain c ON p.id = c.parent_id \
             WHERE p.workspace_id = {workspace_id}) \
         SELECT id AS page_id, title, icon FROM chain WHERE depth > 0 ORDER BY depth DESC"
    )
    .select_as::<PageCrumb>()
    .await?;

    Ok(PageDetail {
        page: page_summary(workspace_id, page).await?,
        body: Some(page.body.clone()),
        discardable: page.discardable,
        full_width: page.full_width,
        epics,
        ancestors,
        children: page_children(workspace_id, page_id).await?,
    })
}

pub async fn page_children(workspace_id: Uuid, page_id: Uuid) -> laravel::Result<Vec<PageCrumb>> {
    let limit = PAGES_PER_LIST;

    db::query!(
        "SELECT id AS page_id, title, icon FROM pages \
         WHERE workspace_id = {workspace_id} AND parent_id = {page_id} AND deleted_at IS NULL \
         ORDER BY sort_order, created_at, id \
         LIMIT {limit}"
    )
    .select_as::<PageCrumb>()
    .await
}

async fn live_parent(workspace_id: Uuid, parent_id: Uuid) -> laravel::Result<Page> {
    match find_page(workspace_id, parent_id).await? {
        Some(parent) if parent.deleted_at.is_none() => Ok(parent),
        _ => Err(InvalidInput::new()
            .with("parent_id", "Pick a page in this workspace.")
            .into()),
    }
}

fn ensure_same_home(parent: &Page, project_id: Option<Uuid>) -> laravel::Result<()> {
    if parent.project_id != project_id {
        return Err(InvalidInput::new()
            .with("parent_id", "A subpage stays in its parent's home.")
            .into());
    }

    Ok(())
}

async fn is_under_page(workspace_id: Uuid, page_id: Uuid, candidate_id: Uuid) -> laravel::Result<bool> {
    let is_under = db::query!(
        "WITH RECURSIVE chain AS ( \
             SELECT id, parent_id FROM pages WHERE workspace_id = {workspace_id} AND id = {candidate_id} \
             UNION ALL \
             SELECT p.id, p.parent_id FROM pages p JOIN chain c ON p.id = c.parent_id \
             WHERE p.workspace_id = {workspace_id}) \
         SELECT EXISTS (SELECT 1 FROM chain WHERE id = {page_id})"
    )
    .scalar::<bool>()
    .await?;

    Ok(is_under.unwrap_or(false))
}

async fn resolve_parent(
    workspace_id: Uuid,
    page: &Page,
    project_id: Option<Uuid>,
    requested: Option<Option<Uuid>>,
) -> laravel::Result<Option<Uuid>> {
    let Some(requested) = requested else {
        return Ok(if project_id == page.project_id {
            page.parent_id
        } else {
            None
        });
    };
    if let Some(parent_id) = requested {
        let parent = live_parent(workspace_id, parent_id).await?;
        if is_under_page(workspace_id, page.id, parent_id).await? {
            return Err(InvalidInput::new()
                .with("parent_id", "A page cannot move under itself or its subpages.")
                .into());
        }
        ensure_same_home(&parent, project_id)?;
    }

    Ok(requested)
}

async fn keep_parent(tx: &mut Transaction<'_>, workspace_id: Uuid, parent_id: Uuid) -> laravel::Result<()> {
    let kept = db::query!(
        "UPDATE pages SET discardable = false \
         WHERE workspace_id = {workspace_id} AND id = {parent_id} AND discardable \
         RETURNING id"
    )
    .scalar::<Uuid>()
    .await?;
    if let Some(parent_id) = kept {
        record_page_changes(tx, workspace_id, &[parent_id], Action::Update).await?;
    }

    Ok(())
}

async fn end_of_siblings(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    parent_id: Option<Uuid>,
    page_id: Option<Uuid>,
) -> laravel::Result<f64> {
    let last = db::query!(
        "SELECT COALESCE(max(p.sort_order), 0) + 1 FROM pages p \
         WHERE p.workspace_id = {workspace_id} AND p.project_id IS NOT DISTINCT FROM {project_id}::uuid \
           AND p.parent_id IS NOT DISTINCT FROM {parent_id}::uuid AND p.id IS DISTINCT FROM {page_id}::uuid"
    )
    .scalar::<f64>()
    .await?;

    Ok(last.unwrap_or(1.0))
}

async fn sibling_gap(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    page_id: Uuid,
    project_id: Option<Uuid>,
    parent_id: Option<Uuid>,
    after_page_id: Uuid,
) -> laravel::Result<SiblingGap> {
    let gap = db::query!(
        tx,
        "SELECT a.sort_order AS before, \
                (SELECT min(s.sort_order) FROM pages s \
                 WHERE s.workspace_id = {workspace_id} AND s.project_id IS NOT DISTINCT FROM {project_id}::uuid \
                   AND s.parent_id IS NOT DISTINCT FROM {parent_id}::uuid AND s.id <> {page_id} \
                   AND s.sort_order > a.sort_order) AS after, \
                (SELECT count(*) FROM pages s \
                 WHERE s.workspace_id = {workspace_id} AND s.project_id IS NOT DISTINCT FROM {project_id}::uuid \
                   AND s.parent_id IS NOT DISTINCT FROM {parent_id}::uuid AND s.id <> {page_id} \
                   AND s.sort_order = a.sort_order) AS tied \
         FROM pages a \
         WHERE a.workspace_id = {workspace_id} AND a.id = {after_page_id} AND a.id <> {page_id} \
           AND a.deleted_at IS NULL AND a.project_id IS NOT DISTINCT FROM {project_id}::uuid \
           AND a.parent_id IS NOT DISTINCT FROM {parent_id}::uuid"
    )
    .select_one_as::<SiblingGap>()
    .await?;

    gap.ok_or_else(|| {
        InvalidInput::new()
            .with("after_page_id", "Pick a page beside this one.")
            .into()
    })
}

async fn renumber_siblings(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    page_id: Uuid,
    project_id: Option<Uuid>,
    parent_id: Option<Uuid>,
) -> laravel::Result<()> {
    let page_ids = db::query!(
        tx,
        "UPDATE pages SET sort_order = ordered.position \
         FROM (SELECT p.id, (row_number() OVER (ORDER BY p.sort_order, p.created_at, p.id))::double precision \
                      AS position \
               FROM pages p \
               WHERE p.workspace_id = {workspace_id} AND p.project_id IS NOT DISTINCT FROM {project_id}::uuid \
                 AND p.parent_id IS NOT DISTINCT FROM {parent_id}::uuid AND p.id <> {page_id}) ordered \
         WHERE pages.workspace_id = {workspace_id} AND pages.id = ordered.id \
         RETURNING pages.id"
    )
    .select_as::<Uuid>()
    .await?;

    record_page_changes(tx, workspace_id, &page_ids, Action::Update).await
}

pub async fn place_page_after(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    page_id: Uuid,
    project_id: Option<Uuid>,
    parent_id: Option<Uuid>,
    after_page_id: Option<Uuid>,
) -> laravel::Result<f64> {
    db::query!(tx, "SELECT id FROM workspaces WHERE id = {workspace_id} FOR UPDATE")
        .statement()
        .await?;
    let sort_order = match after_page_id {
        None => {
            let first = db::query!(
                tx,
                "SELECT COALESCE(min(p.sort_order) - 1, 1) FROM pages p \
                 WHERE p.workspace_id = {workspace_id} AND p.project_id IS NOT DISTINCT FROM {project_id}::uuid \
                   AND p.parent_id IS NOT DISTINCT FROM {parent_id}::uuid AND p.id <> {page_id}"
            )
            .scalar::<f64>()
            .await?;

            first.unwrap_or(1.0)
        }
        Some(after_page_id) => {
            let mut gap = sibling_gap(tx, workspace_id, page_id, project_id, parent_id, after_page_id).await?;
            if gap.is_used_up() {
                renumber_siblings(tx, workspace_id, page_id, project_id, parent_id).await?;
                gap = sibling_gap(tx, workspace_id, page_id, project_id, parent_id, after_page_id).await?;
            }

            gap.midpoint()
        }
    };
    db::query!(
        tx,
        "UPDATE pages SET sort_order = {sort_order} WHERE workspace_id = {workspace_id} AND id = {page_id}"
    )
    .statement()
    .await?;

    Ok(sort_order)
}

async fn move_subtree_home(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    page_id: Uuid,
    project_id: Option<Uuid>,
) -> laravel::Result<()> {
    let page_ids = db::query!(
        "WITH RECURSIVE subtree AS ( \
             SELECT id FROM pages WHERE workspace_id = {workspace_id} AND id = {page_id} \
             UNION ALL \
             SELECT c.id FROM pages c JOIN subtree s ON c.parent_id = s.id WHERE c.workspace_id = {workspace_id}) \
         UPDATE pages SET project_id = {project_id}::uuid \
         WHERE workspace_id = {workspace_id} AND id IN (SELECT id FROM subtree) AND id <> {page_id} \
         RETURNING id"
    )
    .select_as::<Uuid>()
    .await?;

    record_page_changes(tx, workspace_id, &page_ids, Action::Update).await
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

pub async fn create_page(
    workspace_id: Uuid,
    user_id: Uuid,
    input: NewPage,
    discardable: bool,
    scope: &ProjectScope,
) -> laravel::Result<Page> {
    let title = input.title.as_deref().unwrap_or(UNTITLED);
    if title.is_empty() {
        return Err(InvalidInput::new().with("title", "Give the page a title.").into());
    }
    ensure_icon(input.icon.as_deref())?;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project_id = match input.parent_id {
            Some(parent_id) => {
                let parent = live_parent(workspace_id, parent_id).await?;
                if input.project_id.is_some() {
                    ensure_same_home(&parent, input.project_id)?;
                }
                parent.project_id
            }
            None => input.project_id,
        };
        ensure_project_exists(workspace_id, project_id).await?;
        let body = link_page_titles(workspace_id, input.body.as_deref().unwrap_or_default(), scope, "body").await?;
        read_markdown(body.clone()).await?;
        let sort_order = end_of_siblings(workspace_id, project_id, input.parent_id, None).await?;

        let page = create!(Page {
            workspace_id: workspace_id,
            project_id: project_id,
            parent_id: input.parent_id,
            sort_order: sort_order,
            title: title,
            icon: input.icon.as_deref(),
            body: body.as_str(),
            version: 1,
            discardable: discardable,
            author_id: user_id,
        })
        .await?;
        if !page.body.is_empty() {
            record_body(workspace_id, &[user_id], &page).await?;
        }
        if let Some(parent_id) = input.parent_id {
            keep_parent(tx, workspace_id, parent_id).await?;
        }
        let mut changes = page_changes(&[page.id], Action::Insert);
        if !is_blank(&page) {
            let subject = Subject::Page(page.id);
            changes.push(record_subject_activity(workspace_id, subject, user_id, "page.created", json!({})).await?);
        }
        record_change(tx, workspace_id, &changes).await?;

        Ok(page)
    })
    .await
}

pub async fn duplicate_page(
    workspace_id: Uuid,
    user_id: Uuid,
    page_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<Page> {
    save_open_page(workspace_id, page_id).await?;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let original = require_page(workspace_id, page_id).await?;
        if original.deleted_at.is_some() {
            return Err(InvalidInput::new().with("page", "This page is in the trash.").into());
        }

        let kept_chars = TITLE_MAX_CHARS - COPY_SUFFIX.chars().count();
        let title: String = original.title.chars().take(kept_chars).collect();
        let input = NewPage {
            project_id: original.project_id,
            parent_id: original.parent_id,
            title: Some(format!("{title}{COPY_SUFFIX}")),
            body: Some(original.body.clone()),
            icon: original.icon.clone(),
        };
        let copy = create_page(workspace_id, user_id, input, false, scope).await?;
        let sort_order = place_page_after(
            tx,
            workspace_id,
            copy.id,
            copy.project_id,
            copy.parent_id,
            Some(original.id),
        )
        .await?;
        let full_width = original.full_width;
        update!(scoped_page(workspace_id, copy.id) { sort_order, full_width }).await?;
        let copy = require_page(workspace_id, copy.id).await?;

        Ok(copy)
    })
    .await
}

async fn linked_body(workspace_id: Uuid, body: &str, scope: &ProjectScope) -> laravel::Result<String> {
    let body = link_page_titles(workspace_id, body, scope, "body").await?;
    if body.chars().count() > MAX_BODY_CHARS {
        return Err(InvalidInput::new()
            .with("body", "Keep it under 100,000 characters.")
            .into());
    }

    Ok(body)
}

pub async fn update_page(
    workspace_id: Uuid,
    user_id: Uuid,
    page_id: Uuid,
    change: PageChange,
    edits: &[TextEdit],
    scope: &ProjectScope,
) -> laravel::Result<PageWrite> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut page = require_page(workspace_id, page_id).await?;
        if page.deleted_at.is_some() {
            return Err(InvalidInput::new().with("page", "This page is in the trash.").into());
        }

        let mut version = page.version;
        // Edits apply to the body as it is under the lock, so they need no version.
        let new_body = if edits.is_empty() {
            match change.body.present() {
                Some(body) => {
                    let base_version = change.base_version.ok_or_else(|| {
                        InvalidInput::new().with("base_version", "Send the version this change is based on.")
                    })?;
                    if base_version != page.version {
                        return Ok(PageWrite::Conflict(page));
                    }
                    Some(body.clone().unwrap_or_default())
                }
                None => None,
            }
        } else {
            Some(edited(&page.body, edits)?)
        };
        let body = match new_body {
            Some(body) => {
                let body = linked_body(workspace_id, &body, scope).await?;
                if body != page.body {
                    version += 1;
                    apply_to_document(tx, workspace_id, user_id, page.id, &body).await?;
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
        let full_width = change.full_width.present().copied().unwrap_or(page.full_width);
        let project_id = change.project_id.present().copied().unwrap_or(page.project_id);
        let is_home_changed = project_id != page.project_id;
        if is_home_changed {
            ensure_project_exists(workspace_id, project_id).await?;
        }
        let parent_id = resolve_parent(workspace_id, &page, project_id, change.parent_id.present().copied()).await?;
        let is_parent_changed = parent_id != page.parent_id;
        let after_page_id = change.after_page_id.present().copied();
        let is_reorder_only = after_page_id.is_some()
            && change.title.is_missing()
            && change.icon.is_missing()
            && change.body.is_missing()
            && edits.is_empty()
            && change.full_width.is_missing()
            && change.project_id.is_missing()
            && change.parent_id.is_missing();

        let was_unannounced = is_unannounced(&page).await?;
        let before = page.clone();

        let mut sort_order = page.sort_order;
        if is_home_changed || is_parent_changed {
            sort_order = end_of_siblings(workspace_id, project_id, parent_id, Some(page.id)).await?;
        }
        if let Some(after_page_id) = after_page_id {
            sort_order = place_page_after(tx, workspace_id, page.id, project_id, parent_id, after_page_id).await?;
        }
        if is_parent_changed && let Some(parent_id) = parent_id {
            keep_parent(tx, workspace_id, parent_id).await?;
        }
        if is_home_changed {
            move_subtree_home(tx, workspace_id, page.id, project_id).await?;
        }

        if is_reorder_only {
            page.sort_order = sort_order;
        } else {
            let is_body_changed = version != page.version;

            update!(scoped_page(workspace_id, page.id) {
                title,
                icon,
                body,
                version,
                project_id,
                parent_id,
                sort_order,
                full_width,
                discardable: false
            })
            .await?;
            page = require_page(workspace_id, page.id).await?;
            if is_body_changed {
                record_body(workspace_id, &[user_id], &page).await?;
            }
        }
        record_page_edits(tx, &[user_id], was_unannounced, &before, &page).await?;

        Ok(PageWrite::Saved(page))
    })
    .await
}

pub async fn trash_page(workspace_id: Uuid, actor_id: Uuid, page_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let page = require_page(workspace_id, page_id).await?;
        if page.deleted_at.is_some() {
            return Ok(());
        }

        let deleted_at = laravel::now().timestamp();
        let page_ids = db::query!(
            "WITH RECURSIVE subtree AS ( \
                 SELECT id FROM pages WHERE workspace_id = {workspace_id} AND id = {page_id} \
                 UNION ALL \
                 SELECT c.id FROM pages c JOIN subtree s ON c.parent_id = s.id WHERE c.workspace_id = {workspace_id}) \
             UPDATE pages SET deleted_at = {deleted_at} \
             WHERE workspace_id = {workspace_id} AND deleted_at IS NULL AND id IN (SELECT id FROM subtree) \
             RETURNING id"
        )
        .select_as::<Uuid>()
        .await?;
        // An open room saves what is typed and closes.
        db::query!(
            tx,
            "SELECT pg_notify('page_document', json_build_object('page_id', d.page_id)::text) \
             FROM page_documents d JOIN pages p ON p.id = d.page_id \
             WHERE d.workspace_id = {workspace_id} AND p.workspace_id = {workspace_id} AND p.deleted_at = {deleted_at}"
        )
        .statement()
        .await?;

        let mut changes = page_changes(&page_ids, Action::Update);
        if page_ids.len() > 1 || !is_unannounced(&page).await? {
            let subject = Subject::Page(page.id);
            changes.push(record_subject_activity(workspace_id, subject, actor_id, "page.deleted", json!({})).await?);
        }
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

pub async fn restore_page(workspace_id: Uuid, actor_id: Uuid, page_id: Uuid) -> laravel::Result<Page> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let page = require_page(workspace_id, page_id).await?;
        let Some(deleted_at) = page.deleted_at else {
            return Ok(page);
        };

        let page_ids = db::query!(
            "WITH RECURSIVE subtree AS ( \
                 SELECT id FROM pages WHERE workspace_id = {workspace_id} AND id = {page_id} \
                 UNION ALL \
                 SELECT c.id FROM pages c JOIN subtree s ON c.parent_id = s.id \
                 WHERE c.workspace_id = {workspace_id} AND c.deleted_at = {deleted_at}), \
             ancestors AS ( \
                 SELECT parent_id AS id FROM pages WHERE workspace_id = {workspace_id} AND id = {page_id} \
                 UNION ALL \
                 SELECT p.parent_id FROM pages p JOIN ancestors a ON p.id = a.id WHERE p.workspace_id = {workspace_id}) \
             UPDATE pages SET deleted_at = NULL \
             WHERE workspace_id = {workspace_id} AND deleted_at IS NOT NULL \
               AND (id IN (SELECT id FROM subtree) OR id IN (SELECT id FROM ancestors)) \
             RETURNING id"
        )
        .select_as::<Uuid>()
        .await?;
        let mut changes = page_changes(&page_ids, Action::Update);
        if !is_unannounced(&page).await? {
            let subject = Subject::Page(page.id);
            changes.push(record_subject_activity(workspace_id, subject, actor_id, "page.restored", json!({})).await?);
        }
        record_change(tx, workspace_id, &changes).await?;

        require_page(workspace_id, page_id).await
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

        let page_ids = db::query!(
            "WITH RECURSIVE subtree AS ( \
                 SELECT id FROM pages WHERE workspace_id = {workspace_id} AND id = {page_id} \
                 UNION ALL \
                 SELECT c.id FROM pages c JOIN subtree s ON c.parent_id = s.id WHERE c.workspace_id = {workspace_id}) \
             SELECT id FROM subtree"
        )
        .select_as::<Uuid>()
        .await?;
        scoped_page(workspace_id, page.id).delete().await?;

        record_page_changes(tx, workspace_id, &page_ids, Action::Delete).await
    })
    .await
}

pub async fn discard_page(workspace_id: Uuid, user_id: Uuid, page_id: Uuid) -> laravel::Result<()> {
    save_open_page(workspace_id, page_id).await?;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let page = require_page(workspace_id, page_id).await?;
        if !page.discardable || page.author_id != user_id || !is_blank(&page) {
            return Ok(());
        }

        scoped_page(workspace_id, page.id).delete().await?;
        record_page_changes(tx, workspace_id, &[page.id], Action::Delete).await
    })
    .await
}

fn is_trash_expired() -> Condition {
    let cutoff = laravel::now().minus(TRASH_RETENTION_DAYS.days()).timestamp();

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

            Page::query()
                .filter(Page::workspace_id.eq(workspace_id) & Page::id.is_in(&expired))
                .delete()
                .await?;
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

pub(crate) fn search_tsquery(query: &str) -> Option<String> {
    let terms: Vec<String> = query
        .chars()
        .take(SEARCH_QUERY_CHARS)
        .collect::<String>()
        .split(|character: char| !character.is_alphanumeric())
        .filter(|word| word.chars().count() >= SEARCH_MIN_WORD_CHARS)
        .take(SEARCH_TERMS)
        .map(|word| {
            // Postgres reads the "-168" in "DEN-168" as a signed number.
            if word.chars().all(|character| character.is_ascii_digit()) {
                format!("({word}:* | '-{word}':*)")
            } else {
                format!("{word}:*")
            }
        })
        .collect();

    (!terms.is_empty()).then(|| terms.join(" & "))
}

#[derive(Clone, Copy, PartialEq)]
pub enum PageTrash {
    Live,
    Include,
    Only,
}

pub async fn search_pages(
    workspace_id: Uuid,
    query: &str,
    home: Option<Option<Uuid>>,
    scope: &ProjectScope,
) -> laravel::Result<Vec<PageSummary>> {
    search_pages_from(
        workspace_id,
        query,
        home,
        scope,
        PageTrash::Live,
        PAGE_SEARCH_RESULTS,
        0,
    )
    .await
}

pub async fn search_pages_from(
    workspace_id: Uuid,
    query: &str,
    home: Option<Option<Uuid>>,
    scope: &ProjectScope,
    trash: PageTrash,
    limit: i64,
    offset: i64,
) -> laravel::Result<Vec<PageSummary>> {
    let (is_all, project_ids) = scope.sql_args();
    let is_live = trash != PageTrash::Only;
    let is_trashed = trash != PageTrash::Live;
    let is_trash_only = trash == PageTrash::Only;
    let is_home_filtered = home.is_some();
    let project_id = home.flatten();

    let Some(tsquery) = search_tsquery(query) else {
        return db::query!(
            "SELECT p.id AS page_id, p.project_id, p.parent_id, p.sort_order, COALESCE(pr.key, 'wiki') AS home, p.title, p.icon, \
                    p.version, p.author_id, p.created_at, p.updated_at, p.deleted_at \
             FROM pages p \
             LEFT JOIN projects pr ON pr.id = p.project_id \
             WHERE p.workspace_id = {workspace_id} \
               AND (({is_live} AND p.deleted_at IS NULL) OR ({is_trashed} AND p.deleted_at IS NOT NULL)) \
               AND (NOT {is_home_filtered} OR p.project_id IS NOT DISTINCT FROM {project_id}::uuid) \
               AND ({is_all} OR p.project_id = ANY(string_to_array({project_ids}, ',')::uuid[])) \
             ORDER BY CASE WHEN {is_trash_only} THEN p.deleted_at END DESC, p.updated_at DESC, p.id \
             LIMIT {limit} OFFSET {offset}"
        )
        .select_as::<PageSummary>()
        .await;
    };
    let window = SEARCH_RANK_WINDOW;

    db::query!(
        "WITH hits AS ( \
             SELECT p.id, p.project_id, p.parent_id, p.sort_order, p.title, p.body, p.icon, p.version, p.author_id, p.created_at, \
                    p.updated_at, p.deleted_at \
             FROM pages p \
             WHERE p.workspace_id = {workspace_id} \
               AND (({is_live} AND p.deleted_at IS NULL) OR ({is_trashed} AND p.deleted_at IS NOT NULL)) \
               AND (NOT {is_home_filtered} OR p.project_id IS NOT DISTINCT FROM {project_id}::uuid) \
               AND ({is_all} OR p.project_id = ANY(string_to_array({project_ids}, ',')::uuid[])) \
               AND (setweight(to_tsvector('simple', p.title), 'A') || setweight(to_tsvector('simple', p.body), 'B')) \
                   @@ to_tsquery('simple', {tsquery}) \
             ORDER BY p.updated_at DESC \
             LIMIT {window}) \
         SELECT h.id AS page_id, h.project_id, h.parent_id, h.sort_order, COALESCE(pr.key, 'wiki') AS home, h.title, h.icon, \
                h.version, h.author_id, h.created_at, h.updated_at, h.deleted_at \
         FROM hits h \
         LEFT JOIN projects pr ON pr.id = h.project_id \
         ORDER BY ts_rank(setweight(to_tsvector('simple', h.title), 'A') || setweight(to_tsvector('simple', h.body), 'B'), \
                          to_tsquery('simple', {tsquery})) DESC, h.updated_at DESC, h.id \
         LIMIT {limit} OFFSET {offset}"
    )
    .select_as::<PageSummary>()
    .await
}

pub async fn favorite_pages(workspace_id: Uuid, user_id: Uuid) -> laravel::Result<Vec<PageSummary>> {
    let limit = PAGES_PER_LIST;

    db::query!(
        "SELECT p.id AS page_id, p.project_id, p.parent_id, p.sort_order, COALESCE(pr.key, 'wiki') AS home, p.title, p.icon, \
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
            db::query!(
                "DELETE FROM page_favorites \
                 WHERE workspace_id = {workspace_id} AND user_id = {user_id} AND page_id = {page_id}"
            )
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

pub async fn epic_pages(workspace_id: Uuid, epic_id: Uuid, scope: &ProjectScope) -> laravel::Result<Vec<PageSummary>> {
    let limit = PAGES_PER_LIST;
    let (is_all, project_ids) = scope.sql_args();

    db::query!(
        "SELECT p.id AS page_id, p.project_id, p.parent_id, p.sort_order, COALESCE(pr.key, 'wiki') AS home, p.title, p.icon, \
                p.version, p.author_id, p.created_at, p.updated_at, p.deleted_at \
         FROM epic_pages ep \
         JOIN pages p ON p.id = ep.page_id \
         LEFT JOIN projects pr ON pr.id = p.project_id \
         WHERE ep.workspace_id = {workspace_id} AND ep.epic_id = {epic_id} AND p.workspace_id = {workspace_id} \
           AND ({is_all} OR p.project_id = ANY(string_to_array({project_ids}, ',')::uuid[])) \
         ORDER BY ep.created_at, p.id \
         LIMIT {limit}"
    )
    .select_as::<PageSummary>()
    .await
}

pub async fn attach_epic_page(
    workspace_id: Uuid,
    actor_id: Uuid,
    project_id: Uuid,
    epic_id: Uuid,
    page_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        find_epic_in_project(workspace_id, project_id, epic_id).await?;
        require_page_in_scope(workspace_id, page_id, scope).await?;
        let now = laravel::now().timestamp();
        let attached = db::query!(
            "INSERT INTO epic_pages (epic_id, page_id, workspace_id, created_at) \
             VALUES ({epic_id}, {page_id}, {workspace_id}, {now}) ON CONFLICT DO NOTHING RETURNING page_id"
        )
        .insert_returning_as::<Uuid>()
        .await?;
        let activity = match attached {
            Some(_) => {
                let (subject, data) = (Subject::Epic(epic_id), json!({ "page_id": page_id }));
                Some(record_subject_activity(workspace_id, subject, actor_id, "epic.page_added", data).await?)
            }
            None => None,
        };
        record_epic_pages_change(tx, workspace_id, epic_id, Action::Insert, activity).await
    })
    .await
}

pub async fn detach_epic_page(
    workspace_id: Uuid,
    actor_id: Uuid,
    project_id: Uuid,
    epic_id: Uuid,
    page_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        find_epic_in_project(workspace_id, project_id, epic_id).await?;
        require_page_in_scope(workspace_id, page_id, scope).await?;
        let detached = db::query!(
            tx,
            "DELETE FROM epic_pages \
             WHERE workspace_id = {workspace_id} AND epic_id = {epic_id} AND page_id = {page_id} \
             RETURNING page_id"
        )
        .scalar::<Uuid>()
        .await?;
        let activity = match detached {
            Some(_) => {
                let (subject, data) = (Subject::Epic(epic_id), json!({ "page_id": page_id }));
                Some(record_subject_activity(workspace_id, subject, actor_id, "epic.page_removed", data).await?)
            }
            None => None,
        };
        record_epic_pages_change(tx, workspace_id, epic_id, Action::Delete, activity).await
    })
    .await
}

async fn require_page_in_scope(workspace_id: Uuid, page_id: Uuid, scope: &ProjectScope) -> laravel::Result<Page> {
    let page = require_page(workspace_id, page_id).await?;
    if !scope.allows_home(page.project_id) {
        return Err(laravel::abort(404));
    }

    Ok(page)
}

async fn record_epic_pages_change(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    epic_id: Uuid,
    action: Action,
    activity: Option<Change>,
) -> laravel::Result<()> {
    let mut changes = vec![Change {
        model: "epic_pages",
        id: epic_id,
        action,
    }];
    changes.extend(activity);
    record_change(tx, workspace_id, &changes).await?;

    Ok(())
}
