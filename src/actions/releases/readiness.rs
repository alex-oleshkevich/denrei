use laravel::db;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::actions::apps::today_utc;
use crate::models::{Hue, IssueType, Release};

const RELEASE_ISSUE_LIMIT: i64 = 1000;
const OUTSIDE_ISSUE_LIMIT: i64 = 100;
const READINESS_REASON_LIMIT: i64 = 100;

#[derive(Clone, Deserialize, Serialize)]
struct IssueRef {
    issue_id: Uuid,
    issue_key: String,
    title: String,
}

#[derive(db::FromRow, Serialize)]
pub(super) struct ReleaseIssue {
    issue_id: Uuid,
    issue_key: String,
    title: String,
    r#type: IssueType,
    status_id: Uuid,
    priority: i16,
    assignee_id: Option<Uuid>,
    updated_at: Timestamp,
    app_ids: db::Json<Vec<Uuid>>,
}

#[derive(Clone, Deserialize, Serialize)]
struct OutsideIssue {
    #[serde(flatten)]
    issue: IssueRef,
    release: Option<String>,
}

#[derive(db::FromRow, Serialize)]
pub(super) struct ReleaseEpic {
    epic_id: Uuid,
    title: String,
    hue: Hue,
    completed_issues: i64,
    counted_issues: i64,
    outside_open_issues: db::Json<Vec<OutsideIssue>>,
}

#[derive(Serialize)]
pub(super) struct Readiness {
    reasons: Vec<Reason>,
    is_target_date_past: bool,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum Reason {
    NoIssues,
    OpenIssue {
        issue: IssueRef,
    },
    OpenSubIssue {
        issue: IssueRef,
        sub_issue: IssueRef,
    },
    OpenEpic {
        epic_id: Uuid,
        title: String,
        issues: Vec<OutsideIssue>,
    },
}

#[derive(db::FromRow)]
struct IssueBlocker {
    issue: db::Json<IssueRef>,
    sub_issue: Option<db::Json<IssueRef>>,
}

pub(super) async fn release_issues(release: &Release) -> laravel::Result<Vec<ReleaseIssue>> {
    let limit = RELEASE_ISSUE_LIMIT;
    db::query!(
        "SELECT i.id AS issue_id, p.key || '-' || i.number AS issue_key, i.title, i.type, i.status_id,
                i.priority, i.assignee_id, i.updated_at,
                COALESCE((SELECT jsonb_agg(ia.app_id ORDER BY ia.app_id) FROM issue_apps ia
                          JOIN apps a ON a.id = ia.app_id AND a.workspace_id = i.workspace_id
                            AND a.project_id = i.project_id WHERE ia.issue_id = i.id), '[]'::jsonb) AS app_ids
         FROM issues i JOIN projects p ON p.id = i.project_id AND p.workspace_id = i.workspace_id
         WHERE i.workspace_id = {release.workspace_id} AND i.project_id = {release.project_id}
           AND i.release_id = {release.id} AND i.deleted_at IS NULL
         ORDER BY i.number DESC LIMIT {limit}"
    )
    .select_as::<ReleaseIssue>()
    .await
}

pub(super) async fn release_epics(release: &Release) -> laravel::Result<Vec<ReleaseEpic>> {
    let limit = OUTSIDE_ISSUE_LIMIT;
    db::query!(
        "WITH progress AS (
            SELECT i.epic_id,
                   count(*) FILTER (WHERE s.category = 'completed') AS completed_issues,
                   count(*) FILTER (WHERE s.category NOT IN ('canceled', 'duplicate')) AS counted_issues
            FROM issues i JOIN statuses s ON s.id = i.status_id AND s.project_id = i.project_id
            WHERE i.workspace_id = {release.workspace_id} AND i.project_id = {release.project_id}
              AND i.release_id = {release.id} AND i.deleted_at IS NULL AND i.epic_id IS NOT NULL
            GROUP BY i.epic_id
         )
         SELECT e.id AS epic_id, e.title, e.hue, progress.completed_issues, progress.counted_issues,
                COALESCE(outside.issues, '[]'::jsonb) AS outside_open_issues
         FROM progress JOIN epics e ON e.id = progress.epic_id
         JOIN projects p ON p.id = e.project_id AND p.workspace_id = e.workspace_id
         CROSS JOIN LATERAL (
            SELECT jsonb_agg(jsonb_build_object('issue_id', issue_id, 'issue_key', p.key || '-' || number,
                                               'title', title, 'release', release) ORDER BY number DESC) AS issues
            FROM (
                SELECT i.id AS issue_id, i.number, i.title, r.version || COALESCE(' · ' || r.name, '') AS release
                FROM issues i JOIN statuses s ON s.id = i.status_id AND s.project_id = i.project_id
                LEFT JOIN releases r ON r.id = i.release_id AND r.deleted_at IS NULL
                  AND r.workspace_id = e.workspace_id AND r.project_id = e.project_id
                WHERE i.workspace_id = e.workspace_id AND i.project_id = e.project_id AND i.epic_id = e.id
                  AND i.release_id IS DISTINCT FROM {release.id} AND i.deleted_at IS NULL
                  AND s.category IN ('backlog', 'unstarted', 'started')
                ORDER BY i.number DESC LIMIT {limit}
            ) candidates
         ) outside
         WHERE e.workspace_id = {release.workspace_id} AND e.project_id = {release.project_id}
           AND e.deleted_at IS NULL
         ORDER BY e.target_date NULLS LAST, e.title, e.id"
    )
    .select_as::<ReleaseEpic>()
    .await
}

