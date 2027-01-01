use std::ops::RangeInclusive;
use std::sync::LazyLock;
use std::time::Duration;

use laravel::db;
use laravel::http::client::reqwest::Url;
use laravel::http::client::{Client, StreamedResponse};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::stream::TryStreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tracing::warn;

use crate::actions::members::lock_workspace;
use crate::models::{SearchProvider, SearchProviderKind, SearchProviderStatus, WebSearch, Workspace};
use crate::rules::strip_hidden_characters;
use crate::sync::{Action, Change, record_change};

const TIMEOUT: Duration = Duration::from_secs(30);
const MAX_RESPONSE_BYTES: usize = 1024 * 1024;
// Leaves room for the reply's own fields under 64 KiB.
const MAX_RESULTS_BYTES: usize = 63 * 1024;
const MAX_TITLE_CHARS: usize = 300;
const MAX_LINK_BYTES: usize = 2048;
const MAX_TEXT_CHARS: usize = 2000;
const MAX_DATE_CHARS: usize = 64;
const MICRO_USD_PER_USD: f64 = 1_000_000.0;
// They can carry hidden text to a model. Names keep them, because Japanese names use them.
const VARIATION_SELECTORS: RangeInclusive<char> = '\u{E0100}'..='\u{E01EF}';

// It follows no redirect, which could carry the key to another host.
static CLIENT: LazyLock<Client> =
    LazyLock::new(|| Client::for_provider().configure_transport(|transport| transport.timeout(TIMEOUT)));

#[derive(Clone, Copy)]
pub enum SearchFailure {
    KeyRejected,
    OutOfCredit,
    Busy,
    NoAnswer,
    // The provider will not run this search, and the key is not the reason.
    Refused,
    // An answered search that Denrei could not read, so it was probably charged.
    Unreadable { reported_cost_micro_usd: Option<i64> },
}

#[derive(Serialize)]
pub struct SearchResult {
    title: String,
    url: String,
    text: String,
    published_at: Option<String>,
}

pub struct Answer {
    results: Vec<SearchResult>,
    reported_cost_micro_usd: Option<i64>,
}

#[derive(Deserialize)]
struct ExaResult {
    title: Option<String>,
    url: String,
    highlights: Option<Vec<String>>,
    #[serde(rename = "publishedDate")]
    published_date: Option<String>,
}

#[derive(Deserialize)]
struct BraveResult {
    title: Option<String>,
    url: String,
    description: Option<String>,
    extra_snippets: Option<Vec<String>>,
    page_age: Option<String>,
}

pub async fn default_search_provider(workspace_id: Uuid) -> laravel::Result<Option<SearchProvider>> {
    SearchProvider::first_where(SearchProvider::workspace_id.eq(workspace_id) & SearchProvider::is_default.eq(true))
        .await
}

/// One paid search with no database work, so no lock is held while the provider answers.
pub async fn ask_provider(
    kind: SearchProviderKind,
    api_key: &str,
    query: &str,
    max_results: u8,
) -> Result<Answer, SearchFailure> {
    let request = match kind {
        SearchProviderKind::Exa => CLIENT
            .post("https://api.exa.ai/search")
            .header("x-api-key", api_key)
            .json(json!({ "query": query, "numResults": max_results, "contents": { "highlights": true } })),
        SearchProviderKind::Brave => CLIENT
            .get("https://api.search.brave.com/res/v1/web/search")
            .header("x-subscription-token", api_key)
            .query(json!({ "q": query, "count": max_results, "text_decorations": false })),
    };
    let response = request.accept_json().stream().await.map_err(|_| {
        warn!(provider = ?kind, "web search got no answer");
        SearchFailure::NoAnswer
    })?;
    let status = response.status().as_u16();
    let body = read_capped(response).await;

    let answer = match status {
        200..=299 => read_answer(kind, &body.unwrap_or_default(), max_results),
        _ => Err(read_failure(kind, status, &body.unwrap_or_default())),
    };
    if answer.is_err() {
        warn!(provider = ?kind, status, "web search failed");
    }

    answer
}

