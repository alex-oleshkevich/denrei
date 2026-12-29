#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

mod common;
#[path = "../../../client/tests/it/common/fake_http.rs"]
mod fake_http;
#[path = "../../../client/tests/it/common/fake_mcp.rs"]
mod fake_mcp;

mod acp;
mod connect;
mod git;
mod login;
mod options;
mod text;
mod workspace;
