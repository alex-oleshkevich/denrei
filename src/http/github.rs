use std::time::Duration;

use laravel::http::client::{self, PendingRequest, StreamedResponse};
use laravel::stream::TryStreamExt;
use laravel::time::{Timestamp, ToSpan};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use tokio::time::{Instant, timeout_at};

use crate::actions::oauth::app_url;
use crate::config::github::Github;

const GITHUB_TIMEOUT_SECONDS: i64 = 10;
const MAX_GITHUB_BODY_BYTES: usize = 1024 * 1024;
const INSTALLATIONS_PER_PAGE: usize = 100;
const MAX_INSTALLATION_PAGES: usize = 10;
const MAX_LOGIN_LENGTH: usize = 39;
const MAX_TOKEN_LENGTH: usize = 1024;

struct GithubResponse {
    response: StreamedResponse,
    deadline: Instant,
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

    let response = send(client::post("https://github.com/login/oauth/access_token").form([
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
            client::get("https://api.github.com/user/installations")
                .token(token)
                .query([("per_page", INSTALLATIONS_PER_PAGE), ("page", page)]),
        )
        .await?;
        let has_next = response.response.header("link").is_some_and(|link| {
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
    if installation.installation_id == 0
        || account.account_id == 0
        || account.login.is_empty()
        || account.login.len() > MAX_LOGIN_LENGTH
        || !account
            .login
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
    {
        return Ok(false);
    }

    match account.kind.as_str() {
        "User" => {
            if user_id.is_none() {
                let user: GithubIdentity =
                    read(send(client::get("https://api.github.com/user").token(token)).await?).await?;
                *user_id = Some(user.account_id);
            }
            Ok(*user_id == Some(account.account_id))
        }
        "Organization" => {
            let response = send(
                client::get("https://api.github.com/user/memberships/orgs/{org}")
                    .url_parameters([("org", &account.login)])
                    .token(token),
            )
            .await?;
            if matches!(response.response.status().as_u16(), 403 | 404) {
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

async fn send(request: PendingRequest) -> laravel::Result<GithubResponse> {
    let deadline = Instant::now() + Duration::from_secs(GITHUB_TIMEOUT_SECONDS.cast_unsigned());
    let response = request
        .accept_json()
        .timeout(GITHUB_TIMEOUT_SECONDS.seconds())
        .stream()
        .await
        .map_err(|_| github_error())?;
    let status = response.status().as_u16();
    if status == 429
        || (status == 403
            && (response.header("retry-after").is_some() || response.header("x-ratelimit-remaining") == Some("0")))
    {
        return Err(laravel::abort_with(
            503,
            "GitHub is rate limiting requests. Try again later.",
        ));
    }

    Ok(GithubResponse { response, deadline })
}

async fn read<T: DeserializeOwned>(GithubResponse { response, deadline }: GithubResponse) -> laravel::Result<T> {
    if !response.successful() {
        return Err(github_error());
    }

    let mut body = Vec::new();
    let mut chunks = response.chunks();
    let result = timeout_at(deadline, async {
        while let Some(chunk) = chunks.try_next().await.map_err(|_| github_error())? {
            if chunk.len() > MAX_GITHUB_BODY_BYTES - body.len() {
                return Err(github_error());
            }
            body.extend_from_slice(&chunk);
        }
        serde_json::from_slice(&body).map_err(|_| github_error())
    })
    .await;

    result.map_err(|_| github_error())?
}

fn github_error() -> laravel::Error {
    laravel::abort_with(502, "GitHub could not complete the request. Try again.")
}
