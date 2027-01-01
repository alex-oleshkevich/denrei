use std::collections::HashMap;

use laravel::db::Transaction;
use laravel::mail;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::url;
use laravel::validation::InvalidInput;
use serde::Serialize;

use crate::actions::agent_sessions::context::check_write_context;
use crate::actions::connections::{revoke, revoke_granted_runners};
use crate::actions::mcp_oauth::release_member_servers;
use crate::actions::oauth::RUNNER_CLIENT_ID;
use crate::actions::runners::delete_agent_runners;
use crate::actions::secrets::revoke_agent;
use crate::http::handlers::workspaces::{WorkspaceView, active_membership};
use crate::mail::InvitationEmail;
use crate::models::{Connection, MemberPolicy, User, UserKind, Workspace, WorkspaceInvitation, WorkspaceMember};
use crate::runner::RunnerKey;
use crate::sync::{Action, Change, record_change};

const INVITATIONS_PER_HOUR: u32 = 50;

#[derive(Serialize)]
pub struct MemberView {
    user_id: Uuid,
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    email: Option<String>,
    kind: UserKind,
    role: String,
    status: &'static str,
    joined_at: Timestamp,
}

impl MemberView {
    pub fn without_email(mut self) -> Self {
        self.email = None;
        self
    }

    fn new(member: &WorkspaceMember, user: &User) -> Self {
        Self {
            user_id: member.user_id,
            name: user.name.clone(),
            email: Some(user.email.clone()),
            kind: user.kind,
            role: member.role.clone(),
            status: if member.removed_at.is_some() {
                "disabled"
            } else {
                "active"
            },
            joined_at: member.created_at,
        }
    }
}

pub async fn member_views(workspace_id: Uuid) -> laravel::Result<Vec<MemberView>> {
    let members = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(workspace_id))
        .order_by(WorkspaceMember::created_at.asc())
        .order_by(WorkspaceMember::user_id.asc())
        .get()
        .await?;
    let users: HashMap<Uuid, User> = User::query()
        .filter(User::id.is_in(members.iter().map(|member| member.user_id).collect::<Vec<_>>()))
        .get()
        .await?
        .into_iter()
        .map(|user| (user.id, user))
        .collect();

    Ok(members
        .iter()
        .filter_map(|member| users.get(&member.user_id).map(|user| MemberView::new(member, user)))
        .collect())
}

pub async fn member_view(workspace_id: Uuid, user_id: Uuid) -> laravel::Result<Option<MemberView>> {
    let member = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(workspace_id) & WorkspaceMember::user_id.eq(user_id))
        .first()
        .await?;
    let Some(member) = member else {
        return Ok(None);
    };
    let user = User::find(user_id).await?;

    Ok(user.map(|user| MemberView::new(&member, &user)))
}

#[derive(Serialize)]
pub struct InvitationView {
    invitation_id: Uuid,
    email: String,
    role: String,
    invited_at: Timestamp,
    expires_at: Timestamp,
}

impl From<&WorkspaceInvitation> for InvitationView {
    fn from(invitation: &WorkspaceInvitation) -> Self {
        Self {
            invitation_id: invitation.id,
            email: invitation.email.clone(),
            role: invitation.role.clone(),
            invited_at: invitation.created_at,
            expires_at: invitation.expires_at,
        }
    }
}

pub async fn manager(user: &User, slug: &str) -> laravel::Result<(Workspace, WorkspaceMember)> {
    let (workspace, membership) = active_membership(slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    user.authorize(MemberPolicy::manage, &membership).await?;

    Ok((workspace, membership))
}

/// Concurrent adds, accepts and resends of one workspace take turns on this row lock until commit.
pub async fn lock_workspace(workspace_id: Uuid) -> laravel::Result<Workspace> {
    let workspace = Workspace::query()
        .filter(Workspace::id.eq(workspace_id))
        .lock_for_update()
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    // Validate Assistant context under the lock shared by target changes and membership revocation.
    check_write_context(&workspace).await?;

    Ok(workspace)
}

/// Close the returned runners after the commit. The caller records the member's own change.
pub async fn disable_member(
    tx: &mut Transaction<'_>,
    workspace_id: Uuid,
    user_id: Uuid,
    is_agent: bool,
) -> laravel::Result<(Vec<Change>, Vec<RunnerKey>)> {
    // The key is user_id alone, and a user is in many workspaces, so every write names the workspace.
    let target_row = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(workspace_id) & WorkspaceMember::user_id.eq(user_id));
    update!(target_row {
        removed_at: laravel::now()
    })
    .await?;

    let mut changes = Vec::new();
    let mut closed_runners = Vec::new();
    if is_agent {
        changes.extend(delete_agent_runners(tx, workspace_id, user_id).await?);
        changes.extend(revoke_agent(tx, workspace_id, user_id).await?);
        revoke(
            Connection::workspace_id.eq(workspace_id)
                & Connection::user_id.eq(user_id)
                & Connection::client_id.eq(RUNNER_CLIENT_ID),
        )
        .await?;
        closed_runners.push(RunnerKey { workspace_id, user_id });
    }
    closed_runners.extend(revoke_granted_runners(workspace_id, user_id).await?);
    changes.extend(release_member_servers(workspace_id, user_id).await?);

    Ok((changes, closed_runners))
}

