use laravel::db;
use laravel::http::{Created, NoContent};
use laravel::model::create;
use laravel::prelude::*;
use laravel::storage::{self, FileResponse, NotFound};
use laravel::str::Uuid;
use laravel::url;
use laravel::validation::InvalidInput;
use serde::{Deserialize, Serialize};

use crate::actions::files::{
    FileView, canonical_mime, ensure_within_limit, find_live_file, has_targets, is_upload_path, new_file_path,
    path_extension, stored_extension,
};
use crate::actions::members::lock_workspace;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{File, MemberPolicy, Reference, User};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

const DOWNLOAD_URL_LIFETIME_MINUTES: i64 = 60;

#[laravel::input]
#[validate(authenticated)]
pub struct NewFile {
    #[validate(required, max_length(1024))]
    path: String,
    #[validate(required, max_length(255), NoHiddenCharacters)]
    name: String,
    #[validate(required, max_length(255), regex(r"\A[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+-]*\z").message("The :attribute must be a lowercase MIME type like image/png."))]
    mime: String,
}

#[derive(Deserialize)]
pub struct FileParams {
    slug: SlugParam,
    file_id: Uuid,
}

#[derive(Serialize)]
pub struct FileLink {
    url: String,
    #[serde(flatten)]
    file: FileView,
}

fn is_missing(error: &laravel::Error) -> bool {
    error.is::<NotFound>()
        || error
            .chain()
            .filter_map(|cause| cause.downcast_ref::<std::io::Error>())
            .any(|cause| cause.kind() == std::io::ErrorKind::NotFound)
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewFile>,
) -> laravel::Result<Created<FileView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if !is_upload_path(workspace.id, user.id, &input.path) {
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
    let path = new_file_path(workspace.id, extension);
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

    let file = create!(File {
        workspace_id: workspace.id,
        uploader_id: user.id,
        disk: laravel::config().filesystems.default.clone(),
        path,
        name: input.name,
        mime: canonical_mime(extension).to_owned(),
        size,
    })
    .await?;

    Ok(Created(FileView::from(&file)))
}

pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(FileParams {
        slug: SlugParam(slug),
        file_id,
    }): Params<FileParams>,
) -> laravel::Result<Json<FileLink>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let file = find_live_file(workspace.id, file_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let url = url::temporary_signed_route(download, DOWNLOAD_URL_LIFETIME_MINUTES.minutes(), file.id)?;

    Ok(Json(FileLink {
        url,
        file: FileView::from(&file),
    }))
}

pub async fn download(Params(file_id): Params<Uuid>) -> laravel::Result<FileResponse> {
    let file = File::first_where(File::id.eq(file_id) & File::deleted_at.is_null())
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(storage::disk(&file.disk)?.response(&file.path)?.name(file.name))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(FileParams {
        slug: SlugParam(slug),
        file_id,
    }): Params<FileParams>,
) -> laravel::Result<NoContent> {
    let (workspace, membership) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let file = find_live_file(workspace.id, file_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if file.uploader_id != user.id {
            user.authorize(MemberPolicy::manage, &membership).await?;
        }
        if file.session_entry_id.is_some() {
            return Err(InvalidInput::new()
                .with("file_id", "This file is attached to a session.")
                .into());
        }

        Reference::query()
            .filter(Reference::file_id.eq(file.id) & !has_targets())
            .delete()
            .await?;
        if Reference::query()
            .filter(Reference::file_id.eq(file.id))
            .exists()
            .await?
        {
            return Err(InvalidInput::new()
                .with("file_id", "Remove the reference to this file first.")
                .into());
        }

        let changes: Vec<Change> = file
            .issue_id
            .map(|id| Change {
                model: "issues",
                id,
                action: Action::Update,
            })
            .into_iter()
            .chain(file.comment_id.map(|id| Change {
                model: "comments",
                id,
                action: Action::Update,
            }))
            .chain(file.page_id.map(|id| Change {
                model: "pages",
                id,
                action: Action::Update,
            }))
            .collect();
        storage::disk(&file.disk)?.delete(&file.path).await?;
        File::query().filter(File::id.eq(file.id)).delete().await?;
        record_change(tx, workspace.id, &changes).await?;

        Ok(())
    })
    .await?;

    Ok(NoContent)
}
