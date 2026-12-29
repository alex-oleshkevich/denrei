use laravel::db::{self, Condition, col};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;
use serde_json::json;

use crate::actions::activity::record_activity;
use crate::actions::issues::find_live_issue_in_project;
use crate::actions::members::lock_workspace;
use crate::actions::projects::ProjectScope;
use crate::models::{File, Issue, Reference, ReferenceKind};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

pub const REFERENCES_PER_ISSUE: u64 = 200;

#[laravel::input]
#[validate(authenticated)]
pub struct NewReference {
    pub file_id: Option<Uuid>,
    #[validate(max_length(2048), url)]
    pub url: Option<String>,
    #[validate(max_length(255), NoHiddenCharacters)]
    pub name: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ReferenceChange {
    #[validate(required, max_length(255), NoHiddenCharacters)]
    pub name: Sometimes<String>,
    #[validate(max_length(1000), NoHiddenCharacters)]
    pub summary: Sometimes<Option<String>>,
}

#[derive(Serialize)]
pub struct ReferenceView {
    reference_id: Uuid,
    pub file_id: Option<Uuid>,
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
    pub references: Vec<ReferenceView>,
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

pub async fn attach_reference(
    workspace_id: Uuid,
    user_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    input: NewReference,
    summary: Option<String>,
    scope: &ProjectScope,
) -> laravel::Result<Reference> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let issue = find_live_issue_in_project(workspace_id, project_id, issue_id).await?;
        ensure_reference_room(issue.id, "file_id").await?;

        let summary = summary.unwrap_or_default();
        let reference = match (input.file_id, input.url) {
            (Some(file_id), None) => file_reference(workspace_id, user_id, file_id, input.name, summary, scope).await?,
            (None, Some(url)) => link_reference(workspace_id, user_id, url, input.name, summary).await?,
            _ => {
                return Err(InvalidInput::new()
                    .with("file_id", "Send either a file_id or a url.")
                    .into());
            }
        };
        let (reference_id, issue_id) = (reference.id, issue.id);
        let attached = db::query!(
            tx,
            "INSERT INTO reference_targets (reference_id, issue_id, created_at) VALUES ({reference_id}, {issue_id}, now()) ON CONFLICT DO NOTHING RETURNING reference_id"
        )
        .insert_returning_as::<Uuid>()
        .await?;
        let mut changes = vec![issue_change(issue.id)];
        if attached.is_some() {
            changes.extend(attachment_activity(&reference, issue.id, user_id, "attachment.added").await?);
        }
        record_change(tx, workspace_id, &changes).await?;

        Ok(reference)
    })
    .await
}

pub async fn remove_reference(
    workspace_id: Uuid,
    actor_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    reference_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let issue = find_live_issue_in_project(workspace_id, project_id, issue_id).await?;
        let mut reference = find_reference(workspace_id, issue.id, reference_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if !targets_within(scope, reference.id).await? {
            return Err(laravel::abort(404));
        }

        let issue_id = issue.id;
        db::query!(
            tx,
            "DELETE FROM reference_targets WHERE reference_id = {reference_id} AND issue_id = {issue_id}"
        )
        .statement()
        .await?;
        let cleared = db::query!(
            tx,
            "UPDATE acceptance_criteria SET evidence_reference_id = NULL WHERE evidence_reference_id = {reference_id} AND issue_id = {issue_id}"
        )
        .statement()
        .await?;
        let remaining = db::query!(
            tx,
            "SELECT count(*) FROM reference_targets WHERE reference_id = {reference_id}"
        )
        .scalar::<i64>()
        .await?
        .unwrap_or(0);
        if remaining == 0 {
            let updated_at: Timestamp = laravel::now().into();
            update!(reference { updated_at }).await?;
        }
        let mut changes = vec![issue_change(issue.id)];
        if cleared.rows_affected() > 0 {
            changes.push(Change {
                model: "acceptance_criteria",
                id: issue.id,
                action: Action::Update,
            });
        }
        changes.extend(attachment_activity(&reference, issue.id, actor_id, "attachment.removed").await?);
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

pub async fn ensure_reference_room(issue_id: Uuid, field: &str) -> laravel::Result<()> {
    let count = db::table("reference_targets")
        .filter(col("issue_id").eq(issue_id))
        .count()
        .await?;
    if count >= REFERENCES_PER_ISSUE {
        return Err(InvalidInput::new()
            .with(field, "This issue has too many references.")
            .into());
    }

    Ok(())
}

pub async fn targets_within(scope: &ProjectScope, reference_id: Uuid) -> laravel::Result<bool> {
    if *scope == ProjectScope::All {
        return Ok(true);
    }

    let issue_ids = db::table("reference_targets")
        .filter(col("reference_id").eq(reference_id) & col("issue_id").is_not_null())
        .pluck::<Uuid>("issue_id")
        .await?;
    let mut project_ids = Issue::query()
        .filter(Issue::id.is_in(issue_ids))
        .pluck(Issue::project_id)
        .await?;
    project_ids.extend(
        db::table("reference_targets")
            .filter(col("reference_id").eq(reference_id) & col("project_id").is_not_null())
            .pluck::<Uuid>("project_id")
            .await?,
    );

    Ok(project_ids.into_iter().all(|project_id| scope.allows(project_id)))
}

pub async fn attachment_activity(
    reference: &Reference,
    issue_id: Uuid,
    actor_id: Uuid,
    kind: &str,
) -> laravel::Result<Option<Change>> {
    let data = json!({ "reference_id": reference.id, "name": reference.name });

    record_activity(reference.workspace_id, issue_id, actor_id, None, kind, data, None).await
}

pub fn issue_change(issue_id: Uuid) -> Change {
    Change {
        model: "references",
        id: issue_id,
        action: Action::Update,
    }
}

async fn file_reference(
    workspace_id: Uuid,
    user_id: Uuid,
    file_id: Uuid,
    name: Option<String>,
    summary: String,
    scope: &ProjectScope,
) -> laravel::Result<Reference> {
    let unusable = || InvalidInput::new().with("file_id", "Choose a file you uploaded and have not used elsewhere.");
    if let Some(reference) =
        Reference::first_where(Reference::workspace_id.eq(workspace_id) & Reference::file_id.eq(file_id)).await?
    {
        if !targets_within(scope, reference.id).await? {
            return Err(unusable().into());
        }

        return Ok(reference);
    }

    let mut file = File::first_where(
        File::workspace_id.eq(workspace_id)
            & File::id.eq(file_id)
            & File::uploader_id.eq(user_id)
            & File::issue_id.is_null()
            & File::comment_id.is_null()
            & File::page_id.is_null()
            & File::session_entry_id.is_null(),
    )
    .await?
    .ok_or_else(unusable)?;
    if file.deleted_at.is_some() {
        let deleted_at: Option<Timestamp> = None;
        update!(file { deleted_at }).await?;
    }

    create!(Reference {
        workspace_id,
        file_id: Some(file.id),
        name: name.unwrap_or(file.name),
        kind: kind_of(&file.mime),
        summary,
        added_by: user_id,
    })
    .await
}

async fn link_reference(
    workspace_id: Uuid,
    user_id: Uuid,
    url: String,
    name: Option<String>,
    summary: String,
) -> laravel::Result<Reference> {
    let name = name.ok_or_else(|| InvalidInput::new().with("name", "Name the link."))?;

    create!(Reference {
        workspace_id,
        url: Some(url),
        name,
        kind: ReferenceKind::Link,
        summary,
        added_by: user_id,
    })
    .await
}
