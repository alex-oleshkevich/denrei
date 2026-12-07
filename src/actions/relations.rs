use laravel::db;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::models::IssueRelation;
use crate::sync::{Action, Change};

const RELATIONS_PER_ISSUE: i64 = 500;
const SEARCH_RESULTS: i64 = 20;
const SEARCH_QUERY_CHARS: usize = 100;

#[derive(db::FromRow)]
struct RelationRow {
    kind: String,
    issue_id: Uuid,
    project_id: Uuid,
    key: String,
    title: String,
    status_id: Uuid,
    category: String,
    deleted_at: Option<Timestamp>,
}

#[derive(db::FromRow, Serialize)]
pub struct LightIssue {
    pub issue_id: Uuid,
    pub project_id: Uuid,
    pub key: String,
    pub title: String,
    pub status_id: Uuid,
    pub category: String,
    pub deleted_at: Option<Timestamp>,
}

#[derive(Serialize)]
struct RelationItem {
    kind: String,
    issue: LightIssue,
}

#[derive(Serialize)]
pub struct RelationsView {
    issue_id: Uuid,
    relations: Vec<RelationItem>,
}

pub async fn relations_view(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<RelationsView> {
    let rows = db::query!(
        "SELECT CASE r.kind WHEN 'blocks' THEN CASE WHEN r.issue_id = {issue_id} THEN 'blocks' ELSE 'blocked_by' END WHEN 'related' THEN 'related' ELSE CASE WHEN r.issue_id = {issue_id} THEN 'duplicate_of' ELSE 'duplicates' END END AS kind, other.id AS issue_id, other.project_id, p.key || '-' || other.number AS key, other.title, other.status_id, s.category, other.deleted_at FROM issue_relations r JOIN issues other ON other.id = CASE WHEN r.issue_id = {issue_id} THEN r.related_issue_id ELSE r.issue_id END JOIN projects p ON p.id = other.project_id JOIN statuses s ON s.id = other.status_id WHERE (r.issue_id = {issue_id} OR r.related_issue_id = {issue_id}) AND other.workspace_id = {workspace_id} ORDER BY r.created_at, other.id LIMIT {RELATIONS_PER_ISSUE}"
    )
    .select_as::<RelationRow>()
    .await?;

    let relations = rows
        .into_iter()
        .map(|row| RelationItem {
            kind: row.kind,
            issue: LightIssue {
                issue_id: row.issue_id,
                project_id: row.project_id,
                key: row.key,
                title: row.title,
                status_id: row.status_id,
                category: row.category,
                deleted_at: row.deleted_at,
            },
        })
        .collect();

    Ok(RelationsView { issue_id, relations })
}

pub async fn search_issues(workspace_id: Uuid, query: &str) -> laravel::Result<Vec<LightIssue>> {
    let escaped: String = query
        .chars()
        .take(SEARCH_QUERY_CHARS)
        .flat_map(|character| match character {
            '\\' | '%' | '_' => vec!['\\', character],
            _ => vec![character],
        })
        .collect();
    let pattern = format!("%{escaped}%");

    db::query!(
        "SELECT i.id AS issue_id, i.project_id, p.key || '-' || i.number AS key, i.title, i.status_id, s.category, i.deleted_at FROM issues i JOIN projects p ON p.id = i.project_id JOIN statuses s ON s.id = i.status_id WHERE i.workspace_id = {workspace_id} AND i.deleted_at IS NULL AND (i.title ILIKE {pattern} OR p.key || '-' || i.number ILIKE {pattern}) ORDER BY i.created_at DESC, i.id LIMIT {SEARCH_RESULTS}"
    )
    .select_as::<LightIssue>()
    .await
}

pub async fn related_issue_changes(issue_id: Uuid) -> laravel::Result<Vec<Change>> {
    let relations = IssueRelation::query()
        .filter(IssueRelation::issue_id.eq(issue_id) | IssueRelation::related_issue_id.eq(issue_id))
        .get()
        .await?;
    let mut other_issue_ids: Vec<Uuid> = relations
        .iter()
        .map(|relation| {
            if relation.issue_id == issue_id {
                relation.related_issue_id
            } else {
                relation.issue_id
            }
        })
        .collect();
    other_issue_ids.sort();
    other_issue_ids.dedup();

    Ok(other_issue_ids
        .into_iter()
        .map(|id| Change {
            model: "issue_relations",
            id,
            action: Action::Update,
        })
        .collect())
}
