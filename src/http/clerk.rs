use jsonwebtoken::jwk::JwkSet;
use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode, decode_header};
use laravel::cache;
use laravel::http::{StatusCode, client};
use laravel::model::create;
use laravel::prelude::*;
use serde::Deserialize;

use crate::config::auth::Auth;
use crate::config::clerk::Clerk;
use crate::models::{User, UserKind};
use crate::rules::strip_hidden_characters;

const CLERK_TIMEOUT_SECONDS: i64 = 5;
const JWKS_CACHE_KEY: &str = "clerk:jwks";
const JWKS_CACHE_MINUTES: i64 = 10;
const JWKS_REFETCHED_CACHE_KEY: &str = "clerk:jwks:refetched";
// Anyone can send a token with a made-up `kid`, so this caps how often that can make us call Clerk.
const JWKS_REFETCH_COOLDOWN_SECONDS: i64 = 30;
const MAX_NAME_CHARS: usize = 100;
// Room for clock drift between Clerk and us. The library's 60 s default would keep a signed-out token alive longer.
const CLOCK_LEEWAY_SECONDS: u64 = 5;

#[derive(Deserialize)]
struct Claims {
    sub: String,
    azp: Option<String>,
}

#[derive(Deserialize)]
struct ClerkUser {
    first_name: Option<String>,
    last_name: Option<String>,
    primary_email_address_id: Option<String>,
    email_addresses: Vec<ClerkEmail>,
}

#[derive(Deserialize)]
struct ClerkEmail {
    id: String,
    email_address: String,
    verification: Option<ClerkVerification>,
}

#[derive(Deserialize)]
struct ClerkVerification {
    status: String,
}

pub async fn user(token: &str, clerk: &Clerk, app_url: &str) -> laravel::Result<Option<User>> {
    let Some(subject) = verified_subject(token, clerk, app_url).await? else {
        return Ok(None);
    };

    if let Some(user) = User::first_where(User::external_id.eq(subject.as_str())).await? {
        return Ok((user.kind == UserKind::Human).then_some(user));
    }

    // Clerk lets anyone sign up to the instance, so closed sign-up is enforced here, where a new identity would become a user.
    if !laravel::config().section::<Auth>().signup_open() {
        return Err(laravel::abort_with(403, "Sign-up is closed."));
    }

    let profile = fetch_profile(&subject, clerk).await?;

    // Never link a Clerk identity to an existing account by email: whoever controls that email at Clerk would take it over.
    if User::first_where(User::email.eq(profile.email.as_str()))
        .await?
        .is_some()
    {
        return Err(laravel::abort_with(
            409,
            "An account with this email already exists and isn't linked to this sign-in.",
        ));
    }

    // The unique external_id makes two first requests end with one row.
    let user = User::first_or_create(
        User::external_id.eq(subject.as_str()),
        create!(User {
            name: profile.name,
            email: profile.email,
            external_id: subject.as_str(),
            ..
        }),
    )
    .await?;

    Ok((user.kind == UserKind::Human).then_some(user))
}

/// There is no `iss` check: the key comes from our own instance's JWKS.
async fn verified_subject(token: &str, clerk: &Clerk, app_url: &str) -> laravel::Result<Option<String>> {
    let Some(key_id) = decode_header(token).ok().and_then(|header| header.kid) else {
        return Ok(None);
    };
    let mut keys = jwks(clerk).await?;

    // Clerk rotated its signing key: refetch once; `add` is atomic, so concurrent requests can't all refetch.
    if keys.find(&key_id).is_none()
        && cache::add(JWKS_REFETCHED_CACHE_KEY, true, JWKS_REFETCH_COOLDOWN_SECONDS.seconds()).await?
    {
        cache::forget(JWKS_CACHE_KEY).await?;
        keys = jwks(clerk).await?;
    }

    let Some(key) = keys.find(&key_id).and_then(|jwk| DecodingKey::from_jwk(jwk).ok()) else {
        return Ok(None);
    };

    let mut validation = Validation::new(Algorithm::RS256);
    validation.set_required_spec_claims(&["exp", "sub"]);
    validation.validate_nbf = true;
    validation.leeway = CLOCK_LEEWAY_SECONDS;
    // Clerk session tokens carry no `aud`; `azp` below is the audience check.
    validation.validate_aud = false;

    let Ok(token) = decode::<Claims>(token, &key, &validation) else {
        return Ok(None);
    };
    let claims = token.claims;

    // Only a token minted for APP_URL's origin is accepted; the request's Host is not used: a client sets it.
    let is_for_us = claims.azp.as_deref() == Some(app_url);

    // The sub goes into the Backend API URL, so only Clerk's own `user_<id>` shape may get there.
    Ok((is_for_us && is_clerk_user_id(&claims.sub)).then_some(claims.sub))
}

