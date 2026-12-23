#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

#[path = "common/fake_http.rs"]
mod fake_http;

mod guarded;
mod login;
mod protocol;
