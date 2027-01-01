use laravel::db;
use laravel::http::{Created, NoContent};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::{Sometimes, ValidRequest, invalid};
use serde::{Deserialize, Serialize};

use crate::actions::members::lock_workspace;
use crate::actions::web_search::{SearchFailure, ask_provider};
use crate::http::handlers::workspaces::{SlugParam, managed_workspace};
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

#[derive(Serialize)]
pub struct SearchLimitView {
    limit_micro_usd: Option<i64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SearchLimitChange {
    // `present`, so that an empty body never removes the limit.
    #[validate(present, min_value(1), max_value(1_000_000_000_000))]
    limit_micro_usd: Option<i64>,
}

#[derive(Deserialize)]
pub struct SearchProviderParams {
    slug: SlugParam,
    search_provider_id: Uuid,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Params(slug): Params<SlugParam>,
    request: Request,
) -> laravel::Result<Json<Vec<SearchProviderView>>> {
    let workspace_id = managed_workspace(&user, &slug, &request).await?;
    let providers = SearchProvider::query()
        .filter(SearchProvider::workspace_id.eq(workspace_id))
        .order_by(SearchProvider::id.asc())
        .get()
        .await?;

    Ok(Json(providers.into_iter().map(SearchProviderView::from).collect()))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(slug): Params<SlugParam>,
    request: ValidRequest<NewSearchProvider>,
) -> laravel::Result<Created<SearchProviderView>> {
    let (input, request) = request.into_parts();
    let workspace_id = managed_workspace(&user, &slug, &request).await?;
    let price_micro_usd = match input.kind {
        SearchProviderKind::Brave => Some(input.price_micro_usd.unwrap_or(DEFAULT_BRAVE_PRICE_MICRO_USD)),
        SearchProviderKind::Exa => {
            if input.price_micro_usd.is_some() {
                invalid!(price_micro_usd => "Only Brave Search has a price.");
            }
            None
        }
    };
    // Checked before the paid test search, and again under the lock.
    ensure_new_kind(workspace_id, input.kind).await?;
    check_key(input.kind, &input.api_key).await?;

    let provider = db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        ensure_new_kind(workspace_id, input.kind).await?;
        let is_first = !SearchProvider::query()
            .filter(SearchProvider::workspace_id.eq(workspace_id))
            .exists()
            .await?;
        let provider = create!(SearchProvider {
            workspace_id,
            kind: input.kind,
            encrypted_api_key: input.api_key,
            price_micro_usd,
            status: SearchProviderStatus::Connected,
            is_default: is_first,
        })
        .await?;
        record_change(tx, workspace_id, &[provider_change(provider.id, Action::Insert)]).await?;

        Ok(provider)
    })
    .await?;

    Ok(Created(provider.into()))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(SearchProviderParams {
        slug,
        search_provider_id,
    }): Params<SearchProviderParams>,
    request: ValidRequest<SearchProviderChange>,
) -> laravel::Result<NoContent> {
    let (input, request) = request.into_parts();
    let workspace_id = managed_workspace(&user, &slug, &request).await?;
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut provider = find_provider(workspace_id, search_provider_id).await?;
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
                SearchProvider::workspace_id.eq(workspace_id)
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
        record_change(tx, workspace_id, &changes).await
    })
    .await?;

    Ok(NoContent)
}

