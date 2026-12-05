use laravel::db;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};

use crate::actions::members::{
    InvitationAccepted, InvitationView, accept_invitation, lock_workspace, manager, resend_link, take_invitation_quota,
    unique_as_invalid,
};
use crate::http::handlers::spa;
use crate::http::handlers::workspaces::SlugParam;
use crate::models::{User, Workspace, WorkspaceInvitation};
use crate::sync::{Action, Change, record_change};

const MAX_TOKEN_LENGTH: usize = 128;

#[derive(Serialize)]
pub struct InvitationChanged {
    invitation: InvitationView,
    sync_id: i64,
}

#[derive(Serialize)]
pub struct InvitationRevoked {
    sync_id: i64,
}

#[derive(Serialize)]
pub struct InvitationPreview {
    workspace: WorkspacePreview,
    email: String,
    role: String,
    invited_by_name: String,
}

#[derive(Serialize)]
pub struct WorkspacePreview {
    name: String,
    slug: String,
}

#[derive(Deserialize)]
pub struct InvitationParams {
    slug: SlugParam,
    invitation_id: Uuid,
}

/// Tokens are alphanumeric, so anything else is not one and never reaches Postgres.
#[derive(Deserialize)]
#[serde(try_from = "String")]
pub struct TokenParam(String);

impl TryFrom<String> for TokenParam {
    type Error = &'static str;

    fn try_from(token: String) -> Result<Self, Self::Error> {
        if token.len() <= MAX_TOKEN_LENGTH && token.bytes().all(|byte| byte.is_ascii_alphanumeric()) {
            Ok(Self(token))
        } else {
            Err("not an invitation token")
        }
    }
}

/// The token is in the path, so the page sends no `Referer`, or a request or link from the page could carry it.
pub async fn page(request: Request) -> laravel::Result<Response> {
    Ok(spa::show(request).await?.with_header("referrer-policy", "no-referrer"))
}

pub async fn show(Params(TokenParam(token)): Params<TokenParam>) -> laravel::Result<Json<InvitationPreview>> {
    let invitation = pending_by_token(&token).await?;
    let workspace = Workspace::find_or_fail(invitation.workspace_id).await?;
    let inviter = User::find_or_fail(invitation.invited_by).await?;

    Ok(Json(InvitationPreview {
        workspace: WorkspacePreview {
            name: workspace.name,
            slug: workspace.slug,
        },
        email: invitation.email,
        role: invitation.role,
        invited_by_name: inviter.name,
    }))
}

pub async fn accept(
    Authenticated(user): Authenticated<User>,
    Params(TokenParam(token)): Params<TokenParam>,
) -> laravel::Result<Json<InvitationAccepted>> {
    let workspace_id = pending_by_token(&token).await?.workspace_id;

    let accepted = db::transaction(async |tx| accept_invitation(tx, &user, workspace_id, &token).await)
        .await
        .map_err(|error| unique_as_invalid(error, "email"))?;

    Ok(Json(accepted))
}

pub async fn resend(
    Authenticated(user): Authenticated<User>,
    Params(InvitationParams {
        slug: SlugParam(slug),
        invitation_id,
    }): Params<InvitationParams>,
) -> laravel::Result<Json<InvitationChanged>> {
    let (workspace, _) = manager(&user, &slug).await?;
    take_invitation_quota(user.id, 1).await?;

    let changed = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let mut invitation = pending_in_workspace(workspace.id, invitation_id).await?;
        resend_link(&workspace, &user, &mut invitation).await?;
        let sync_id = record_change(
            tx,
            workspace.id,
            &[Change {
                model: "workspace_invitations",
                id: invitation.id,
                action: Action::Update,
            }],
        )
        .await?;

        Ok(InvitationChanged {
            invitation: InvitationView::from(&invitation),
            sync_id,
        })
    })
    .await?;

    Ok(Json(changed))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(InvitationParams {
        slug: SlugParam(slug),
        invitation_id,
    }): Params<InvitationParams>,
) -> laravel::Result<Json<InvitationRevoked>> {
    let (workspace, _) = manager(&user, &slug).await?;

    let revoked = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let mut invitation = pending_in_workspace(workspace.id, invitation_id).await?;
        update!(invitation {
            revoked_at: laravel::now()
        })
        .await?;
        let sync_id = record_change(
            tx,
            workspace.id,
            &[Change {
                model: "workspace_invitations",
                id: invitation.id,
                action: Action::Delete,
            }],
        )
        .await?;

        Ok(InvitationRevoked { sync_id })
    })
    .await?;

    Ok(Json(revoked))
}

async fn pending_by_token(token: &str) -> laravel::Result<WorkspaceInvitation> {
    WorkspaceInvitation::query()
        .filter(
            WorkspaceInvitation::token_hash.eq(WorkspaceInvitation::hash_token(token))
                & WorkspaceInvitation::is_pending(),
        )
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))
}

async fn pending_in_workspace(workspace_id: Uuid, invitation_id: Uuid) -> laravel::Result<WorkspaceInvitation> {
    WorkspaceInvitation::query()
        .filter(
            WorkspaceInvitation::workspace_id.eq(workspace_id)
                & WorkspaceInvitation::id.eq(invitation_id)
                & WorkspaceInvitation::is_pending(),
        )
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))
}
