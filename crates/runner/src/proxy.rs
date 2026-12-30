use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::io;
use std::pin::Pin;
use std::sync::{Arc, OnceLock, RwLock};
use std::time::{Duration, SystemTime};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use denrei_client::guarded::guarded_client;
use denrei_client::{Body, Client};
use hyper::body::Incoming;
use hyper::header::{AUTHORIZATION, CONNECTION, CONTENT_TYPE, HOST, HeaderMap, HeaderValue};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::upgrade;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use rcgen::{
    BasicConstraints, CertificateParams, CertifiedIssuer, DnType, ExtendedKeyUsagePurpose, IsCa, KeyPair,
    KeyUsagePurpose,
};
use rustls::ServerConfig;
use rustls::pki_types::PrivatePkcs8KeyDer;
use tokio::io::copy_bidirectional;
use tokio::net::{TcpListener, TcpStream};
use tokio::task::{JoinHandle, JoinSet};
use tokio::time::timeout;
use tokio_rustls::TlsAcceptor;

const MAX_GRANTS: usize = 256;
const MAX_CONNECTIONS: usize = 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const HTTPS_PORT: u16 = 443;
const DAY: Duration = Duration::from_secs(86_400);
const CERTIFICATE_LIFETIME: Duration = Duration::from_secs(364 * 86_400);
const PLACEHOLDER_BYTES: usize = 16;
const PLACEHOLDER_PREFIX: &str = "denrei_secret_";

type Error = Box<dyn std::error::Error + Send + Sync>;
pub(crate) type Resolver =
    Arc<dyn Fn(String, String) -> Pin<Box<dyn Future<Output = Result<String, Failure>> + Send>> + Send + Sync>;

#[derive(Debug)]
pub(crate) enum Failure {
    Denied,
    Upstream,
}

impl Failure {
    fn response(self) -> Response<Body> {
        let (status, reason) = match self {
            Self::Denied => (StatusCode::FORBIDDEN, "access denied"),
            Self::Upstream => (StatusCode::BAD_GATEWAY, "upstream failed"),
        };
        let mut response = Response::new(Body::from(reason));
        *response.status_mut() = status;
        response
            .headers_mut()
            .insert(CONTENT_TYPE, HeaderValue::from_static("text/plain"));
        response
    }
}

pub(crate) struct Proxy {
    pub(crate) url: String,
    pub(crate) ca_pem: String,
    state: Arc<State>,
    task: JoinHandle<()>,
}

struct State {
    issuer: CertifiedIssuer<'static, KeyPair>,
    issued_at: SystemTime,
    client: Client,
    resolve: Resolver,
    hosts: RwLock<HashSet<String>>,
    grants: RwLock<HashMap<String, Grant>>,
}

enum Tunnel {
    Passthrough(TcpStream),
    Intercept(String, TlsAcceptor),
}

struct Grant {
    name: String,
    hosts: Vec<String>,
}

impl Proxy {
    pub(crate) async fn start(resolve: Resolver) -> io::Result<Self> {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
        let url = format!("http://{}", listener.local_addr()?);
        let issued_at = SystemTime::now();
        let mut params = certificate_params(CertificateParams::default(), issued_at);
        params.is_ca = IsCa::Ca(BasicConstraints::Constrained(0));
        params.key_usages = vec![KeyUsagePurpose::KeyCertSign, KeyUsagePurpose::CrlSign];
        params.distinguished_name.push(DnType::CommonName, "Denrei session CA");
        let key = KeyPair::generate().map_err(io::Error::other)?;
        let issuer = CertifiedIssuer::self_signed(params, key).map_err(io::Error::other)?;
        let ca_pem = issuer.pem();
        let state = Arc::new(State {
            issuer,
            issued_at,
            client: guarded_client(false).map_err(io::Error::other)?,
            resolve,
            hosts: RwLock::default(),
            grants: RwLock::default(),
        });
        let task = tokio::spawn(Arc::clone(&state).serve(listener));
        Ok(Self {
            url,
            ca_pem,
            state,
            task,
        })
    }

    pub(crate) fn register(&self, name: String, hosts: Vec<String>) -> io::Result<String> {
        let mut grants = self
            .state
            .grants
            .write()
            .map_err(|_| io::Error::other("proxy closed"))?;
        if let Some((token, _)) = grants
            .iter()
            .find(|(_, grant)| grant.name == name && grant.hosts == hosts)
        {
            return Ok(token.clone());
        }
        if grants.len() >= MAX_GRANTS {
            return Err(io::Error::other("too many proxy secrets"));
        }
        let mut random = [0; PLACEHOLDER_BYTES];
        rustls::crypto::CryptoProvider::get_default()
            .ok_or_else(|| io::Error::other("missing TLS provider"))?
            .secure_random
            .fill(&mut random)
            .map_err(|_| io::Error::other("cannot generate placeholder"))?;
        let token = format!("{PLACEHOLDER_PREFIX}{:032x}", u128::from_be_bytes(random));
        grants.insert(token.clone(), Grant { name, hosts });
        Ok(token)
    }

