use std::net::{IpAddr, SocketAddr};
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
            address.is_private() || address.is_loopback() || address.is_link_local() || address.is_unspecified()
        }
        IpAddr::V6(address) => match address.to_ipv4_mapped() {
            Some(mapped) => is_private(mapped.into()),
            None => {
                address.is_loopback()
                    || address.is_unspecified()
                    || address.is_unique_local()
                    || address.is_unicast_link_local()
            }
        },
    }
}
