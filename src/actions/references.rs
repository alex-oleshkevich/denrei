use std::collections::HashMap;

use laravel::db::{self, Condition, Transaction, col};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;
use serde_json::json;

use crate::actions::activity::record_activity;
use crate::actions::files::usable_files;
use crate::actions::issues::find_live_issue_in_project;
use crate::actions::members::lock_workspace;
use crate::actions::plans::{find_plan, save_content};
use crate::actions::projects::ProjectScope;
use crate::http::handlers::files::download_url;
use crate::models::{Issue, Plan, Reference, ReferenceKind};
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

/// Where an agent reads it: the link of a file lives an hour, so it is made each time.
pub fn address_of(reference: &Reference) -> laravel::Result<String> {
    match reference.file_id {
        Some(file_id) => download_url(file_id),
        None => Ok(reference.url.clone().unwrap_or_default()),
    }
}

/// What a reference hangs on.
#[derive(Clone, Copy)]
pub enum Target {
    Issue(Uuid),
    Plan(Uuid),
}

impl Target {
    fn column(self) -> (&'static str, Uuid) {
        match self {
            Self::Issue(issue_id) => ("issue_id", issue_id),
            Self::Plan(plan_id) => ("plan_id", plan_id),
        }
    }
}

fn on_target(target: Target) -> Condition {
    let (column, id) = target.column();

    Reference::id.is_in(
        db::table("reference_targets")
            .select(["reference_id"])
            .filter(col(column).eq(id)),
    )
}

pub async fn references_on(workspace_id: Uuid, target: Target) -> laravel::Result<Vec<Reference>> {
    Reference::query()
        .filter(Reference::workspace_id.eq(workspace_id) & on_target(target))
        .order_by(Reference::created_at.asc())
        .order_by(Reference::id.asc())
        .limit(REFERENCES_PER_ISSUE)
        .get()
        .await
}

pub async fn references_view(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<ReferencesView> {
    let references = references_on(workspace_id, Target::Issue(issue_id)).await?;

    Ok(ReferencesView {
        issue_id,
        references: references.iter().map(ReferenceView::from).collect(),
    })
}

/// The references of several plans in two queries, oldest first.
pub async fn plan_references(plan_ids: &[Uuid]) -> laravel::Result<HashMap<Uuid, Vec<Reference>>> {
    let mut by_plan: HashMap<Uuid, Vec<Reference>> = HashMap::new();
    if plan_ids.is_empty() {
        return Ok(by_plan);
    }

    let plan_ids = db::Json(plan_ids);
    let links = db::query!(
        "SELECT reference_id, plan_id FROM reference_targets WHERE plan_id IN (SELECT value::uuid FROM jsonb_array_elements_text({plan_ids}))"
    )
    .select_as::<(Uuid, Uuid)>()
    .await?;
    let references = Reference::query()
        .filter(Reference::id.is_in(links.iter().map(|(reference_id, _)| *reference_id).collect::<Vec<_>>()))
        .order_by(Reference::created_at.asc())
        .order_by(Reference::id.asc())
        .get()
        .await?;
    for reference in references {
        for (_, plan_id) in links.iter().filter(|(reference_id, _)| *reference_id == reference.id) {
            by_plan.entry(*plan_id).or_default().push(reference.clone());
        }
    }

    Ok(by_plan)
}

pub async fn find_reference(
    workspace_id: Uuid,
    target: Target,
    reference_id: Uuid,
) -> laravel::Result<Option<Reference>> {
    Reference::first_where(
        Reference::workspace_id.eq(workspace_id) & Reference::id.eq(reference_id) & on_target(target),
    )
    .await
}

async fn new_reference(
    workspace_id: Uuid,
    user_id: Uuid,
    target: Target,
    input: NewReference,
    summary: Option<String>,
    scope: &ProjectScope,
) -> laravel::Result<Reference> {
    ensure_reference_room(target, "file_id").await?;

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

    Ok(reference)
}

/// Whether the target did not have the reference yet.
async fn add_target(tx: &mut Transaction<'_>, reference_id: Uuid, target: Target) -> laravel::Result<bool> {
    let added = match target {
        Target::Issue(issue_id) => db::query!(
            tx,
            "INSERT INTO reference_targets (reference_id, issue_id, created_at) VALUES ({reference_id}, {issue_id}, now()) ON CONFLICT DO NOTHING RETURNING reference_id"
        )
        .insert_returning_as::<Uuid>()
        .await?,
        Target::Plan(plan_id) => db::query!(
            tx,
            "INSERT INTO reference_targets (reference_id, plan_id, created_at) SELECT {reference_id}, {plan_id}, now() WHERE NOT EXISTS (SELECT 1 FROM reference_targets WHERE reference_id = {reference_id} AND plan_id = {plan_id}) RETURNING reference_id"
        )
        .insert_returning_as::<Uuid>()
        .await?,
    };

    Ok(added.is_some())
}

/// Takes the reference off one target; one left without any is swept a day later.
async fn remove_target(tx: &mut Transaction<'_>, reference: &mut Reference, target: Target) -> laravel::Result<()> {
    let (column, id) = target.column();
    db::table("reference_targets")
        .filter(col("reference_id").eq(reference.id) & col(column).eq(id))
        .delete()
        .await?;
    let reference_id = reference.id;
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

    Ok(())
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
        let target = Target::Issue(issue.id);
        let reference = new_reference(workspace_id, user_id, target, input, summary, scope).await?;
        let mut changes = vec![references_change(issue.id)];
        if add_target(tx, reference.id, target).await? {
            changes.extend(attachment_activity(&reference, issue.id, user_id, "attachment.added").await?);
        }
        record_change(tx, workspace_id, &changes).await?;

        Ok(reference)
    })
    .await
}

