use laravel::config::Section;

#[derive(Clone, Section)]
pub struct Github {
    #[env("GITHUB_APP_ID")]
    pub app_id: Option<String>,
    #[env("GITHUB_APP_SLUG")]
    pub slug: Option<String>,
    #[env("GITHUB_APP_PRIVATE_KEY")]
    pub private_key_base64: Option<String>,
    #[env("GITHUB_APP_WEBHOOK_SECRET")]
    pub webhook_secret: Option<String>,
    #[env("GITHUB_APP_CLIENT_ID")]
    pub client_id: Option<String>,
    #[env("GITHUB_APP_CLIENT_SECRET")]
    pub client_secret: Option<String>,
}

impl Github {
    pub fn is_configured(&self) -> bool {
        [
            &self.app_id,
            &self.slug,
            &self.private_key_base64,
            &self.webhook_secret,
            &self.client_id,
            &self.client_secret,
        ]
        .into_iter()
        .all(|value| value.as_ref().is_some_and(|value| !value.trim().is_empty()))
    }
}
