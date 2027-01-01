use std::sync::LazyLock;
use std::time::Duration;

use jsonwebtoken::{Algorithm, EncodingKey, Header, encode};
use laravel::cache;
use laravel::http::client::{Client, PendingRequest, StreamedResponse};
use laravel::stream::TryStreamExt;
use laravel::time::{Timestamp, ToSpan};
use rustls::pki_types::{PrivateKeyDer, pem::PemObject};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::oauth::app_url;
use crate::config::github::Github;

const GITHUB_TIMEOUT_SECONDS: u64 = 10;
const MAX_GITHUB_BODY_BYTES: usize = 1024 * 1024;
const INSTALLATIONS_PER_PAGE: usize = 100;
const CHECK_RUNS_PER_PAGE: usize = 100;
const REPOSITORIES_PER_PAGE: usize = 100;
const CODE_MATCHES_PER_PAGE: usize = 20;
// A job that never started has very few annotations, and a small page stays under the body limit.
const ANNOTATIONS_PER_PAGE: usize = 10;
const MAX_INSTALLATION_PAGES: usize = 10;
const MAX_CHECK_RUN_PAGES: usize = 10;
const MAX_REPOSITORY_PAGES: usize = 10;
// A page of this size stays under the body limit with 20 KB for each comment.
const MAX_REVIEW_COMMENTS: usize = 50;
const MAX_LOGIN_LENGTH: usize = 39;
const MAX_TOKEN_LENGTH: usize = 1024;
const MAX_INSTALLATION_TOKEN_LENGTH: usize = 4096;
const TOKEN_EXPIRY_MARGIN_SECONDS: i64 = 300;
const MAX_TOKEN_TTL_SECONDS: i64 = 3600 - TOKEN_EXPIRY_MARGIN_SECONDS;
const JWT_CLOCK_SKEW_SECONDS: i64 = 60;
const JWT_LIFETIME_SECONDS: i64 = 540;
const MAX_RATE_LIMIT_DELAY_SECONDS: i64 = 7201;
const MAX_REPOSITORY_PATH_BYTES: usize = 255;
const HEAD_SHA_BYTES: usize = 40;
const TOKEN_LOCK_SECONDS: i64 = 15;

static APP_CLIENT: LazyLock<Client> = LazyLock::new(|| {
    Client::for_provider()
        .configure_transport(|transport| transport.timeout(Duration::from_secs(GITHUB_TIMEOUT_SECONDS)))
});

#[derive(Debug, thiserror::Error)]
#[error("GitHub rate limited the request.")]
pub(crate) struct GithubRateLimit(pub i64);

#[derive(Deserialize)]
pub(crate) struct GithubPullRequest {
    pub number: i32,
    pub title: String,
    pub state: String,
    pub draft: bool,
    pub merged: bool,
    pub head: GithubHead,
    pub base: GithubBase,
}

#[derive(Deserialize)]
pub(crate) struct GithubHead {
    pub sha: String,
    #[serde(rename = "ref", default)]
    pub branch: String,
    pub repo: Option<GithubRepository>,
}

#[derive(Deserialize)]
pub(crate) struct GithubBase {
    #[serde(rename = "ref", default)]
    pub branch: String,
    pub repo: GithubRepository,
}