pub async fn attach_plan_reference(
    workspace_id: Uuid,
    user_id: Uuid,
    plan_id: Uuid,
    input: NewReference,
    scope: &ProjectScope,
) -> laravel::Result<Reference> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let target = Target::Plan(plan.id);
        let reference = new_reference(workspace_id, user_id, target, input, None, scope).await?;
        add_target(tx, reference.id, target).await?;
        save_content(tx, &mut plan, "references").await?;

        Ok(reference)
    })
    .await
}

/// The reference of a target that this scope may change, which means all of its targets.
async fn changeable_reference(
    workspace_id: Uuid,
    target: Target,
    reference_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<Reference> {
    let reference = find_reference(workspace_id, target, reference_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if !targets_within(scope, reference.id).await? {
        return Err(laravel::abort(404));
    }

    Ok(reference)
}

/// Every issue and plan that shows the reference reloads.
async fn update_reference(
    tx: &mut Transaction<'_>,
    actor_id: Uuid,
    mut reference: Reference,
    change: ReferenceChange,
) -> laravel::Result<Reference> {
    let name = change.name.present().cloned().unwrap_or_else(|| reference.name.clone());
    let summary = match &change.summary {
        Sometimes::Present(summary) => summary.clone().unwrap_or_default(),
        Sometimes::Missing => reference.summary.clone(),
    };
    let is_changed = name != reference.name || summary != reference.summary;
    update!(reference { name, summary }).await?;

    let reference_id = reference.id;
    let targets = db::query!(
        "SELECT issue_id, plan_id FROM reference_targets WHERE reference_id = {reference_id} AND project_id IS NULL"
    )
    .select_as::<(Option<Uuid>, Option<Uuid>)>()
    .await?;
    let mut changes: Vec<Change> = targets
        .iter()
        .filter_map(|(issue_id, plan_id)| issue_id.or(*plan_id).map(references_change))
        .collect();
    if is_changed {
        for issue_id in targets.iter().filter_map(|(issue_id, _)| *issue_id) {
            changes.extend(attachment_activity(&reference, issue_id, actor_id, "attachment.changed").await?);
        }
    }
    record_change(tx, reference.workspace_id, &changes).await?;

    Ok(reference)
}

pub async fn change_reference(
    workspace_id: Uuid,
    actor_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    reference_id: Uuid,
    change: ReferenceChange,
    scope: &ProjectScope,
) -> laravel::Result<Reference> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let issue = find_live_issue_in_project(workspace_id, project_id, issue_id).await?;
        let reference = changeable_reference(workspace_id, Target::Issue(issue.id), reference_id, scope).await?;

        update_reference(tx, actor_id, reference, change).await
    })
    .await
}

