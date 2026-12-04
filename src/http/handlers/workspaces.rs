use laravel::http::Created;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::{Field, RuleError, ValidationRule};
use serde::Serialize;

use crate::actions;
use crate::models::{User, Workspace, WorkspaceMember};

/// A workspace as its member sees it.
#[derive(Serialize)]
pub struct WorkspaceView {
    workspace_id: Uuid,
    name: String,
    slug: String,
    role: String,
}

impl WorkspaceView {
    pub fn new(workspace: &Workspace, member: &WorkspaceMember) -> Self {
        Self {
            workspace_id: workspace.id,
            name: workspace.name.clone(),
            slug: workspace.slug.clone(),
            role: member.role.clone(),
        }
    }
}

/// Every top-level path the app serves. A workspace with one of these slugs would shadow the page, and `/sign-in`
/// would redirect back to `/` in a loop.
const RESERVED_SLUGS: [&str; 9] = [
    "new",
    "admin",
    "manage",
    "manager",
    "secure",
    "security",
    "denrei",
    "new-workspace",
    "sign-in",
    "sign-up",
    "forgot-password",
    "reset-password",
    "api",
    "vendor",
    "up",
];

struct NotReserved;

impl ValidationRule for NotReserved {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        match field.value.and_then(|value| value.as_str()) {
            Some(slug) if RESERVED_SLUGS.contains(&slug) => Err(field.reject("The :attribute is reserved.")),
            _ => Ok(()),
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewWorkspace {
    #[validate(required, max_length(64))]
    name: String,
    #[validate(
        required,
        regex(r"\A[a-z0-9][a-z0-9-]{1,46}[a-z0-9]\z"),
        NotReserved,
        unique(Workspace::slug)
    )]
    slug: String,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(form): Valid<NewWorkspace>,
) -> laravel::Result<Created<WorkspaceView>> {
    let (workspace, member) = actions::workspaces::create_with_owner(user.id, &form.name, &form.slug).await?;

    Ok(Created(WorkspaceView::new(&workspace, &member)))
}

/// Anyone who is not an active member gets the same 404 as a missing workspace.
pub async fn show(
    Authenticated(user): Authenticated<User>,
    workspace: Workspace,
) -> laravel::Result<Json<WorkspaceView>> {
    let member = WorkspaceMember::query()
        .filter(
            WorkspaceMember::workspace_id.eq(workspace.id)
                & WorkspaceMember::user_id.eq(user.id)
                & WorkspaceMember::removed_at.is_null(),
        )
        .first()
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(WorkspaceView::new(&workspace, &member)))
}
