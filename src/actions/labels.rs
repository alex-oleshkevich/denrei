use laravel::db::{self, Transaction};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;
use serde_json::json;

use crate::actions::activity::record_activity;
use crate::actions::issues::{IssueView, find_live_issue_in_project};
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::models::{Hue, IssueLabel, Label};
use crate::rules::NoHiddenCharacters;
use crate::sync::{Action, Change, record_change, trash_action};

pub const LABELS_PER_WORKSPACE: u64 = 1000;
const LABELS_PER_ISSUE: usize = 20;

#[derive(Serialize)]
pub struct LabelView {
    label_id: Uuid,
    project_id: Option<Uuid>,
    name: String,
    hue: Hue,
    group_name: Option<String>,
    description: String,
    archived_at: Option<Timestamp>,
    deleted_at: Option<Timestamp>,
    created_at: Timestamp,
    updated_at: Timestamp,
}

impl From<&Label> for LabelView {
    fn from(label: &Label) -> Self {
        Self {
            label_id: label.id,
            project_id: label.project_id,
            name: label.name.clone(),
            hue: label.hue,
            group_name: label.group_name.clone(),
            description: label.description.clone(),
            archived_at: label.archived_at,
            deleted_at: label.deleted_at,
            created_at: label.created_at,
            updated_at: label.updated_at,
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewLabel {
    #[validate(required, max_length(64), NoHiddenCharacters)]
    pub name: String,
    pub hue: Hue,
    #[validate(max_length(64), NoHiddenCharacters)]
    pub group_name: Option<String>,
    #[validate(max_length(1000))]
    pub description: Option<String>,
    pub project_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct LabelChange {
    #[validate(required, max_length(64), NoHiddenCharacters)]
    pub name: Sometimes<String>,
    pub hue: Sometimes<Hue>,
    #[validate(max_length(64), NoHiddenCharacters)]
    pub group_name: Sometimes<Option<String>>,
    #[validate(max_length(1000))]
    pub description: Sometimes<Option<String>>,
    pub archived: Sometimes<bool>,
}

pub async fn find_label(workspace_id: Uuid, label_id: Uuid) -> laravel::Result<Option<Label>> {
    Label::first_where(Label::workspace_id.eq(workspace_id) & Label::id.eq(label_id) & Label::deleted_at.is_null())
        .await
}

pub async fn find_label_or_trashed(workspace_id: Uuid, label_id: Uuid) -> laravel::Result<Option<Label>> {
    Label::first_where(Label::workspace_id.eq(workspace_id) & Label::id.eq(label_id)).await
}

async fn find_trashed_named(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    name: &str,
    except: Option<Uuid>,
) -> laravel::Result<Option<Label>> {
    let label_id = db::query!(
        tx,
        "SELECT id FROM labels WHERE workspace_id = {workspace_id} AND deleted_at IS NOT NULL AND lower(name) = lower({name}) AND project_id IS NOT DISTINCT FROM {project_id}::uuid AND ({except}::uuid IS NULL OR id <> {except}) LIMIT 1"
    )
    .scalar::<Uuid>()
    .await?;

    match label_id {
        Some(label_id) => Label::find(label_id).await,
        None => Ok(None),
    }
}

async fn label_changes(label: &Label, is_trashed: bool) -> laravel::Result<Vec<Change>> {
    let issue_ids: Vec<Uuid> = IssueLabel::query()
        .filter(IssueLabel::label_id.eq(label.id))
        .pluck(IssueLabel::issue_id)
        .await?;
    let mut changes = vec![Change {
        model: "labels",
        id: label.id,
        action: trash_action(is_trashed),
    }];
    changes.extend(issue_ids.into_iter().map(|id| Change {
        model: "issues",
        id,
        action: Action::Update,
    }));

    Ok(changes)
}

pub async fn ensure_name_is_free(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    name: &str,
    except: Option<Uuid>,
) -> laravel::Result<()> {
    let taken = db::query!(
        tx,
        "SELECT count(*) FROM labels WHERE workspace_id = {workspace_id} AND deleted_at IS NULL AND lower(name) = lower({name}) AND ({project_id}::uuid IS NULL OR project_id IS NULL OR project_id = {project_id}) AND ({except}::uuid IS NULL OR id <> {except})"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);
    if taken > 0 {
        return Err(InvalidInput::new()
            .with(
                "name",
                "A label with this name already exists here or in the workspace.",
            )
            .into());
    }

    Ok(())
}

pub async fn create_label(workspace_id: Uuid, input: NewLabel) -> laravel::Result<(LabelView, bool)> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        if let Some(project_id) = input.project_id
            && find_project(workspace_id, project_id).await?.is_none()
        {
            return Err(InvalidInput::new()
                .with("project_id", "This project is not in the workspace.")
                .into());
        }
        ensure_name_is_free(tx, workspace_id, input.project_id, &input.name, None).await?;
        if let Some(mut label) = find_trashed_named(tx, workspace_id, input.project_id, &input.name, None).await? {
            let deleted_at: Option<Timestamp> = None;
            update!(label { deleted_at }).await?;
            record_change(tx, workspace_id, &label_changes(&label, false).await?).await?;

            return Ok((LabelView::from(&label), true));
        }
        if Label::query()
            .filter(Label::workspace_id.eq(workspace_id))
            .count()
            .await?
            >= LABELS_PER_WORKSPACE
        {
            return Err(InvalidInput::new()
                .with("name", "This workspace has reached its label limit.")
                .into());
        }

        let label = create!(Label {
            workspace_id: workspace_id,
            project_id: input.project_id,
            name: input.name.as_str(),
            hue: input.hue,
            group_name: input.group_name.as_deref(),
            description: input.description.as_deref().unwrap_or_default(),
        })
        .await?;
        let changes = [Change {
            model: "labels",
            id: label.id,
            action: Action::Insert,
        }];
        record_change(tx, workspace_id, &changes).await?;

        Ok((LabelView::from(&label), false))
    })
    .await
}

pub async fn update_label(workspace_id: Uuid, label_id: Uuid, change: &LabelChange) -> laravel::Result<LabelView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut label = find_label(workspace_id, label_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let name = change.name.present().unwrap_or(&label.name).clone();
        let hue = change.hue.present().copied().unwrap_or(label.hue);
        let group_name = match &change.group_name {
            Sometimes::Present(group_name) => group_name.clone(),
            Sometimes::Missing => label.group_name.clone(),
        };
        let description = match &change.description {
            Sometimes::Present(description) => description.clone().unwrap_or_default(),
            Sometimes::Missing => label.description.clone(),
        };
        let archived_at = match change.archived.present() {
            Some(true) => label.archived_at.or_else(|| Some(laravel::now().into())),
            Some(false) => None,
            None => label.archived_at,
        };

        let is_change = name != label.name
            || hue != label.hue
            || group_name != label.group_name
            || description != label.description
            || archived_at.is_some() != label.archived_at.is_some();
        if is_change {
            if name != label.name {
                ensure_name_is_free(tx, workspace_id, label.project_id, &name, Some(label.id)).await?;
                if find_trashed_named(tx, workspace_id, label.project_id, &name, Some(label.id))
                    .await?
                    .is_some()
                {
                    return Err(InvalidInput::new()
                        .with(
                            "name",
                            "A label in the trash has this name. Restore it or pick another name.",
                        )
                        .into());
                }
            }
            update!(label {
                name,
                hue,
                group_name,
                description,
                archived_at
            })
            .await?;
            let changes = [Change {
                model: "labels",
                id: label.id,
                action: Action::Update,
            }];
            record_change(tx, workspace_id, &changes).await?;
        }

        Ok(LabelView::from(&label))
    })
    .await
}

