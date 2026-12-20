use std::time::Duration;

use denrei_client::guarded::{UrlRefused, check_url, guarded_client, is_private};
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
        "https://127.1",
    ] {
        assert!(
            matches!(check_url(literal, false), Err(UrlRefused::IpLiteral)),
            "{literal}"
        );
    }
}

// A host name must be public: no localhost, no username or password.
// GIVEN the URLs https://LOCALHOST and https://user@mcp.example.com
// WHEN they are checked
// THEN both are refused
#[test]
fn localhost_and_userinfo_are_refused() {
    assert!(matches!(
        check_url("https://LOCALHOST/mcp", false),
        Err(UrlRefused::Localhost)
    ));
    assert!(matches!(
        check_url("https://user@mcp.example.com", true),
        Err(UrlRefused::UserInfo)
    ));
}

// Addresses that are not public internet are refused after DNS.
// GIVEN addresses in the benchmark, documentation, NAT64, 6to4 and reserved ranges
// WHEN they are checked
// THEN each is private, and a public address is not
#[test]
fn reserved_ranges_are_private() {
    for address in [
        "198.18.0.1",
        "192.0.2.7",
        "240.0.0.1",
        "64:ff9b::808:808",
        "2002::1",
        "2001:db8::1",
    ] {
        assert!(is_private(address.parse().unwrap()), "{address}");
    }
    assert!(!is_private("93.184.216.34".parse().unwrap()));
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
