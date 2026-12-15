use laravel::db::{self, Transaction, col};
use laravel::http::{Created, NoContent};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Deserialize;

use crate::actions::issues::{find_issue_in_project, find_live_issue_in_project};
use crate::actions::members::lock_workspace;
use crate::actions::projects::ProjectScope;
use crate::actions::references::{
    REFERENCES_PER_ISSUE, ReferenceView, ReferencesView, find_reference, kind_of, references_view,
};
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{File, Issue, Reference, ReferenceKind, User};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change};

#[laravel::input]
#[validate(authenticated)]
pub struct NewReference {
    file_id: Option<Uuid>,
    #[validate(max_length(2048), url)]
    url: Option<String>,
    #[validate(max_length(255), NoHiddenCharacters)]
    name: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ReferenceChange {
    #[validate(required, max_length(255), NoHiddenCharacters)]
    name: Sometimes<String>,
    #[validate(max_length(1000), NoHiddenCharacters)]
    summary: Sometimes<Option<String>>,
}

#[derive(Deserialize)]
pub struct ReferenceParams {
    slug: SlugParam,
    project_id: Uuid,
    issue_id: Uuid,
    reference_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
) -> laravel::Result<Json<ReferencesView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let issue = find_issue_in_project(workspace.id, project_id, issue_id).await?;

    Ok(Json(references_view(workspace.id, issue.id).await?))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
    scope: ProjectScope,
    Valid(input): Valid<NewReference>,
) -> laravel::Result<Created<ReferenceView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let reference = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;
        if target_count(tx, issue.id).await? >= REFERENCES_PER_ISSUE as i64 {
            return Err(InvalidInput::new()
                .with("file_id", "This issue has too many references.")
                .into());
        }

        let reference = match (input.file_id, input.url) {
            (Some(file_id), None) => file_reference(workspace.id, user.id, file_id, input.name, &scope).await?,
            (None, Some(url)) => link_reference(workspace.id, user.id, url, input.name).await?,
            _ => {
                return Err(InvalidInput::new()
                    .with("file_id", "Send either a file_id or a url.")
                    .into());
            }
        };
        let (reference_id, issue_id) = (reference.id, issue.id);
        db::query!(
            tx,
            "INSERT INTO reference_targets (reference_id, issue_id, created_at) VALUES ({reference_id}, {issue_id}, now()) ON CONFLICT DO NOTHING"
        )
        .statement()
        .await?;
        record_change(tx, workspace.id, &[issue_change(issue.id)]).await?;

        Ok(reference)
    })
    .await?;

    Ok(Created(ReferenceView::from(&reference)))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(ReferenceParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        reference_id,
    }): Params<ReferenceParams>,
    scope: ProjectScope,
    Valid(change): Valid<ReferenceChange>,
) -> laravel::Result<Json<ReferenceView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let reference = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;
        let mut reference = find_reference(workspace.id, issue.id, reference_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if !targets_within(&scope, reference.id).await? {
            return Err(laravel::abort(404));
        }
        let name = change.name.present().cloned().unwrap_or_else(|| reference.name.clone());
        let summary = match &change.summary {
            Sometimes::Present(summary) => summary.clone().unwrap_or_default(),
            Sometimes::Missing => reference.summary.clone(),
        };
        update!(reference { name, summary }).await?;

        let issue_ids = db::table("reference_targets")
            .filter(col("reference_id").eq(reference.id) & col("issue_id").is_not_null())
            .pluck::<Uuid>("issue_id")
            .await?;
        let changes: Vec<Change> = issue_ids.into_iter().map(issue_change).collect();
        record_change(tx, workspace.id, &changes).await?;

        Ok(reference)
    })
    .await?;

    Ok(Json(ReferenceView::from(&reference)))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(ReferenceParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        reference_id,
    }): Params<ReferenceParams>,
    scope: ProjectScope,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;
        let mut reference = find_reference(workspace.id, issue.id, reference_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if !targets_within(&scope, reference.id).await? {
            return Err(laravel::abort(404));
        }

        let issue_id = issue.id;
        db::query!(
            tx,
            "DELETE FROM reference_targets WHERE reference_id = {reference_id} AND issue_id = {issue_id}"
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
        record_change(tx, workspace.id, &[issue_change(issue.id)]).await?;

        Ok(())
    })
    .await?;

    Ok(NoContent)
}

async fn target_count(tx: &mut Transaction<'_>, issue_id: Uuid) -> laravel::Result<i64> {
    Ok(
        db::query!(tx, "SELECT count(*) FROM reference_targets WHERE issue_id = {issue_id}")
            .scalar::<i64>()
            .await?
            .unwrap_or(0),
    )
}

async fn targets_within(scope: &ProjectScope, reference_id: Uuid) -> laravel::Result<bool> {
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

fn issue_change(issue_id: Uuid) -> Change {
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
        added_by: user_id,
    })
    .await
}

async fn link_reference(
    workspace_id: Uuid,
    user_id: Uuid,
    url: String,
    name: Option<String>,
) -> laravel::Result<Reference> {
    let name = name.ok_or_else(|| InvalidInput::new().with("name", "Name the link."))?;

    create!(Reference {
        workspace_id,
        url: Some(url),
        name,
        kind: ReferenceKind::Link,
        added_by: user_id,
    })
    .await
}