#[derive(Deserialize)]
pub(crate) struct GithubRepository {
    pub id: i64,
    pub full_name: String,
    pub default_branch: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct GithubCheckRun {
    pub id: i64,
    pub status: String,
    pub conclusion: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct GithubReviewComment {
    pub path: String,
    pub line: Option<u32>,
    pub original_line: Option<u32>,
    pub body: String,
    pub in_reply_to_id: Option<u64>,
    pub pull_request_review_id: Option<u64>,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct GithubCodeSearch {
    pub incomplete_results: bool,
    pub items: Vec<GithubCodeMatch>,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct GithubCodeMatch {
    pub path: String,
    #[serde(default)]
    pub text_matches: Vec<GithubTextMatch>,
    #[serde(skip_serializing)]
    repository: GithubMatchedRepository,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct GithubTextMatch {
    pub fragment: String,
}

#[derive(Deserialize)]
struct GithubMatchedRepository {
    id: i64,
}

#[derive(Deserialize)]
pub(crate) struct GithubAnnotation {
    pub message: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct GithubCommitStatus {
    pub total_count: usize,
    pub state: String,
}

#[derive(Deserialize)]
pub(super) struct Installation {
    #[serde(rename = "id")]
    pub installation_id: u64,
    pub account: Account,
    pub suspended_at: Option<Timestamp>,
}

#[derive(Deserialize)]
pub(super) struct Account {
    #[serde(rename = "id")]
    pub account_id: u64,
    pub login: String,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Deserialize)]
struct InstallationPage {
    installations: Vec<Installation>,
}

#[derive(Deserialize)]
struct GithubIdentity {
    #[serde(rename = "id")]
    account_id: u64,
}

#[derive(Deserialize)]
struct Membership {
    state: String,
    role: String,
    organization: GithubIdentity,
}

pub(super) fn callback_url() -> String {
    format!("{}/github/callback", app_url())
}

pub(super) async fn exchange(config: &Github, code: &str) -> laravel::Result<String> {
    #[derive(Deserialize)]
    struct Token {
        access_token: String,
    }

    let response = send(APP_CLIENT.post("https://github.com/login/oauth/access_token").form([
        ("client_id", config.client_id.as_deref().unwrap_or_default()),
        ("client_secret", config.client_secret.as_deref().unwrap_or_default()),
        ("redirect_uri", &callback_url()),
        ("code", code),
    ]))
    .await?;
    let token: Token = read(response).await?;

    if token.access_token.is_empty()
        || token.access_token.len() > MAX_TOKEN_LENGTH
        || !token.access_token.bytes().all(|byte| byte.is_ascii_graphic())
    {
        return Err(github_error());
    }

    Ok(token.access_token)
}

pub(super) async fn installations(token: &str) -> laravel::Result<Vec<Installation>> {
    let mut installations = Vec::new();
    for page in 1..=MAX_INSTALLATION_PAGES {
        let response = send(
            APP_CLIENT
                .get("https://api.github.com/user/installations")
                .token(token)
                .query([("per_page", INSTALLATIONS_PER_PAGE), ("page", page)]),
        )
        .await?;
        let has_next = response.header("link").is_some_and(|link| {
            link.split(',')
                .any(|entry| entry.trim_end().ends_with("; rel=\"next\""))
        });
        let body: InstallationPage = read(response).await?;
        installations.extend(body.installations);
        if !has_next {
            return Ok(installations);
        }
    }

    Err(github_error())
}

pub(super) async fn can_manage(
    token: &str,
    user_id: &mut Option<u64>,
    installation: &Installation,
) -> laravel::Result<bool> {
    let account = &installation.account;
    if installation.installation_id == 0 || account.account_id == 0 || !valid_login(&account.login) {
        return Ok(false);
    }

    match account.kind.as_str() {
        "User" => {
            if user_id.is_none() {
                let user: GithubIdentity =
                    read(send(APP_CLIENT.get("https://api.github.com/user").token(token)).await?).await?;
                *user_id = Some(user.account_id);
            }
            Ok(*user_id == Some(account.account_id))
        }
        "Organization" => {
            let response = send(
                APP_CLIENT
                    .get("https://api.github.com/user/memberships/orgs/{org}")
                    .url_parameters([("org", &account.login)])
                    .token(token),
            )
            .await?;
            if matches!(response.status().as_u16(), 403 | 404) {
                return Ok(false);
            }
            let membership: Membership = read(response).await?;
            Ok(membership.state == "active"
                && membership.role == "admin"
                && membership.organization.account_id == account.account_id)
        }
        _ => Ok(false),
    }
}

async fn send(request: PendingRequest) -> laravel::Result<StreamedResponse> {
    let response = send_raw(request).await?;
    let status = response.status().as_u16();
    if status == 429
        || (status == 403
            && (response.header("retry-after").is_some() || response.header("x-ratelimit-remaining") == Some("0")))
    {
        return Err(rate_limited());
    }

    Ok(response)
}

async fn send_raw(mut request: PendingRequest) -> laravel::Result<StreamedResponse> {
    if request.header_value("accept").is_none() {
        request = request.accept_json();
    }

    request.stream().await.map_err(|_| github_error())
}

async fn send_app(request: PendingRequest) -> laravel::Result<StreamedResponse> {
    let response = send_raw(request).await?;
    if matches!(response.status().as_u16(), 403 | 429)
        && let Some(seconds) = rate_limit_delay(&response)
    {
        return Err(GithubRateLimit(seconds).into());
    }

    Ok(response)
}

/// The seconds to wait, when the headers of a response say that a limit is spent.
fn rate_limit_delay(response: &StreamedResponse) -> Option<i64> {
    let delay = response
        .header("retry-after")
        .and_then(|seconds| seconds.parse::<i64>().ok())
        .filter(|seconds| *seconds >= 0);
    let reset = (response.header("x-ratelimit-remaining") == Some("0"))
        .then(|| response.header("x-ratelimit-reset")?.parse::<i64>().ok())
        .flatten()
        .map(|reset| reset.saturating_sub(laravel::now().timestamp().as_second()));

    delay
        .or(reset)
        .map(|seconds| seconds.clamp(1, MAX_RATE_LIMIT_DELAY_SECONDS))
}

pub(crate) fn repository_path(path: &str) -> Option<(&str, &str)> {
    let (owner, repo) = path.split_once('/')?;
    let valid = |part: &str| {
        !part.is_empty()
            && !matches!(part, "." | "..")
            && part
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'.' | b'-'))
    };
    (path.len() <= MAX_REPOSITORY_PATH_BYTES && valid(owner) && valid(repo)).then_some((owner, repo))
}

pub(crate) fn valid_login(login: &str) -> bool {
    !login.is_empty()
        && login.len() <= MAX_LOGIN_LENGTH
        && login
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

pub(crate) fn valid_head_sha(sha: &str) -> bool {
    sha.len() == HEAD_SHA_BYTES && sha.bytes().all(|byte| byte.is_ascii_hexdigit())
}

pub(crate) async fn pull_request(installation_id: u64, path: &str, number: i32) -> laravel::Result<GithubPullRequest> {
    let (owner, repo) = repository_path(path).ok_or_else(github_error)?;
    let request = APP_CLIENT
        .get("https://api.github.com/repos/{owner}/{repo}/pulls/{number}")
        .url_parameters([("owner", owner), ("repo", repo), ("number", &number.to_string())]);

    read_with_installation_token(installation_id, request).await
}

pub(crate) async fn commit_checks(
    installation_id: u64,
    path: &str,
    sha: &str,
) -> laravel::Result<Option<(Vec<GithubCheckRun>, GithubCommitStatus)>> {
    #[derive(Deserialize)]
    struct CheckRuns {
        total_count: usize,
        check_runs: Vec<GithubCheckRun>,
    }

    let (owner, repo) = repository_path(path).ok_or_else(github_error)?;
    let parameters = [("owner", owner), ("repo", repo), ("sha", sha)];
    let check_runs = APP_CLIENT
        .get("https://api.github.com/repos/{owner}/{repo}/commits/{sha}/check-runs")
        .url_parameters(parameters)
        .query([("filter", "latest"), ("per_page", &CHECK_RUNS_PER_PAGE.to_string())]);
    let status = APP_CLIENT
        .get("https://api.github.com/repos/{owner}/{repo}/commits/{sha}/status")
        .url_parameters(parameters);

    let (mut page, status): (CheckRuns, GithubCommitStatus) = tokio::try_join!(
        read_with_installation_token(installation_id, check_runs.clone()),
        read_with_installation_token(installation_id, status),
    )?;
    let mut runs = page.check_runs;
    let mut page_number = 1;
    while page_number < page.total_count.div_ceil(CHECK_RUNS_PER_PAGE) {
        if page.total_count > MAX_CHECK_RUN_PAGES * CHECK_RUNS_PER_PAGE {
            return Ok(None);
        }
        page_number += 1;
        page = read_with_installation_token(installation_id, check_runs.clone().query([("page", page_number)])).await?;
        runs.extend(page.check_runs);
    }
    Ok(Some((runs, status)))
}

pub(crate) async fn installation_repositories(installation_id: u64) -> laravel::Result<Vec<GithubRepository>> {
    #[derive(Deserialize)]
    struct Page {
        total_count: usize,
        repositories: Vec<GithubRepository>,
    }

    let request = APP_CLIENT
        .get("https://api.github.com/installation/repositories")
        .query([("per_page", REPOSITORIES_PER_PAGE)]);
    let mut repositories = Vec::new();
    for page_number in 1..=MAX_REPOSITORY_PAGES {
        let page: Page = read_with_installation_token(installation_id, request.clone().query([("page", page_number)]))
            .await
            .map_err(|error| match error.downcast_ref::<GithubRateLimit>() {
                Some(_) => rate_limited(),
                None => error,
            })?;
        repositories.extend(page.repositories);
        if page_number * REPOSITORIES_PER_PAGE >= page.total_count {
            break;
        }
    }
    repositories.retain(|repository| repository_path(&repository.full_name).is_some());

    Ok(repositories)
}

pub(crate) async fn check_run_annotations(
    installation_id: u64,
    path: &str,
    check_run_id: i64,
) -> laravel::Result<Vec<GithubAnnotation>> {
    let (owner, repo) = repository_path(path).ok_or_else(github_error)?;
    let request = APP_CLIENT
        .get("https://api.github.com/repos/{owner}/{repo}/check-runs/{check_run_id}/annotations")
        .url_parameters([
            ("owner", owner),
            ("repo", repo),
            ("check_run_id", &check_run_id.to_string()),
        ])
        .query([("per_page", ANNOTATIONS_PER_PAGE)]);

    read_with_installation_token(installation_id, request).await
}

pub(crate) async fn can_write(installation_id: u64, path: &str, login: &str) -> laravel::Result<bool> {
    #[derive(Deserialize)]
    struct Access {
        permission: String,
    }

    let (owner, repo) = repository_path(path).ok_or_else(github_error)?;
    let request = APP_CLIENT
        .get("https://api.github.com/repos/{owner}/{repo}/collaborators/{login}/permission")
        .url_parameters([("owner", owner), ("repo", repo), ("login", login)]);
    let response = send_with_installation_token(installation_id, request).await?;
    if response.status().as_u16() == 404 {
        return Ok(false);
    }
    let access: Access = read(response).await?;

    // GitHub reports "maintain" as "write".
    Ok(matches!(access.permission.as_str(), "admin" | "write"))
}

pub(crate) async fn review_comments(
    installation_id: u64,
    path: &str,
    number: i32,
    review_id: u64,
) -> laravel::Result<(Vec<GithubReviewComment>, bool)> {
    let (owner, repo) = repository_path(path).ok_or_else(github_error)?;
    // The comments of one review come without a line, so read the newest of the pull request.
    let request = APP_CLIENT
        .get("https://api.github.com/repos/{owner}/{repo}/pulls/{number}/comments")
        .url_parameters([("owner", owner), ("repo", repo), ("number", &number.to_string())])
        .query([
            ("sort", "created"),
            ("direction", "desc"),
            ("per_page", &MAX_REVIEW_COMMENTS.to_string()),
        ]);
    let mut comments: Vec<GithubReviewComment> = read_with_installation_token(installation_id, request).await?;
    let may_have_more = comments.len() == MAX_REVIEW_COMMENTS;
    comments.retain(|comment| comment.pull_request_review_id == Some(review_id));
    comments.reverse();

    Ok((comments, may_have_more))
}

/// One GraphQL read of a repository. The query takes `$owner` and `$name`, and selects `databaseId`.
pub(crate) async fn repository_query(
    installation_id: u64,
    repository_id: i64,
    repository: &str,
    query: &str,
    mut variables: Value,
) -> laravel::Result<Value> {
    let (owner, name) = repository_path(repository).ok_or_else(github_error)?;
    variables["owner"] = json!(owner);
    variables["name"] = json!(name);
    let request = APP_CLIENT
        .post("https://api.github.com/graphql")
        .json(json!({"query": query, "variables": variables}));
    let response = send_with_installation_token(installation_id, request).await?;
    let delay = rate_limit_delay(&response);
    let mut result: Value = read(response).await?;
    // GraphQL reports a spent rate limit as a 200 with errors.
    if !result["errors"].is_null()
        && let Some(seconds) = delay
    {
        return Err(GithubRateLimit(seconds).into());
    }
    // A GitHub path can be reassigned to another repository.
    if !result["errors"].is_null() || result["data"]["repository"]["databaseId"] != repository_id {
        return Err(github_error());
    }

    Ok(result["data"]["repository"].take())
}

/// GitHub searches the default branch only, and allows 10 code searches a minute.
pub(crate) async fn search_code(
    installation_id: u64,
    repository_id: i64,
    repository: &str,
    query: &str,
) -> laravel::Result<GithubCodeSearch> {
    repository_path(repository).ok_or_else(github_error)?;
    // Inside quotes a word is literal text, so none works as a qualifier such as `repo:`.
    let words: String = query
        .replace(['"', '\\'], " ")
        .split_whitespace()
        .map(|word| format!("\"{word}\" "))
        .collect();
    let request = APP_CLIENT
        .get("https://api.github.com/search/code")
        .query([
            ("q", format!("{words}repo:{repository}")),
            ("per_page", CODE_MATCHES_PER_PAGE.to_string()),
        ])
        .accept("application/vnd.github.text-match+json");
    let mut found: GithubCodeSearch = read_with_installation_token(installation_id, request).await?;
    // The installation also reaches repositories that no project links.
    found.items.retain(|item| item.repository.id == repository_id);

    Ok(found)
}

/// The first `max_bytes` of the diff, and whether that cut it. `None` when GitHub finds it too large to render.
pub(crate) async fn pull_request_diff(
    installation_id: u64,
    repository: &str,
    number: i32,
    max_bytes: usize,
) -> laravel::Result<Option<(String, bool)>> {
    let (owner, repo) = repository_path(repository).ok_or_else(github_error)?;
    let request = APP_CLIENT
        .get("https://api.github.com/repos/{owner}/{repo}/pulls/{number}")
        .url_parameters([("owner", owner), ("repo", repo), ("number", &number.to_string())])
        .accept("application/vnd.github.diff");
    let response = send_with_installation_token(installation_id, request).await?;
    if response.status().as_u16() == 406 {
        return Ok(None);
    }
    if !response.successful() {
        return Err(github_error());
    }

    let mut body = Vec::new();
    let mut chunks = response.chunks();
    while body.len() <= max_bytes
        && let Some(chunk) = chunks.try_next().await.map_err(|_| github_error())?
    {
        body.extend_from_slice(&chunk);
    }
    let is_truncated = body.len() > max_bytes;
    body.truncate(max_bytes);

    Ok(Some((String::from_utf8_lossy(&body).into_owned(), is_truncated)))
}

async fn read_with_installation_token<T: DeserializeOwned>(
    installation_id: u64,
    request: PendingRequest,
) -> laravel::Result<T> {
    read(send_with_installation_token(installation_id, request).await?).await
}

async fn send_with_installation_token(
    installation_id: u64,
    request: PendingRequest,
) -> laravel::Result<StreamedResponse> {
    let token = installation_token(installation_id, None).await?;
    let response = send_app(request.clone().token(&token)).await?;
    if response.status().as_u16() != 401 {
        return Ok(response);
    }

    let token = installation_token(installation_id, Some(&token)).await?;
    send_app(request.token(&token)).await
}

async fn installation_token(installation_id: u64, rejected_token: Option<&str>) -> laravel::Result<String> {
    let cache = cache::store("memory")?;
    let key = format!("github-installation-token:{installation_id}");
    let lock = cache.lock(&format!("{key}:lock"), TOKEN_LOCK_SECONDS.seconds());
    lock.block(TOKEN_LOCK_SECONDS.seconds())
        .get(async || {
            if let Some(token) = cache.get::<String>(&key).await? {
                if Some(token.as_str()) != rejected_token {
                    return Ok(token);
                }
                cache.forget(&key).await?;
            }

            #[derive(Deserialize)]
            struct InstallationToken {
                token: String,
                expires_at: Timestamp,
            }

            let jwt = laravel::task::spawn_blocking(|| app_jwt(laravel::config().section::<Github>()))
                .await
                .map_err(|_| github_error())??;
            let request = APP_CLIENT
                .post("https://api.github.com/app/installations/{installation_id}/access_tokens")
                .url_parameters([("installation_id", installation_id)])
                .token(jwt);
            let InstallationToken { token, expires_at } = read(send_app(request).await?).await?;
            let remaining = expires_at.as_second() - laravel::now().timestamp().as_second();
            if remaining <= 0
                || token.is_empty()
                || token.len() > MAX_INSTALLATION_TOKEN_LENGTH
                || !token.bytes().all(|byte| byte.is_ascii_graphic())
            {
                return Err(github_error());
            }
            let ttl = (remaining - TOKEN_EXPIRY_MARGIN_SECONDS).min(MAX_TOKEN_TTL_SECONDS);
            if ttl > 0 {
                cache.put(&key, &token, ttl.seconds()).await?;
            }

            Ok(token)
        })
        .await
}

fn app_jwt(config: &Github) -> laravel::Result<String> {
    #[derive(Serialize)]
    struct Claims<'a> {
        iss: &'a str,
        iat: i64,
        exp: i64,
    }

    let iss = config.app_id.as_deref().ok_or_else(github_error)?;
    let encoded = config.private_key_base64.as_deref().ok_or_else(github_error)?;
    // The environment holds a base64-encoded PEM, so decode the outer layer with the existing PEM reader.
    let wrapped = format!("-----BEGIN PRIVATE KEY-----\n{encoded}\n-----END PRIVATE KEY-----\n");
    let decoded = PrivateKeyDer::from_pem_slice(wrapped.as_bytes()).map_err(|_| github_error())?;
    let private_key = PrivateKeyDer::from_pem_slice(decoded.secret_der()).map_err(|_| github_error())?;
    let now = laravel::now().timestamp().as_second();
    let claims = Claims {
        iss,
        iat: now - JWT_CLOCK_SKEW_SECONDS,
        exp: now + JWT_LIFETIME_SECONDS,
    };

    encode(
        &Header::new(Algorithm::RS256),
        &claims,
        &EncodingKey::from_rsa_der(private_key.secret_der()),
    )
    .map_err(|_| github_error())
}

async fn read<T: DeserializeOwned>(response: StreamedResponse) -> laravel::Result<T> {
    if !response.successful() {
        return Err(github_error());
    }

    let mut body = Vec::new();
    let mut chunks = response.chunks();
    while let Some(chunk) = chunks.try_next().await.map_err(|_| github_error())? {
        if chunk.len() > MAX_GITHUB_BODY_BYTES - body.len() {
            return Err(github_error());
        }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body).map_err(|_| github_error())
}

fn rate_limited() -> laravel::Error {
    laravel::abort_with(503, "GitHub is rate limiting requests. Try again later.")
}

fn github_error() -> laravel::Error {
    laravel::abort_with(502, "GitHub could not complete the request. Try again.")
}
