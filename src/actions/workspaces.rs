use laravel::db::{self, Condition, Transaction, col};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::{Timestamp, ToSpan};
use laravel::validation::invalid;
use tracing::error;

use crate::actions::files::purge_workspace_files;
use crate::actions::loops::reschedule_loops;
use crate::actions::members::lock_workspace;
use crate::actions::oauth::RUNNER_CLIENT_ID;
use crate::actions::recurrence::parse_timezone;
use crate::actions::trash::TRASH_RETENTION_DAYS;
use crate::http::principal::active_member;
use crate::models::{Connection, File, MemberPolicy, User, UserKind, Workspace, WorkspaceMember};
use crate::runner::RunnerKey;
use crate::sync::{Action, Change, record_change};

const SLUG_UNIQUE_INDEX: &str = "workspaces_slug_unique";
const CLOSE_DAY_CHOICES: [i16; 5] = [1, 3, 7, 14, 30];
const SWEEP_BATCH: u64 = 500;

pub async fn create_with_owner(
    owner_id: Uuid,
    name: &str,
    slug: &str,
) -> laravel::Result<(Workspace, WorkspaceMember)> {
    let created = db::transaction(async |_| {
        let workspace = create!(Workspace { name, slug }).await?;
        let member = create!(WorkspaceMember {
            workspace_id: workspace.id,
            user_id: owner_id,
            role: "owner",
        })
        .await?;

        Ok((workspace, member))
    })
    .await;

    // Two requests for one free slug both pass `unique`; the slug's unique index stops the second.
    match created {
        Err(error) if is_taken_slug(&error) => invalid!(slug => "The slug has already been taken."),
        created => created,
    }
}

pub fn is_taken_slug(error: &laravel::Error) -> bool {
    error
        .downcast_ref::<db::DatabaseError>()
        .and_then(db::DatabaseError::as_server_error)
        .is_some_and(|server| server.constraint.as_deref() == Some(SLUG_UNIQUE_INDEX))
}

