use laravel::db;
use laravel::http::{Created, NoContent};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::{Sometimes, invalid};
use serde::{Deserialize, Serialize};

use crate::actions::members::{lock_workspace, manager};
use crate::actions::web_search::{SearchFailure, ask_provider};
use crate::http::handlers::workspaces::SlugParam;
use crate::http::principal::ensure_human;
use crate::models::{SearchProvider, SearchProviderKind, SearchProviderStatus, User, Workspace};
use crate::sync::{Action, Change, record_change};

const DEFAULT_BRAVE_PRICE_MICRO_USD: i64 = 5_000;

#[derive(Serialize)]
pub struct SearchProviderView {
    search_provider_id: Uuid,
    kind: SearchProviderKind,
    price_micro_usd: Option<i64>,
    status: SearchProviderStatus,
    is_default: bool,
}

impl From<SearchProvider> for SearchProviderView {
    fn from(provider: SearchProvider) -> Self {
        Self {
            search_provider_id: provider.id,
            kind: provider.kind,
            price_micro_usd: provider.price_micro_usd,
            status: provider.status,
            is_default: provider.is_default,
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewSearchProvider {
    kind: SearchProviderKind,
    #[validate(required, max_length(4096))]
    api_key: String,
    #[validate(min_value(0), max_value(1_000_000_000))]
    price_micro_usd: Option<i64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SearchProviderChange {
    #[validate(min_value(0), max_value(1_000_000_000))]
    price_micro_usd: Sometimes<i64>,
    is_default: Sometimes<bool>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SearchProviderKey {
    #[validate(required, max_length(4096))]
    api_key: String,
}

#[derive(Deserialize)]
pub struct SearchProviderParams {
    slug: SlugParam,
    search_provider_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
) -> laravel::Result<Json<Vec<SearchProviderView>>> {
    let workspace = managed_workspace(&user, &slug).await?;
    let providers = SearchProvider::query()
        .filter(SearchProvider::workspace_id.eq(workspace.id))
        .order_by(SearchProvider::id.asc())
        .get()
        .await?;

    Ok(Json(providers.into_iter().map(SearchProviderView::from).collect()))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(SlugParam(slug)): Params<SlugParam>,
    Valid(input): Valid<NewSearchProvider>,
) -> laravel::Result<Created<SearchProviderView>> {
    let workspace = managed_workspace(&user, &slug).await?;
    let price_micro_usd = match input.kind {
        SearchProviderKind::Brave => Some(input.price_micro_usd.unwrap_or(DEFAULT_BRAVE_PRICE_MICRO_USD)),
        SearchProviderKind::Exa => {
            if input.price_micro_usd.is_some() {
                invalid!(price_micro_usd => "Only Brave Search has a price.");
            }
            None
        }
    };
    check_key(input.kind, &input.api_key).await?;

    let provider = db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let providers = SearchProvider::query().filter(SearchProvider::workspace_id.eq(workspace.id));
        if providers
            .clone()
            .filter(SearchProvider::kind.eq(input.kind))
            .exists()
            .await?
        {
            invalid!(kind => "This workspace already has this provider.");
        }
        let provider = create!(SearchProvider {
            workspace_id: workspace.id,
            kind: input.kind,
            encrypted_api_key: input.api_key,
            price_micro_usd,
            status: SearchProviderStatus::Connected,
            is_default: !providers.exists().await?,
        })
        .await?;
        record_change(tx, workspace.id, &[provider_change(provider.id, Action::Insert)]).await?;

        Ok(provider)
    })
    .await?;

    Ok(Created(provider.into()))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(SearchProviderParams {
        slug: SlugParam(slug),
        search_provider_id,
    }): Params<SearchProviderParams>,
    Valid(input): Valid<SearchProviderChange>,
) -> laravel::Result<NoContent> {
    let workspace = managed_workspace(&user, &slug).await?;
    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let mut provider = find_provider(workspace.id, search_provider_id).await?;
        let mut changes = vec![provider_change(provider.id, Action::Update)];
        if let Sometimes::Present(price_micro_usd) = input.price_micro_usd {
            if provider.kind != SearchProviderKind::Brave {
                invalid!(price_micro_usd => "Only Brave Search has a price.");
            }
            update!(provider {
                price_micro_usd: Some(price_micro_usd)
            })
            .await?;
        }
        if let Sometimes::Present(is_default) = input.is_default {
            if !is_default {
                invalid!(is_default => "Make another provider the default instead.");
            }
            let other_default = SearchProvider::first_where(
                SearchProvider::workspace_id.eq(workspace.id)
                    & SearchProvider::is_default.eq(true)
                    & SearchProvider::id.ne(provider.id),
            )
            .await?;
            if let Some(mut other) = other_default {
                update!(other { is_default: false }).await?;
                changes.push(provider_change(other.id, Action::Update));
            }
            update!(provider { is_default: true }).await?;
        }
        record_change(tx, workspace.id, &changes).await
    })
    .await?;

    Ok(NoContent)
}

pub async fn replace_key(
    Authenticated(user): Authenticated<User>,
    Params(SearchProviderParams {
        slug: SlugParam(slug),
        search_provider_id,
    }): Params<SearchProviderParams>,
    Valid(input): Valid<SearchProviderKey>,
) -> laravel::Result<NoContent> {
    let workspace = managed_workspace(&user, &slug).await?;
    let provider = find_provider(workspace.id, search_provider_id).await?;
    check_key(provider.kind, &input.api_key).await?;

    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let mut provider = find_provider(workspace.id, search_provider_id).await?;
        update!(provider {
            encrypted_api_key: input.api_key,
            status: SearchProviderStatus::Connected,
        })
        .await?;
        record_change(tx, workspace.id, &[provider_change(provider.id, Action::Update)]).await
    })
    .await?;

    Ok(NoContent)
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(SearchProviderParams {
        slug: SlugParam(slug),
        search_provider_id,
    }): Params<SearchProviderParams>,
) -> laravel::Result<NoContent> {
    let workspace = managed_workspace(&user, &slug).await?;
    db::transaction(async |tx| {
        lock_workspace(workspace.id).await?;
        let provider = find_provider(workspace.id, search_provider_id).await?;
        let mut changes = vec![provider_change(provider.id, Action::Delete)];
        SearchProvider::query()
            .filter(SearchProvider::id.eq(provider.id))
            .delete()
            .await?;
        if provider.is_default {
            let oldest = SearchProvider::query()
                .filter(SearchProvider::workspace_id.eq(workspace.id))
                .order_by(SearchProvider::id.asc())
                .first()
                .await?;
            if let Some(mut oldest) = oldest {
                update!(oldest { is_default: true }).await?;
                changes.push(provider_change(oldest.id, Action::Update));
            }
        }
        record_change(tx, workspace.id, &changes).await
    })
    .await?;

    Ok(NoContent)
}

