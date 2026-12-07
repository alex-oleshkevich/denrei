use laravel::db;
use laravel::str::Uuid;

use crate::actions::relations::LightIssue;

const MENTIONS_PER_ISSUE: i64 = 50;

pub async fn mentioned_in(workspace_id: Uuid, issue_id: Uuid) -> laravel::Result<Vec<LightIssue>> {
    // ponytail: full scan of the workspace's live descriptions with a strpos pre-filter; the references table (K1F-3) replaces it
    db::query!(
        r#"WITH target AS (SELECT p.key || '-' || i.number AS key FROM issues i JOIN projects p ON p.id = i.project_id WHERE i.id = {issue_id}) SELECT other.id AS issue_id, other.project_id, p.key || '-' || other.number AS key, other.title, other.status_id, s.category, other.deleted_at FROM issues other JOIN projects p ON p.id = other.project_id JOIN statuses s ON s.id = other.status_id, target, LATERAL (SELECT regexp_replace(regexp_replace(other.description, '```.*?```', '', 'g'), '`[^`\n]*`', '', 'g') AS text) prose WHERE other.workspace_id = {workspace_id} AND other.deleted_at IS NULL AND other.id <> {issue_id} AND (strpos(other.description, target.key) > 0 OR strpos(other.description, '[[issue:' || {issue_id}::text || ']]') > 0) AND (strpos(prose.text, '[[issue:' || {issue_id}::text || ']]') > 0 OR prose.text ~ ('(^|[^A-Za-z0-9-])' || target.key || '($|[^A-Za-z0-9-])')) ORDER BY other.created_at DESC, other.id LIMIT {MENTIONS_PER_ISSUE}"#
    )
    .select_as::<LightIssue>()
    .await
}