/// Whether the recorded cost of this calendar month (UTC) has used up the workspace's limit.
pub async fn is_search_limit_reached(workspace_id: Uuid) -> laravel::Result<bool> {
    let limit = Workspace::first_where(Workspace::id.eq(workspace_id))
        .await?
        .and_then(|workspace| workspace.search_limit_micro_usd);
    let Some(limit) = limit else {
        return Ok(false);
    };
    let month_start = laravel::now()
        .in_tz("UTC")?
        .first_of_month()?
        .start_of_day()?
        .timestamp();
    let spent = db::query!(
        "SELECT coalesce(sum(cost_micro_usd), 0)::bigint FROM web_searches \
         WHERE workspace_id = {workspace_id} AND created_at >= {month_start}"
    )
    .scalar::<i64>()
    .await?;

    Ok(spent.is_some_and(|spent| spent >= limit))
}

/// Searches with the workspace's provider, then keeps its status and the cost of an answered search.
pub async fn search_web(
    provider: &SearchProvider,
    agent_id: Uuid,
    session_id: Option<Uuid>,
    query: &str,
    max_results: u8,
) -> laravel::Result<Result<Vec<SearchResult>, SearchFailure>> {
    let api_key = provider.encrypted_api_key.as_str();
    let answer = ask_provider(provider.kind, api_key, query, max_results).await;
    let status = match answer {
        Ok(_) => Some(SearchProviderStatus::Connected),
        Err(SearchFailure::KeyRejected) => Some(SearchProviderStatus::KeyRejected),
        Err(SearchFailure::OutOfCredit) => Some(SearchProviderStatus::OutOfCredit),
        Err(SearchFailure::Unreadable { .. }) => None,
        Err(failure) => return Ok(Err(failure)),
    };
    let is_charged = matches!(answer, Ok(_) | Err(SearchFailure::Unreadable { .. }));
    let cost_micro_usd = match provider.kind {
        SearchProviderKind::Exa => match &answer {
            Ok(Answer {
                reported_cost_micro_usd,
                ..
            })
            | Err(SearchFailure::Unreadable {
                reported_cost_micro_usd,
            }) => *reported_cost_micro_usd,
            Err(_) => None,
        },
        SearchProviderKind::Brave => provider.price_micro_usd,
    };
    let workspace_id = provider.workspace_id;

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut changes = Vec::new();
        if let Some(status) = status
            && let Some(mut current) = SearchProvider::first_where(
                SearchProvider::workspace_id.eq(workspace_id) & SearchProvider::id.eq(provider.id),
            )
            .await?
            // A late answer says nothing about a key that replaced the one this search used.
            && current.encrypted_api_key.as_str() == api_key
            && current.status != status
        {
            update!(current { status }).await?;
            changes.push(Change {
                model: "search_providers",
                id: provider.id,
                action: Action::Update,
            });
        }
        if is_charged {
            let search = create!(WebSearch {
                workspace_id,
                agent_id,
                session_id,
                provider_kind: provider.kind,
                cost_micro_usd,
            })
            .await?;
            changes.push(Change {
                model: "web_searches",
                id: search.id,
                action: Action::Insert,
            });
        }
        if !changes.is_empty() {
            record_change(tx, workspace_id, &changes).await?;
        }

        Ok(())
    })
    .await?;

    Ok(answer.map(|answer| answer.results))
}

async fn read_capped(response: StreamedResponse) -> Option<Vec<u8>> {
    let mut body = Vec::new();
    let mut chunks = response.chunks();
    while let Some(chunk) = chunks.try_next().await.ok()? {
        if chunk.len() > MAX_RESPONSE_BYTES - body.len() {
            return None;
        }
        body.extend_from_slice(&chunk);
    }

    Some(body)
}

