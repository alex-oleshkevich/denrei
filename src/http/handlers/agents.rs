use denrei_client::guarded::check_url;
use laravel::db::{self, Builder};
use laravel::http::client::reqwest::Url;
use laravel::http::{Created, NoContent};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::{InvalidInput, invalid};
use serde::{Deserialize, Serialize};

use crate::actions::agents::{MAX_AGENTS_PER_WORKSPACE, agent_setting, create_agent, find_active_agent};
use crate::actions::connections::{close_runners, revoke};
use crate::actions::inference::{ModelChoice, list_models};
use crate::actions::mcp_oauth::allow_private_urls;
use crate::actions::members::{lock_workspace, manager};
use crate::actions::oauth::RUNNER_CLIENT_ID;
use crate::actions::runners::{active_agents, delete_agent_runners};
use crate::actions::secrets::revoke_agent;
use crate::http::handlers::workspaces::{SlugParam, human_workspace};
use crate::models::{AgentSession, AgentSetting, AiProvider, Connection, User, WorkspaceMember};
use crate::runner::RunnerKey;
use crate::sync::{Action, Change, record_change};

const MAX_PROVIDERS_PER_WORKSPACE: u64 = 50;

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
    code_provider_id: Option<Uuid>,
    #[validate(max_length(2048))]
    code_base_url: Option<String>,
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
                (input.code_provider_id, input.code_base_url),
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
    code_base_url: Option<String>,
}

pub async fn settings(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<AgentSettingsView>>> {
    let (workspace, _) = manager(&user, &slug).await?;
    let workspace_id = workspace.id;
    let rows = db::query!("SELECT s.agent_id, s.provider_id, s.model, s.effort, s.can_read_code, p.base_url AS code_base_url FROM agent_settings s JOIN workspace_members m ON m.workspace_id = s.workspace_id AND m.user_id = s.agent_id LEFT JOIN ai_providers p ON p.workspace_id = s.workspace_id AND p.id = s.provider_id WHERE s.workspace_id = {workspace_id} AND m.removed_at IS NULL")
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
    code_provider_id: Option<Uuid>,
    #[validate(max_length(2048))]
    code_base_url: Option<String>,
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
            (input.code_provider_id, input.code_base_url),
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
    (code_provider_id, code_base_url): (Option<Uuid>, Option<String>),
) -> laravel::Result<()> {
    if let Some(id) = provider_id {
        if model.is_none() {
            invalid!(model => "Choose a model.");
        }
        let Some(provider) =
            AiProvider::first_where(AiProvider::workspace_id.eq(workspace_id) & AiProvider::id.eq(id)).await?
        else {
            invalid!(provider_id => "Choose a provider in this workspace.");
        };
        // Consent names its recipient. A saved grant stands while its provider does, since a new base URL ends it.
        let is_granted = agent_setting(workspace_id, agent_id)
            .await?
            .is_some_and(|saved| saved.can_read_code && saved.provider_id == Some(id));
        if can_read_code && !is_granted && (code_provider_id != Some(id) || provider.base_url != code_base_url) {
            invalid!(can_read_code => "The provider changed. Check it and allow code access again.");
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
    check_base_url(&input.kind, input.base_url.as_deref())?;
    let provider = db::transaction(async |_| {
        lock_workspace(workspace.id).await?;
        let providers = AiProvider::query().filter(AiProvider::workspace_id.eq(workspace.id));
        if providers.count().await? >= MAX_PROVIDERS_PER_WORKSPACE {
            invalid!(name => "This workspace has reached its provider limit.");
        }
        check_name_free(providers, &input.name).await?;
        create!(AiProvider {
            workspace_id: workspace.id,
            name: input.name,
            kind: input.kind,
            base_url: input.base_url,
            encrypted_api_key: input.api_key,
        })
        .await
    })
    .await?;
    Ok(Created(AiProviderView {
        provider_id: provider.id,
        name: provider.name,
        kind: provider.kind,
        base_url: provider.base_url,
    }))
}

#[derive(Deserialize)]
pub struct AiProviderParams {
    slug: SlugParam,
    provider_id: Uuid,
}

fn check_base_url(kind: &str, base_url: Option<&str>) -> laravel::Result<()> {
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

async fn check_name_free(providers: Builder<AiProvider>, name: &str) -> laravel::Result<()> {
    if providers.filter(AiProvider::name.eq(name)).exists().await? {
        invalid!(name => "A provider with this name already exists.");
    }
    Ok(())
}

#[laravel::input]
#[validate(authenticated)]
pub struct AiProviderChange {
    #[validate(required, max_length(64))]
    name: String,
    #[validate(max_length(2048))]
    base_url: Option<String>,
    #[validate(min_length(1), max_length(4096))]
    api_key: Option<String>,
}

pub async fn update_provider(
    Authenticated(user): Authenticated<User>,
    Params(AiProviderParams {
        slug: SlugParam(slug),
        provider_id,
    }): Params<AiProviderParams>,
    Valid(input): Valid<AiProviderChange>,
) -> laravel::Result<NoContent> {
    let (workspace, _) = manager(&user, &slug).await?;
    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let mut provider = find_provider(workspace.id, provider_id).await?;
        check_base_url(&provider.kind, input.base_url.as_deref())?;
        // The saved key must not go to another host.
        let moved = input.base_url != provider.base_url;
        if moved && input.api_key.is_none() {
            invalid!(api_key => "Enter the API key to change the base URL.");
        }
        let others =
            AiProvider::query().filter(AiProvider::workspace_id.eq(workspace.id) & AiProvider::id.ne(provider_id));
        check_name_free(others, &input.name).await?;
        let mut changes = vec![Change {
            model: "ai_providers",
            id: provider_id,
            action: Action::Update,
        }];
        if moved {
            // Consent to send code was given for the old address.
            let workspace_id = workspace.id;
            let revoked = db::query!(
                "UPDATE agent_settings SET can_read_code = FALSE
                 WHERE workspace_id = {workspace_id} AND provider_id = {provider_id} AND can_read_code
                 RETURNING agent_id"
            )
            .select_as::<(Uuid,)>()
            .await?;
            changes.extend(revoked.into_iter().map(|(agent_id,)| Change {
                model: "agent_settings",
                id: agent_id,
                action: Action::Update,
            }));
        }
        update!(provider {
            name: input.name,
            base_url: input.base_url
        })
        .await?;
        if let Some(api_key) = input.api_key {
            update!(provider {
                encrypted_api_key: api_key
            })
            .await?;
        }
        record_change(tx, workspace.id, &changes).await?;
        Ok(())
    })
    .await?;
    Ok(NoContent)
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
    db::transaction(async |_| {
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
        provider.delete().await?;
        Ok(())
    })
    .await?;
    Ok(NoContent)
}