// A role alone would let an agent with the admin role in.
async fn managed_workspace(user: &User, slug: &str) -> laravel::Result<Workspace> {
    ensure_human(user)?;
    let (workspace, _) = manager(user, slug).await?;

    Ok(workspace)
}

async fn find_provider(workspace_id: Uuid, search_provider_id: Uuid) -> laravel::Result<SearchProvider> {
    SearchProvider::first_where(
        SearchProvider::workspace_id.eq(workspace_id) & SearchProvider::id.eq(search_provider_id),
    )
    .await?
    .ok_or_else(|| laravel::abort(404))
}

fn provider_change(search_provider_id: Uuid, action: Action) -> Change {
    Change {
        model: "search_providers",
        id: search_provider_id,
        action,
    }
}

/// One paid test search, so a key that does not work is never saved.
async fn check_key(kind: SearchProviderKind, api_key: &str) -> laravel::Result<()> {
    if let Err(failure) = ask_provider(kind, api_key, "test", 1).await {
        let name = kind.name();
        let message = match failure {
            SearchFailure::KeyRejected => format!("{name} rejected this key."),
            SearchFailure::OutOfCredit => format!("This {name} account has no credit left."),
            SearchFailure::Busy | SearchFailure::NoAnswer => format!("{name} did not answer. Try again."),
        };
        invalid!(api_key => message);
    }

    Ok(())
}
