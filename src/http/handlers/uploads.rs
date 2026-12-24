use laravel::prelude::*;

use crate::actions::files::{NewUpload, UploadView, request_upload};
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::User;

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewUpload>,
) -> laravel::Result<Json<UploadView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(request_upload(workspace.id, user.id, input).await?))
}
