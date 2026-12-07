use laravel::db::{self, Condition, col};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::models::{Reference, ReferenceKind};

pub const REFERENCES_PER_ISSUE: u64 = 200;

#[derive(Serialize)]
pub struct ReferenceView {
    reference_id: Uuid,
    file_id: Option<Uuid>,
    url: Option<String>,
    name: String,
    kind: ReferenceKind,
    summary: String,
    added_by: Uuid,
    created_at: Timestamp,
    updated_at: Timestamp,
}

impl From<&Reference> for ReferenceView {
    fn from(reference: &Reference) -> Self {
        Self {
            reference_id: reference.id,
            file_id: reference.file_id,
            url: reference.url.clone(),
            name: reference.name.clone(),
            kind: reference.kind,
            summary: reference.summary.clone(),
            added_by: reference.added_by,
            created_at: reference.created_at,
            updated_at: reference.updated_at,
        }
    }
}

#[derive(Serialize)]
pub struct ReferencesView {
    issue_id: Uuid,
    references: Vec<ReferenceView>,
}

pub fn kind_of(mime: &str) -> ReferenceKind {
    match mime {
        "application/pdf" => ReferenceKind::Pdf,
        "text/html" => ReferenceKind::Html,
        _ if mime.starts_with("image/") => ReferenceKind::Image,
        _ if mime.starts_with("video/") => ReferenceKind::Video,
        _ => ReferenceKind::File,
    }
}

fn on_issue(issue_id: Uuid) -> Condition {
    Reference::id.is_in(
        db::table("reference_targets")
            .select(["reference_id"])
            .filter(col("issue_id").eq(issue_id)),
    )
}

pub async fn references_view(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<ReferencesView> {
    let references = Reference::query()
        .filter(Reference::workspace_id.eq(workspace_id) & on_issue(issue_id))
        .order_by(Reference::created_at.asc())
        .order_by(Reference::id.asc())
        .limit(REFERENCES_PER_ISSUE)
        .get()
        .await?;

    Ok(ReferencesView {
        issue_id,
        references: references.iter().map(ReferenceView::from).collect(),
    })
}

pub async fn find_reference(
    workspace_id: Uuid,
    issue_id: Uuid,
    reference_id: Uuid,
) -> laravel::Result<Option<Reference>> {
    Reference::first_where(
        Reference::workspace_id.eq(workspace_id) & Reference::id.eq(reference_id) & on_issue(issue_id),
    )
    .await
}