    pub(crate) fn set_hosts<'a>(&self, hosts: impl IntoIterator<Item = &'a str>) -> io::Result<()> {
        let hosts = hosts.into_iter().map(str::to_owned).collect();
        *self.state.hosts.write().map_err(|_| io::Error::other("proxy closed"))? = hosts;
        Ok(())
    }
}

impl Drop for Proxy {
    fn drop(&mut self) {
        self.task.abort();
    }
}

fn target(request: &Request<Incoming>) -> Option<(&str, u16)> {
    let authority = request.uri().authority()?;
    if request.method() != Method::CONNECT
        || request.uri().path_and_query().is_some()
        || authority.as_str().contains('@')
    {
        return None;
    }
    Some((authority.host().trim_matches(['[', ']']), authority.port_u16()?))
}

fn certificate_params(mut params: CertificateParams, issued_at: SystemTime) -> CertificateParams {
    params.not_before = (issued_at - DAY).into();
    params.not_after = (issued_at + CERTIFICATE_LIFETIME).into();
    params.use_authority_key_identifier_extension = true;
    params
}

fn matches_host(headers: &HeaderMap, host: &str) -> bool {
    let mut values = headers.get_all(HOST).iter();
    values
        .next()
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.strip_suffix(":443").unwrap_or(value).eq_ignore_ascii_case(host))
        && values.next().is_none()
}

impl State {
    async fn serve(self: Arc<Self>, listener: TcpListener) {
        let mut connections = JoinSet::new();
        loop {
            tokio::select! {
                accepted = listener.accept(), if connections.len() < MAX_CONNECTIONS => {
                    let Ok((stream, _)) = accepted else { break };
                    let state = Arc::clone(&self);
                    connections.spawn(async move {
                        let _ = state.connect(stream).await;
                    });
                }
                _ = connections.join_next(), if !connections.is_empty() => {}
            }
        }
    }

    async fn connect(&self, stream: TcpStream) -> Result<(), Error> {
        let tunnel = OnceLock::new();
        let service = service_fn(|mut request| {
            let tunnel = &tunnel;
            async move {
                let response = match target(&request) {
                    Some((host, port)) => match self.open(host, port).await {
                        Ok(destination) => {
                            let _ = tunnel.set((destination, upgrade::on(&mut request)));
                            Response::new(Body::from(""))
                        }
                        Err(_) => Failure::Upstream.response(),
                    },
                    None => Failure::Denied.response(),
                };
                Ok::<_, io::Error>(response)
            }
        });
        let connection = http1::Builder::new()
            .keep_alive(false)
            .serve_connection(TokioIo::new(stream), service)
            .with_upgrades();
        timeout(CONNECT_TIMEOUT * 2, connection).await??;
        if let Some((destination, upgrade)) = tunnel.into_inner() {
            let mut stream = TokioIo::new(upgrade.await?);
            match destination {
                Tunnel::Passthrough(mut upstream) => {
                    copy_bidirectional(&mut stream, &mut upstream).await?;
                }
                Tunnel::Intercept(host, acceptor) => self.intercept(&host, acceptor, stream).await?,
            }
        }
        Ok(())
    }

