use laravel::db;
use laravel::http::Created;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::InvalidInput;
use serde::{Deserialize, Serialize};

use crate::actions::connections::{close_runners, revoke, revoke_granted_runners};
use crate::actions::mcp_oauth::release_member_servers;
use crate::actions::members::{
    InvitationView, MemberView, issue, lock_workspace, manager, member_view, member_views, take_invitation_quota,
};
use crate::actions::oauth::RUNNER_CLIENT_ID;
use crate::actions::projects::ProjectScope;
use crate::actions::runners::delete_agent_runners;
use crate::actions::secrets::revoke_agent;
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::models::{Connection, User, UserKind, WorkspaceInvitation, WorkspaceMember};
use crate::runner::RunnerKey;
use crate::sync::{Action, Change, record_change};

#[derive(Serialize)]
pub struct MemberList {
    members: Vec<MemberView>,
    invitations: Vec<InvitationView>,
}

#[derive(Serialize)]
pub struct MembersInvited {
    invited: Vec<InvitationView>,
    invite_url: Option<String>,
    sync_id: i64,
}

#[derive(Serialize)]
pub struct MemberChanged {
    member: MemberView,
    sync_id: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewMembers {
    #[validate(bail, required, max_items(20), each(required, email, max_length(254)))]
    emails: Vec<String>,
    #[validate(required, one_of("admin", "member"))]
    role: String,
    send_email: Option<bool>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct MemberChange {
    #[validate(one_of("admin", "member"))]
    role: Option<String>,
    #[validate(one_of("active", "disabled"))]
    status: Option<String>,
}

#[derive(Deserialize)]
pub struct MemberParams {
    slug: SlugParam,
    user_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    scope: ProjectScope,
) -> laravel::Result<Json<MemberList>> {
    let (workspace, _) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let invitations = WorkspaceInvitation::query()
        .filter(WorkspaceInvitation::workspace_id.eq(workspace.id) & WorkspaceInvitation::is_pending())
        .order_by(WorkspaceInvitation::created_at.asc())
        .order_by(WorkspaceInvitation::id.asc())
        .get()
        .await?;

    let mut members = member_views(workspace.id).await?;
    let mut invitations: Vec<InvitationView> = invitations.iter().map(InvitationView::from).collect();
    if scope != ProjectScope::All {
        members = members.into_iter().map(MemberView::without_email).collect();
        invitations.clear();
    }

    Ok(Json(MemberList { members, invitations }))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewMembers>,
) -> laravel::Result<Created<MembersInvited>> {
    let (workspace, _) = manager(&user, &slug).await?;
    let mut emails: Vec<String> = input.emails.iter().map(|email| email.to_lowercase()).collect();
    emails.sort();
    emails.dedup();
    let send_email = input.send_email.unwrap_or(true);
    if !send_email && emails.len() != 1 {
        return Err(InvalidInput::new()
            .with("emails", "A link is made for one email at a time.")
            .into());
    }

    let invited = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        reject_current_members(workspace.id, &emails).await?;
        take_invitation_quota(user.id, emails.len()).await?;

        let mut invited = Vec::new();
        let mut invite_url = None;
        let mut changes = Vec::new();
        for email in &emails {
            let (invitation, action, url) = issue(&workspace, &user, email, &input.role, send_email).await?;
            invite_url = url;
            changes.push(Change {
                model: "workspace_invitations",
                id: invitation.id,
                action,
            });
            invited.push(InvitationView::from(&invitation));
        }

        let sync_id = record_change(tx, workspace.id, &changes).await?;

        Ok(MembersInvited {
            invited,
            invite_url,
            sync_id,
        })
    })
    .await?;

    Ok(Created(invited))
}

async fn reject_current_members(workspace_id: Uuid, emails: &[String]) -> laravel::Result<()> {
    let accounts = User::query().filter(User::email.is_in(emails.to_vec())).get().await?;
    let members = WorkspaceMember::query()
        .filter(
            WorkspaceMember::workspace_id.eq(workspace_id)
                & WorkspaceMember::user_id.is_in(accounts.iter().map(|account| account.id).collect::<Vec<_>>()),
        )
        .get()
        .await?;

    let current = accounts.iter().find_map(|account| {
        members
            .iter()
            .find(|member| member.user_id == account.id)
            .map(|member| (account, member))
    });
    if let Some((account, member)) = current {
        let problem = if member.removed_at.is_some() {
            "is disabled; enable them instead"
        } else {
            "is already a member"
        };

        return Err(InvalidInput::new()
            .with("emails", format!("{} {problem}", account.email))
            .into());
    }

    Ok(())
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(MemberParams {
        slug: SlugParam(slug),
        user_id,
    }): Params<MemberParams>,
    Valid(change): Valid<MemberChange>,
) -> laravel::Result<Json<MemberChanged>> {
    let (workspace, _) = manager(&user, &slug).await?;
    let target = WorkspaceMember::query()
        .filter(WorkspaceMember::workspace_id.eq(workspace.id) & WorkspaceMember::user_id.eq(user_id))
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if target.user_id == user.id || target.role == "owner" {
        return Err(laravel::abort(403));
    }
    let is_agent = User::first_where(User::id.eq(user_id) & User::kind.eq(UserKind::Agent))
        .await?
        .is_some();
    if change.role.is_some() && is_agent {
        return Err(InvalidInput::new()
            .with("role", "An agent's role cannot be changed.")
            .into());
    }

    let (changed, closed_runners) = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        // The key is user_id alone, and a user is in many workspaces, so every write names the workspace.
        let target_row = || {
            WorkspaceMember::query()
                .filter(WorkspaceMember::workspace_id.eq(workspace.id) & WorkspaceMember::user_id.eq(user_id))
        };
        if let Some(role) = &change.role {
            update!(target_row() { role: role.as_str() }).await?;
        }
        match change.status.as_deref() {
            Some("disabled") => update!(target_row() { removed_at: laravel::now() }).await?,
            Some(_) => update!(target_row() { removed_at: None::<Timestamp> }).await?,
            None => 0,
        };

        let member = member_view(workspace.id, user_id)
            .await?
            .ok_or_else(|| laravel::Error::msg("the member vanished"))?;
        let mut changes = vec![Change {
            model: "workspace_members",
            id: user_id,
            action: Action::Update,
        }];
        let mut closed_runners = Vec::new();
        if change.status.as_deref() == Some("disabled") {
            if is_agent {
                changes.extend(delete_agent_runners(tx, workspace.id, user_id).await?);
                changes.extend(revoke_agent(tx, workspace.id, user_id).await?);
                revoke(
                    Connection::workspace_id.eq(workspace.id)
                        & Connection::user_id.eq(user_id)
                        & Connection::client_id.eq(RUNNER_CLIENT_ID),
                )
                .await?;
                closed_runners.push(RunnerKey {
                    workspace_id: workspace.id,
                    user_id,
                });
            }
            closed_runners.extend(revoke_granted_runners(workspace.id, user_id).await?);
            changes.extend(release_member_servers(workspace.id, user_id).await?);
        }
        let sync_id = record_change(tx, workspace.id, &changes).await?;

        Ok((MemberChanged { member, sync_id }, closed_runners))
    })
    .await?;
    close_runners(&closed_runners).await?;

    Ok(Json(changed))
}
