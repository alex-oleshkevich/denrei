use std::collections::{BTreeMap, HashSet};

use laravel::db::{self, Condition, col};
use laravel::model::create;
use laravel::prelude::*;
use laravel::storage::{self, NotFound};
use laravel::str::{Uuid, uuid};
use laravel::stream::{StreamExt, TryStreamExt};
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::Serialize;
use tracing::error;

use crate::actions::members::lock_workspace;
use crate::actions::projects::ProjectScope;
use crate::models::{Comment, File, Issue, Page, Plan, PlanItem, Reference};
use crate::rules::NoHiddenCharacters;

const BYTES_PER_MB: i64 = 1024 * 1024;
pub const UPLOAD_URL_LIFETIME_MINUTES: i64 = 10;
pub const UPLOADS_PER_MINUTE: u32 = 60;
pub const UPLOADS_PER_DAY: u32 = 500;
const PENDING_UPLOAD_MARGIN_MINUTES: i64 = 60;
const UNCLAIMED_FILE_HOURS: i64 = 24;
const DELETED_FILE_RETENTION_DAYS: i64 = 1;
const SWEEP_BATCH: u64 = 500;
const PENDING_UPLOADS_EXAMINED_PER_RUN: usize = 2000;
const UUID_LENGTH: usize = 36;
const FILES_PER_COMMENT: usize = 20;
pub const IMAGE_LIMIT_BYTES: i64 = 20 * BYTES_PER_MB;
pub const VIDEO_LIMIT_BYTES: i64 = 200 * BYTES_PER_MB;
pub const OTHER_LIMIT_BYTES: i64 = 5 * BYTES_PER_MB;
pub const TEXT_LIMIT_BYTES: i64 = BYTES_PER_MB;
pub const SESSION_IMAGE_LIMIT_BYTES: i64 = 5 * BYTES_PER_MB;
pub const MAX_ATTACHMENTS_PER_MESSAGE: usize = 10;
const IMAGE_TYPES: [&str; 4] = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const TEXT_TYPE: &str = "text/plain";

const UPLOAD_TYPES: [(&str, &str, i64); 8] = [
    ("image/png", "png", IMAGE_LIMIT_BYTES),
    ("image/jpeg", "jpg", IMAGE_LIMIT_BYTES),
    ("image/gif", "gif", IMAGE_LIMIT_BYTES),
    ("image/webp", "webp", IMAGE_LIMIT_BYTES),
    ("video/mp4", "mp4", VIDEO_LIMIT_BYTES),
    ("video/webm", "webm", VIDEO_LIMIT_BYTES),
    (TEXT_TYPE, "txt", TEXT_LIMIT_BYTES),
    ("application/pdf", "pdf", OTHER_LIMIT_BYTES),
];

#[derive(Serialize)]
pub struct FileView {
    file_id: Uuid,
    name: String,
    mime: String,
    size: i64,
    created_at: Timestamp,
}

