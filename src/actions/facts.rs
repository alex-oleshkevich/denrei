use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;

use crate::actions::issues::Person;
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::actions::relations::contains_pattern;
use crate::models::{Fact, FactKind};
use crate::sync::{Action, Change, record_change};

pub const FACTS_PER_PROJECT: i64 = 1000;

pub struct FactFilter {
    pub kind: Option<FactKind>,
    pub is_pinned_only: bool,
    pub query: Option<String>,
    pub include_superseded: bool,
    pub limit: i64,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FactSource {
    Issue {
        issue_id: Uuid,
        key: String,
        title: String,
    },
    Comment {
        comment_id: Uuid,
        issue_id: Uuid,
        key: String,
    },
    Epic {
        epic_id: Uuid,
        title: String,
    },
}

#[derive(db::FromRow)]
struct FactRow {
    fact_id: Uuid,
    project_id: Uuid,
    kind: FactKind,
    text: String,
    is_pinned: bool,
    author_id: Uuid,
    author_name: String,
    superseded_by: Option<Uuid>,
    created_at: Timestamp,
    updated_at: Timestamp,
    issue_id: Option<Uuid>,
    issue_key: Option<String>,
    issue_title: Option<String>,
    comment_id: Option<Uuid>,
    comment_issue_id: Option<Uuid>,
    comment_issue_key: Option<String>,
    epic_id: Option<Uuid>,
    epic_title: Option<String>,
}

#[derive(Serialize)]
pub struct FactView {
    pub fact_id: Uuid,
    project_id: Uuid,
    kind: FactKind,
    text: String,
    is_pinned: bool,
    author: Person,
    source: Option<FactSource>,
    superseded_by: Option<Uuid>,
    created_at: Timestamp,
    updated_at: Timestamp,
}

impl From<FactRow> for FactView {
    fn from(row: FactRow) -> Self {
        let source = match row {
            FactRow {
                issue_id: Some(issue_id),
                issue_key: Some(key),
                issue_title: Some(title),
                ..
            } => Some(FactSource::Issue { issue_id, key, title }),
            FactRow {
                comment_id: Some(comment_id),
                comment_issue_id: Some(issue_id),
                comment_issue_key: Some(ref key),
                ..
            } => Some(FactSource::Comment {
                comment_id,
                issue_id,
                key: key.clone(),
            }),
            FactRow {
                epic_id: Some(epic_id),
                epic_title: Some(ref title),
                ..
            } => Some(FactSource::Epic {
                epic_id,
                title: title.clone(),
            }),
            _ => None,
        };

        Self {
            fact_id: row.fact_id,
            project_id: row.project_id,
            kind: row.kind,
            text: row.text,
            is_pinned: row.is_pinned,
            author: Person {
                user_id: row.author_id,
                name: row.author_name,
            },
            source,
            superseded_by: row.superseded_by,
            created_at: row.created_at,
            updated_at: row.updated_at,
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewFact {
    #[validate(required, max_length(2000))]
    pub text: String,
    pub kind: FactKind,
    pub is_pinned: Option<bool>,
    pub supersedes_fact_id: Option<Uuid>,
    pub source_issue_id: Option<Uuid>,
    pub source_comment_id: Option<Uuid>,
    pub source_epic_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct FactChange {
    #[validate(required, max_length(2000))]
    pub text: Sometimes<String>,
    pub kind: Sometimes<FactKind>,
    pub is_pinned: Sometimes<bool>,
}

async fn fact_rows(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    fact_id: Option<Uuid>,
    filter: &FactFilter,
) -> laravel::Result<Vec<FactRow>> {
    let kind = filter.kind;
    let is_pinned_only = filter.is_pinned_only;
    let include_superseded = filter.include_superseded;
    let pattern = filter.query.as_deref().map(contains_pattern);
    let limit = filter.limit.clamp(1, FACTS_PER_PROJECT);

    db::query!(
        "SELECT f.id AS fact_id, f.project_id, f.kind, f.text, f.is_pinned, f.author_id, u.name AS author_name, \
                f.superseded_by, f.created_at, f.updated_at, \
                si.id AS issue_id, sp.key || '-' || si.number AS issue_key, si.title AS issue_title, \
                sc.id AS comment_id, sci.id AS comment_issue_id, scp.key || '-' || sci.number AS comment_issue_key, \
                se.id AS epic_id, se.title AS epic_title \
         FROM facts f \
         JOIN users u ON u.id = f.author_id \
         LEFT JOIN issues si ON si.id = f.source_issue_id \
         LEFT JOIN projects sp ON sp.id = si.project_id \
         LEFT JOIN comments sc ON sc.id = f.source_comment_id \
         LEFT JOIN issues sci ON sci.id = sc.issue_id \
         LEFT JOIN projects scp ON scp.id = sci.project_id \
         LEFT JOIN epics se ON se.id = f.source_epic_id \
         WHERE f.workspace_id = {workspace_id} \
           AND ({project_id}::uuid IS NULL OR f.project_id = {project_id}) \
           AND ({fact_id}::uuid IS NULL OR f.id = {fact_id}) \
           AND ({kind}::text IS NULL OR f.kind = {kind}) \
           AND (NOT {is_pinned_only} OR f.is_pinned) \
           AND ({pattern}::text IS NULL OR f.text ILIKE {pattern}) \
           AND ({include_superseded} OR f.superseded_by IS NULL) \
         ORDER BY f.is_pinned DESC, f.created_at DESC, f.id \
         LIMIT {limit}"
    )
    .select_as::<FactRow>()
    .await
}

pub async fn list_facts(workspace_id: Uuid, project_id: Uuid, filter: &FactFilter) -> laravel::Result<Vec<FactView>> {
    let rows = fact_rows(workspace_id, Some(project_id), None, filter).await?;

    Ok(rows.into_iter().map(FactView::from).collect())
}

pub async fn fact_view(workspace_id: Uuid, fact_id: Uuid) -> laravel::Result<Option<FactView>> {
    let filter = FactFilter {
        kind: None,
        is_pinned_only: false,
        query: None,
        include_superseded: true,
        limit: 1,
    };
    let rows = fact_rows(workspace_id, None, Some(fact_id), &filter).await?;

    Ok(rows.into_iter().next().map(FactView::from))
}

async fn find_fact_in_project(workspace_id: Uuid, project_id: Uuid, fact_id: Uuid) -> laravel::Result<Fact> {
    Fact::first_where(Fact::workspace_id.eq(workspace_id) & Fact::project_id.eq(project_id) & Fact::id.eq(fact_id))
        .await?
        .ok_or_else(|| laravel::abort(404))
}

async fn ensure_source_in_project(project_id: Uuid, input: &NewFact) -> laravel::Result<()> {
    let source_count = [input.source_issue_id, input.source_comment_id, input.source_epic_id]
        .iter()
        .flatten()
        .count();
    if source_count > 1 {
        return Err(InvalidInput::new().with("source", "Give one source at most.").into());
    }

    let (field, found) = if let Some(issue_id) = input.source_issue_id {
        let found = db::query!(
            "SELECT 1 FROM issues WHERE id = {issue_id} AND project_id = {project_id} AND deleted_at IS NULL"
        )
        .scalar::<i32>()
        .await?;
        ("source_issue_id", found)
    } else if let Some(comment_id) = input.source_comment_id {
        let found = db::query!(
            "SELECT 1 FROM comments c JOIN issues i ON i.id = c.issue_id WHERE c.id = {comment_id} AND i.project_id = {project_id}"
        )
        .scalar::<i32>()
        .await?;
        ("source_comment_id", found)
    } else if let Some(epic_id) = input.source_epic_id {
        let found = db::query!("SELECT 1 FROM epics WHERE id = {epic_id} AND project_id = {project_id}")
            .scalar::<i32>()
            .await?;
        ("source_epic_id", found)
    } else {
        return Ok(());
    };
    if found.is_none() {
        return Err(InvalidInput::new()
            .with(field, "This source does not belong to the project.")
            .into());
    }

    Ok(())
}

async fn ensure_fact_cap(project_id: Uuid) -> laravel::Result<()> {
    let count = Fact::query().filter(Fact::project_id.eq(project_id)).count().await?;
    if count >= FACTS_PER_PROJECT.cast_unsigned() {
        return Err(InvalidInput::new()
            .with("text", "This project has too many facts.")
            .into());
    }

    Ok(())
}

pub async fn create_fact(
    workspace_id: Uuid,
    author_id: Uuid,
    project_id: Uuid,
    input: NewFact,
) -> laravel::Result<FactView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project = find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        ensure_fact_cap(project.id).await?;
        ensure_source_in_project(project.id, &input).await?;
        let replaced = match input.supersedes_fact_id {
            Some(fact_id) => {
                let fact = Fact::first_where(Fact::project_id.eq(project.id) & Fact::id.eq(fact_id))
                    .await?
                    .ok_or_else(|| {
                        InvalidInput::new().with("supersedes_fact_id", "This fact does not belong to the project.")
                    })?;
                if fact.superseded_by.is_some() {
                    return Err(InvalidInput::new()
                        .with("supersedes_fact_id", "This fact was already replaced.")
                        .into());
                }
                Some(fact)
            }
            None => None,
        };

        let fact = create!(Fact {
            workspace_id: workspace_id,
            project_id: project.id,
            kind: input.kind,
            text: input.text.as_str(),
            is_pinned: input.is_pinned.unwrap_or(false),
            author_id: author_id,
            source_issue_id: input.source_issue_id,
            source_comment_id: input.source_comment_id,
            source_epic_id: input.source_epic_id,
        })
        .await?;
        let mut changes = vec![Change {
            model: "facts",
            id: fact.id,
            action: Action::Insert,
        }];
        if let Some(mut replaced) = replaced {
            changes.push(Change {
                model: "facts",
                id: replaced.id,
                action: Action::Update,
            });
            update!(replaced {
                superseded_by: Some(fact.id)
            })
            .await?;
        }
        record_change(tx, workspace_id, &changes).await?;

        fact_view(workspace_id, fact.id)
            .await?
            .ok_or_else(|| laravel::abort(404))
    })
    .await
}

pub async fn update_fact(
    workspace_id: Uuid,
    project_id: Uuid,
    fact_id: Uuid,
    change: FactChange,
) -> laravel::Result<FactView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut fact = find_fact_in_project(workspace_id, project_id, fact_id).await?;
        let text = change.text.present().unwrap_or(&fact.text).clone();
        let kind = change.kind.present().copied().unwrap_or(fact.kind);
        let is_pinned = change.is_pinned.present().copied().unwrap_or(fact.is_pinned);

        update!(fact { text, kind, is_pinned }).await?;
        let changes = [Change {
            model: "facts",
            id: fact.id,
            action: Action::Update,
        }];
        record_change(tx, workspace_id, &changes).await?;

        fact_view(workspace_id, fact.id)
            .await?
            .ok_or_else(|| laravel::abort(404))
    })
    .await
}

pub async fn delete_fact(workspace_id: Uuid, project_id: Uuid, fact_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let fact = find_fact_in_project(workspace_id, project_id, fact_id).await?;
        let reinstated_ids: Vec<Uuid> = Fact::query()
            .filter(Fact::superseded_by.eq(fact.id))
            .pluck(Fact::id)
            .await?;
        Fact::query().filter(Fact::id.eq(fact.id)).delete().await?;

        let mut changes = vec![Change {
            model: "facts",
            id: fact.id,
            action: Action::Delete,
        }];
        changes.extend(reinstated_ids.into_iter().map(|id| Change {
            model: "facts",
            id,
            action: Action::Update,
        }));
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}
