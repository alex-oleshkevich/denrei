use laravel::db::{self, AnyTransaction};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::Serialize;

use crate::models::{Hue, Label};

#[derive(Serialize)]
pub struct LabelView {
    label_id: Uuid,
    project_id: Option<Uuid>,
    name: String,
    hue: Hue,
    group_name: Option<String>,
    description: String,
    archived_at: Option<Timestamp>,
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
            created_at: label.created_at,
            updated_at: label.updated_at,
        }
    }
}

pub async fn find_label(workspace_id: Uuid, label_id: Uuid) -> laravel::Result<Option<Label>> {
    Label::first_where(Label::workspace_id.eq(workspace_id) & Label::id.eq(label_id)).await
}

pub async fn ensure_name_is_free(
    tx: &mut AnyTransaction<'_>,
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    name: &str,
    except: Option<Uuid>,
) -> laravel::Result<()> {
    let taken = db::query!(
        tx,
        "SELECT count(*) FROM labels WHERE workspace_id = {workspace_id} AND lower(name) = lower({name}) AND ({project_id}::uuid IS NULL OR project_id IS NULL OR project_id = {project_id}) AND ({except}::uuid IS NULL OR id <> {except})"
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