pub async fn take_invitation_quota(user_id: Uuid, count: usize) -> laravel::Result<()> {
    let key = format!("invitations:{user_id}");

    for _ in 0..count {
        rate_limit::attempt(&key, Limit::per_hour(INVITATIONS_PER_HOUR)).await??;
    }

    Ok(())
}

pub async fn issue(
    workspace: &Workspace,
    inviter: &User,
    email: &str,
    role: &str,
    send_email: bool,
) -> laravel::Result<(WorkspaceInvitation, Action, Option<String>)> {
    let existing = WorkspaceInvitation::query()
        .filter(
            WorkspaceInvitation::workspace_id.eq(workspace.id)
                & WorkspaceInvitation::email.eq(email)
                & WorkspaceInvitation::is_unanswered(),
        )
        .first()
        .await?;

    let (invitation, token, action) = match existing {
        Some(mut invitation) => {
            let token = WorkspaceInvitation::new_token();
            let token_hash = WorkspaceInvitation::hash_token(&token);
            let expires_at = WorkspaceInvitation::new_expiry();
            let invited_by = inviter.id;
            update!(invitation {
                role,
                token_hash,
                expires_at,
                invited_by
            })
            .await?;
            (invitation, token, Action::Update)
        }
        None => {
            let token = WorkspaceInvitation::new_token();
            let invitation = create!(WorkspaceInvitation {
                workspace_id: workspace.id,
                email,
                role,
                token_hash: WorkspaceInvitation::hash_token(&token),
                invited_by: inviter.id,
                expires_at: WorkspaceInvitation::new_expiry(),
            })
            .await?;
            (invitation, token, Action::Insert)
        }
    };
    let url = url::to(&format!("/invite/{token}"));
    if send_email {
        queue_email(workspace, inviter, &invitation, url).await?;

        return Ok((invitation, action, None));
    }

    Ok((invitation, action, Some(url)))
}

async fn queue_email(
    workspace: &Workspace,
    inviter: &User,
    invitation: &WorkspaceInvitation,
    url: String,
) -> laravel::Result<()> {
    mail::to(invitation.email.as_str())
        .queue(InvitationEmail {
            workspace_name: workspace.name.clone(),
            invited_by_name: inviter.name.clone(),
            role: invitation.role.clone(),
            url,
        })
        .await
}

#[derive(Serialize)]
pub struct InvitationAccepted {
    workspace: WorkspaceView,
    sync_id: i64,
}

pub async fn accept_invitation(
    tx: &mut Transaction<'_>,
    user: &User,
    workspace_id: Uuid,
    token: &str,
) -> laravel::Result<InvitationAccepted> {
    let workspace = lock_workspace(workspace_id).await?;
    let mut invitation = WorkspaceInvitation::query()
        .filter(
            WorkspaceInvitation::token_hash.eq(WorkspaceInvitation::hash_token(token))
                & WorkspaceInvitation::is_pending(),
        )
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    // users_email_check keeps every user email lowercase, as invitations are.
    if user.email != invitation.email {
        return Err(laravel::abort(403));
    }

    let membership = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(workspace_id) & WorkspaceMember::user_id.eq(user.id))
        .first()
        .await?;
    if let Some(membership) = membership {
        let problem = if membership.removed_at.is_some() {
            "Your membership in this workspace is disabled."
        } else {
            "You are already a member."
        };

        return Err(InvalidInput::new().with("email", problem).into());
    }

    let member = create!(WorkspaceMember {
        workspace_id,
        user_id: user.id,
        role: invitation.role.as_str(),
    })
    .await?;
    update!(invitation {
        accepted_at: laravel::now()
    })
    .await?;
    let changes = [
        Change {
            model: "workspace_members",
            id: user.id,
            action: Action::Insert,
        },
        Change {
            model: "workspace_invitations",
            id: invitation.id,
            action: Action::Delete,
        },
    ];
    let sync_id = record_change(tx, workspace_id, &changes).await?;

    Ok(InvitationAccepted {
        workspace: WorkspaceView::new(&workspace, &member),
        sync_id,
    })
}
