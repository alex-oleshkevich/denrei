use laravel::config::{Env, Section};

use crate::config::auth::AuthMode;

#[derive(Clone, Section)]
pub struct Clerk {
    #[env("CLERK_PUBLISHABLE_KEY")]
    pub publishable_key: Option<String>,
    #[env("CLERK_SECRET_KEY")]
    pub secret_key: Option<String>,
    #[env("CLERK_API_URL")]
    pub api_url: Option<String>,
}

impl Clerk {
    /// The secret key for Clerk's Backend API. Startup already refused a clerk-mode app without it.
    pub fn secret_key(&self) -> laravel::Result<&str> {
        self.secret_key
            .as_deref()
            .ok_or_else(|| laravel::Error::msg("CLERK_SECRET_KEY is not set"))
    }

    /// The base URL of Clerk's Backend API. Startup already refused a clerk-mode app without it.
    pub fn api_url(&self) -> laravel::Result<&str> {
        self.api_url
            .as_deref()
            .ok_or_else(|| laravel::Error::msg("CLERK_API_URL is not set"))
    }
}

/// Clerk mode can't work without its keys, so a missing one stops startup, naming the variable.
pub fn require_keys(env: &Env) {
    if env.get::<AuthMode>("AUTH_MODE") == Some(AuthMode::Clerk) {
        let _: String = env.require("CLERK_PUBLISHABLE_KEY");
        let _: String = env.require("CLERK_SECRET_KEY");
        let _: String = env.require("CLERK_API_URL");
    }
}
