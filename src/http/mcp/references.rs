use laravel::rate_limit::{self, Limit};
use laravel::str::Uuid;
use laravel::validation::{Sometimes, Validate};
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::{Deserialize, Serialize};
use serde_json::json;

use super::{Caller, Denrei, ToolResult, invalid, issue_keyed, non_empty, parse_id, reply};
use crate::actions::files::{
    NewFile, NewUpload, UPLOADS_PER_DAY, UPLOADS_PER_MINUTE, canonical_mime, confirm_upload, path_extension,
    request_upload,
};
use crate::actions::references::{
    NewReference, ReferenceChange, ReferenceView, Target, attach_reference, ensure_reference_room, references_view,
    remove_reference,
};
use crate::http::handlers::files::download_url;

#[derive(Deserialize, schemars::JsonSchema)]
struct UploadParams {
    /// The issue key, such as ENG-12.
    key: String,
    /// The MIME type, such as image/png.
    mime: String,
    /// The size in bytes.
    size: i64,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct AddParams {
    /// The issue key, such as ENG-12.
    key: String,
    /// The `path` from reference_upload, after the bytes are sent. Give a path or a url.
    path: Option<String>,
    /// A link to attach. Give a path or a url.
    url: Option<String>,
    /// The name shown on the issue.
    name: String,
    /// One or two sentences on what it shows.
    summary: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct RemoveParams {
    /// The issue key, such as ENG-12.
    key: String,
    reference_id: String,
}

#[derive(Serialize)]
pub(super) struct LinkedReference {
    #[serde(flatten)]
    reference: ReferenceView,
    download_url: Option<String>,
}

pub(super) async fn linked_references(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<Vec<LinkedReference>> {
    references_view(workspace_id, issue_id)
        .await?
        .references
        .into_iter()
        .map(|reference| {
            Ok(LinkedReference {
                download_url: reference.file_id.map(download_url).transpose()?,
                reference,
            })
        })
        .collect()
}

async fn take_upload_quota(user_id: Uuid) -> laravel::Result<()> {
    rate_limit::attempt(
        &format!("mcp-uploads-minute:{user_id}"),
        Limit::per_minute(UPLOADS_PER_MINUTE),
    )
    .await??;
    rate_limit::attempt(&format!("mcp-uploads-day:{user_id}"), Limit::per_day(UPLOADS_PER_DAY)).await??;

    Ok(())
}

#[tool_router(router = reference_router, vis = "pub(super)")]
impl Denrei {
    #[tool(
        description = "Start a file upload for an issue. Limits: PNG, JPEG, GIF and WebP 20 MB, MP4 and WebM 200 MB, plain text 1 MB, PDF and any other type 5 MB. Send the bytes yourself with curl, using the returned upload.method, upload.headers and upload.url; the URL lives 10 minutes. Then call reference_add with the returned path."
    )]
    async fn reference_upload(&self, Parameters(params): Parameters<UploadParams>, caller: Caller) -> ToolResult {
        issue_keyed(&caller, &params.key).await?;
        let input = NewUpload {
            mime: params.mime,
            size: params.size,
        };
        input.validate().await?;
        take_upload_quota(caller.user_id).await?;

        reply(json!(request_upload(caller.workspace_id, caller.user_id, input).await?))
    }

    #[tool(description = "Attach an uploaded file (path) or a link (url) to an issue.")]
    async fn reference_add(&self, Parameters(params): Parameters<AddParams>, caller: Caller) -> ToolResult {
        let (path, url) = (non_empty(params.path), non_empty(params.url));
        if path.is_some() == url.is_some() {
            return Err(invalid("Give either a path or a url."));
        }
        let name = params.name.trim().to_owned();
        let summary = non_empty(params.summary);
        let issue = issue_keyed(&caller, &params.key).await?;

        let mut input = NewReference {
            file_id: None,
            url,
            name: Some(name.clone()),
        };
        input.validate().await?;
        ReferenceChange {
            name: Sometimes::Present(name.clone()),
            summary: Sometimes::Present(summary.clone()),
        }
        .validate()
        .await?;
        // A confirmed upload cannot be attached by path again, so refuse a full issue before confirming.
        ensure_reference_room(Target::Issue(issue.id), "key").await?;

        if let Some(path) = path {
            let mime = canonical_mime(path_extension(&path)).to_owned();
            let file = NewFile { path, name, mime };
            file.validate().await?;
            input.file_id = Some(confirm_upload(caller.workspace_id, caller.user_id, file).await?.id);
        }
        let reference = attach_reference(
            caller.workspace_id,
            caller.user_id,
            issue.project_id,
            issue.id,
            input,
            summary,
            &caller.projects,
        )
        .await?;

        reply(json!({ "reference": ReferenceView::from(&reference) }))
    }

    #[tool(description = "Remove a reference (an attached file or link) from an issue.")]
    async fn reference_remove(&self, Parameters(params): Parameters<RemoveParams>, caller: Caller) -> ToolResult {
        let reference_id = parse_id("reference_id", &params.reference_id)?;
        let issue = issue_keyed(&caller, &params.key).await?;

        remove_reference(
            caller.workspace_id,
            caller.user_id,
            issue.project_id,
            issue.id,
            reference_id,
            &caller.projects,
        )
        .await?;

        reply(json!({ "references": linked_references(caller.workspace_id, issue.id).await? }))
    }
}
