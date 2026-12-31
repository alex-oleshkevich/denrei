use laravel::db::{self, Transaction};
use laravel::model::update;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::actions::activity::record_activity;
use crate::actions::epics::epic_changes;
use crate::actions::issues::{find_issue, find_live_issue_in_project};
use crate::actions::members::lock_workspace;
use crate::actions::projects::{ProjectScope, find_project};
use crate::actions::releases::release_change;
use crate::models::{Issue, IssueRelation, RelationKind, Status, StatusCategory};
use crate::sync::{Action, Change, record_change};

const RELATIONS_PER_ISSUE: i64 = 500;
const SEARCH_RESULTS: i64 = 20;
pub const SEARCH_QUERY_CHARS: usize = 100;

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

pub async fn relations_view(
    workspace_id: Uuid,
    issue_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<RelationsView> {
    let (is_all, project_ids) = scope.sql_args();
    let rows = db::query!(
        "SELECT CASE r.kind WHEN 'blocks' THEN CASE WHEN r.issue_id = {issue_id} THEN 'blocks' ELSE 'blocked_by' END WHEN 'related' THEN 'related' ELSE CASE WHEN r.issue_id = {issue_id} THEN 'duplicate_of' ELSE 'duplicates' END END AS kind, other.id AS issue_id, other.project_id, p.key || '-' || other.number AS key, other.title, other.status_id, s.category, other.deleted_at FROM issue_relations r JOIN issues other ON other.id = CASE WHEN r.issue_id = {issue_id} THEN r.related_issue_id ELSE r.issue_id END JOIN projects p ON p.id = other.project_id JOIN statuses s ON s.id = other.status_id WHERE (r.issue_id = {issue_id} OR r.related_issue_id = {issue_id}) AND other.workspace_id = {workspace_id} AND ({is_all} OR other.project_id = ANY(string_to_array({project_ids}, ',')::uuid[])) ORDER BY r.created_at, other.id LIMIT {RELATIONS_PER_ISSUE}"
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

pub fn contains_pattern(query: &str) -> String {
    let escaped: String = query
        .chars()
        .take(SEARCH_QUERY_CHARS)
        .flat_map(|character| match character {
            '\\' | '%' | '_' => vec!['\\', character],
            _ => vec![character],
        })
        .collect();

    format!("%{escaped}%")
}

pub async fn search_issues(workspace_id: Uuid, query: &str) -> laravel::Result<Vec<LightIssue>> {
    let pattern = contains_pattern(query);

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

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RequestedKind {
    Blocks,
    BlockedBy,
    Related,
    DuplicateOf,
}

impl RequestedKind {
    fn names(self) -> (&'static str, &'static str) {
        match self {
            Self::Blocks => ("blocks", "blocked_by"),
            Self::BlockedBy => ("blocked_by", "blocks"),
            Self::Related => ("related", "related"),
            Self::DuplicateOf => ("duplicate_of", "duplicates"),
        }
    }

    fn stored(self, issue_id: Uuid, other_id: Uuid) -> (Uuid, Uuid, RelationKind) {
        match self {
            Self::Blocks => (issue_id, other_id, RelationKind::Blocks),
            Self::BlockedBy => (other_id, issue_id, RelationKind::Blocks),
            Self::Related => (issue_id.min(other_id), issue_id.max(other_id), RelationKind::Related),
            Self::DuplicateOf => (issue_id, other_id, RelationKind::Duplicate),
        }
    }
}

pub async fn add_relation(
    workspace_id: Uuid,
    actor_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    kind: RequestedKind,
    other_issue_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<RelationsView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut issue = find_live_issue_in_project(workspace_id, project_id, issue_id).await?;
        let other = find_issue(workspace_id, other_issue_id).await?;
        if *scope != ProjectScope::All && !other.as_ref().is_some_and(|other| scope.allows(other.project_id)) {
            return Err(laravel::abort(404));
        }
        let other = other
            .filter(|other| other.id != issue.id && other.deleted_at.is_none())
            .ok_or_else(|| {
                InvalidInput::new().with("other_issue_id", "Choose another issue of this workspace that is not deleted.")
            })?;
        let (from_id, to_id, stored_kind) = kind.stored(issue.id, other.id);
        if has_conflict(tx, from_id, to_id, stored_kind).await? {
            return Err(InvalidInput::new()
                .with("other_issue_id", "This relation conflicts with one that already exists.")
                .into());
        }

        if is_full(tx, [issue.id, other.id]).await? {
            return Err(InvalidInput::new()
                .with("other_issue_id", "An issue can have at most 500 relations.")
                .into());
        }

        let inserted = db::query!(
            tx,
            "INSERT INTO issue_relations (issue_id, related_issue_id, kind, created_at) VALUES ({from_id}, {to_id}, {stored_kind}, now()) ON CONFLICT DO NOTHING RETURNING issue_id"
        )
        .scalar::<Uuid>()
        .await?;
        if inserted.is_none() {
            return relations_view(workspace_id, issue.id, scope).await;
        }

        let mut changes = relation_changes(workspace_id, actor_id, "relation.added", kind, &issue, &other).await?;
        if matches!(kind, RequestedKind::DuplicateOf) {
            let duplicate = Status::first_where(
                Status::project_id.eq(issue.project_id) & Status::category.eq(StatusCategory::Duplicate),
            )
            .await?
            .ok_or_else(|| InvalidInput::new().with("kind", "This project has no Duplicate status."))?;
            if duplicate.id != issue.status_id {
                let data = json!({ "field": "status_id", "from": issue.status_id, "to": duplicate.id });
                let status_id = duplicate.id;
                update!(issue { status_id }).await?;
                changes.extend(record_activity(workspace_id, issue.id, actor_id, None, "issue.changed", data, None).await?);
                changes.push(Change {
                    model: "issues",
                    id: issue.id,
                    action: Action::Update,
                });
                changes.extend(epic_changes(issue.epic_id, None));
                changes.extend(issue.release_id.map(release_change));
                changes.extend(related_issue_changes(issue.id).await?);
            }
        }
        record_change(tx, workspace_id, &changes).await?;

        relations_view(workspace_id, issue.id, scope).await
    })
    .await
}

pub async fn remove_relation(
    workspace_id: Uuid,
    actor_id: Uuid,
    project_id: Uuid,
    issue_id: Uuid,
    kind: RequestedKind,
    other_issue_id: Uuid,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let issue = find_live_issue_in_project(workspace_id, project_id, issue_id).await?;
        let other = find_issue(workspace_id, other_issue_id)
            .await?
            .filter(|other| scope.allows(other.project_id))
            .ok_or_else(|| laravel::abort(404))?;
        let (from_id, to_id, stored_kind) = kind.stored(issue.id, other.id);

        let deleted = db::query!(
            tx,
            "DELETE FROM issue_relations WHERE issue_id = {from_id} AND related_issue_id = {to_id} AND kind = {stored_kind} RETURNING issue_id"
        )
        .scalar::<Uuid>()
        .await?;
        if deleted.is_none() {
            return Err(laravel::abort(404));
        }

        let changes = relation_changes(workspace_id, actor_id, "relation.removed", kind, &issue, &other).await?;
        record_change(tx, workspace_id, &changes).await?;

        Ok(())
    })
    .await
}

