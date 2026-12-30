use std::collections::HashMap;

use laravel::db::{self, Transaction};
use laravel::hash::PasswordHash;
use laravel::model::update;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::actions::connections::{close_runners, revoke};
use crate::actions::members::disable_member;
use crate::actions::workspaces::{restorable_since, trash_workspace};
use crate::models::{Connection, User, UserKind, Workspace, WorkspaceInvitation, WorkspaceMember};
use crate::runner::RunnerKey;
use crate::sync::{Action, Change, record_change};

#[derive(Serialize)]
pub struct OwnedWorkspace {
    name: String,
    slug: String,
    successor_name: Option<String>,
}

pub async fn owned_workspaces(user_id: Uuid) -> laravel::Result<Vec<OwnedWorkspace>> {
    let owned_ids = WorkspaceMember::query()
        .filter(
            WorkspaceMember::user_id.eq(user_id)
                & WorkspaceMember::role.eq("owner")
                & WorkspaceMember::removed_at.is_null(),
        )
        .pluck(WorkspaceMember::workspace_id)
        .await?;
    let successors = successors(&owned_ids, user_id).await?;
    let workspaces = Workspace::query()
        .filter(
            Workspace::id.is_in(owned_ids)
                & (Workspace::deleted_at.is_null() | Workspace::deleted_at.gt(restorable_since())),
        )
        .order_by(Workspace::name.asc())
        .get()
        .await?;

    Ok(workspaces
        .into_iter()
        .map(|workspace| OwnedWorkspace {
            successor_name: successors.get(&workspace.id).map(|user| user.name.clone()),
            name: workspace.name,
            slug: workspace.slug,
        })
        .collect())
}

/// The next owner of each workspace. One without another person has no entry.
async fn successors(workspace_ids: &[Uuid], leaving_id: Uuid) -> laravel::Result<HashMap<Uuid, User>> {
    let mut members = WorkspaceMember::query()
        .filter(
            WorkspaceMember::workspace_id.is_in(workspace_ids.to_vec())
                & WorkspaceMember::user_id.ne(leaving_id)
                & WorkspaceMember::removed_at.is_null(),
        )
        .order_by(WorkspaceMember::created_at.asc())
        .order_by(WorkspaceMember::user_id.asc())
        .get()
        .await?;
    // The sort is stable, so within a role the longest-standing one stays first.
    members.sort_by_key(|member| match member.role.as_str() {
        "owner" => 0,
        "admin" => 1,
        _ => 2,
    });
    let member_ids: Vec<Uuid> = members.iter().map(|member| member.user_id).collect();
    // An admin can enable an erased member again, and nobody could sign in as that owner.
    let people: HashMap<Uuid, User> = User::query()
        .filter(User::id.is_in(member_ids) & User::kind.eq(UserKind::Human))
        .get()
        .await?
        .into_iter()
        .filter(|user| !user.is_erased())
        .map(|user| (user.id, user))
        .collect();

    let mut successors = HashMap::new();
    for member in members {
        if let Some(user) = people.get(&member.user_id) {
            successors.entry(member.workspace_id).or_insert_with(|| user.clone());
        }
    }

    Ok(successors)
}

/// Keeps the `users` row, which the team's history references.
pub async fn erase_account(user_id: Uuid) -> laravel::Result<()> {
    let runners = db::transaction(async |tx| {
        // Not FOR UPDATE: that can deadlock with a teammate's write that references this person.
        db::query!("SELECT id FROM users WHERE id = {user_id} FOR NO KEY UPDATE")
            .statement()
            .await?;
        let Some(user) = User::find(user_id).await?.filter(|user| !user.is_erased()) else {
            return Ok(Vec::new());
        };
        lock_workspaces(user_id, &user.email).await?;
        delete_invitations(tx, &user.email).await?;

        let memberships = WorkspaceMember::query()
            .filter(WorkspaceMember::user_id.eq(user_id))
            .order_by(WorkspaceMember::workspace_id.asc())
            .get()
            .await?;
        let workspace_ids: Vec<Uuid> = memberships.iter().map(|membership| membership.workspace_id).collect();
        let successors = successors(&workspace_ids, user_id).await?;
        let mut runners = Vec::new();
        for membership in memberships {
            let successor = successors.get(&membership.workspace_id);
            runners.extend(leave_workspace(tx, &membership, successor).await?);
        }

        delete_credentials(user_id).await?;
        anonymize(user).await?;

        Ok(runners)
    })
    .await?;

    close_runners(&runners).await
}

