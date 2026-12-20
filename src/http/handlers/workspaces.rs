use laravel::http::Created;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::Sometimes;
use laravel::validation::{Field, RuleError, ValidationRule};
use serde::{Deserialize, Serialize};

use crate::actions;
use crate::actions::agent_sessions::set_close_days;
use crate::actions::recurrence::parse_timezone;
use crate::actions::workspaces::set_timezone;
use crate::models::{MemberPolicy, User, Workspace, WorkspaceMember};
use crate::rules::NoHiddenCharacters;

#[derive(Serialize)]
pub struct WorkspaceView {
    workspace_id: Uuid,
    name: String,
    slug: String,
    role: String,
    session_close_days: i16,
    timezone: String,
}

impl WorkspaceView {
    pub fn new(workspace: &Workspace, member: &WorkspaceMember) -> Self {
        Self {
            workspace_id: workspace.id,
            name: workspace.name.clone(),
            slug: workspace.slug.clone(),
            role: member.role.clone(),
            session_close_days: workspace.session_close_days,
            timezone: workspace.timezone.clone(),
        }
    }
}

/// A workspace with one of these slugs would shadow the page.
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
    "app",
    "api",
    "vendor",
    "up",
    "oauth",
    "device",
    "mcp",
    "runner",
    "privacy",
    "terms",
    "site",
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

#[laravel::input]
#[validate(authenticated)]
pub struct WorkspaceChange {
    session_close_days: Sometimes<i16>,
    #[validate(min_length(1), max_length(64))]
    timezone: Sometimes<String>,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(change): Valid<WorkspaceChange>,
) -> laravel::Result<Json<WorkspaceView>> {
    let (workspace, member) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if let Some(timezone) = change.timezone.present() {
        user.authorize(MemberPolicy::manage, &member).await?;
        parse_timezone(timezone)?;
    }
    if let Some(days) = change.session_close_days.present() {
        set_close_days(workspace.id, *days).await?;
    }
    if let Some(timezone) = change.timezone.present() {
        set_timezone(workspace.id, timezone).await?;
    }
    let workspace = Workspace::find_or_fail(workspace.id).await?;

    Ok(Json(WorkspaceView::new(&workspace, &member)))
}

/// Postgres rejects a NUL byte with an error, which would be a 500.
#[derive(Deserialize)]
#[serde(try_from = "String")]
pub struct SlugParam(pub(crate) String);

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
    let (workspace, member) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(Json(WorkspaceView::new(&workspace, &member)))
}

pub async fn active_membership(slug: &str, user_id: Uuid) -> laravel::Result<Option<(Workspace, WorkspaceMember)>> {
    let Some(workspace) = Workspace::first_where(Workspace::slug.eq(slug)).await? else {
        return Ok(None);
    };
    let member = WorkspaceMember::query()
        .filter(
            WorkspaceMember::workspace_id.eq(workspace.id)
                & WorkspaceMember::user_id.eq(user_id)
                & WorkspaceMember::removed_at.is_null(),
        )
        .first()
        .await?;

    Ok(member.map(|member| (workspace, member)))
}
