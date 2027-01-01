use denrei_client::guarded::check_url;
use laravel::db;
use laravel::http::client::reqwest::Url;
use laravel::http::{Created, NoContent};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, invalid};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::agents::{MAX_AGENTS_PER_WORKSPACE, agent_setting, create_agent, find_active_agent};
use crate::actions::connections::{close_runners, revoke};
use crate::actions::inference::{ModelChoice, list_models};
use crate::actions::mcp_oauth::allow_private_urls;
use crate::actions::members::{lock_workspace, manager};
use crate::actions::oauth::RUNNER_CLIENT_ID;
use crate::actions::runners::{active_agents, delete_agent_runners};
use crate::actions::secrets::revoke_agent;
use crate::http::handlers::workspaces::{SlugParam, active_membership, human_workspace};
use crate::models::{AgentSession, AgentSetting, AiProvider, Connection, Project, User, WorkspaceMember};
use crate::runner::RunnerKey;
use crate::sync::{Action, Change, record_change};

const MAX_PROVIDERS_PER_WORKSPACE: u64 = 50;
const MODEL_CACHE_HOURS: i64 = 1;
const CONCURRENT_MODEL_REQUESTS: usize = 6;

#[derive(Serialize)]
pub struct AgentRemoved {
    sync_id: i64,
}

#[derive(Serialize)]
pub struct AgentCreated {
    user_id: Uuid,
    name: String,
    sync_id: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewAgent {
    #[validate(required, max_length(64))]
    name: String,
    provider_id: Option<Uuid>,
    #[validate(min_length(1), max_length(100))]
    model: Option<String>,
    #[validate(min_length(1), max_length(100))]
    effort: Option<String>,
    can_read_code: Option<bool>,
}

#[derive(Deserialize)]
pub struct AgentParams {
    slug: SlugParam,
    agent_id: Uuid,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewAgent>,
) -> laravel::Result<Created<AgentCreated>> {
    let workspace = human_workspace(&user, &slug).await?;
    let has_settings = input.provider_id.is_some()
        || input.model.is_some()
        || input.effort.is_some()
        || input.can_read_code.unwrap_or_default();
    if has_settings {
        manager(&user, &slug).await?;
    }

    let created = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        if active_agents(workspace.id).await?.len() as u64 >= MAX_AGENTS_PER_WORKSPACE {
            return Err(InvalidInput::new()
                .with(
                    "name",
                    format!("A workspace has at most {MAX_AGENTS_PER_WORKSPACE} agents."),
                )
                .into());
        }
        let (agent, sync_id) = create_agent(tx, workspace.id, &input.name).await?;
        if has_settings {
            save_settings(
                workspace.id,
                agent.id,
                input.provider_id,
                input.model,
                input.effort,
                input.can_read_code.unwrap_or_default(),
            )
            .await?;
        }

        Ok(AgentCreated {
            user_id: agent.id,
            name: agent.name,
            sync_id,
        })
    })
    .await?;

    Ok(Created(created))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(AgentParams {
        slug: SlugParam(slug),
        agent_id,
    }): Params<AgentParams>,
) -> laravel::Result<Json<AgentRemoved>> {
    let (workspace, _) = manager(&user, &slug).await?;

    let removed = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        find_active_agent(workspace.id, agent_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let membership = WorkspaceMember::query()
            .filter(WorkspaceMember::workspace_id.eq(workspace.id) & WorkspaceMember::user_id.eq(agent_id));
        update!(membership {
            removed_at: laravel::now()
        })
        .await?;
        let mut changes = vec![Change {
            model: "workspace_members",
            id: agent_id,
            action: Action::Update,
        }];
        AgentSetting::query()
            .filter(AgentSetting::workspace_id.eq(workspace.id) & AgentSetting::agent_id.eq(agent_id))
            .delete()
            .await?;
        changes.extend(delete_agent_runners(tx, workspace.id, agent_id).await?);
        changes.extend(revoke_agent(tx, workspace.id, agent_id).await?);
        revoke(
            Connection::workspace_id.eq(workspace.id)
                & Connection::user_id.eq(agent_id)
                & Connection::client_id.eq(RUNNER_CLIENT_ID),
        )
        .await?;
        let sync_id = record_change(tx, workspace.id, &changes).await?;

        Ok(AgentRemoved { sync_id })
    })
    .await?;
    close_runners(&[RunnerKey {
        workspace_id: workspace.id,
        user_id: agent_id,
    }])
    .await?;

    Ok(Json(removed))
}