async fn has_conflict(
    tx: &mut Transaction<'_>,
    from_id: Uuid,
    to_id: Uuid,
    stored_kind: RelationKind,
) -> laravel::Result<bool> {
    if matches!(stored_kind, RelationKind::Related) {
        return Ok(false);
    }
    let cycles = db::query!(
        tx,
        "WITH RECURSIVE reach(id) AS (SELECT {to_id}::uuid UNION SELECT r.related_issue_id FROM issue_relations r JOIN reach ON r.issue_id = reach.id WHERE r.kind = {stored_kind}) SELECT count(*) FROM reach WHERE id = {from_id}"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);
    if cycles > 0 {
        return Ok(true);
    }
    if matches!(stored_kind, RelationKind::Blocks) {
        return Ok(false);
    }
    let other_targets = db::query!(
        tx,
        "SELECT count(*) FROM issue_relations WHERE issue_id = {from_id} AND related_issue_id <> {to_id} AND kind = {stored_kind}"
    )
    .scalar::<i64>()
    .await?;

    Ok(other_targets.unwrap_or(0) > 0)
}

async fn is_full(tx: &mut Transaction<'_>, issue_ids: [Uuid; 2]) -> laravel::Result<bool> {
    for issue_id in issue_ids {
        let count = db::query!(
            tx,
            "SELECT count(*) FROM issue_relations WHERE issue_id = {issue_id} OR related_issue_id = {issue_id}"
        )
        .scalar::<i64>()
        .await?;
        if count.unwrap_or(0) >= RELATIONS_PER_ISSUE {
            return Ok(true);
        }
    }

    Ok(false)
}

async fn relation_changes(
    workspace_id: Uuid,
    actor_id: Uuid,
    activity_kind: &str,
    kind: RequestedKind,
    issue: &Issue,
    other: &Issue,
) -> laravel::Result<Vec<Change>> {
    let (kind_here, kind_there) = kind.names();
    let mut changes = Vec::new();
    for (issue_id, related, kind) in [(issue.id, other, kind_here), (other.id, issue, kind_there)] {
        let project = find_project(workspace_id, related.project_id).await?;
        let key = project.map(|project| format!("{}-{}", project.key, related.number));
        let data = json!({ "kind": kind, "issue_id": related.id, "key": key });
        changes.extend(record_activity(workspace_id, issue_id, actor_id, None, activity_kind, data, None).await?);
    }
    for issue_id in [issue.id, other.id] {
        changes.push(Change {
            model: "issue_relations",
            id: issue_id,
            action: Action::Update,
        });
    }

    Ok(changes)
}
