use laravel::db;
use laravel::model::{create, update};
use laravel::pagination::CursorPaginator;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use serde::Serialize;

use crate::actions::issues::Person;
use crate::actions::members::lock_workspace;
use crate::actions::projects::find_project;
use crate::actions::relations::contains_pattern;
use crate::models::{AgentMemory, AgentMemoryKind};
use crate::sync::{Action, Change, record_change};

pub const MEMORIES_PER_PROJECT: i64 = 1000;

pub struct MemoryFilter {
    pub kind: Option<AgentMemoryKind>,
    pub is_pinned_only: bool,
    pub query: Option<String>,
    pub include_superseded: bool,
    pub limit: i64,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum MemorySource {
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
struct MemoryRow {
    memory_id: Uuid,
    project_id: Uuid,
    kind: AgentMemoryKind,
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
pub struct MemoryView {
    pub memory_id: Uuid,
    project_id: Uuid,
    kind: AgentMemoryKind,
    text: String,
    is_pinned: bool,
    author: Person,
    source: Option<MemorySource>,
    superseded_by: Option<Uuid>,
    created_at: Timestamp,
    updated_at: Timestamp,
}

impl From<MemoryRow> for MemoryView {
    fn from(row: MemoryRow) -> Self {
        let source = match row {
            MemoryRow {
                issue_id: Some(issue_id),
                issue_key: Some(key),
                issue_title: Some(title),
                ..
            } => Some(MemorySource::Issue { issue_id, key, title }),
            MemoryRow {
                comment_id: Some(comment_id),
                comment_issue_id: Some(issue_id),
                comment_issue_key: Some(ref key),
                ..
            } => Some(MemorySource::Comment {
                comment_id,
                issue_id,
                key: key.clone(),
            }),
            MemoryRow {
                epic_id: Some(epic_id),
                epic_title: Some(ref title),
                ..
            } => Some(MemorySource::Epic {
                epic_id,
                title: title.clone(),
            }),
            _ => None,
        };

        Self {
            memory_id: row.memory_id,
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
pub struct NewMemory {
    #[validate(required, max_length(2000))]
    pub text: String,
    pub kind: AgentMemoryKind,
    pub is_pinned: Option<bool>,
    pub supersedes_memory_id: Option<Uuid>,
    pub source_issue_id: Option<Uuid>,
    pub source_comment_id: Option<Uuid>,
    pub source_epic_id: Option<Uuid>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct MemoryChange {
    #[validate(required, max_length(2000))]
    pub text: Sometimes<String>,
    pub kind: Sometimes<AgentMemoryKind>,
    pub is_pinned: Sometimes<bool>,
}

async fn memory_rows(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    memory_ids: Option<&[Uuid]>,
    filter: &MemoryFilter,
) -> laravel::Result<Vec<MemoryRow>> {
    let memory_ids = memory_ids.map(|ids| ids.iter().map(Uuid::to_string).collect::<Vec<_>>().join(","));
    let kind = filter.kind;
    let is_pinned_only = filter.is_pinned_only;
    let include_superseded = filter.include_superseded;
    let pattern = filter.query.as_deref().map(contains_pattern);
    let limit = filter.limit.clamp(1, MEMORIES_PER_PROJECT);

    db::query!(
        "SELECT f.id AS memory_id, f.project_id, f.kind, f.text, f.is_pinned, f.author_id, u.name AS author_name, \
                f.superseded_by, f.created_at, f.updated_at, \
                si.id AS issue_id, sp.key || '-' || si.number AS issue_key, si.title AS issue_title, \
                sc.id AS comment_id, sci.id AS comment_issue_id, scp.key || '-' || sci.number AS comment_issue_key, \
                se.id AS epic_id, se.title AS epic_title \
         FROM agent_memories f \
         JOIN users u ON u.id = f.author_id \
         LEFT JOIN issues si ON si.id = f.source_issue_id \
         LEFT JOIN projects sp ON sp.id = si.project_id \
         LEFT JOIN comments sc ON sc.id = f.source_comment_id \
         LEFT JOIN issues sci ON sci.id = sc.issue_id \
         LEFT JOIN projects scp ON scp.id = sci.project_id \
         LEFT JOIN epics se ON se.id = f.source_epic_id AND se.deleted_at IS NULL \
         WHERE f.workspace_id = {workspace_id} \
           AND ({project_id}::uuid IS NULL OR f.project_id = {project_id}) \
           AND ({memory_ids}::text IS NULL OR f.id = ANY(string_to_array({memory_ids}, ',')::uuid[])) \
           AND ({kind}::text IS NULL OR f.kind = {kind}) \
           AND (NOT {is_pinned_only} OR f.is_pinned) \
           AND ({pattern}::text IS NULL OR f.text ILIKE {pattern}) \
           AND ({include_superseded} OR f.superseded_by IS NULL) \
         ORDER BY f.is_pinned DESC, f.created_at DESC, f.id \
         LIMIT {limit}"
    )
    .select_as::<MemoryRow>()
    .await
}

pub async fn list_memories(
    workspace_id: Uuid,
    project_id: Uuid,
    filter: &MemoryFilter,
) -> laravel::Result<Vec<MemoryView>> {
    let rows = memory_rows(workspace_id, Some(project_id), None, filter).await?;

    Ok(rows.into_iter().map(MemoryView::from).collect())
}

pub async fn memory_page(
    workspace_id: Uuid,
    project_id: Uuid,
    filter: &MemoryFilter,
    cursor: Option<&str>,
) -> laravel::Result<CursorPaginator<AgentMemory>> {
    let pattern = filter.query.as_deref().map(contains_pattern);

    AgentMemory::query()
        .filter(AgentMemory::workspace_id.eq(workspace_id) & AgentMemory::project_id.eq(project_id))
        .filter(filter.kind.map(|kind| AgentMemory::kind.eq(kind)))
        .filter(filter.is_pinned_only.then(|| AgentMemory::is_pinned.eq(true)))
        .filter(pattern.map(|pattern| db::Condition::from(db::raw!("agent_memories.text ILIKE {pattern}"))))
        .filter((!filter.include_superseded).then(|| AgentMemory::superseded_by.is_null()))
        .order_by(AgentMemory::is_pinned.desc())
        .order_by(AgentMemory::created_at.desc())
        .order_by(AgentMemory::id.asc())
        .cursor_paginate(filter.limit.clamp(1, MEMORIES_PER_PROJECT) as u64)
        .cursor(cursor)
        .await
}

pub async fn memory_views(workspace_id: Uuid, memory_ids: &[Uuid]) -> laravel::Result<Vec<MemoryView>> {
    let filter = MemoryFilter {
        kind: None,
        is_pinned_only: false,
        query: None,
        include_superseded: true,
        limit: memory_ids.len() as i64,
    };
    let rows = memory_rows(workspace_id, None, Some(memory_ids), &filter).await?;

    Ok(rows.into_iter().map(MemoryView::from).collect())
}

pub async fn memory_view(workspace_id: Uuid, memory_id: Uuid) -> laravel::Result<Option<MemoryView>> {
    let filter = MemoryFilter {
        kind: None,
        is_pinned_only: false,
        query: None,
        include_superseded: true,
        limit: 1,
    };
    let rows = memory_rows(workspace_id, None, Some(&[memory_id]), &filter).await?;

    Ok(rows.into_iter().next().map(MemoryView::from))
}

async fn find_memory_in_project(workspace_id: Uuid, project_id: Uuid, memory_id: Uuid) -> laravel::Result<AgentMemory> {
    AgentMemory::first_where(
        AgentMemory::workspace_id.eq(workspace_id)
            & AgentMemory::project_id.eq(project_id)
            & AgentMemory::id.eq(memory_id),
    )
    .await?
    .ok_or_else(|| laravel::abort(404))
}

async fn ensure_source_in_project(project_id: Uuid, input: &NewMemory) -> laravel::Result<()> {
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
        let found =
            db::query!("SELECT 1 FROM epics WHERE id = {epic_id} AND project_id = {project_id} AND deleted_at IS NULL")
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

async fn ensure_memory_cap(project_id: Uuid) -> laravel::Result<()> {
    let count = AgentMemory::query()
        .filter(AgentMemory::project_id.eq(project_id))
        .count()
        .await?;
    if count >= MEMORIES_PER_PROJECT.cast_unsigned() {
        return Err(InvalidInput::new()
            .with("text", "This project has too many memories.")
            .into());
    }

    Ok(())
}

pub async fn create_memory(
    workspace_id: Uuid,
    author_id: Uuid,
    project_id: Uuid,
    input: NewMemory,
) -> laravel::Result<MemoryView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let project = find_project(workspace_id, project_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        ensure_memory_cap(project.id).await?;
        ensure_source_in_project(project.id, &input).await?;
        let replaced = match input.supersedes_memory_id {
            Some(memory_id) => {
                let memory =
                    AgentMemory::first_where(AgentMemory::project_id.eq(project.id) & AgentMemory::id.eq(memory_id))
                        .await?
                        .ok_or_else(|| {
                            InvalidInput::new()
                                .with("supersedes_memory_id", "This memory does not belong to the project.")
                        })?;
                if memory.superseded_by.is_some() {
                    return Err(InvalidInput::new()
                        .with("supersedes_memory_id", "This memory was already replaced.")
                        .into());
                }
                Some(memory)
            }
            None => None,
        };

        let memory = create!(AgentMemory {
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
            model: "agent_memories",
            id: memory.id,
            action: Action::Insert,
        }];
        if let Some(mut replaced) = replaced {
            changes.push(Change {
                model: "agent_memories",
                id: replaced.id,
                action: Action::Update,
            });
            update!(replaced {
                superseded_by: Some(memory.id)
            })
            .await?;
        }
        record_change(tx, workspace_id, &changes).await?;

        memory_view(workspace_id, memory.id)
            .await?
            .ok_or_else(|| laravel::abort(404))
    })
    .await
}

pub async fn update_memory(
    workspace_id: Uuid,
    project_id: Uuid,
    memory_id: Uuid,
    change: MemoryChange,
) -> laravel::Result<MemoryView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut memory = find_memory_in_project(workspace_id, project_id, memory_id).await?;
        let text = change.text.present().unwrap_or(&memory.text).clone();
        let kind = change.kind.present().copied().unwrap_or(memory.kind);
        let is_pinned = change.is_pinned.present().copied().unwrap_or(memory.is_pinned);

        update!(memory { text, kind, is_pinned }).await?;
        let changes = [Change {
            model: "agent_memories",
            id: memory.id,
            action: Action::Update,
        }];
        record_change(tx, workspace_id, &changes).await?;

        memory_view(workspace_id, memory.id)
            .await?
            .ok_or_else(|| laravel::abort(404))
    })
    .await
}

pub async fn delete_memory(workspace_id: Uuid, project_id: Uuid, memory_id: Uuid) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let memory = find_memory_in_project(workspace_id, project_id, memory_id).await?;
        let reinstated_ids: Vec<Uuid> = AgentMemory::query()
            .filter(AgentMemory::superseded_by.eq(memory.id))
            .pluck(AgentMemory::id)
            .await?;
        AgentMemory::query()
            .filter(AgentMemory::id.eq(memory.id))
            .delete()
            .await?;

        let mut changes = vec![Change {
            model: "agent_memories",
            id: memory.id,
            action: Action::Delete,
        }];
        changes.extend(reinstated_ids.into_iter().map(|id| Change {
            model: "agent_memories",
            id,
            action: Action::Update,
        }));
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}