#[derive(Serialize, db::FromRow)]
pub struct AgentSettingsView {
    agent_id: Uuid,
    provider_id: Option<Uuid>,
    model: Option<String>,
    effort: Option<String>,
    can_read_code: bool,
}

pub async fn settings(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<AgentSettingsView>>> {
    let (workspace, _) = manager(&user, &slug).await?;
    let workspace_id = workspace.id;
    let rows = db::query!("SELECT s.agent_id, s.provider_id, s.model, s.effort, s.can_read_code FROM agent_settings s JOIN workspace_members m ON m.workspace_id = s.workspace_id AND m.user_id = s.agent_id WHERE s.workspace_id = {workspace_id} AND m.removed_at IS NULL")
        .select_as::<AgentSettingsView>().await?;
    Ok(Json(rows))
}

#[laravel::input]
#[validate(authenticated)]
pub struct AgentSettingsInput {
    provider_id: Option<Uuid>,
    #[validate(min_length(1), max_length(100))]
    model: Option<String>,
    #[validate(min_length(1), max_length(100))]
    effort: Option<String>,
    can_read_code: Option<bool>,
}

pub async fn set_settings(
    Authenticated(user): Authenticated<User>,
    Params(AgentParams {
        slug: SlugParam(slug),
        agent_id,
    }): Params<AgentParams>,
    Valid(input): Valid<AgentSettingsInput>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = manager(&user, &slug).await?;
    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        find_active_agent(workspace.id, agent_id)
            .await?
            .ok_or_else(|| laravel::abort(404))?;
        let current = agent_setting(workspace.id, agent_id).await?;
        if current.and_then(|s| s.provider_id).is_some() != input.provider_id.is_some() {
            invalid!(provider_id => "You cannot change the agent type.");
        }
        save_settings(
            workspace.id,
            agent_id,
            input.provider_id,
            input.model,
            input.effort,
            input.can_read_code.unwrap_or_default(),
        )
        .await?;
        record_change(
            tx,
            workspace.id,
            &[Change {
                model: "agent_settings",
                id: agent_id,
                action: Action::Update,
            }],
        )
        .await
    })
    .await?;
    Ok(NoContent)
}

async fn save_settings(
    workspace_id: Uuid,
    agent_id: Uuid,
    provider_id: Option<Uuid>,
    model: Option<String>,
    effort: Option<String>,
    can_read_code: bool,
) -> laravel::Result<()> {
    if let Some(id) = provider_id {
        if model.is_none() {
            invalid!(model => "Choose a model.");
        }
        if !AiProvider::query()
            .filter(AiProvider::workspace_id.eq(workspace_id) & AiProvider::id.eq(id))
            .exists()
            .await?
        {
            invalid!(provider_id => "Choose a provider in this workspace.");
        }
    } else if can_read_code {
        invalid!(can_read_code => "Only assistants can use this setting.");
    }
    db::query!(
        "INSERT INTO agent_settings (workspace_id, agent_id, provider_id, model, effort, can_read_code)
                VALUES ({workspace_id}, {agent_id}, {provider_id}, {model}, {effort}, {can_read_code})
                ON CONFLICT (workspace_id, agent_id) DO UPDATE SET provider_id = excluded.provider_id,
                model = excluded.model, effort = excluded.effort, can_read_code = excluded.can_read_code"
    )
    .statement()
    .await?;
    Ok(())
}

#[derive(Serialize, db::FromRow)]
pub struct AiProviderView {
    provider_id: Uuid,
    name: String,
    kind: String,
    base_url: Option<String>,
}

pub async fn providers(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<AiProviderView>>> {
    let (workspace, _) = manager(&user, &slug).await?;
    let workspace_id = workspace.id;
    let rows = db::query!("SELECT id AS provider_id, name, kind, base_url FROM ai_providers WHERE workspace_id = {workspace_id} ORDER BY name")
        .select_as::<AiProviderView>().await?;
    Ok(Json(rows))
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewAiProvider {
    #[validate(required, max_length(64))]
    name: String,
    #[validate(
        required,
        one_of("openai", "anthropic", "openrouter", "openai_compatible", "anthropic_compatible")
    )]
    kind: String,
    #[validate(max_length(2048))]
    base_url: Option<String>,
    #[validate(required, max_length(4096))]
    api_key: String,
}

