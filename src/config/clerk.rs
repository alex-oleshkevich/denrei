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
    pub fn secret_key(&self) -> laravel::Result<&str> {
        self.secret_key
            .as_deref()
            .ok_or_else(|| laravel::Error::msg("CLERK_SECRET_KEY is not set"))
    }

    pub fn api_url(&self) -> laravel::Result<&str> {
        self.api_url
            .as_deref()
            .ok_or_else(|| laravel::Error::msg("CLERK_API_URL is not set"))
    }
}

pub fn require_keys(env: &Env) {
    if env.get::<AuthMode>("AUTH_MODE") == Some(AuthMode::Clerk) {
        let _: String = env.require("CLERK_PUBLISHABLE_KEY");
        let _: String = env.require("CLERK_SECRET_KEY");
        let _: String = env.require("CLERK_API_URL");
    }
}
