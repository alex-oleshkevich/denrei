use laravel::config::Section;

#[derive(Debug, Clone, Section)]
pub struct Secrets {
    #[env("SECRETS_ALLOW_PRIVATE_URLS", default = false)]
    pub allow_private_urls: bool,
}
