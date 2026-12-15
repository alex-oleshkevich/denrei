use laravel::prelude::*;
use serde::Serialize;

use crate::http::handlers::sessions::UserView;
use crate::http::handlers::workspaces::WorkspaceView;
use crate::http::principal::Principal;
use crate::models::{User, WorkspaceMember};

#[derive(Serialize)]
pub struct Me {
    #[serde(flatten)]
    user: UserView,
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
        workspaces,
    }))
}
