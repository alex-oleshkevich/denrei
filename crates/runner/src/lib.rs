pub mod acp;
pub mod agent;
pub mod git;
pub mod mcp;
pub mod options;
mod proxy;
pub mod runner;
pub mod text;
pub mod workspace;

#[expect(
    deprecated,
    reason = "the only ring provider rustls 0.23.48 offers, as the framework installs"
)]
pub fn install_crypto_provider() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}
