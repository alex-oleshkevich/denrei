use laravel::db::{self, col};
use laravel::prelude::*;
use laravel::str::Uuid;

use crate::actions::members::lock_workspace;
use crate::actions::plans::items::keep_drafts_of_epics;
use crate::sync::{Action, Change, record_change};

pub const TRASH_RETENTION_DAYS: i64 = 30;

const TRASHED_TABLES: [&str; 9] = [
    "epics",
    "comments",
    "epic_comments",
    "labels",
    "releases",
    "plans",
    "plan_items",
    "mockups",
    "mockup_comments",
];

pub async fn purge_trash() -> laravel::Result<()> {
    let mut result = Ok(());
    for table in TRASHED_TABLES {
        result = result.and(purge_table(table).await);
    }

    result
}

async fn purge_table(table: &'static str) -> laravel::Result<()> {
    let cutoff = laravel::now().minus(TRASH_RETENTION_DAYS.days()).timestamp();
    let mut workspace_ids = db::table(table)
        .filter(col("deleted_at").lt(cutoff))
        .pluck::<Uuid>("workspace_id")
        .await?;
    workspace_ids.sort();
    workspace_ids.dedup();

    let mut result = Ok(());
    for workspace_id in workspace_ids {
        let purged = db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            let expired = db::table(table)
                .filter(col("workspace_id").eq(workspace_id) & col("deleted_at").lt(cutoff))
                .pluck::<Uuid>("id")
                .await?;
            if expired.is_empty() {
                return Ok(());
            }

            let mut plan_ids = Vec::new();
            if table == "epics" {
                plan_ids = keep_drafts_of_epics(workspace_id, &expired).await?;
            }
            db::table(table).filter(col("id").is_in(&expired)).delete().await?;
            let mut changes: Vec<Change> = expired
                .into_iter()
                .map(|id| Change {
                    model: table,
                    id,
                    action: Action::Delete,
                })
                .collect();
            changes.extend(plan_ids.into_iter().map(|id| Change {
                model: "plans",
                id,
                action: Action::Update,
            }));
            record_change(tx, workspace_id, &changes).await?;

            Ok(())
        })
        .await;
        result = result.and(purged);
    }

    result
}
