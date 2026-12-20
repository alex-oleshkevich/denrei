use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::redirect::Policy;
use reqwest::{Client, Url};
use thiserror::Error;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

const BLOCKED_V4: [(Ipv4Addr, u32); 6] = [
    (Ipv4Addr::new(192, 0, 0, 0), 24),
    (Ipv4Addr::new(198, 18, 0, 0), 15),
    (Ipv4Addr::new(240, 0, 0, 0), 4),
    (Ipv4Addr::new(192, 0, 2, 0), 24),
    (Ipv4Addr::new(198, 51, 100, 0), 24),
    (Ipv4Addr::new(203, 0, 113, 0), 24),
];

const BLOCKED_V6: [(Ipv6Addr, u32); 6] = [
    (Ipv6Addr::new(0x64, 0xff9b, 0, 0, 0, 0, 0, 0), 96),
    (Ipv6Addr::new(0x64, 0xff9b, 1, 0, 0, 0, 0, 0), 48),
    (Ipv6Addr::new(0, 0, 0, 0, 0, 0, 0, 0), 96),
    (Ipv6Addr::new(0x2002, 0, 0, 0, 0, 0, 0, 0), 16),
    (Ipv6Addr::new(0x2001, 0, 0, 0, 0, 0, 0, 0), 32),
    (Ipv6Addr::new(0x2001, 0xdb8, 0, 0, 0, 0, 0, 0), 32),
];

#[derive(Debug, Error)]
pub enum UrlRefused {
    #[error("the URL is not valid")]
    Invalid,
    #[error("only https URLs are allowed")]
    NotHttps,
    #[error("the URL must not contain a username or password")]
    UserInfo,
    #[error("an IP address is not a host name")]
    IpLiteral,
    #[error("localhost is not a public host name")]
    Localhost,
}

#[derive(Debug, Error)]
#[error("the host resolves to a private address")]
struct PrivateAddress;

struct PublicAddressesOnly;

impl Resolve for PublicAddressesOnly {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let addresses: Vec<SocketAddr> = tokio::net::lookup_host((name.as_str(), 0)).await?.collect();
            if addresses.iter().any(|address| is_private(address.ip())) {
                return Err(PrivateAddress.into());
            }

            Ok(Box::new(addresses.into_iter()) as Addrs)
        })
    }
}

/// Redirects, proxies and plain http are off. The resolver checks the address the connector uses, but reqwest skips it for IP
/// literals, so call `check_url` on every URL before the first request.
pub fn guarded_client(allow_private_urls: bool) -> reqwest::Result<Client> {
    let builder = Client::builder()
        .https_only(true)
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
    if url.scheme() != "https" {
        return Err(UrlRefused::NotHttps);
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(UrlRefused::UserInfo);
    }

    match (url.host(), url.domain()) {
        (None, _) => Err(UrlRefused::Invalid),
        (Some(_), None) if !allow_private_urls => Err(UrlRefused::IpLiteral),
        (Some(_), Some(domain)) if !allow_private_urls && (domain == "localhost" || domain.ends_with(".localhost")) => {
            Err(UrlRefused::Localhost)
        }
        _ => Ok(()),
    }
}

pub fn is_private(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(address) => is_private_v4(address),
        IpAddr::V6(address) => address
            .to_ipv4_mapped()
            .map_or_else(|| is_private_v6(address), is_private_v4),
    }
}

fn is_private_v4(address: Ipv4Addr) -> bool {
    let [first, second, ..] = address.octets();
    let is_carrier_grade_nat = first == 100 && (64..128).contains(&second);

    address.is_private()
        || address.is_loopback()
        || address.is_link_local()
        || address.is_broadcast()
        || address.is_multicast()
        || first == 0
        || is_carrier_grade_nat
        || BLOCKED_V4
            .iter()
            .any(|&(network, prefix)| u32::from(address) >> (32 - prefix) == u32::from(network) >> (32 - prefix))
}

fn is_private_v6(address: Ipv6Addr) -> bool {
    address.is_loopback()
        || address.is_unspecified()
        || address.is_multicast()
        || address.is_unique_local()
        || address.is_unicast_link_local()
        || BLOCKED_V6
            .iter()
            .any(|&(network, prefix)| u128::from(address) >> (128 - prefix) == u128::from(network) >> (128 - prefix))
}
