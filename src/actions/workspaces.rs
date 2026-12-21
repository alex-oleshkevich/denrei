use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::invalid;

use crate::actions::loops::reschedule_loops;
use crate::actions::members::lock_workspace;
use crate::actions::recurrence::parse_timezone;
use crate::models::{MemberPolicy, User, Workspace, WorkspaceMember};
use crate::sync::{Action, Change, record_change};

const SLUG_UNIQUE_INDEX: &str = "workspaces_slug_unique";
const CLOSE_DAY_CHOICES: [i16; 5] = [1, 3, 7, 14, 30];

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
        let member = WorkspaceMember::first_where(
            WorkspaceMember::workspace_id.eq(workspace_id)
                & WorkspaceMember::user_id.eq(user.id)
                & WorkspaceMember::removed_at.is_null(),
        )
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