impl Readiness {
    pub(super) async fn load(release: &Release, is_empty: bool, epics: &[ReleaseEpic]) -> laravel::Result<Self> {
        let limit = READINESS_REASON_LIMIT;
        let mut reasons = if is_empty {
            vec![Reason::NoIssues]
        } else {
            db::query!(
                "WITH RECURSIVE descendants(root_id, issue_id) AS (
                    SELECT i.id, i.id FROM issues i
                    WHERE i.workspace_id = {release.workspace_id} AND i.project_id = {release.project_id}
                      AND i.release_id = {release.id} AND i.deleted_at IS NULL
                    UNION
                    SELECT d.root_id, child.id FROM descendants d JOIN issues child ON child.parent_id = d.issue_id
                    WHERE child.workspace_id = {release.workspace_id} AND child.project_id = {release.project_id}
                 )
                 SELECT jsonb_build_object('issue_id', root.id, 'issue_key', p.key || '-' || root.number,
                                           'title', root.title) AS issue,
                        CASE WHEN i.id <> root.id THEN
                            jsonb_build_object('issue_id', i.id, 'issue_key', p.key || '-' || i.number, 'title', i.title)
                        END AS sub_issue
                 FROM descendants d
                 JOIN issues root ON root.id = d.root_id
                 JOIN issues i ON i.id = d.issue_id
                 JOIN statuses s ON s.id = i.status_id AND s.project_id = i.project_id
                 JOIN projects p ON p.id = i.project_id AND p.workspace_id = i.workspace_id
                 WHERE i.deleted_at IS NULL AND s.category IN ('backlog', 'unstarted', 'started')
                   AND (i.id = root.id OR i.release_id IS DISTINCT FROM {release.id})
                 ORDER BY (i.id <> root.id), root.number DESC, i.number DESC LIMIT {limit}"
            )
            .select_as::<IssueBlocker>()
            .await?
            .into_iter()
            .map(|blocker| match blocker.sub_issue {
                Some(sub_issue) => Reason::OpenSubIssue { issue: blocker.issue.0, sub_issue: sub_issue.0 },
                None => Reason::OpenIssue { issue: blocker.issue.0 },
            })
            .collect()
        };
        let remaining = limit as usize - reasons.len();
        reasons.extend(
            epics
                .iter()
                .filter(|epic| !epic.outside_open_issues.0.is_empty())
                .take(remaining)
                .map(|epic| Reason::OpenEpic {
                    epic_id: epic.epic_id,
                    title: epic.title.clone(),
                    issues: epic.outside_open_issues.0.clone(),
                }),
        );

        Ok(Self {
            reasons,
            is_target_date_past: release.target_date.is_some_and(|date| date < today_utc()),
        })
    }
}
