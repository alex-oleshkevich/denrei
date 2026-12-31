use laravel::db;
use laravel::http::{Created, NoContent};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::Sometimes;
use laravel::validation::{Field, RuleError, ValidationRule};
use serde::{Deserialize, Serialize};

use crate::actions;
use crate::actions::connections::close_runners;
use crate::actions::workspaces::{restore_workspace, trash_workspace, update_settings};
use crate::http::principal::{Principal, active_member, ensure_human};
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
    let workspace = Workspace::first_where(Workspace::slug.eq(slug))
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    let timezone = change.timezone.present().map(String::as_str);
    let (workspace, member) = update_settings(
        workspace.id,
        &user,
        change.session_close_days.present().copied(),
        timezone,
    )
    .await?;

    Ok(Json(WorkspaceView::new(&workspace, &member)))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    request: Request,
) -> laravel::Result<NoContent> {
    let (workspace, membership) = active_membership(&slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    ensure_no_key(&request)?;
    user.authorize(MemberPolicy::delete_workspace, &membership).await?;

    let runners = db::transaction(async |tx| trash_workspace(tx, workspace.id).await).await?;
    close_runners(&runners).await?;

    Ok(NoContent)
}

pub async fn restore(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    request: Request,
) -> laravel::Result<NoContent> {
    ensure_no_key(&request)?;
    restore_workspace(&slug, &user).await?;

    Ok(NoContent)
}

// An owner's key in an agent's hands must not delete or restore a workspace: this needs a person's session.
fn ensure_no_key(request: &Request) -> laravel::Result<()> {
    if request.extension::<Principal>().is_some() {
        return Err(laravel::abort(403));
    }

    Ok(())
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
    let member = active_member(workspace.id, user_id).await?;

    Ok(member.map(|member| (workspace, member)))
}

/// A key in an agent's hands must not change what costs money or runs code: this needs a person's session.
pub(super) async fn managed_workspace(user: &User, slug: &SlugParam, request: &Request) -> laravel::Result<Uuid> {
    let (workspace, membership) = active_membership(&slug.0, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    if request.extension::<Principal>().is_some() {
        return Err(laravel::abort(403));
    }
    user.authorize(MemberPolicy::manage, &membership).await?;

    Ok(workspace.id)
}

pub async fn human_workspace(user: &User, slug: &str) -> laravel::Result<Workspace> {
    ensure_human(user)?;
    let (workspace, _) = active_membership(slug, user.id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;

    Ok(workspace)
}