pub async fn add_provider(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewAiProvider>,
) -> laravel::Result<Created<AiProviderView>> {
    let (workspace, _) = manager(&user, &slug).await?;
    validate_provider_url(&input.kind, input.base_url.as_deref())?;
    let provider = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let providers = AiProvider::query().filter(AiProvider::workspace_id.eq(workspace.id));
        if providers.count().await? >= MAX_PROVIDERS_PER_WORKSPACE {
            invalid!(name => "This workspace has reached its provider limit.");
        }
        if providers
            .filter(AiProvider::name.eq(input.name.as_str()))
            .exists()
            .await?
        {
            invalid!(name => "A provider with this name already exists.");
        }
        let provider = create!(AiProvider {
            workspace_id: workspace.id,
            name: input.name,
            kind: input.kind,
            base_url: input.base_url,
            encrypted_api_key: input.api_key,
        })
        .await?;
        record_change(tx, workspace.id, &[provider_change(provider.id, Action::Insert)]).await?;
        Ok(provider)
    })
    .await?;
    Ok(Created(AiProviderView {
        provider_id: provider.id,
        name: provider.name,
        kind: provider.kind,
        base_url: provider.base_url,
    }))
}

fn validate_provider_url(kind: &str, base_url: Option<&str>) -> laravel::Result<()> {
    if kind.ends_with("_compatible") != base_url.is_some() {
        invalid!(base_url => "Set a base URL only for a compatible provider.");
    }
    if let Some(url) = base_url
        && (check_url(url, allow_private_urls()).is_err()
            || !Url::parse(url).is_ok_and(|url| {
                url.username().is_empty()
                    && url.password().is_none()
                    && url.query().is_none()
                    && url.fragment().is_none()
            }))
    {
        invalid!(base_url => "Use a public HTTPS URL without credentials, a query or a fragment.");
    }
    Ok(())
}

fn provider_change(id: Uuid, action: Action) -> Change {
    Change {
        model: "ai_providers",
        id,
        action,
    }
}

#[derive(Deserialize)]
pub struct AiProviderParams {
    slug: SlugParam,
    provider_id: Uuid,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ProviderKey {
    #[validate(max_length(2048))]
    base_url: Option<String>,
    #[validate(required, max_length(4096))]
    api_key: String,
}

pub async fn replace_provider_key(
    Authenticated(user): Authenticated<User>,
    Params(AiProviderParams {
        slug: SlugParam(slug),
        provider_id,
    }): Params<AiProviderParams>,
    Valid(input): Valid<ProviderKey>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = manager(&user, &slug).await?;
    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let mut provider = find_provider(workspace.id, provider_id).await?;
        let base_url = input.base_url.or_else(|| provider.base_url.clone());
        validate_provider_url(&provider.kind, base_url.as_deref())?;
        update!(provider {
            encrypted_api_key: input.api_key,
            base_url: base_url,
            cached_models: None::<db::Json<Value>>,
            models_cached_at: None::<Timestamp>,
        })
        .await?;
        record_change(tx, workspace.id, &[provider_change(provider_id, Action::Update)]).await
    })
    .await?;
    Ok(NoContent)
}

#[derive(Serialize)]
pub struct ProviderModels {
    provider_id: Uuid,
    name: String,
    kind: String,
    models: Vec<ModelChoice>,
    error: bool,
    cached_at: Option<Timestamp>,
}

async fn catalog_workspace(slug: &str, user_id: Uuid) -> laravel::Result<Uuid> {
    let (workspace, _) = active_membership(slug, user_id)
        .await?
        .ok_or_else(|| laravel::abort(404))?;
    Ok(workspace.id)
}

