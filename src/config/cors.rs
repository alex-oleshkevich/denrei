use laravel::config;
use laravel::config::cors::{Allowed, Cors};
use laravel::http::header::HeaderName;
use laravel::time::ToSpan;

#[config::section]
fn cors() -> Cors {
    Cors {
        // `/api` answers no cross-origin request: in none mode any other site could otherwise read the owner's data.
        paths: vec![".well-known/*".to_owned(), "oauth/*".to_owned(), "mcp".to_owned()],
        methods: Allowed::Any,
        origins: Allowed::Any,
        origin_patterns: Vec::new(),
        headers: Allowed::only(["authorization", "content-type", "mcp-protocol-version"]),
        exposed_headers: vec![HeaderName::from_static("www-authenticate")],
        max_age: Some(0.seconds().into()),
        credentials: false,
    }
}
