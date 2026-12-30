use laravel::http::NoContent;
use laravel::model::update;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::time::Timestamp;
use laravel::validation::ValidRequest;
use serde::Serialize;

use crate::actions::accounts::{OwnedWorkspace, erase_account, owned_workspaces};
use crate::actions::workspaces::restorable_since;
use crate::config::auth::{Auth, AuthMode};
use crate::config::clerk::Clerk;
use crate::http::clerk;
use crate::http::handlers::sessions::UserView;
use crate::http::handlers::workspaces::WorkspaceView;
use crate::http::principal::Principal;
use crate::models::{MemberPolicy, User, WorkspaceMember};

#[derive(Serialize)]
pub struct Me {
    #[serde(flatten)]
    user: UserView,
    email_on_agent_stop: bool,
    workspaces: Vec<WorkspaceView>,
    deleted_workspaces: Vec<DeletedWorkspace>,
}

#[derive(Serialize)]
struct DeletedWorkspace {
    name: String,
    slug: String,
    deleted_at: Timestamp,
}

pub async fn show(Authenticated(user): Authenticated<User>, request: Request) -> laravel::Result<Json<Me>> {
    let mut query =
        WorkspaceMember::query().filter(WorkspaceMember::user_id.eq(user.id) & WorkspaceMember::removed_at.is_null());
    let principal = request.extension::<Principal>();
    if let Some(principal) = principal {
        query = query.filter(WorkspaceMember::workspace_id.eq(principal.connection.workspace_id));
    }
    let memberships = query
        .with(WorkspaceMember::workspace)
        .order_by(WorkspaceMember::created_at.asc())
        .get()
        .await?;
    let cutoff = restorable_since();
    let mut workspaces = Vec::with_capacity(memberships.len());
    let mut deleted_workspaces = Vec::new();
    for member in &memberships {
        let workspace = &member.workspace;
        match workspace.deleted_at {
            None => workspaces.push(WorkspaceView::new(workspace, member)),
            Some(deleted_at)
                if deleted_at > cutoff && principal.is_none() && MemberPolicy::delete_workspace(&user, member) =>
            {
                deleted_workspaces.push(DeletedWorkspace {
                    name: workspace.name.clone(),
                    slug: workspace.slug.clone(),
                    deleted_at,
                });
            }
            Some(_) => {}
        }
    }

    Ok(Json(Me {
        user: UserView::from(&user),
        email_on_agent_stop: user.email_on_agent_stop,
        workspaces,
        deleted_workspaces,
    }))
}

#[laravel::input]
#[validate(authenticated)]
pub struct MeChange {
    email_on_agent_stop: bool,
}

pub async fn update(
    Authenticated(mut user): Authenticated<User>,
    input: ValidRequest<MeChange>,
) -> laravel::Result<Json<Me>> {
    let (change, request) = input.into_parts();
    // A key must not decide what reaches its owner's inbox.
    if request.extension::<Principal>().is_some() {
        return Err(laravel::abort(403));
    }
    update!(user {
        email_on_agent_stop: change.email_on_agent_stop
    })
    .await?;

    show(Authenticated(user), request).await
}

pub async fn deletion(
    Authenticated(user): Authenticated<User>,
    request: Request,
) -> laravel::Result<Json<Vec<OwnedWorkspace>>> {
    signed_in_person_only(&request)?;

    Ok(Json(owned_workspaces(user.id).await?))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    session: Session,
    request: Request,
) -> laravel::Result<NoContent> {
    signed_in_person_only(&request)?;
    let config = laravel::config();

    // Clerk goes first: if it fails, nothing has changed here and the person can try again.
    if config.section::<Auth>().mode == AuthMode::Clerk
        && let Some(external_id) = &user.external_id
        && let Err(error) = clerk::delete_user(external_id, config.section::<Clerk>()).await
    {
        tracing::warn!(user_id = %user.id, error = %format_args!("{error:#}"), "Clerk did not delete the account");

        return Err(laravel::abort_with(
            502,
            "Your sign-in could not be deleted. Try again.",
        ));
    }
    erase_account(user.id).await?;
    session.invalidate()?;

    Ok(NoContent)
}

// A key must not delete its owner, and mode `none` has no sign-in to show who asks.
fn signed_in_person_only(request: &Request) -> laravel::Result<()> {
    if request.extension::<Principal>().is_some() || laravel::config().section::<Auth>().mode == AuthMode::None {
        return Err(laravel::abort(403));
    }

    Ok(())
}