pub async fn trash_label(workspace_id: Uuid, label_id: Uuid) -> laravel::Result<LabelView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut label = find_label_or_trashed(workspace_id, label_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if label.deleted_at.is_none() {
            let deleted_at: Option<Timestamp> = Some(laravel::now().into());
            update!(label { deleted_at }).await?;
            record_change(tx, workspace_id, &label_changes(&label, true).await?).await?;
            label = Label::find(label.id).await?.ok_or_else(|| laravel::abort(404))?;
        }

        Ok(LabelView::from(&label))
    })
    .await
}

pub async fn restore_label(workspace_id: Uuid, label_id: Uuid) -> laravel::Result<LabelView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut label = find_label_or_trashed(workspace_id, label_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if label.deleted_at.is_some() {
            ensure_name_is_free(tx, workspace_id, label.project_id, &label.name, Some(label.id)).await?;
            let deleted_at: Option<Timestamp> = None;
            update!(label { deleted_at }).await?;
            record_change(tx, workspace_id, &label_changes(&label, false).await?).await?;
        }

        Ok(LabelView::from(&label))
    })
    .await
}

pub async fn usable_labels(workspace_id: Uuid, project_id: Uuid) -> laravel::Result<Vec<Label>> {
    Label::query()
        .filter(
            Label::workspace_id.eq(workspace_id)
                & (Label::project_id.is_null() | Label::project_id.eq(project_id))
                & Label::archived_at.is_null()
                & Label::deleted_at.is_null(),
        )
        .order_by(Label::name.asc())
        .get()
        .await
}