// Lock before reading memberships, in id order, so no other write changes them underneath.
async fn lock_workspaces(user_id: Uuid, email: &str) -> laravel::Result<()> {
    db::query!(
        "SELECT id FROM workspaces WHERE id IN (\
             SELECT workspace_id FROM workspace_members WHERE user_id = {user_id} \
             UNION SELECT workspace_id FROM workspace_invitations WHERE email = {email}\
         ) ORDER BY id FOR UPDATE"
    )
    .statement()
    .await?;

    Ok(())
}

async fn delete_invitations(tx: &mut Transaction<'_>, email: &str) -> laravel::Result<()> {
    let invitations = WorkspaceInvitation::query()
        .filter(WorkspaceInvitation::email.eq(email))
        .get()
        .await?;
    WorkspaceInvitation::query()
        .filter(WorkspaceInvitation::email.eq(email))
        .delete()
        .await?;
    for invitation in invitations {
        let change = Change {
            model: "workspace_invitations",
            id: invitation.id,
            action: Action::Delete,
        };
        record_change(tx, invitation.workspace_id, &[change]).await?;
    }

    Ok(())
}

async fn leave_workspace(
    tx: &mut Transaction<'_>,
    membership: &WorkspaceMember,
    successor: Option<&User>,
) -> laravel::Result<Vec<RunnerKey>> {
    let (workspace_id, user_id) = (membership.workspace_id, membership.user_id);
    let mut changes = vec![member_change(user_id)];
    let mut runners = Vec::new();

    if membership.removed_at.is_some() {
        if membership.role == "owner" {
            set_role(workspace_id, user_id, "member").await?;
        }
    } else {
        if membership.role == "owner" {
            if let Some(successor) = successor {
                set_role(workspace_id, successor.id, "owner").await?;
                set_role(workspace_id, user_id, "member").await?;
                changes.push(member_change(successor.id));
            } else {
                runners.extend(trash_if_live(tx, workspace_id).await?);
            }
        }
        let (released, closed) = disable_member(tx, workspace_id, user_id, false).await?;
        changes.extend(released);
        runners.extend(closed);
    }
    record_change(tx, workspace_id, &changes).await?;

    Ok(runners)
}

fn member_change(user_id: Uuid) -> Change {
    Change {
        model: "workspace_members",
        id: user_id,
        action: Action::Update,
    }
}

async fn set_role(workspace_id: Uuid, user_id: Uuid, role: &str) -> laravel::Result<()> {
    let member_row = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(workspace_id) & WorkspaceMember::user_id.eq(user_id));
    update!(member_row { role }).await?;

    Ok(())
}

// One already in the trash keeps its date, so its 30 days do not start again.
async fn trash_if_live(tx: &mut Transaction<'_>, workspace_id: Uuid) -> laravel::Result<Vec<RunnerKey>> {
    let live = Workspace::first_where(Workspace::id.eq(workspace_id) & Workspace::deleted_at.is_null()).await?;
    if live.is_none() {
        return Ok(Vec::new());
    }

    trash_workspace(tx, workspace_id).await
}

async fn delete_credentials(user_id: Uuid) -> laravel::Result<()> {
    // The connections of agents keep their record; the person only granted them.
    revoke(Connection::granted_by.eq(user_id)).await?;
    db::query!("DELETE FROM oauth_codes WHERE user_id = {user_id} OR granted_by = {user_id}")
        .statement()
        .await?;
    Connection::query()
        .filter(Connection::user_id.eq(user_id))
        .delete()
        .await?;
    db::query!("DELETE FROM page_favorites WHERE user_id = {user_id}")
        .statement()
        .await?;
    db::query!("DELETE FROM sessions WHERE user_id = {user_id}")
        .statement()
        .await?;

    Ok(())
}

// Runs last: a new email takes a full row lock, which blocks writes that reference this person.
async fn anonymize(mut user: User) -> laravel::Result<()> {
    let user_id = user.id;
    update!(user {
        name: "Deleted user",
        email: User::erased_email(user_id),
        email_verified_at: None::<Timestamp>,
        password: None::<PasswordHash>,
        remember_token: None,
        external_id: None::<String>,
        email_on_agent_stop: false
    })
    .await?;
    tracing::info!(%user_id, "account erased");

    Ok(())
}
