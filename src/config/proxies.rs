use laravel::config::Section;

#[derive(Clone, Section)]
pub struct Proxies {
    /// Unset trusts none, and then `request.ip()` is the proxy's address.
    #[env("TRUSTED_PROXIES", separator = ",")]
    pub trusted: Vec<String>,
}