pub async fn assistant_models(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<ProviderModels>>> {
    let workspace_id = catalog_workspace(&slug, user.id).await?;
    let providers = AiProvider::query()
        .filter(AiProvider::workspace_id.eq(workspace_id))
        .order_by(AiProvider::name.asc())
        .limit(MAX_PROVIDERS_PER_WORKSPACE)
        .get()
        .await?;
    Ok(Json(model_catalog(workspace_id, providers, false).await?))
}

pub async fn refresh_provider_models(
    Authenticated(user): Authenticated<User>,
    Params(AiProviderParams {
        slug: SlugParam(slug),
        provider_id,
    }): Params<AiProviderParams>,
) -> laravel::Result<Json<ProviderModels>> {
    let workspace_id = catalog_workspace(&slug, user.id).await?;
    let provider = find_provider(workspace_id, provider_id).await?;
    let mut groups = model_catalog(workspace_id, vec![provider], true).await?;
    Ok(Json(groups.remove(0)))
}

async fn model_catalog(
    workspace_id: Uuid,
    providers: Vec<AiProvider>,
    force: bool,
) -> laravel::Result<Vec<ProviderModels>> {
    let cutoff = laravel::now().minus(MODEL_CACHE_HOURS.hours()).timestamp();
    let mut groups = laravel::task::map(providers, CONCURRENT_MODEL_REQUESTS, |mut provider| async move {
        let cached = provider
            .cached_models
            .take()
            .filter(|_| !force && provider.models_cached_at.is_some_and(|at| at > cutoff))
            .and_then(|models| serde_json::from_value::<Vec<ModelChoice>>(models.0).ok());
        let (models, cached_at, error) = match cached {
            Some(models) => (models, provider.models_cached_at, false),
            None => match list_models(&provider).await {
                Ok(models) => (models, None, false),
                Err(_) => (Vec::new(), None, true),
            },
        };
        let group = ProviderModels {
            provider_id: provider.id,
            name: provider.name,
            kind: provider.kind,
            models,
            error,
            cached_at,
        };
        Ok::<_, laravel::Error>((group, provider.updated_at))
    })
    .await?;

    let updates: Vec<_> = groups
        .iter()
        .filter(|(group, _)| !group.error && group.cached_at.is_none())
        .map(|(group, version)| json!({"id": group.provider_id, "version": version, "models": group.models}))
        .collect();
    if !updates.is_empty() {
        let updates = db::Json(updates);
        let cached_at = laravel::now().timestamp();
        let saved = db::transaction(async |tx| {
            lock_workspace(workspace_id).await?;
            let ids = db::query!(
                tx,
                "UPDATE ai_providers p SET cached_models = incoming.models,
                    models_cached_at = {cached_at}, updated_at = {cached_at}
                 FROM jsonb_to_recordset({updates}) AS incoming(id uuid, version timestamptz, models jsonb)
                 WHERE p.workspace_id = {workspace_id} AND p.id = incoming.id AND p.updated_at = incoming.version
                 RETURNING p.id"
            )
            .select_as::<Uuid>()
            .await?;
            if !ids.is_empty() {
                let changes: Vec<_> = ids.iter().map(|&id| provider_change(id, Action::Update)).collect();
                record_change(tx, workspace_id, &changes).await?;
            }
            Ok(ids)
        })
        .await?;
        for (group, _) in &mut groups {
            if saved.contains(&group.provider_id) {
                group.cached_at = Some(cached_at);
            } else if group.cached_at.is_none() {
                group.models.clear();
                group.error = true;
            }
        }
    }
    Ok(groups.into_iter().map(|(group, _)| group).collect())
}

pub async fn provider_models(
    Authenticated(user): Authenticated<User>,
    Params(AiProviderParams {
        slug: SlugParam(slug),
        provider_id,
    }): Params<AiProviderParams>,
) -> laravel::Result<Json<Vec<ModelChoice>>> {
    let (workspace, _) = manager(&user, &slug).await?;
    let provider = find_provider(workspace.id, provider_id).await?;
    Ok(Json(list_models(&provider).await?))
}

async fn find_provider(workspace_id: Uuid, provider_id: Uuid) -> laravel::Result<AiProvider> {
    AiProvider::first_where(AiProvider::workspace_id.eq(workspace_id) & AiProvider::id.eq(provider_id))
        .await?
        .ok_or_else(|| laravel::abort(404))
}

pub async fn delete_provider(
    Authenticated(user): Authenticated<User>,
    Params(AiProviderParams {
        slug: SlugParam(slug),
        provider_id,
    }): Params<AiProviderParams>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = manager(&user, &slug).await?;
    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let provider =
            AiProvider::query().filter(AiProvider::workspace_id.eq(workspace.id) & AiProvider::id.eq(provider_id));
        if !provider.clone().lock_for_update().exists().await? {
            return Err(laravel::abort(404));
        }
        if AgentSetting::query()
            .filter(AgentSetting::workspace_id.eq(workspace.id) & AgentSetting::provider_id.eq(provider_id))
            .exists()
            .await?
            || AgentSession::query()
                .filter(AgentSession::workspace_id.eq(workspace.id) & AgentSession::provider_id.eq(provider_id))
                .exists()
                .await?
        {
            return Err(laravel::abort_with(
                409,
                "An agent or session still uses this provider.",
            ));
        }
        let projects = Project::query()
            .filter(Project::workspace_id.eq(workspace.id) & Project::assistant_provider_id.eq(provider_id))
            .pluck(Project::id)
            .await?;
        provider.delete().await?;
        let mut changes = vec![provider_change(provider_id, Action::Delete)];
        changes.extend(projects.into_iter().map(|id| Change {
            model: "projects",
            id,
            action: Action::Update,
        }));
        record_change(tx, workspace.id, &changes).await?;
        Ok(())
    })
    .await?;
    Ok(NoContent)
}