pub async fn replace_key(
    Authenticated(user): Authenticated<User>,
    Params(SearchProviderParams {
        slug,
        search_provider_id,
    }): Params<SearchProviderParams>,
    request: ValidRequest<SearchProviderKey>,
) -> laravel::Result<NoContent> {
    let (input, request) = request.into_parts();
    let workspace_id = managed_workspace(&user, &slug, &request).await?;
    let provider = find_provider(workspace_id, search_provider_id).await?;
    check_key(provider.kind, &input.api_key).await?;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut provider = find_provider(workspace_id, search_provider_id).await?;
        update!(provider {
            encrypted_api_key: input.api_key,
            status: SearchProviderStatus::Connected,
        })
        .await?;
        record_change(tx, workspace_id, &[provider_change(provider.id, Action::Update)]).await
    })
    .await?;

    Ok(NoContent)
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(SearchProviderParams {
        slug,
        search_provider_id,
    }): Params<SearchProviderParams>,
    request: Request,
) -> laravel::Result<NoContent> {
    let workspace_id = managed_workspace(&user, &slug, &request).await?;
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let provider = find_provider(workspace_id, search_provider_id).await?;
        let mut changes = vec![provider_change(provider.id, Action::Delete)];
        SearchProvider::query()
            .filter(SearchProvider::id.eq(provider.id))
            .delete()
            .await?;
        if provider.is_default {
            let oldest = SearchProvider::query()
                .filter(SearchProvider::workspace_id.eq(workspace_id))
                .order_by(SearchProvider::id.asc())
                .first()
                .await?;
            if let Some(mut oldest) = oldest {
                update!(oldest { is_default: true }).await?;
                changes.push(provider_change(oldest.id, Action::Update));
            }
        }
        record_change(tx, workspace_id, &changes).await
    })
    .await?;

    Ok(NoContent)
}

pub async fn limit(
    Authenticated(user): Authenticated<User>,
    Params(slug): Params<SlugParam>,
    request: Request,
) -> laravel::Result<Json<SearchLimitView>> {
    let workspace_id = managed_workspace(&user, &slug, &request).await?;
    let limit_micro_usd = Workspace::first_where(Workspace::id.eq(workspace_id))
        .await?
        .ok_or_else(|| laravel::abort(404))?
        .search_limit_micro_usd;

    Ok(Json(SearchLimitView { limit_micro_usd }))
}

pub async fn set_limit(
    Authenticated(user): Authenticated<User>,
    Params(slug): Params<SlugParam>,
    request: ValidRequest<SearchLimitChange>,
) -> laravel::Result<Json<SearchLimitView>> {
    let (input, request) = request.into_parts();
    let workspace_id = managed_workspace(&user, &slug, &request).await?;
    db::transaction(async |tx| {
        let mut workspace = lock_workspace(workspace_id).await?;
        update!(workspace {
            search_limit_micro_usd: input.limit_micro_usd
        })
        .await?;
        let change = Change {
            model: "workspaces",
            id: workspace_id,
            action: Action::Update,
        };
        record_change(tx, workspace_id, &[change]).await
    })
    .await?;

    Ok(Json(SearchLimitView {
        limit_micro_usd: input.limit_micro_usd,
    }))
}

async fn ensure_new_kind(workspace_id: Uuid, kind: SearchProviderKind) -> laravel::Result<()> {
    let is_added = SearchProvider::query()
        .filter(SearchProvider::workspace_id.eq(workspace_id) & SearchProvider::kind.eq(kind))
        .exists()
        .await?;
    if is_added {
        invalid!(kind => "This workspace already has this provider.");
    }

    Ok(())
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
    // Anything else cannot go in a header, and would read as a provider that did not answer.
    if !api_key.bytes().all(|byte| byte.is_ascii_graphic()) {
        invalid!(api_key => "This key has a space or a character that a key cannot hold.");
    }
    if let Err(failure) = ask_provider(kind, api_key, "test", 1).await {
        let name = kind.name();
        let message = match failure {
            SearchFailure::KeyRejected => format!("{name} rejected this key."),
            SearchFailure::OutOfCredit => format!("This {name} account has no credit left."),
            SearchFailure::Busy | SearchFailure::NoAnswer => format!("{name} did not answer. Try again."),
            SearchFailure::Refused => format!("{name} refused the test search."),
            SearchFailure::Unreadable { .. } => {
                format!("{name} answered the test search, but Denrei could not read the answer.")
            }
        };
        invalid!(api_key => message);
    }

    Ok(())
}