    async fn open(&self, host: &str, port: u16) -> Result<Tunnel, Error> {
        let intercept = port == HTTPS_PORT && {
            let host = host.to_ascii_lowercase();
            self.hosts.read().map_err(|_| "proxy closed")?.contains(&host)
                || self
                    .grants
                    .read()
                    .map_err(|_| "proxy closed")?
                    .values()
                    .any(|grant| grant.hosts.contains(&host))
        };
        if !intercept {
            let upstream = timeout(CONNECT_TIMEOUT, TcpStream::connect((host, port))).await??;
            return Ok(Tunnel::Passthrough(upstream));
        }

        let host = host.to_ascii_lowercase();
        let mut params = certificate_params(CertificateParams::new(vec![host.clone()])?, self.issued_at);
        params.distinguished_name.push(DnType::CommonName, &host);
        params.is_ca = IsCa::ExplicitNoCa;
        params.key_usages = vec![KeyUsagePurpose::DigitalSignature];
        params.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth];
        let key = KeyPair::generate()?;
        let certificate = params.signed_by(&key, &self.issuer)?;
        let config = ServerConfig::builder().with_no_client_auth().with_single_cert(
            vec![certificate.der().clone()],
            PrivatePkcs8KeyDer::from(key.serialize_der()).into(),
        )?;
        Ok(Tunnel::Intercept(host, TlsAcceptor::from(Arc::new(config))))
    }

    async fn intercept(
        &self,
        host: &str,
        acceptor: TlsAcceptor,
        stream: TokioIo<upgrade::Upgraded>,
    ) -> Result<(), Error> {
        let tls = timeout(CONNECT_TIMEOUT, acceptor.accept(stream)).await??;
        let matches_sni = tls
            .get_ref()
            .1
            .server_name()
            .is_some_and(|sni| host.eq_ignore_ascii_case(sni));
        let service = service_fn(|request| async {
            let response = if matches_sni {
                self.forward(host, request).await
            } else {
                Err(Failure::Denied)
            };
            Ok::<_, io::Error>(response.unwrap_or_else(Failure::response))
        });
        http1::Builder::new()
            .serve_connection(TokioIo::new(tls), service)
            .await?;
        Ok(())
    }

    async fn forward(&self, host: &str, request: Request<Incoming>) -> Result<Response<Body>, Failure> {
        let (mut parts, incoming) = request.into_parts();
        if !matches_host(&parts.headers, host) || parts.uri.authority().is_some() || !parts.uri.path().starts_with('/')
        {
            return Err(Failure::Denied);
        }
        let url = url::Url::parse(&format!("https://{host}{}", parts.uri)).map_err(|_| Failure::Denied)?;
        if url.host_str() != Some(host) {
            return Err(Failure::Denied);
        }
        self.authorize(host, &mut parts.headers).await?;
        strip_hop_headers(&mut parts.headers);
        let upstream = self
            .client
            .request(parts.method, url)
            .headers(parts.headers)
            .body(Body::wrap(incoming))
            .send()
            .await
            .map_err(|_| Failure::Upstream)?;
        let mut response = Response::from(upstream);
        *response.version_mut() = parts.version;
        strip_hop_headers(response.headers_mut());
        Ok(response)
    }

    async fn authorize(&self, host: &str, headers: &mut HeaderMap) -> Result<(), Failure> {
        for (header, value) in headers {
            let bytes = value.as_bytes();
            let replaced = if header == AUTHORIZATION
                && let Some(prefix) = bytes.get(..6)
                && prefix.eq_ignore_ascii_case(b"Basic ")
            {
                match STANDARD.decode(bytes[6..].trim_ascii_start()) {
                    Ok(decoded) => self.replace(host, &decoded).await?.map(|decoded| {
                        let mut encoded = String::from("Basic ");
                        STANDARD.encode_string(decoded, &mut encoded);
                        encoded.into_bytes()
                    }),
                    Err(_) if placeholder_start(bytes).is_some() => return Err(Failure::Denied),
                    Err(_) => None,
                }
            } else {
                self.replace(host, bytes).await?
            };
            if let Some(replaced) = replaced {
                *value = HeaderValue::from_bytes(&replaced).map_err(|_| Failure::Denied)?;
                value.set_sensitive(true);
            }
        }
        Ok(())
    }

    async fn replace(&self, host: &str, mut input: &[u8]) -> Result<Option<Vec<u8>>, Failure> {
        let mut output = None;
        while let Some(start) = placeholder_start(input) {
            let end = start + PLACEHOLDER_PREFIX.len() + PLACEHOLDER_BYTES * 2;
            let token = input
                .get(start..end)
                .and_then(|bytes| std::str::from_utf8(bytes).ok())
                .ok_or(Failure::Denied)?;
            let name = self
                .grants
                .read()
                .map_err(|_| Failure::Upstream)?
                .get(token)
                .filter(|grant| grant.hosts.iter().any(|allowed| allowed == host))
                .ok_or(Failure::Denied)?
                .name
                .clone();
            let secret = (self.resolve)(name, host.to_owned()).await?;
            let output = output.get_or_insert_with(Vec::new);
            output.extend_from_slice(&input[..start]);
            output.extend_from_slice(secret.as_bytes());
            input = &input[end..];
        }
        if let Some(output) = &mut output {
            output.extend_from_slice(input);
        }
        Ok(output)
    }
}

fn placeholder_start(bytes: &[u8]) -> Option<usize> {
    bytes
        .windows(PLACEHOLDER_PREFIX.len())
        .position(|part| part == PLACEHOLDER_PREFIX.as_bytes())
}