// The status alone misleads: Brave answers 422 to a bad key and 429 to a used up quota, and Exa
// answers 403 to a search that it will not run.
fn read_failure(kind: SearchProviderKind, status: u16, body: &[u8]) -> SearchFailure {
    let body: Value = serde_json::from_slice(body).unwrap_or_default();
    let code = match kind {
        SearchProviderKind::Exa => &body["tag"],
        SearchProviderKind::Brave => &body["error"]["code"],
    };

    match (kind, code.as_str().unwrap_or_default(), status) {
        (SearchProviderKind::Exa, "TEAM_BLOCKED", _) => SearchFailure::KeyRejected,
        (
            SearchProviderKind::Brave,
            "SUBSCRIPTION_TOKEN_INVALID"
            | "SUBSCRIPTION_NOT_FOUND"
            | "SUBSCRIPTION_TOKEN_INACTIVE"
            | "SUBSCRIPTION_TOKEN_DEACTIVATED"
            | "API_KEY_NOT_GRANTED"
            | "API_KEY_PLAN_INACTIVE"
            | "API_KEY_EXPIRED",
            _,
        ) => SearchFailure::KeyRejected,
        (SearchProviderKind::Brave, "QUOTA_LIMITED" | "USAGE_LIMIT_EXCEEDED" | "CREDIT_EXHAUSTED", _) => {
            SearchFailure::OutOfCredit
        }
        (_, _, 401) => SearchFailure::KeyRejected,
        (_, _, 402) => SearchFailure::OutOfCredit,
        (_, _, 403) => SearchFailure::Refused,
        (_, _, 429) => SearchFailure::Busy,
        _ => SearchFailure::NoAnswer,
    }
}

// Each result is read on its own, so one odd field never loses a reply that was paid for.
fn read_answer(kind: SearchProviderKind, body: &[u8], max_results: u8) -> Result<Answer, SearchFailure> {
    let reply: Value = serde_json::from_slice(body).unwrap_or_default();
    let reported_cost_micro_usd = reply["costDollars"]["total"]
        .as_f64()
        .filter(|total| *total >= 0.0)
        .map(|total| (total * MICRO_USD_PER_USD).round() as i64);
    let items = match kind {
        SearchProviderKind::Exa => reply["results"].as_array().map(Vec::as_slice),
        SearchProviderKind::Brave => match &reply["web"] {
            // Brave leaves `web` out when nothing matches.
            Value::Null if reply.is_object() => Some(&[][..]),
            Value::Object(web) if web.get("results").is_none_or(Value::is_null) => Some(&[][..]),
            web => web["results"].as_array().map(Vec::as_slice),
        },
    }
    .ok_or(SearchFailure::Unreadable {
        reported_cost_micro_usd,
    })?;
    let mut size = 0;
    let results = items
        .iter()
        .filter_map(|item| read_result(kind, item))
        .filter_map(cleaned)
        .take(max_results.into())
        .take_while(|result| {
            size += reply_bytes(result);
            size <= MAX_RESULTS_BYTES
        })
        .collect();

    Ok(Answer {
        results,
        reported_cost_micro_usd,
    })
}

// An MCP reply holds its content twice: as JSON, and as that JSON escaped in a text.
fn reply_bytes(result: &SearchResult) -> usize {
    let json = json!(result).to_string();

    json.len() + json!(json).to_string().len()
}

fn read_result(kind: SearchProviderKind, item: &Value) -> Option<SearchResult> {
    match kind {
        SearchProviderKind::Exa => {
            let result = ExaResult::deserialize(item).ok()?;
            Some(SearchResult {
                title: result.title.unwrap_or_default(),
                url: result.url,
                text: result.highlights.unwrap_or_default().join(" "),
                published_at: result.published_date,
            })
        }
        SearchProviderKind::Brave => {
            let result = BraveResult::deserialize(item).ok()?;
            let snippets = result.extra_snippets.unwrap_or_default().join(" ");
            Some(SearchResult {
                title: result.title.unwrap_or_default(),
                url: result.url,
                text: format!("{} {snippets}", result.description.unwrap_or_default()),
                published_at: result.page_age,
            })
        }
    }
}

/// A result is text from an unknown site. A link that is not a web address drops the result.
fn cleaned(result: SearchResult) -> Option<SearchResult> {
    let url = Url::parse(&result.url)
        .ok()
        .filter(|url| matches!(url.scheme(), "http" | "https") && url.as_str().len() <= MAX_LINK_BYTES)?;

    Some(SearchResult {
        title: one_line(&result.title, MAX_TITLE_CHARS),
        url: url.into(),
        text: one_line(&result.text, MAX_TEXT_CHARS),
        published_at: result.published_at.map(|date| one_line(&date, MAX_DATE_CHARS)),
    })
}

// Line breaks become spaces first, or stripping them would join the words around them.
fn one_line(text: &str, max_chars: usize) -> String {
    let words = text.split_whitespace().collect::<Vec<_>>().join(" ");

    strip_hidden_characters(&words)
        .chars()
        .filter(|character| !VARIATION_SELECTORS.contains(character))
        .take(max_chars)
        .collect()
}
