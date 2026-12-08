use laravel::db::{self, AnyTransaction};
use laravel::http::NoContent;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::InvalidInput;
use serde::Deserialize;
use serde_json::json;

use crate::actions::activity::record_activity;
use crate::actions::epics::epic_changes;
use crate::actions::issues::{find_issue, find_live_issue_in_project};
use crate::actions::members::lock_workspace;
use crate::actions::relations::{RelationsView, relations_view};
use crate::http::handlers::issues::IssueParams;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{Issue, RelationKind, Status, StatusCategory, User};
use crate::sync::{Action, Change, record_change};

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

#[derive(Deserialize)]
pub struct RelationParams {
    slug: SlugParam,
    project_id: Uuid,
    issue_id: Uuid,
    kind: RequestedKind,
    other_issue_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(IssueParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
    }): Params<IssueParams>,
) -> laravel::Result<Json<RelationsView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;

    Ok(Json(relations_view(workspace.id, issue.id).await?))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(RelationParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        kind,
        other_issue_id,
    }): Params<RelationParams>,
) -> laravel::Result<Json<RelationsView>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    let view = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let mut issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;
        let other = find_issue(workspace.id, other_issue_id)
            .await?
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

        let inserted = db::query!(
            tx,
            "INSERT INTO issue_relations (issue_id, related_issue_id, kind, created_at) VALUES ({from_id}, {to_id}, {stored_kind}, now()) ON CONFLICT DO NOTHING RETURNING issue_id"
        )
        .scalar::<Uuid>()
        .await?;
        if inserted.is_none() {
            return relations_view(workspace.id, issue.id).await;
        }

        let mut changes = relation_changes(workspace.id, user.id, "relation.added", kind, &issue, &other).await?;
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
                changes.push(record_activity(workspace.id, issue.id, user.id, None, "issue.changed", data).await?);
                changes.push(Change {
                    model: "issues",
                    id: issue.id,
                    action: Action::Update,
                });
                changes.extend(epic_changes(issue.epic_id, None));
            }
        }
        record_change(tx, workspace.id, &changes).await?;

        relations_view(workspace.id, issue.id).await
    })
    .await?;

    Ok(Json(view))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(RelationParams {
        slug: SlugParam(slug),
        project_id,
        issue_id,
        kind,
        other_issue_id,
    }): Params<RelationParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let issue = find_live_issue_in_project(workspace.id, project_id, issue_id).await?;
        let other = find_issue(workspace.id, other_issue_id)
            .await?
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

        let changes = relation_changes(workspace.id, user.id, "relation.removed", kind, &issue, &other).await?;
        record_change(tx, workspace.id, &changes).await?;

        Ok(())
    })
    .await?;

    Ok(NoContent)
}

async fn has_conflict(
    tx: &mut AnyTransaction<'_>,
    from_id: Uuid,
    to_id: Uuid,
    stored_kind: RelationKind,
) -> laravel::Result<bool> {
    let count = match stored_kind {
        RelationKind::Blocks => {
            db::query!(
                tx,
                "SELECT count(*) FROM issue_relations WHERE issue_id = {to_id} AND related_issue_id = {from_id} AND kind = {stored_kind}"
            )
            .scalar::<i64>()
            .await?
        }
        RelationKind::Duplicate => {
            db::query!(
                tx,
                "SELECT count(*) FROM issue_relations WHERE issue_id = {from_id} AND related_issue_id <> {to_id} AND kind = {stored_kind}"
            )
            .scalar::<i64>()
            .await?
        }
        RelationKind::Related => return Ok(false),
    };

    Ok(count.unwrap_or(0) > 0)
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
    let mut changes = vec![
        record_activity(
            workspace_id,
            issue.id,
            actor_id,
            None,
            activity_kind,
            json!({ "kind": kind_here, "issue_id": other.id }),
        )
        .await?,
        record_activity(
            workspace_id,
            other.id,
            actor_id,
            None,
            activity_kind,
            json!({ "kind": kind_there, "issue_id": issue.id }),
        )
        .await?,
    ];
    for issue_id in [issue.id, other.id] {
        changes.push(Change {
            model: "issue_relations",
            id: issue_id,
            action: Action::Update,
        });
    }

    Ok(changes)
}
