use laravel::config::Section;
use laravel::http::client::reqwest::Url;
use laravel::http::{Next, middleware};
use laravel::pagination::CursorPaginator;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::{Uuid, uuid};
use laravel::time::{Timestamp, ToSpan};
use laravel::{cache, crypt, db};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::actions::members::lock_workspace;
use crate::actions::pull_requests::record_code_host_change;
use crate::actions::repositories::unlink_lost_repositories;
use crate::config::github::Github;
use crate::http::github::{self, Installation};
use crate::http::handlers::workspaces::{SlugParam, active_membership};
use crate::http::principal::{ensure_human, is_active_member};
use crate::models::{CodeHost, CodeHostKind, CodeHostState, Repository, User, Workspace};

const STATE_MINUTES: i64 = 10;
const CODE_HOSTS_PER_PAGE: u64 = 100;

#[derive(Clone, Copy, Deserialize, Serialize, Enum)]
#[serde(rename_all = "snake_case")]
enum Flow {
    Install,
    SignIn,
}

#[derive(Deserialize, Serialize)]
struct GithubState {
    workspace_id: Uuid,
    user_id: Uuid,
    session_id: String,
    expires_at: Timestamp,
    flow: Flow,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Start {
    flow: Flow,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Callback {
    #[validate(required, max_length(2048))]
    state: String,
    #[validate(max_length(256))]
    code: Option<String>,
    #[validate(max_length(20))]
    installation_id: Option<String>,
    #[validate(one_of("install", "update", "request"))]
    setup_action: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct Pick {
    #[validate(required, max_length(2048))]
    state: String,
    #[validate(required, max_length(20))]
    installation_id: String,
}

#[laravel::query]
pub struct CodeHostPage {
    #[validate(max_length(2048))]
    cursor: Option<String>,
}

#[derive(Deserialize)]
pub struct CodeHostParams {
    slug: SlugParam,
    code_host_id: Uuid,
}

#[derive(Serialize)]
pub struct CodeHostView {
    code_host_id: Uuid,
    account_name: String,
    state: CodeHostState,
}

#[derive(Serialize)]
pub struct CodeHostList {
    is_configured: bool,
    #[serde(flatten)]
    hosts: CursorPaginator<CodeHostView>,
}

#[middleware]
pub async fn human_only(request: Request, next: Next) -> laravel::Result<Response> {
    let user = request.user::<User>().await?.ok_or_else(|| laravel::abort(403))?;
    ensure_human(&user)?;
    Ok(next.run(request).await)
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(page): Query<CodeHostPage>,
    config: Section<Github>,
) -> laravel::Result<Json<CodeHostList>> {
    let workspace_id = workspace_id(&slug, user.id).await?;
    let hosts = CodeHost::query()
        .filter(CodeHost::workspace_id.eq(workspace_id))
        .order_by(CodeHost::id.asc())
        .cursor_paginate(CODE_HOSTS_PER_PAGE)
        .cursor(page.cursor.as_deref())
        .await?;

    Ok(Json(CodeHostList {
        is_configured: config.is_configured(),
        hosts: hosts.map(|host| CodeHostView {
            code_host_id: host.id,
            account_name: host.account_name,
            state: host.state,
        }),
    }))
}

pub async fn start(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    config: Section<Github>,
    session: Session,
    Valid(input): Valid<Start>,
) -> laravel::Result<Json<Value>> {
    let workspace_id = workspace_id(&slug, user.id).await?;
    require_config(&config)?;
    let state = crypt::encrypt(GithubState {
        workspace_id,
        user_id: user.id,
        session_id: session.id(),
        expires_at: laravel::now().plus(STATE_MINUTES.minutes()).timestamp(),
        flow: input.flow,
    })?;
    let url = match input.flow {
        Flow::Install => {
            let mut url = Url::parse("https://github.com")?;
            url.path_segments_mut().map_err(|_| laravel::abort(500))?.extend([
                "apps",
                config.slug.as_deref().unwrap_or_default(),
                "installations",
                "new",
            ]);
            url.query_pairs_mut().append_pair("state", &state);
            url
        }
        Flow::SignIn => Url::parse_with_params(
            "https://github.com/login/oauth/authorize",
            [
                ("client_id", config.client_id.as_deref().unwrap_or_default()),
                ("redirect_uri", &github::callback_url()),
                ("state", &state),
            ],
        )?,
    };

    Ok(Json(json!({ "url": url.as_str() })))
}

pub async fn callback(
    Authenticated(user): Authenticated<User>,
    config: Section<Github>,
    session: Session,
    Valid(input): Valid<Callback>,
) -> laravel::Result<Json<Value>> {
    let (state, workspace) = checked_state(&input.state, &session, user.id).await?;
    if matches!(state.flow, Flow::Install) && input.setup_action.as_deref() == Some("request") {
        return Ok(Json(json!({
            "status": "requested",
            "workspace_slug": workspace.slug,
            "message": "GitHub sent your request to an organization owner. When they approve, click Sign in with GitHub."
        })));
    }

    require_config(&config)?;
    let code = input.code.as_deref().ok_or_else(invalid_callback)?;
    match state.flow {
        Flow::Install => {
            let installation_id = installation_id(input.installation_id.as_deref().ok_or_else(invalid_callback)?)?;
            let token = github::exchange(&config, code).await?;
            connect(&workspace, user.id, &token, installation_id).await
        }
        Flow::SignIn => {
            let token = github::exchange(&config, code).await?;
            let installations = available_installations(workspace.id, &token).await?;
            let remaining = state.expires_at.duration_since(laravel::now().timestamp());
            if remaining.is_zero() || remaining.is_negative() {
                return Err(invalid_callback());
            }
            cache::put(&selection_key(&input.state), crypt::encrypt_string(&token)?, remaining).await?;
            Ok(Json(json!({
                "status": "pick",
                "workspace_slug": workspace.slug,
                "installations": installations
            })))
        }
    }
}

pub async fn pick(
    Authenticated(user): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Pick>,
) -> laravel::Result<Json<Value>> {
    let (state, workspace) = checked_state(&input.state, &session, user.id).await?;
    if !matches!(state.flow, Flow::SignIn) {
        return Err(invalid_callback());
    }
    let key = selection_key(&input.state);
    let token = cache::get::<String>(&key).await?.ok_or_else(invalid_callback)?;
    if !cache::forget(&key).await? {
        return Err(invalid_callback());
    }
    let token = crypt::decrypt_string(&token).map_err(|_| invalid_callback())?;

    connect(&workspace, user.id, &token, installation_id(&input.installation_id)?).await
}

fn selection_key(state: &str) -> String {
    let digest = hex::encode(Sha256::digest(state.as_bytes()));
    format!("github_selection:{digest}")
}

pub async fn disconnect(
    Authenticated(user): Authenticated<User>,
    Params(CodeHostParams {
        slug: SlugParam(slug),
        code_host_id,
    }): Params<CodeHostParams>,
) -> laravel::Result<StatusCode> {
    let workspace_id = workspace_id(&slug, user.id).await?;
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        if !is_active_member(workspace_id, user.id).await? {
            return Err(laravel::abort(404));
        }
        let updated = CodeHost::query()
            .filter(CodeHost::workspace_id.eq(workspace_id) & CodeHost::id.eq(code_host_id))
            .update()
            .state(CodeHostState::Disconnected)
            .await?;
        if updated == 0 {
            return Err(laravel::abort(404));
        }
        record_code_host_change(tx, workspace_id, code_host_id).await
    })
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn workspace_id(slug: &str, user_id: Uuid) -> laravel::Result<Uuid> {
    active_membership(slug, user_id)
        .await?
        .map(|(workspace, _)| workspace.id)
        .ok_or_else(|| laravel::abort(404))
}

async fn checked_state(value: &str, session: &Session, user_id: Uuid) -> laravel::Result<(GithubState, Workspace)> {
    let state: GithubState = crypt::decrypt(value).map_err(|_| invalid_callback())?;
    if state.user_id != user_id || state.session_id != session.id() || state.expires_at <= laravel::now().timestamp() {
        return Err(invalid_callback());
    }
    if !is_active_member(state.workspace_id, user_id).await? {
        return Err(laravel::abort(404));
    }
    let workspace = Workspace::find(state.workspace_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    Ok((state, workspace))
}

async fn available_installations(workspace_id: Uuid, token: &str) -> laravel::Result<Vec<Value>> {
    let installations = github::installations(token).await?;
    let account_ids: Vec<_> = installations
        .iter()
        .map(|installation| installation.account.account_id.to_string())
        .collect();
    let taken = CodeHost::query()
        .filter(
            CodeHost::kind.eq(CodeHostKind::Github)
                & CodeHost::workspace_id.ne(workspace_id)
                & CodeHost::account_id.is_in(&account_ids),
        )
        .pluck(CodeHost::account_id)
        .await?;
    let mut user_id = None;
    let mut available = Vec::new();
    for installation in installations {
        if !taken.contains(&installation.account.account_id.to_string())
            && github::can_manage(token, &mut user_id, &installation).await?
        {
            available.push(json!({
                "installation_id": installation.installation_id.to_string(),
                "account_name": installation.account.login
            }));
        }
    }
    Ok(available)
}

async fn connect(
    workspace: &Workspace,
    user_id: Uuid,
    token: &str,
    installation_id: u64,
) -> laravel::Result<Json<Value>> {
    let installation = github::installations(token)
        .await?
        .into_iter()
        .find(|installation| installation.installation_id == installation_id)
        .ok_or_else(installation_forbidden)?;
    if !github::can_manage(token, &mut None, &installation).await? {
        return Err(installation_forbidden());
    }

    let code_host_id = activate(workspace.id, user_id, &installation).await?;
    Ok(Json(json!({
        "status": "connected",
        "workspace_slug": workspace.slug,
        "code_host_id": code_host_id
    })))
}

async fn activate(workspace_id: Uuid, user_id: Uuid, installation: &Installation) -> laravel::Result<Uuid> {
    let code_host_id = uuid();
    let installation_id = installation.installation_id.to_string();
    let account_id = installation.account.account_id.to_string();
    let account_name = &installation.account.login;
    let state = if installation.suspended_at.is_some() {
        CodeHostState::Suspended
    } else {
        CodeHostState::Active
    };
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        if !is_active_member(workspace_id, user_id).await? {
            return Err(laravel::abort(404));
        }
        // A new installation may reach fewer repositories than the one these links were made with.
        let replaced = CodeHost::first_where(
            CodeHost::workspace_id.eq(workspace_id)
                & CodeHost::account_id.eq(account_id.as_str())
                & CodeHost::installation_id.ne(installation_id.as_str()),
        )
        .await?;
        if let Some(host) = replaced {
            unlink_lost_repositories(&host, Repository::project_id.is_not_null()).await?;
        }

        let result = db::query!(
            "INSERT INTO code_hosts (id, workspace_id, kind, state, account_id, account_name, installation_id, created_at, updated_at)
             VALUES ({code_host_id}, {workspace_id}, 'github', {state}, {account_id}, {account_name}, {installation_id}, now(), now())
             ON CONFLICT (kind, account_id) DO UPDATE SET state = EXCLUDED.state,
                 account_name = EXCLUDED.account_name, installation_id = EXCLUDED.installation_id, updated_at = now()
             WHERE code_hosts.workspace_id = EXCLUDED.workspace_id
             RETURNING id"
        )
        .scalar::<Uuid>()
        .await;
        let code_host_id = match result {
            Ok(Some(code_host_id)) => code_host_id,
            Ok(None) => return Err(installation_conflict()),
            Err(error) if db::is_unique_violation(&error) => return Err(installation_conflict()),
            Err(error) => return Err(error),
        };
        record_code_host_change(tx, workspace_id, code_host_id).await?;
        Ok(code_host_id)
    })
    .await
}

fn require_config(config: &Github) -> laravel::Result<()> {
    if !config.is_configured() {
        return Err(laravel::abort_with(
            503,
            "This Denrei has no GitHub App yet. Add the GITHUB_APP_ values to the environment.",
        ));
    }
    Ok(())
}

fn installation_id(value: &str) -> laravel::Result<u64> {
    value.parse().ok().filter(|id| *id > 0).ok_or_else(invalid_callback)
}

fn invalid_callback() -> laravel::Error {
    laravel::abort_with(400, "The GitHub connection request is invalid or expired. Try again.")
}

fn installation_forbidden() -> laravel::Error {
    laravel::abort_with(403, "This GitHub installation does not belong to your GitHub account.")
}

fn installation_conflict() -> laravel::Error {
    laravel::abort_with(409, "This GitHub installation is connected to another workspace.")
}
