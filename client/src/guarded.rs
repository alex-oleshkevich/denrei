use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Arc;

use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::redirect::Policy;
use reqwest::{Client, Url};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum UrlRefused {
    #[error("the URL is not valid")]
    Invalid,
    #[error("only https URLs are allowed")]
    NotHttps,
    #[error("an IP address is not a host name")]
    IpLiteral,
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
    let builder = Client::builder().https_only(true).redirect(Policy::none()).no_proxy();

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
    match (url.host(), url.domain()) {
        (None, _) => Err(UrlRefused::Invalid),
        (Some(_), None) if !allow_private_urls => Err(UrlRefused::IpLiteral),
        _ => Ok(()),
    }
}

fn is_private(address: IpAddr) -> bool {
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
}

fn is_private_v6(address: Ipv6Addr) -> bool {
    address.is_loopback()
        || address.is_unspecified()
        || address.is_multicast()
        || address.is_unique_local()
        || address.is_unicast_link_local()
}