pub async fn update_settings(
    workspace_id: Uuid,
    user: &User,
    close_days: Option<i16>,
    timezone: Option<&str>,
) -> laravel::Result<(Workspace, WorkspaceMember)> {
    db::transaction(async |tx| {
        let mut workspace = lock_workspace(workspace_id).await?;
        let member = active_member(workspace_id, user.id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        if let Some(timezone) = timezone {
            user.authorize(MemberPolicy::manage, &member).await?;
            parse_timezone(timezone)?;
        } else if close_days.is_none() {
            return Ok((workspace, member));
        }
        if close_days.is_some_and(|days| !CLOSE_DAY_CHOICES.contains(&days)) {
            invalid!(session_close_days => "The session close days must be 1, 3, 7, 14 or 30.");
        }

        let session_close_days = close_days.unwrap_or(workspace.session_close_days);
        let zone = timezone.unwrap_or(&workspace.timezone).to_owned();
        let timezone_changed = zone != workspace.timezone;
        update!(workspace {
            session_close_days,
            timezone: zone
        })
        .await?;
        let mut changes = if timezone_changed {
            reschedule_loops(workspace_id, &workspace.timezone).await?
        } else {
            Vec::new()
        };
        changes.push(Change {
            model: "workspaces",
            id: workspace_id,
            action: Action::Update,
        });

        record_change(tx, workspace_id, &changes).await?;
        Ok((workspace, member))
    })
    .await
}

// Every membership check carries this, so a deleted workspace closes each way in.
pub fn in_live_workspace(workspace_id_column: &'static str) -> Condition {
    db::exists(
        db::table("workspaces")
            .filter(col("workspaces.id").eq(col(workspace_id_column)) & col("workspaces.deleted_at").is_null()),
    )
}

pub fn restorable_since() -> Timestamp {
    laravel::now().minus(TRASH_RETENTION_DAYS.days()).timestamp()
}

/// Close the returned runners after the commit. Their connections stay, so a restore brings them back.
pub async fn trash_workspace(tx: &mut Transaction<'_>, workspace_id: Uuid) -> laravel::Result<Vec<RunnerKey>> {
    let mut workspace = lock_workspace(workspace_id).await?;
    update!(workspace {
        deleted_at: Some(laravel::now().timestamp())
    })
    .await?;
    let runners = Connection::query()
        .filter(
            Connection::workspace_id.eq(workspace_id)
                & Connection::client_id.eq(RUNNER_CLIENT_ID)
                & Connection::revoked_at.is_null(),
        )
        .pluck(Connection::user_id)
        .await?
        .into_iter()
        .map(|user_id| RunnerKey { workspace_id, user_id })
        .collect();
    let change = Change {
        model: "workspaces",
        id: workspace_id,
        action: Action::Delete,
    };
    record_change(tx, workspace_id, &[change]).await?;

    Ok(runners)
}

pub async fn restore_workspace(slug: &str, user: &User) -> laravel::Result<()> {
    let workspace_id = Workspace::first_where(Workspace::slug.eq(slug))
        .await?
        .ok_or_else(|| laravel::abort(404))?
        .id;

    db::transaction(async |_| {
        let mut workspace = lock_workspace(workspace_id).await?;
        let member = WorkspaceMember::first_where(
            WorkspaceMember::workspace_id.eq(workspace.id)
                & WorkspaceMember::user_id.eq(user.id)
                & WorkspaceMember::removed_at.is_null(),
        )
        .await?;
        let is_restorable = workspace
            .deleted_at
            .is_some_and(|deleted_at| deleted_at > restorable_since());
        if !is_restorable || !member.is_some_and(|member| MemberPolicy::delete_workspace(user, &member)) {
            return Err(laravel::abort(404));
        }

        update!(workspace {
            deleted_at: None::<Timestamp>
        })
        .await?;

        Ok(())
    })
    .await
}

pub async fn purge_deleted_workspaces() -> laravel::Result<()> {
    let cutoff = restorable_since();
    let mut last_id = Uuid::nil();
    loop {
        let expired = Workspace::query()
            .filter(Workspace::deleted_at.lt(cutoff) & Workspace::id.gt(last_id))
            .order_by(Workspace::id.asc())
            .limit(SWEEP_BATCH)
            .pluck(Workspace::id)
            .await?;
        let Some(&last) = expired.last() else {
            return Ok(());
        };
        last_id = last;

        for workspace_id in expired {
            if let Err(error) = purge_workspace(workspace_id).await {
                error!(workspace_id = %workspace_id, error = %format_args!("{error:#}"), "workspace purge failed");
            }
        }
    }
}

// A file row is the only record of its stored object, so the workspace stays until every file is gone.
async fn purge_workspace(workspace_id: Uuid) -> laravel::Result<()> {
    // A restore that began in time may commit after the list was read. Once this check passes, none can start.
    let is_expired = db::transaction(async |_| {
        let workspace = lock_workspace(workspace_id).await?;

        Ok(workspace
            .deleted_at
            .is_some_and(|deleted_at| deleted_at < restorable_since()))
    })
    .await?;
    if !is_expired {
        return Ok(());
    }

    purge_workspace_files(workspace_id).await?;

    db::transaction(async |_| {
        lock_workspace(workspace_id).await?;
        let has_files = File::query()
            .filter(File::workspace_id.eq(workspace_id))
            .exists()
            .await?;
        if has_files {
            return Ok(());
        }

        let memberships = db::table("workspace_members").filter(col("workspace_members.user_id").eq(col("users.id")));
        let agent_ids = User::query()
            .filter(
                User::kind.eq(UserKind::Agent)
                    & db::exists(memberships.clone().filter(col("workspace_id").eq(workspace_id))),
            )
            .order_by(User::id.asc())
            .lock_for_update()
            .pluck(User::id)
            .await?;

        // The secret access log has no foreign key, so no cascade reaches it.
        db::table("secret_access")
            .filter(col("workspace_id").eq(workspace_id))
            .delete()
            .await?;
        Workspace::query()
            .filter(Workspace::id.eq(workspace_id))
            .delete()
            .await?;
        User::query()
            .filter(User::id.is_in(agent_ids) & !db::exists(memberships))
            .delete()
            .await?;

        Ok(())
    })
    .await
}
