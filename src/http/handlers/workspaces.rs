use laravel::http::Created;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::{Field, RuleError, ValidationRule};
use serde::{Deserialize, Serialize};

use crate::actions;
use crate::models::{User, Workspace, WorkspaceMember};
use crate::rules::NoHiddenCharacters;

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
const RESERVED_SLUGS: &[&str] = &[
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
    #[validate(required, max_length(64), NoHiddenCharacters)]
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

/// A slug from the URL. Text that no slug can hold is a 404 before any query: Postgres rejects a NUL byte with an
/// error, which would be a 500.
#[derive(Deserialize)]
#[serde(try_from = "String")]
pub struct SlugParam(String);

impl TryFrom<String> for SlugParam {
    type Error = &'static str;

    fn try_from(slug: String) -> Result<Self, Self::Error> {
        if slug
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
        {
            Ok(Self(slug))
        } else {
            Err("not a workspace slug")
        }
    }
}

/// Anyone who is not an active member gets the same 404 as a missing workspace.
pub async fn show(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<WorkspaceView>> {
    let workspace = Workspace::first_where(Workspace::slug.eq(slug))
        .await?
        .ok_or_else(|| laravel::abort(404))?;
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
