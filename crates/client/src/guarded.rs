use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::redirect::Policy;
use reqwest::{Client, Url};
use thiserror::Error;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
// Only the app's dev-dependencies enable this feature, so no release build can reach plain http.
const ALLOW_HTTP: bool = cfg!(feature = "allow-http-for-tests");

#[derive(Debug, Error)]
pub enum UrlRefused {
    #[error("the URL is not valid")]
    Invalid,
    #[error("only https URLs are allowed")]
    NotHttps,
    #[error("the URL points to a private address")]
    NotPublic,
}

struct PublicAddressesOnly;

impl Resolve for PublicAddressesOnly {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let addresses: Vec<SocketAddr> = tokio::net::lookup_host((name.as_str(), 0)).await?.collect();
            if addresses.iter().any(|address| is_private(address.ip())) {
                return Err("the host resolves to a private address".into());
            }

            Ok(Box::new(addresses.into_iter()) as Addrs)
        })
    }
}

/// Redirects, proxies and plain http are off. The resolver checks the address the connector uses, but reqwest skips it for IP
/// literals, so call `check_url` on every URL before the first request.
pub fn guarded_client(allow_private_urls: bool) -> reqwest::Result<Client> {
    let builder = Client::builder()
        .https_only(!ALLOW_HTTP)
        .redirect(Policy::none())
        .no_proxy()
        .connect_timeout(CONNECT_TIMEOUT);

    if allow_private_urls {
        builder.build()
    } else {
        builder.dns_resolver(Arc::new(PublicAddressesOnly)).build()
    }
}

pub fn check_url(url: &str, allow_private_urls: bool) -> Result<(), UrlRefused> {
    let url = Url::parse(url).map_err(|_| UrlRefused::Invalid)?;
    if url.scheme() != "https" && !(ALLOW_HTTP && url.scheme() == "http") {
        return Err(UrlRefused::NotHttps);
    }

    let literal = url
        .host_str()
        .and_then(|host| host.trim_matches(['[', ']']).parse().ok());
    if !allow_private_urls && literal.is_some_and(is_private) {
        return Err(UrlRefused::NotPublic);
    }

    Ok(())
}

pub fn is_private(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(address) => {
            address.is_private()
                || address.is_loopback()
                || address.is_link_local()
                || address.is_unspecified()
                || address.is_multicast()
                || is_special_use(address)
        }
        IpAddr::V6(address) => match address.to_ipv4_mapped().or_else(|| nat64_target(address)) {
            Some(mapped) => is_private(mapped.into()),
            None => {
                address.is_loopback()
                    || address.is_unspecified()
                    || address.is_unique_local()
                    || address.is_unicast_link_local()
                    || address.is_multicast()
                    || is_retired_or_local(address)
            }
        },
    }
}

/// "This network", carrier-grade NAT, IETF protocol assignments, benchmarking, and the reserved range with broadcast.
fn is_special_use(address: Ipv4Addr) -> bool {
    match address.octets() {
        [0, ..] => true,
        [100, second, ..] => (64..128).contains(&second),
        [192, 0, 0, _] => true,
        [198, second, ..] => second == 18 || second == 19,
        [first, ..] => first >= 240,
    }
}

/// The IPv4 address that a gateway reaches for an address in `64:ff9b::/96`.
fn nat64_target(address: Ipv6Addr) -> Option<Ipv4Addr> {
    let [0x64, 0xff9b, 0, 0, 0, 0, high, low] = address.segments() else {
        return None;
    };
    let [a, b] = high.to_be_bytes();
    let [c, d] = low.to_be_bytes();

    Some(Ipv4Addr::new(a, b, c, d))
}

/// Local NAT64, IPv4-compatible, IPv4-translated, Teredo, 6to4 and site-local addresses. The old forms can hold a private
/// IPv4 address, and no public server needs them.
fn is_retired_or_local(address: Ipv6Addr) -> bool {
    matches!(
        address.segments(),
        [0x64, 0xff9b, 1, ..]
            | [0, 0, 0, 0, 0, 0, ..]
            | [0, 0, 0, 0, 0xffff, 0, ..]
            | [0x2001, 0, ..]
            | [0x2002, ..]
            | [0xfec0..=0xfeff, ..]
    )
}