pub(crate) fn is_clerk_user_id(subject: &str) -> bool {
    subject
        .strip_prefix("user_")
        .is_some_and(|id| !id.is_empty() && id.bytes().all(|byte| byte.is_ascii_alphanumeric()))
}

async fn jwks(clerk: &Clerk) -> laravel::Result<JwkSet> {
    let secret_key = clerk.secret_key()?;
    let api_url = clerk.api_url()?;

    cache::remember(JWKS_CACHE_KEY, JWKS_CACHE_MINUTES.minutes(), async || {
        let response = client::get(format!("{api_url}/jwks"))
            .token(secret_key)
            .timeout(CLERK_TIMEOUT_SECONDS.seconds())
            .ensure_successful()
            .await?;

        Ok(response.json()?)
    })
    .await
}

pub async fn delete_user(external_id: &str, clerk: &Clerk) -> laravel::Result<()> {
    let secret_key = clerk.secret_key()?;
    let api_url = clerk.api_url()?;
    let response = client::delete(format!("{api_url}/users/{external_id}"))
        .token(secret_key)
        .timeout(CLERK_TIMEOUT_SECONDS.seconds())
        .await?;

    if response.status() != StatusCode::NOT_FOUND {
        response.ensure_successful()?;
    }

    Ok(())
}

pub async fn is_user_deleted(external_id: &str, clerk: &Clerk) -> laravel::Result<bool> {
    let secret_key = clerk.secret_key()?;
    let api_url = clerk.api_url()?;
    let response = client::get(format!("{api_url}/users/{external_id}"))
        .token(secret_key)
        .timeout(CLERK_TIMEOUT_SECONDS.seconds())
        .await?;

    // A wrong API address answers 404 too, and an erased account cannot come back.
    if response.status() == StatusCode::NOT_FOUND
        && response.json::<serde_json::Value>()?["errors"][0]["code"] == "resource_not_found"
    {
        return Ok(true);
    }
    response.ensure_successful()?;

    Ok(false)
}

struct Profile {
    name: String,
    email: String,
}

async fn fetch_profile(subject: &str, clerk: &Clerk) -> laravel::Result<Profile> {
    let secret_key = clerk.secret_key()?;
    let api_url = clerk.api_url()?;
    let user: ClerkUser = client::get(format!("{api_url}/users/{subject}"))
        .token(secret_key)
        .timeout(CLERK_TIMEOUT_SECONDS.seconds())
        .ensure_successful()
        .await?
        .json()?;

    let email = user
        .email_addresses
        .iter()
        .find(|email| Some(&email.id) == user.primary_email_address_id.as_ref())
        .or(user.email_addresses.first())
        .ok_or_else(|| laravel::Error::msg("the Clerk user has no email address"))?;

    // An unverified address may belong to someone else, who would then own the account it names.
    if email
        .verification
        .as_ref()
        .is_none_or(|verification| verification.status != "verified")
    {
        return Err(laravel::abort_with(
            403,
            "Verify your email address, then sign in again.",
        ));
    }

    let email = email.email_address.to_lowercase();
    let full_name = strip_hidden_characters(
        &[user.first_name, user.last_name]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" "),
    );
    let name = if full_name.trim().is_empty() {
        email.split('@').next().unwrap_or_default().to_owned()
    } else {
        full_name.trim().to_owned()
    };

    Ok(Profile {
        name: name.chars().take(MAX_NAME_CHARS).collect(),
        email,
    })
}
