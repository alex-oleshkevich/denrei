use laravel::model::update;
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::validation::ValidRequest;
use serde::Serialize;

use crate::actions::workspaces::restorable_since;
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