impl From<&File> for FileView {
    fn from(file: &File) -> Self {
        Self {
            file_id: file.id,
            name: file.name.clone(),
            mime: file.mime.clone(),
            size: file.size,
            created_at: file.created_at,
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewUpload {
    #[validate(required, max_length(255), regex(r"\A[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+-]*\z").message("The :attribute must be a lowercase MIME type like image/png."))]
    pub mime: String,
    #[validate(min_value(0))]
    pub size: i64,
}

#[derive(Serialize)]
pub struct UploadView {
    path: String,
    upload: UploadTarget,
}

#[derive(Serialize)]
struct UploadTarget {
    url: String,
    method: String,
    headers: BTreeMap<String, String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewFile {
    #[validate(required, max_length(1024))]
    pub path: String,
    #[validate(required, max_length(255), NoHiddenCharacters)]
    pub name: String,
    #[validate(required, max_length(255), regex(r"\A[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+-]*\z").message("The :attribute must be a lowercase MIME type like image/png."))]
    pub mime: String,
}

pub async fn request_upload(workspace_id: Uuid, uploader_id: Uuid, input: NewUpload) -> laravel::Result<UploadView> {
    let extension = stored_extension(&input.mime);
    ensure_within_limit(extension, input.size)?;

    let path = new_upload_path(workspace_id, uploader_id, extension);
    let request = storage::temporary_upload_url(&path, UPLOAD_URL_LIFETIME_MINUTES.minutes()).await?;
    let headers = request
        .headers
        .iter()
        .filter_map(|(name, value)| Some((name.to_string(), value.to_str().ok()?.to_owned())))
        .collect();

    Ok(UploadView {
        path,
        upload: UploadTarget {
            url: request.url,
            method: request.method.to_string(),
            headers,
        },
    })
}

fn is_missing(error: &laravel::Error) -> bool {
    error.is::<NotFound>()
        || error
            .chain()
            .filter_map(|cause| cause.downcast_ref::<std::io::Error>())
            .any(|cause| cause.kind() == std::io::ErrorKind::NotFound)
}

pub async fn confirm_upload(workspace_id: Uuid, uploader_id: Uuid, input: NewFile) -> laravel::Result<File> {
    if !is_upload_path(workspace_id, uploader_id, &input.path) {
        return Err(InvalidInput::new()
            .with("path", "The path is not an upload of this workspace.")
            .into());
    }

    let extension = path_extension(&input.path);
    if stored_extension(&input.mime) != extension {
        storage::delete(&input.path).await?;

        return Err(InvalidInput::new()
            .with("mime", "The type does not match the upload.")
            .into());
    }

    // Moving first means the signed upload URL, still valid for its lifetime, no longer reaches the confirmed object.
    let path = new_file_path(workspace_id, extension);
    match storage::move_to(&input.path, &path).await {
        Ok(()) => {}
        Err(error) if is_missing(&error) => {
            return Err(InvalidInput::new().with("path", "Upload the file first.").into());
        }
        Err(error) => return Err(error),
    }
    let size = storage::size(&path).await? as i64;
    if let Err(error) = ensure_within_limit(extension, size) {
        storage::delete(&path).await?;
        return Err(error);
    }

    create!(File {
        workspace_id,
        uploader_id,
        disk: laravel::config().filesystems.default.clone(),
        path,
        name: input.name,
        mime: canonical_mime(extension).to_owned(),
        size,
    })
    .await
}

pub async fn find_live_file(workspace_id: Uuid, file_id: Uuid) -> laravel::Result<Option<File>> {
    File::first_where(File::workspace_id.eq(workspace_id) & File::id.eq(file_id) & File::deleted_at.is_null()).await
}

pub fn new_upload_path(workspace_id: Uuid, uploader_id: Uuid, extension: Option<&str>) -> String {
    format!("uploads/{workspace_id}/{uploader_id}/{}", new_file_name(extension))
}

pub fn new_file_path(workspace_id: Uuid, extension: Option<&str>) -> String {
    format!("files/{workspace_id}/{}", new_file_name(extension))
}

fn new_file_name(extension: Option<&str>) -> String {
    let extension = extension.map_or(String::new(), |extension| format!(".{extension}"));

    format!("{}{extension}", uuid())
}

pub fn stored_extension(mime: &str) -> Option<&'static str> {
    UPLOAD_TYPES
        .iter()
        .find_map(|(upload_mime, extension, _)| (*upload_mime == mime).then_some(*extension))
}

pub fn canonical_mime(extension: Option<&str>) -> &'static str {
    UPLOAD_TYPES
        .iter()
        .find_map(|(mime, allowed, _)| (Some(*allowed) == extension).then_some(*mime))
        .unwrap_or("application/octet-stream")
}

pub fn path_extension(path: &str) -> Option<&str> {
    path.rsplit_once('.').map(|(_, extension)| extension)
}

pub fn is_upload_path(workspace_id: Uuid, uploader_id: Uuid, path: &str) -> bool {
    let Some(file_name) = path.strip_prefix(&format!("uploads/{workspace_id}/{uploader_id}/")) else {
        return false;
    };
    let (stem, extension) = match file_name.split_once('.') {
        Some((stem, extension)) => (stem, Some(extension)),
        None => (file_name, None),
    };

    Uuid::parse_str(stem).is_ok()
        && extension.is_none_or(|extension| UPLOAD_TYPES.iter().any(|(_, allowed, _)| *allowed == extension))
}

pub fn ensure_within_limit(extension: Option<&str>, size: i64) -> laravel::Result<()> {
    let limit = UPLOAD_TYPES
        .iter()
        .find_map(|(_, allowed, limit)| (Some(*allowed) == extension).then_some(*limit))
        .unwrap_or(OTHER_LIMIT_BYTES);
    if size > limit {
        return Err(InvalidInput::new()
            .with(
                "size",
                format!("The file must be {} MB or smaller.", limit / BYTES_PER_MB),
            )
            .into());
    }

    Ok(())
}

fn is_referenced() -> Condition {
    db::exists(db::table("references").filter(
        col("references.workspace_id").eq(col("files.workspace_id")) & col("references.file_id").eq(col("files.id")),
    ))
}

fn is_named_by_another_body() -> Condition {
    db::exists(db::table("issues").filter(db::raw!(
        "issues.workspace_id = files.workspace_id AND issues.id IS DISTINCT FROM files.issue_id AND issues.description LIKE '%file:' || files.id::text || '%'"
    ))) | db::exists(db::table("pages").filter(db::raw!(
        "pages.workspace_id = files.workspace_id AND pages.id IS DISTINCT FROM files.page_id AND pages.body LIKE '%file:' || files.id::text || '%'"
    ))) | db::exists(db::table("comments").filter(db::raw!(
        "comments.workspace_id = files.workspace_id AND comments.id IS DISTINCT FROM files.comment_id AND comments.author_id = files.uploader_id AND comments.body LIKE '%file:' || files.id::text || '%'"
    ))) | is_named_by_a_plan()
}

/// An image on a board or a file in the scratchpad, of a live or a trashed plan.
fn is_named_by_a_plan() -> Condition {
    db::exists(db::table("plan_items").filter(col("plan_items.file_id").eq(col("files.id"))))
        | db::exists(db::table("plans").filter(db::raw!(
            "plans.workspace_id = files.workspace_id AND plans.scratchpad LIKE '%file:' || files.id::text || '%'"
        )))
}

fn is_named_by_its_owner() -> Condition {
    db::exists(db::table("issues").filter(db::raw!(
        "issues.id = files.issue_id AND issues.description LIKE '%file:' || files.id::text || '%'"
    ))) | db::exists(db::table("pages").filter(db::raw!(
        "pages.id = files.page_id AND pages.body LIKE '%file:' || files.id::text || '%'"
    )))
}

pub fn has_targets() -> Condition {
    db::exists(db::table("reference_targets").filter(col("reference_targets.reference_id").eq(col("references.id"))))
}

fn project_issue_ids(project_id: Uuid) -> db::Builder {
    db::table("issues")
        .select(["id"])
        .filter(col("project_id").eq(project_id))
}

pub async fn project_reference_ids(project_id: Uuid) -> laravel::Result<Vec<Uuid>> {
    db::query!(
        "SELECT DISTINCT reference_id FROM reference_targets WHERE project_id = {project_id} OR issue_id IN (SELECT id FROM issues WHERE project_id = {project_id})"
    )
    .select_as::<Uuid>()
    .await
}

pub async fn mark_project_files(project_id: Uuid, marked_at: Timestamp) -> laravel::Result<Vec<File>> {
    let release_ids = db::table("releases")
        .select(["id"])
        .filter(col("project_id").eq(project_id));
    let comment_ids = db::table("comments")
        .select(["id"])
        .filter(col("issue_id").is_in(project_issue_ids(project_id)) | col("release_id").is_in(release_ids));
    let page_ids = db::table("pages")
        .select(["id"])
        .filter(col("project_id").eq(project_id));

    mark_files(
        File::issue_id.is_in(project_issue_ids(project_id))
            | File::comment_id.is_in(comment_ids)
            | File::page_id.is_in(page_ids),
        marked_at,
    )
    .await
}

pub async fn drop_orphaned_references(reference_ids: &[Uuid], marked_at: Timestamp) -> laravel::Result<Vec<File>> {
    let orphans = Reference::query()
        .filter(Reference::id.is_in(reference_ids) & !has_targets())
        .get()
        .await?;
    let orphan_ids: Vec<Uuid> = orphans.iter().map(|reference| reference.id).collect();
    let file_ids: Vec<Uuid> = orphans.iter().filter_map(|reference| reference.file_id).collect();
    Reference::query()
        .filter(Reference::id.is_in(orphan_ids))
        .delete()
        .await?;

    mark_files(
        File::id.is_in(file_ids)
            & File::issue_id.is_null()
            & File::comment_id.is_null()
            & File::page_id.is_null()
            & File::session_entry_id.is_null()
            & !is_referenced(),
        marked_at,
    )
    .await
}

async fn mark_files(condition: Condition, marked_at: Timestamp) -> laravel::Result<Vec<File>> {
    let files = File::query().filter(condition).get().await?;
    let file_ids: Vec<Uuid> = files.iter().map(|file| file.id).collect();
    File::query()
        .filter(File::id.is_in(file_ids))
        .update()
        .deleted_at(Some(marked_at))
        .await?;

    Ok(files)
}

fn body_file_ids(text: &str) -> Vec<Uuid> {
    let mut file_ids: Vec<Uuid> = text
        .split("file:")
        .skip(1)
        .filter_map(|rest| Uuid::parse_str(rest.get(..UUID_LENGTH)?).ok())
        .collect();
    file_ids.sort();
    file_ids.dedup();

    file_ids
}

fn is_unattached() -> Condition {
    File::issue_id.is_null()
        & File::comment_id.is_null()
        & File::page_id.is_null()
        & File::session_entry_id.is_null()
        & !is_referenced()
}

fn is_claimable_by(workspace_id: Uuid, uploader_id: Uuid, file_ids: &[Uuid]) -> Condition {
    File::workspace_id.eq(workspace_id) & File::uploader_id.eq(uploader_id) & File::id.is_in(file_ids) & is_unattached()
}

/// The files that the boards of plans which the caller may open already show.
async fn files_on_open_boards(
    workspace_id: Uuid,
    file_ids: &[Uuid],
    scope: &ProjectScope,
) -> laravel::Result<Vec<Uuid>> {
    let items = PlanItem::query()
        .filter(
            PlanItem::workspace_id.eq(workspace_id)
                & PlanItem::file_id.is_in(file_ids)
                & PlanItem::deleted_at.is_null(),
        )
        .get()
        .await?;
    let plan_ids: Vec<Uuid> = items.iter().map(|item| item.plan_id).collect();
    let open_plan_ids: HashSet<Uuid> = Plan::query()
        .filter(Plan::id.is_in(plan_ids) & Plan::deleted_at.is_null())
        .get()
        .await?
        .into_iter()
        .filter(|plan| scope.allows_home(plan.project_id))
        .map(|plan| plan.id)
        .collect();

    Ok(items
        .into_iter()
        .filter(|item| open_plan_ids.contains(&item.plan_id))
        .filter_map(|item| item.file_id)
        .collect())
}

/// The files that the caller may show where a download link is given out. Who sees the whole workspace can open
/// every file of it; a project-limited key gets its own loose uploads and what an open board already shows.
pub async fn usable_files(
    workspace_id: Uuid,
    user_id: Uuid,
    file_ids: &[Uuid],
    scope: &ProjectScope,
) -> laravel::Result<Vec<File>> {
    let is_usable = if *scope == ProjectScope::All {
        File::deleted_at.is_null() | is_unattached()
    } else {
        let shown = files_on_open_boards(workspace_id, file_ids, scope).await?;
        (is_claimable_by(workspace_id, user_id, file_ids) & !is_named_by_another_body()) | File::id.is_in(shown)
    };

    File::query()
        .filter(File::workspace_id.eq(workspace_id) & File::id.is_in(file_ids) & is_usable)
        .get()
        .await
}

pub async fn attachable_files(
    workspace_id: Uuid,
    uploader_id: Uuid,
    file_ids: &[Uuid],
    entry_id: Option<Uuid>,
) -> laravel::Result<Vec<File>> {
    if file_ids.len() > MAX_ATTACHMENTS_PER_MESSAGE {
        return Err(InvalidInput::new()
            .with(
                "file_ids",
                format!("A message can have at most {MAX_ATTACHMENTS_PER_MESSAGE} files."),
            )
            .into());
    }
    let mut claimable = is_claimable_by(workspace_id, uploader_id, file_ids);
    if let Some(entry_id) = entry_id {
        claimable |=
            File::workspace_id.eq(workspace_id) & File::id.is_in(file_ids) & File::session_entry_id.eq(entry_id);
    }
    let mut files = File::query()
        .filter(claimable & File::deleted_at.is_null())
        .get()
        .await?;
    let is_each_found = files.len() == file_ids.iter().collect::<HashSet<_>>().len();
    let is_each_allowed = files.iter().all(|file| {
        let limit = if IMAGE_TYPES.contains(&file.mime.as_str()) {
            SESSION_IMAGE_LIMIT_BYTES
        } else if file.mime == TEXT_TYPE {
            TEXT_LIMIT_BYTES
        } else {
            0
        };

        file.size <= limit
    });
    if !is_each_found || !is_each_allowed {
        return Err(InvalidInput::new()
            .with(
                "file_ids",
                "Each file must be your own unattached upload: an image up to 5 MB or a text file up to 1 MB.",
            )
            .into());
    }
    files.sort_by_key(|file| file_ids.iter().position(|file_id| *file_id == file.id));

    Ok(files)
}

pub async fn attach_files_to_entry(entry_id: Uuid, files: &[File]) -> laravel::Result<()> {
    let file_ids: Vec<Uuid> = files.iter().map(|file| file.id).collect();

    File::query()
        .filter(File::id.is_in(file_ids))
        .update()
        .session_entry_id(Some(entry_id))
        .await?;

    Ok(())
}

pub async fn detach_files_from_entry(entry_id: Uuid, kept_ids: &[Uuid]) -> laravel::Result<()> {
    File::query()
        .filter(File::session_entry_id.eq(entry_id) & File::id.is_not_in(kept_ids))
        .update()
        .session_entry_id(None::<Uuid>)
        .await?;

    Ok(())
}

/// Keeps a file of the writer's own that the sweep marked while no text named it.
pub async fn restore_named_files(workspace_id: Uuid, user_id: Uuid, text: &str) -> laravel::Result<()> {
    File::query()
        .filter(is_claimable_by(workspace_id, user_id, &body_file_ids(text)))
        .update()
        .deleted_at(None::<Timestamp>)
        .await?;

    Ok(())
}

pub async fn claim_body_files(workspace_id: Uuid, editor_id: Uuid, issue: &Issue) -> laravel::Result<()> {
    let file_ids = body_file_ids(&issue.description);
    let is_issues_own = File::workspace_id.eq(workspace_id)
        & File::id.is_in(&file_ids)
        & File::issue_id.eq(issue.id)
        & File::comment_id.is_null()
        & !is_referenced();

    File::query()
        .filter(is_issues_own | is_claimable_by(workspace_id, editor_id, &file_ids))
        .update()
        .issue_id(Some(issue.id))
        .deleted_at(None::<Timestamp>)
        .await?;
    File::query()
        .filter(
            File::issue_id.eq(issue.id)
                & File::id.is_not_in(&file_ids)
                & File::deleted_at.is_null()
                & !is_referenced()
                & !is_named_by_another_body(),
        )
        .update()
        .deleted_at(Some(laravel::now().timestamp()))
        .await?;

    Ok(())
}

pub async fn claim_page_files(workspace_id: Uuid, editor_id: Uuid, page: &Page) -> laravel::Result<()> {
    let file_ids = body_file_ids(&page.body);
    let is_pages_own =
        File::workspace_id.eq(workspace_id) & File::id.is_in(&file_ids) & File::page_id.eq(page.id) & !is_referenced();

    File::query()
        .filter(is_pages_own | is_claimable_by(workspace_id, editor_id, &file_ids))
        .update()
        .page_id(Some(page.id))
        .deleted_at(None::<Timestamp>)
        .await?;
    File::query()
        .filter(
            File::workspace_id.eq(workspace_id)
                & File::page_id.eq(page.id)
                & File::id.is_not_in(&file_ids)
                & File::deleted_at.is_null()
                & !is_referenced()
                & !is_named_by_another_body(),
        )
        .update()
        .deleted_at(Some(laravel::now().timestamp()))
        .await?;

    Ok(())
}

pub async fn claim_comment_files(
    workspace_id: Uuid,
    uploader_id: Uuid,
    comment: &Comment,
    picked_file_ids: &[Uuid],
) -> laravel::Result<()> {
    let mut file_ids = body_file_ids(&comment.body);
    file_ids.extend_from_slice(picked_file_ids);
    file_ids.sort();
    file_ids.dedup();
    if file_ids.len() > FILES_PER_COMMENT {
        return Err(InvalidInput::new()
            .with(
                "file_ids",
                format!("A comment can have at most {FILES_PER_COMMENT} files."),
            )
            .into());
    }

    let picked = File::query()
        .filter(is_claimable_by(workspace_id, uploader_id, picked_file_ids))
        .count()
        .await?;
    if picked != picked_file_ids.len() as u64 {
        return Err(InvalidInput::new()
            .with(
                "file_ids",
                "Each file must be your own upload that is not attached anywhere yet.",
            )
            .into());
    }

    File::query()
        .filter(is_claimable_by(workspace_id, uploader_id, &file_ids))
        .update()
        .comment_id(Some(comment.id))
        .deleted_at(None::<Timestamp>)
        .await?;

    Ok(())
}

pub async fn sweep_files() -> laravel::Result<()> {
    let orphans = delete_orphan_references().await;
    let marked = mark_unclaimed_files().await;
    let purged = purge_deleted_files().await;
    let pending = delete_pending_uploads().await;

    orphans.and(marked).and(purged).and(pending)
}

async fn delete_orphan_references() -> laravel::Result<()> {
    let cutoff = laravel::now().minus(DELETED_FILE_RETENTION_DAYS.days()).timestamp();
    let orphans = Reference::query()
        .filter(Reference::updated_at.lt(cutoff) & !has_targets())
        .order_by(Reference::updated_at.asc())
        .limit(SWEEP_BATCH)
        .get()
        .await?;

    for reference in orphans {
        delete_orphan_reference(&reference, cutoff).await?;
    }

    Ok(())
}

pub async fn delete_orphan_reference(reference: &Reference, cutoff: Timestamp) -> laravel::Result<()> {
    db::transaction(async |_| {
        lock_workspace(reference.workspace_id).await?;
        let still_orphaned = Reference::query()
            .filter(Reference::id.eq(reference.id) & Reference::updated_at.lt(cutoff) & !has_targets())
            .exists()
            .await?;
        if !still_orphaned {
            return Ok(());
        }

        Reference::query()
            .filter(Reference::id.eq(reference.id))
            .delete()
            .await?;
        if let Some(file_id) = reference.file_id {
            File::query()
                .filter(
                    File::id.eq(file_id)
                        & File::issue_id.is_null()
                        & File::comment_id.is_null()
                        & File::page_id.is_null()
                        & File::session_entry_id.is_null()
                        & File::deleted_at.is_null()
                        & !is_referenced()
                        & !is_named_by_another_body(),
                )
                .update()
                .deleted_at(Some(laravel::now().timestamp()))
                .await?;
        }

        Ok(())
    })
    .await
}

async fn mark_unclaimed_files() -> laravel::Result<()> {
    let cutoff = laravel::now().minus(UNCLAIMED_FILE_HOURS.hours()).timestamp();
    File::query()
        .filter(
            File::comment_id.is_null()
                & File::session_entry_id.is_null()
                & File::deleted_at.is_null()
                & File::created_at.lt(cutoff)
                & !is_named_by_its_owner()
                & !is_referenced()
                & !is_named_by_another_body(),
        )
        .update()
        .deleted_at(Some(laravel::now().timestamp()))
        .await?;

    Ok(())
}

async fn purge_deleted_files() -> laravel::Result<()> {
    let cutoff = laravel::now().minus(DELETED_FILE_RETENTION_DAYS.days()).timestamp();
    let files = File::query()
        .filter(File::deleted_at.lt(cutoff))
        .order_by(File::deleted_at.asc())
        .limit(SWEEP_BATCH)
        .get()
        .await?;

    for file in files {
        let file_id = file.id;
        if let Err(error) = purge_file(file, cutoff).await {
            error!(file_id = %file_id, error = %format_args!("{error:#}"), "file purge failed");
            File::query()
                .filter(File::id.eq(file_id) & !File::deleted_at.is_null())
                .update()
                .deleted_at(Some(laravel::now().timestamp()))
                .await?;
        }
    }

    Ok(())
}

pub async fn purge_file(file: File, cutoff: Timestamp) -> laravel::Result<()> {
    db::transaction(async |_| {
        lock_workspace(file.workspace_id).await?;
        let is_still_deleted = File::query()
            .filter(File::id.eq(file.id) & File::deleted_at.lt(cutoff))
            .exists()
            .await?;
        if !is_still_deleted {
            return Ok(());
        }

        // Its owner let it go, such as with a deleted project, but a text or a reference that stays can name it.
        let is_named = File::query()
            .filter(File::id.eq(file.id) & (is_referenced() | is_named_by_another_body()))
            .exists()
            .await?;
        if is_named {
            File::query()
                .filter(File::id.eq(file.id))
                .update()
                .deleted_at(None::<Timestamp>)
                .await?;
        } else {
            delete_stored_file(&file).await?;
        }

        Ok(())
    })
    .await
}

async fn delete_stored_file(file: &File) -> laravel::Result<()> {
    storage::disk(&file.disk)?.delete(&file.path).await?;
    File::query().filter(File::id.eq(file.id)).delete().await?;

    Ok(())
}

// Nothing outlives the workspace, so a file goes even if a text or a plan of it still names it.
pub async fn purge_workspace_files(workspace_id: Uuid) -> laravel::Result<()> {
    let mut last_id = Uuid::nil();
    loop {
        let files = File::query()
            .filter(File::workspace_id.eq(workspace_id) & File::id.gt(last_id))
            .order_by(File::id.asc())
            .limit(SWEEP_BATCH)
            .get()
            .await?;
        let Some(last) = files.last() else {
            return Ok(());
        };
        last_id = last.id;

        for file in files {
            if let Err(error) = delete_stored_file(&file).await {
                error!(file_id = %file.id, error = %format_args!("{error:#}"), "file purge before workspace delete failed");
            }
        }
    }
}

async fn delete_pending_uploads() -> laravel::Result<()> {
    let max_age_minutes = UPLOAD_URL_LIFETIME_MINUTES + PENDING_UPLOAD_MARGIN_MINUTES;
    let cutoff = laravel::now().minus(max_age_minutes.minutes()).timestamp();
    let mut paths = storage::all_files("uploads")?.take(PENDING_UPLOADS_EXAMINED_PER_RUN);

    while let Some(path) = paths.try_next().await? {
        let Ok(Some(modified)) = storage::last_modified(&path).await else {
            continue;
        };
        if Timestamp::try_from(modified)? >= cutoff {
            continue;
        }

        if let Err(error) = storage::delete(&path).await {
            error!(error = %format_args!("{error:#}"), "pending upload delete failed");
        }
    }

    Ok(())
}
