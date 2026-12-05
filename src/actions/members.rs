use std::collections::HashMap;

use laravel::db::{self, AnyTransaction};
use laravel::mail;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::url;
use laravel::validation::InvalidInput;
use serde::Serialize;

use crate::http::handlers::workspaces::{WorkspaceView, active_membership};
use crate::mail::InvitationEmail;
use crate::models::{MemberPolicy, User, Workspace, WorkspaceInvitation, WorkspaceMember};
use crate::sync::{Action, Change, record_change};

const INVITATIONS_PER_HOUR: u32 = 50;

#[derive(Serialize)]
pub struct MemberView {
    user_id: Uuid,
    name: String,
    email: String,
    role: String,
    status: &'static str,
    joined_at: Timestamp,
}

impl MemberView {
    fn new(member: &WorkspaceMember, user: &User) -> Self {
        Self {
            user_id: member.user_id,
            name: user.name.clone(),
            email: user.email.clone(),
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

impl InvitationView {
    pub async fn load(workspace_id: Uuid, invitation_id: Uuid) -> laravel::Result<Option<Self>> {
        let invitation = WorkspaceInvitation::query()
            .filter(WorkspaceInvitation::workspace_id.eq(workspace_id) & WorkspaceInvitation::id.eq(invitation_id))
            .first()
            .await?;

        Ok(invitation.as_ref().map(Self::from))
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
pub async fn lock_workspace(workspace_id: Uuid) -> laravel::Result<()> {
    Workspace::query()
        .filter(Workspace::id.eq(workspace_id))
        .lock_for_update()
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(())
}

pub async fn take_invitation_quota(user_id: Uuid, count: usize) -> laravel::Result<()> {
    let key = format!("invitations:{user_id}");

    for _ in 0..count {
        rate_limit::attempt(&key, Limit::per_hour(INVITATIONS_PER_HOUR)).await??;
    }

    Ok(())
}

/// A race that slips past the workspace lock and hits a unique index is the caller's mistake, not a 500.
pub fn unique_as_invalid(error: laravel::Error, field: &'static str) -> laravel::Error {
    if db::is_unique_violation(&error) {
        InvalidInput::new()
            .with(field, "That is already a member or invited.")
            .into()
    } else {
        error
    }
}

pub async fn issue(
    workspace: &Workspace,
    inviter: &User,
    email: &str,
    role: &str,
) -> laravel::Result<(WorkspaceInvitation, Action)> {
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
            let token = reissue(&mut invitation, role, inviter.id).await?;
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
    queue_email(workspace, inviter, &invitation, &token).await?;

    Ok((invitation, action))
}

pub async fn resend_link(
    workspace: &Workspace,
    inviter: &User,
    invitation: &mut WorkspaceInvitation,
) -> laravel::Result<()> {
    let role = invitation.role.clone();
    let token = reissue(invitation, &role, inviter.id).await?;

    queue_email(workspace, inviter, invitation, &token).await
}

async fn reissue(invitation: &mut WorkspaceInvitation, role: &str, invited_by: Uuid) -> laravel::Result<String> {
    let token = WorkspaceInvitation::new_token();
    let token_hash = WorkspaceInvitation::hash_token(&token);
    let expires_at = WorkspaceInvitation::new_expiry();
    update!(invitation {
        role,
        token_hash,
        expires_at,
        invited_by
    })
    .await?;

    Ok(token)
}

async fn queue_email(
    workspace: &Workspace,
    inviter: &User,
    invitation: &WorkspaceInvitation,
    token: &str,
) -> laravel::Result<()> {
    mail::to(invitation.email.as_str())
        .queue(InvitationEmail {
            workspace_name: workspace.name.clone(),
            invited_by_name: inviter.name.clone(),
            role: invitation.role.clone(),
            url: url::to(&format!("/invite/{token}")),
        })
        .await
}

#[derive(Serialize)]
pub struct InvitationAccepted {
    workspace: WorkspaceView,
    sync_id: i64,
}

pub fn accept_changes(user_id: Uuid, invitation_id: Uuid) -> [Change; 2] {
    [
        Change {
            model: "workspace_members",
            id: user_id,
            action: Action::Insert,
        },
        Change {
            model: "workspace_invitations",
            id: invitation_id,
            action: Action::Delete,
        },
    ]
}

pub async fn accept_invitation(
    tx: &mut AnyTransaction<'_>,
    user: &User,
    workspace_id: Uuid,
    token: &str,
) -> laravel::Result<InvitationAccepted> {
    lock_workspace(workspace_id).await?;
    let mut invitation = WorkspaceInvitation::query()
        .filter(
            WorkspaceInvitation::token_hash.eq(WorkspaceInvitation::hash_token(token))
                & WorkspaceInvitation::is_pending(),
        )
        .lock_for_update()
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

    let workspace = Workspace::find_or_fail(workspace_id).await?;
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
    let sync_id = record_change(tx, workspace_id, &accept_changes(user.id, invitation.id)).await?;

    Ok(InvitationAccepted {
        workspace: WorkspaceView::new(&workspace, &member),
        sync_id,
    })
}
