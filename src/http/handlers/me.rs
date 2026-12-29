use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::ValidRequest;
use serde::Serialize;

use crate::http::handlers::sessions::UserView;
use crate::http::handlers::workspaces::WorkspaceView;
use crate::http::principal::Principal;
use crate::models::{User, WorkspaceMember};

#[derive(Serialize)]
pub struct Me {
    #[serde(flatten)]
    user: UserView,
    email_on_agent_stop: bool,
    workspaces: Vec<WorkspaceView>,
}

pub async fn show(Authenticated(user): Authenticated<User>, request: Request) -> laravel::Result<Json<Me>> {
    let mut query =
        WorkspaceMember::query().filter(WorkspaceMember::user_id.eq(user.id) & WorkspaceMember::removed_at.is_null());
    if let Some(principal) = request.extension::<Principal>() {
        query = query.filter(WorkspaceMember::workspace_id.eq(principal.connection.workspace_id));
    }
    let memberships = query
        .with(WorkspaceMember::workspace)
        .order_by(WorkspaceMember::created_at.asc())
        .get()
        .await?;
    let workspaces = memberships
        .iter()
        .map(|member| WorkspaceView::new(&member.workspace, member))
        .collect();

    Ok(Json(Me {
        user: UserView::from(&user),
        email_on_agent_stop: user.email_on_agent_stop,
        workspaces,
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