pub fn ensure_label_cap<T>(field: &str, label_ids: &[T]) -> laravel::Result<()> {
    if label_ids.len() > LABELS_PER_ISSUE {
        return Err(InvalidInput::new()
            .with(field, format!("An issue can have at most {LABELS_PER_ISSUE} labels."))
            .into());
    }

    Ok(())
}

pub async fn set_issue_labels(
    workspace_id: Uuid,
    user_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    mut label_ids: Vec<Uuid>,
) -> laravel::Result<IssueView> {
    label_ids.sort();
    label_ids.dedup();
    ensure_label_cap("label_ids", &label_ids)?;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut issue = find_live_issue_in_project(workspace_id, project_id, issue_id).await?;
        let current: Vec<Uuid> = IssueLabel::query()
            .filter(IssueLabel::issue_id.eq(issue.id))
            .pluck(IssueLabel::label_id)
            .await?;
        let added: Vec<Uuid> = label_ids.iter().filter(|id| !current.contains(id)).copied().collect();
        let removed: Vec<Uuid> = current.iter().filter(|id| !label_ids.contains(id)).copied().collect();

        let usable = usable_labels(workspace_id, issue.project_id).await?;
        if added.iter().any(|id| usable.iter().all(|label| label.id != *id)) {
            return Err(InvalidInput::new()
                .with(
                    "label_ids",
                    "Each new label must be active and belong to the workspace or the project.",
                )
                .into());
        }

        let issue_id = issue.id;
        let mut changes = Vec::new();
        for label_id in &added {
            db::query!(
                tx,
                "INSERT INTO issue_labels (issue_id, label_id) VALUES ({issue_id}, {label_id})"
            )
            .statement()
            .await?;
            let data = json!({ "label_id": label_id });
            changes.extend(record_activity(workspace_id, issue_id, user_id, None, "label.added", data, None).await?);
        }
        for label_id in &removed {
            db::query!(
                tx,
                "DELETE FROM issue_labels WHERE issue_id = {issue_id} AND label_id = {label_id}"
            )
            .statement()
            .await?;
            let data = json!({ "label_id": label_id });
            changes.extend(record_activity(workspace_id, issue_id, user_id, None, "label.removed", data, None).await?);
        }
        if !changes.is_empty() {
            let updated_at: Timestamp = laravel::now().into();
            update!(issue { updated_at }).await?;
            changes.push(Change {
                model: "issues",
                id: issue_id,
                action: Action::Update,
            });
            record_change(tx, workspace_id, &changes).await?;
        }

        Ok(IssueView::new(&issue, label_ids))
    })
    .await
}
