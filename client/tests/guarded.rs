use std::time::Duration;

use denrei_client::guarded::{UrlRefused, check_url, guarded_client};
use tokio::net::TcpListener;

#[test]
fn only_https_host_names_pass() {
    assert!(check_url("https://mcp.example.com/mcp", false).is_ok());
    assert!(matches!(
        check_url("http://mcp.example.com", false),
        Err(UrlRefused::NotHttps)
    ));
    for literal in [
        "https://127.0.0.1",
        "https://[::1]",
        "https://2130706433",
        "https://0x7f.1",
        "https://169.254.169.254/latest",
    ] {
        assert!(
            matches!(check_url(literal, false), Err(UrlRefused::IpLiteral)),
            "{literal}"
        );
    }
}

#[test]
fn private_urls_can_be_allowed_but_never_http() {
    assert!(check_url("https://10.0.0.5:8443", true).is_ok());
    assert!(matches!(check_url("http://10.0.0.5", true), Err(UrlRefused::NotHttps)));
}

#[tokio::test]
async fn a_name_that_resolves_to_loopback_is_never_contacted() {
    #[expect(deprecated, reason = "the only ring provider rustls 0.23.48 offers")]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let client = guarded_client(false).unwrap();

    let result = client.get(format!("https://localhost:{port}/")).send().await;

    assert!(result.is_err());
    assert!(
        tokio::time::timeout(Duration::from_millis(200), listener.accept())
            .await
            .is_err()
    );
}