pub async fn change_plan_reference(
    workspace_id: Uuid,
    actor_id: Uuid,
    plan_id: Uuid,
    reference_id: Uuid,
    change: ReferenceChange,
    scope: &ProjectScope,
) -> laravel::Result<Reference> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let reference = changeable_reference(workspace_id, Target::Plan(plan.id), reference_id, scope).await?;
        let reference = update_reference(tx, actor_id, reference, change).await?;
        save_content(tx, &mut plan, "references").await?;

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
        let target = Target::Issue(issue.id);
        let mut reference = changeable_reference(workspace_id, target, reference_id, scope).await?;
        remove_target(tx, &mut reference, target).await?;
        let issue_id = issue.id;
        let cleared = db::query!(
            tx,
            "UPDATE acceptance_criteria SET evidence_reference_id = NULL WHERE evidence_reference_id = {reference_id} AND issue_id = {issue_id}"
        )
        .statement()
        .await?;
        let mut changes = vec![references_change(issue.id)];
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

pub async fn remove_plan_reference(
    workspace_id: Uuid,
    plan_id: Uuid,
    reference_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let target = Target::Plan(plan.id);
        let mut reference = changeable_reference(workspace_id, target, reference_id, scope).await?;
        remove_target(tx, &mut reference, target).await?;
        save_content(tx, &mut plan, "references").await?;

        Ok(())
    })
    .await
}

pub async fn ensure_reference_room(target: Target, field: &str) -> laravel::Result<()> {
    let (column, id) = target.column();
    let count = db::table("reference_targets")
        .filter(col(column).eq(id))
        .count()
        .await?;
    if count >= REFERENCES_PER_ISSUE {
        return Err(InvalidInput::new()
            .with(field, "There are too many references here.")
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
    let plan_ids = db::table("reference_targets")
        .filter(col("reference_id").eq(reference_id) & col("plan_id").is_not_null())
        .pluck::<Uuid>("plan_id")
        .await?;
    let plan_projects = Plan::query().filter(Plan::id.is_in(plan_ids)).get().await?;
    // A plan without a project is outside every project-limited key.
    if plan_projects.iter().any(|plan| !scope.allows_home(plan.project_id)) {
        return Ok(false);
    }
    project_ids.extend(
        db::table("reference_targets")
            .filter(col("reference_id").eq(reference_id) & col("project_id").is_not_null())
            .pluck::<Uuid>("project_id")
            .await?,
    );

    Ok(project_ids.into_iter().all(|project_id| scope.allows(project_id)))
}

async fn attachment_activity(
    reference: &Reference,
    issue_id: Uuid,
    actor_id: Uuid,
    kind: &str,
) -> laravel::Result<Option<Change>> {
    let data = json!({ "reference_id": reference.id, "name": reference.name });

    record_activity(reference.workspace_id, issue_id, actor_id, None, kind, data, None).await
}

fn references_change(target_id: Uuid) -> Change {
    Change {
        model: "references",
        id: target_id,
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

    let mut file = usable_files(workspace_id, user_id, &[file_id], scope)
        .await?
        .pop()
        .filter(|file| {
            let owners = [file.issue_id, file.comment_id, file.page_id, file.session_entry_id];

            file.uploader_id == user_id && owners.iter().all(Option::is_none)
        })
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
