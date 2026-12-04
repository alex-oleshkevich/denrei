use laravel::config;
use laravel::config::cors::{Allowed, Cors};
use laravel::time::ToSpan;

#[config::section]
fn cors() -> Cors {
    Cors {
        // No path answers cross-origin requests: the SPA calls `/api` from its own origin, and in none mode any other
        // site could otherwise read the owner's data. Allowed origins will come from the environment once API tokens
        // exist (dn-ylo.12).
        paths: Vec::new(),
        methods: Allowed::Any,
        origins: Allowed::Any,
        origin_patterns: Vec::new(),
        headers: Allowed::Any,
        exposed_headers: Vec::new(),
        max_age: Some(0.seconds().into()),
        credentials: false,
    }
}
