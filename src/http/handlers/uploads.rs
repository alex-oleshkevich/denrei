use std::collections::BTreeMap;

use laravel::prelude::*;
use laravel::storage;
use serde::Serialize;

use crate::actions::files::{UPLOAD_URL_LIFETIME_MINUTES, ensure_within_limit, new_upload_path, stored_extension};
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
pub struct NewUpload {
    #[validate(required, max_length(255), regex(r"\A[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+-]*\z").message("The :attribute must be a lowercase MIME type like image/png."))]
    mime: String,
    #[validate(min_value(0))]
    size: i64,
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

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewUpload>,
) -> laravel::Result<Json<UploadView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let extension = stored_extension(&input.mime);
    ensure_within_limit(extension, input.size)?;

    let path = new_upload_path(workspace.id, user.id, extension);
    let request = storage::temporary_upload_url(&path, UPLOAD_URL_LIFETIME_MINUTES.minutes()).await?;
    let headers = request
        .headers
        .iter()
        .filter_map(|(name, value)| Some((name.to_string(), value.to_str().ok()?.to_owned())))
        .collect();

    Ok(Json(UploadView {
        path,
        upload: UploadTarget {
            url: request.url,
            method: request.method.to_string(),
            headers,
        },
    }))
}
