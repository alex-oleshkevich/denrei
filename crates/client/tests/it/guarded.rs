use std::time::Duration;

use denrei_client::guarded::{UrlRefused, check_url, guarded_client, is_private};
use tokio::net::TcpListener;

// GIVEN URLs, addresses and a name that resolves to loopback
// WHEN they are checked
// THEN only public https URLs pass, and the loopback name is never contacted
#[tokio::test]
async fn only_public_https_urls_pass() {
    assert!(check_url("https://mcp.example.com/mcp", false).is_ok());
    assert!(check_url("https://93.184.216.34", false).is_ok());
    assert!(check_url("https://10.0.0.5:8443", true).is_ok());
    // The app's tests enable plain http, and cargo unifies that feature across the workspace.
    if !cfg!(feature = "allow-http-for-tests") {
        assert!(matches!(
            check_url("http://mcp.example.com", true),
            Err(UrlRefused::NotHttps)
        ));
    }
    for literal in ["https://10.0.0.5", "https://[::1]", "https://169.254.169.254/latest"] {
        assert!(
            matches!(check_url(literal, false), Err(UrlRefused::NotPublic)),
            "{literal}"
        );
    }
    for address in [
        "::ffff:10.0.0.1",
        "100.64.0.1",
        "192.0.0.8",
        "198.19.0.1",
        "224.0.0.1",
        "255.255.255.255",
        "ff02::1",
        "64:ff9b::a00:1",
        "64:ff9b:1::1",
        "0.0.0.1",
        "::7f00:1",
        "::ffff:0:7f00:1",
        "2001::1",
        "2002:7f00:1::",
        "fec0::1",
    ] {
        assert!(is_private(address.parse().unwrap()), "{address}");
    }
    for address in ["100.128.0.1", "198.20.0.1", "64:ff9b::5db8:d822"] {
        assert!(!is_private(address.parse().unwrap()), "{address}");
    }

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
