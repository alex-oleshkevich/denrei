//! Clerk mode: turns a Clerk session token into one of our users. Clerk supplies identity only; workspaces stay ours.

use jsonwebtoken::jwk::JwkSet;
use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode, decode_header};
use laravel::cache;
use laravel::http::client;
use laravel::model::create;
use laravel::prelude::*;
use serde::Deserialize;

use crate::config::clerk::Clerk;
use crate::models::User;

const CLERK_TIMEOUT_SECONDS: i64 = 5;
const JWKS_CACHE_KEY: &str = "clerk:jwks";
const JWKS_CACHE_MINUTES: i64 = 10;
const JWKS_REFETCHED_CACHE_KEY: &str = "clerk:jwks:refetched";
// Anyone can send a token with a made-up `kid`, so this caps how often that can make us call Clerk.
const JWKS_REFETCH_COOLDOWN_SECONDS: i64 = 30;
const MAX_NAME_CHARS: usize = 100;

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
}

/// The user a valid Clerk session token belongs to, created on first sight. `None` means the token is not acceptable.
pub async fn user(token: &str, clerk: &Clerk, request_origin: &str) -> laravel::Result<Option<User>> {
    let Some(subject) = verified_subject(token, clerk, request_origin).await? else {
        return Ok(None);
    };

    if let Some(user) = User::first_where(User::external_id.eq(subject.as_str())).await? {
        return Ok(Some(user));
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

    Ok(Some(user))
}

/// The token's `sub` when its signature, expiry, not-before and authorized party all check out. There is no `iss`
/// check: the key comes from our own instance's JWKS, so only our instance can have signed the token.
async fn verified_subject(token: &str, clerk: &Clerk, request_origin: &str) -> laravel::Result<Option<String>> {
    let Some(key_id) = decode_header(token).ok().and_then(|header| header.kid) else {
        return Ok(None);
    };
    let mut keys = jwks(clerk).await?;

    // Clerk rotated its signing key: the cached set doesn't know this `kid` yet. `add` is atomic, so
    // concurrent requests can't all refetch.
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
    // Clerk session tokens carry no `aud`; `azp` below is the audience check.
    validation.validate_aud = false;

    let Ok(token) = decode::<Claims>(token, &key, &validation) else {
        return Ok(None);
    };
    let claims = token.claims;

    // Only a token minted for the origin this request was made to is accepted, so another app on the same Clerk
    // instance can't sign in here. The framework has already checked that origin's host against APP_URL.
    Ok((claims.azp.as_deref() == Some(request_origin)).then_some(claims.sub))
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

struct Profile {
    name: String,
    email: String,
}

/// Reads the name and email from Clerk's Backend API, because the session token carries neither.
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
        .ok_or_else(|| laravel::Error::msg("the Clerk user has no email address"))?
        .email_address
        .to_lowercase();
    let full_name = [user.first_name, user.last_name]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" ");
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
