use laravel::db;
use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::storage::{self, FileResponse};
use laravel::str::Uuid;
use laravel::url;
use laravel::validation::InvalidInput;
use serde::{Deserialize, Serialize};

use crate::actions::files::{FileView, NewFile, confirm_upload, find_live_file, has_targets};
use crate::actions::members::lock_workspace;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{File, MemberPolicy, Reference, User};
use crate::sync::{Action, Change, record_change};

const DOWNLOAD_URL_LIFETIME_MINUTES: i64 = 60;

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

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewFile>,
) -> laravel::Result<Created<FileView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let file = confirm_upload(workspace.id, user.id, input).await?;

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

    Ok(Json(FileLink {
        url: download_url(file.id)?,
        file: FileView::from(&file),
    }))
}

pub fn download_url(file_id: Uuid) -> laravel::Result<String> {
    url::temporary_signed_route(download, DOWNLOAD_URL_LIFETIME_MINUTES.minutes(), file_id)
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