fn strip_hop_headers(headers: &mut HeaderMap) {
    let connections = headers.get_all(CONNECTION).iter().cloned().collect::<Vec<_>>();
    headers.remove(CONNECTION);
    for value in connections {
        if let Ok(value) = value.to_str() {
            for header in value.split(',') {
                headers.remove(header.trim());
            }
        }
    }
    for header in [
        "transfer-encoding",
        "upgrade",
        "proxy-authorization",
        "proxy-connection",
        "te",
        "trailer",
        "keep-alive",
    ] {
        headers.remove(header);
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    use base64::Engine;
    use base64::engine::general_purpose::STANDARD;
    use hyper::header::{AUTHORIZATION, HeaderMap};
    use rustls::pki_types::CertificateDer;
    use rustls::pki_types::pem::PemObject;
    use rustls::{ClientConfig, RootCertStore};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::{TcpListener, TcpStream};
    use tokio::time::timeout;
    use tokio_rustls::TlsConnector;

    use super::{CONNECT_TIMEOUT, Error, Failure, Proxy};

    #[tokio::test]
    async fn placeholders_require_the_issuing_session_and_allowed_host() -> Result<(), Error> {
        crate::install_crypto_provider();
        let resolver: super::Resolver = Arc::new(|_, _| Box::pin(async { Ok("resolved".into()) }));
        let proxy = Proxy::start(Arc::clone(&resolver)).await?;
        let other = Proxy::start(resolver).await?;
        let host = "api.example.org";
        let token = proxy.register("key".into(), vec![host.into()])?;
        let mut headers = HeaderMap::new();
        headers.insert("dd-api-key", format!("prefix={token};suffix").parse()?);
        headers.insert(
            AUTHORIZATION,
            format!("Basic {}", STANDARD.encode(format!("user:{token}"))).parse()?,
        );

        assert!(other.state.authorize(host, &mut headers).await.is_err());
        assert!(proxy.state.authorize("other.example.org", &mut headers).await.is_err());
        assert!(proxy.state.authorize(host, &mut headers).await.is_ok());
        assert_eq!(headers["dd-api-key"], "prefix=resolved;suffix");
        assert_eq!(
            headers[AUTHORIZATION],
            format!("Basic {}", STANDARD.encode("user:resolved"))
        );
        Ok(())
    }

    #[tokio::test]
    async fn connect_without_host_reaches_a_private_non_https_port() -> Result<(), Error> {
        crate::install_crypto_provider();
        let proxy = Proxy::start(Arc::new(|_, _| Box::pin(async { Err(Failure::Denied) }))).await?;
        let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
        let address = listener.local_addr()?;

        timeout(CONNECT_TIMEOUT, async {
            let mut socket = TcpStream::connect(proxy.url.trim_start_matches("http://")).await?;
            socket
                .write_all(format!("CONNECT {address} HTTP/1.0\r\n\r\n").as_bytes())
                .await?;
            let (mut upstream, _) = listener.accept().await?;
            let mut reply = Vec::new();
            while !reply.ends_with(b"\r\n\r\n") {
                reply.push(socket.read_u8().await?);
            }
            assert!(reply.starts_with(b"HTTP/1.0 200"));
            upstream.write_all(b"connected").await?;
            let mut data = [0; 9];
            socket.read_exact(&mut data).await?;
            assert_eq!(&data, b"connected");
            Ok::<_, Error>(())
        })
        .await??;
        Ok(())
    }

    #[tokio::test]
    async fn revoked_grant_fails_inside_authenticated_tls_tunnel() -> Result<(), Error> {
        crate::install_crypto_provider();
        let calls = Arc::new(AtomicUsize::new(0));
        let count = Arc::clone(&calls);
        let proxy = Proxy::start(Arc::new(move |_, _| {
            count.fetch_add(1, Ordering::Relaxed);
            Box::pin(async { Err(Failure::Denied) })
        }))
        .await?;
        proxy.set_hosts(["api.example.org"])?;
        let mut roots = RootCertStore::empty();
        roots.add(CertificateDer::from_pem_slice(proxy.ca_pem.as_bytes())?)?;
        let config = ClientConfig::builder()
            .with_root_certificates(roots)
            .with_no_client_auth();
        let connector = TlsConnector::from(Arc::new(config));

        timeout(CONNECT_TIMEOUT, async {
            let mut socket = TcpStream::connect(proxy.url.trim_start_matches("http://")).await?;
            socket
                .write_all(b"CONNECT api.example.org:443 HTTP/1.1\r\nHost: api.example.org:443\r\n\r\n")
                .await?;
            let mut reply = Vec::new();
            while !reply.ends_with(b"\r\n\r\n") {
                reply.push(socket.read_u8().await?);
            }
            assert!(reply.starts_with(b"HTTP/1.1 200"));
            let mut tls = connector.connect("api.example.org".try_into()?, socket).await?;
            let token = proxy.register("key".into(), vec!["api.example.org".into()])?;
            let request = format!(
                "GET / HTTP/1.1\r\nHost: api.example.org\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n"
            );
            tls.write_all(request.as_bytes()).await?;
            let mut reply = String::new();
            tls.read_to_string(&mut reply).await?;
            assert!(reply.starts_with("HTTP/1.1 403"));
            assert!(reply.ends_with("\r\n\r\naccess denied"));
            assert_eq!(calls.load(Ordering::Relaxed), 1);
            Ok::<_, Error>(())
        })
        .await?
    }
}
