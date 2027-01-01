//! Addresses, requests and certificates for lights. Everything stays on this network, except Home Assistant over https.
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{redirect::Policy, Client, Method, Url};
use ring::digest;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::client::verify_server_cert_signed_by_trust_anchor;
use rustls::crypto::{verify_tls12_signature, verify_tls13_signature, CryptoProvider};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::server::ParsedCertificate;
use rustls::{CertificateError, DigitallySignedStruct, Error, RootCertStore, SignatureScheme};
use serde_json::Value;
use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Large Home Assistant setups list thousands of things.
const MAX_BYTES: usize = 16 << 20;

/// The same one as the updater, so the app needs only one. Marked deprecated for lacking post-quantum keys.
#[allow(deprecated)]
fn provider() -> CryptoProvider {
    rustls::crypto::ring::default_provider()
}

pub fn is_private(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
        IpAddr::V6(ip) => ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local(),
    }
}

/// Finds an address such as `192.168.1.4`, `wled.local` or `localhost:6742`. Only on this network.
pub fn resolve(address: &str, port: u16) -> Result<SocketAddr, String> {
    let address = address.trim().trim_start_matches("http://").trim_start_matches("https://");
    let bad = || String::from("This address isn't valid.");
    let url = Url::parse(&format!("http://{address}")).map_err(|_| bad())?;
    let host = url.host_str().filter(|h| !h.is_empty()).ok_or_else(bad)?;
    // 80 is the default of http, so the address hides it
    let port = url.port().unwrap_or(if address.split('/').next().is_some_and(|a| a.ends_with(":80")) { 80 } else { port });
    let mut found: Vec<_> = (host.trim_matches(['[', ']']), port)
        .to_socket_addrs()
        .map_err(|_| format!("Glint can't find {host} on your network."))?
        .collect();
    found.sort_by_key(SocketAddr::is_ipv6);
    found.into_iter().find(|a| is_private(a.ip())).ok_or_else(|| "Glint only uses lights on your own network.".into())
}

/// Which certificates are good.
pub enum Trust {
    /// The usual ones, straight to this network.
    Web,
    /// The usual ones, on the internet too.
    Internet,
    /// Made for this device alone.
    Device(Arc<DeviceCert>),
}

/// The certificate of a hub. No public authority signs those, so each kind has its own rule. Used for one hub only.
#[derive(Debug)]
pub struct DeviceCert {
    rule: Rule,
    /// What pairing should remember to know the hub again.
    seen: Mutex<Option<String>>,
    refused: Mutex<bool>,
}

#[derive(Debug)]
pub enum Rule {
    /// Exactly the certificate from pairing, by its SHA-256. Without one, pairing accepts what it sees.
    Pinned(Option<String>),
    /// Signed by one of these, and made for the hub with this ID. Without an ID, pairing accepts any hub's.
    Signed(RootCertStore, Option<String>),
}

impl DeviceCert {
    pub fn new(rule: Rule) -> Arc<Self> {
        Arc::new(Self { rule, seen: Mutex::default(), refused: Mutex::default() })
    }
    pub fn seen(&self) -> Option<String> {
        self.seen.lock().ok()?.clone()
    }
    pub fn was_refused(&self) -> bool {
        self.refused.lock().is_ok_and(|r| *r)
    }

    fn check(&self, cert: &CertificateDer, others: &[CertificateDer], now: UnixTime) -> Result<String, Error> {
        let (known, found) = match &self.rule {
            Rule::Pinned(known) => (known, STANDARD.encode(digest::digest(&digest::SHA256, cert))),
            Rule::Signed(roots, known) => {
                let algorithms = provider().signature_verification_algorithms.all;
                verify_server_cert_signed_by_trust_anchor(&ParsedCertificate::try_from(cert)?, roots, others, now, algorithms)?;
                (known, common_name(cert).ok_or(CertificateError::BadEncoding)?)
            }
        };
        match known {
            Some(known) if !known.eq_ignore_ascii_case(&found) => Err(CertificateError::ApplicationVerificationFailure.into()),
            _ => Ok(found),
        }
    }
}

/// The name that a certificate was made for. The first name in it is the signer's. Only for certificates that are
/// already known to be good, since this doesn't check anything.
fn common_name(cert: &[u8]) -> Option<String> {
    const COMMON_NAME: [u8; 5] = [6, 3, 0x55, 4, 3];
    let mut at = cert.windows(5).enumerate().filter(|(_, w)| *w == COMMON_NAME).map(|(i, _)| i + 5);
    let start = at.nth(1)?;
    let len = *cert.get(start + 1)? as usize;
    let name = cert.get(start + 2..start + 2 + len)?;
    String::from_utf8(name.to_vec()).ok().filter(|n| len < 128 && !n.is_empty())
}

impl ServerCertVerifier for DeviceCert {
    fn verify_server_cert(
        &self,
        cert: &CertificateDer<'_>,
        others: &[CertificateDer<'_>],
        _name: &ServerName<'_>,
        _ocsp: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, Error> {
        let found = self.check(cert, others, now);
        if let Ok(mut refused) = self.refused.lock() {
            *refused = found.is_err();
        }
        if let Ok(mut seen) = self.seen.lock() {
            *seen = Some(found?);
        }
        Ok(ServerCertVerified::assertion())
    }
    // Whoever answers must still have the key that belongs to the certificate
    fn verify_tls12_signature(&self, message: &[u8], cert: &CertificateDer<'_>, dss: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, Error> {
        verify_tls12_signature(message, cert, dss, &provider().signature_verification_algorithms)
    }
    fn verify_tls13_signature(&self, message: &[u8], cert: &CertificateDer<'_>, dss: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, Error> {
        verify_tls13_signature(message, cert, dss, &provider().signature_verification_algorithms)
    }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        provider().signature_verification_algorithms.supported_schemes()
    }
}

pub fn client(trust: Trust) -> Result<Client, String> {
    if CryptoProvider::get_default().is_none() {
        let _ = provider().install_default();
    }
    // Another address could be one that isn't allowed
    let mut client = Client::builder().redirect(Policy::none()).timeout(Duration::from_secs(6)).connect_timeout(Duration::from_secs(3));
    if !matches!(trust, Trust::Internet) {
        // A proxy is outside this network
        client = client.no_proxy();
    }
    if let Trust::Device(cert) = trust {
        let tls = rustls::ClientConfig::builder_with_provider(Arc::new(provider()))
            .with_safe_default_protocol_versions()
            .map_err(|e| e.to_string())?
            .dangerous()
            .with_custom_certificate_verifier(cert)
            .with_no_client_auth();
        client = client.tls_backend_preconfigured(tls);
    }
    client.build().map_err(|e| e.to_string())
}

pub struct Answer {
    pub status: u16,
    /// Null when it isn't JSON.
    pub body: Value,
}

impl Answer {
    pub fn is_ok(&self) -> bool {
        (200..300).contains(&self.status)
    }
}

/// Sends a request and waits, so never on the main thread. Errors leave out the address and headers, which can be private.
pub fn ask(client: &Client, method: &str, url: &str, headers: &[(&str, &str)], body: Option<(&str, String)>) -> Result<Answer, String> {
    let method = Method::from_bytes(method.as_bytes()).map_err(|e| e.to_string())?;
    let mut request = client.request(method, url);
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    if let Some((kind, body)) = body {
        request = request.header("Content-Type", kind).body(body);
    }
    let failed = |e: reqwest::Error| e.without_url().to_string();
    tauri::async_runtime::block_on(async {
        let mut response = request.send().await.map_err(failed)?;
        let status = response.status().as_u16();
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(failed)? {
            if bytes.len() + chunk.len() > MAX_BYTES {
                return Err("The answer is too long.".into());
            }
            bytes.extend_from_slice(&chunk);
        }
        Ok(Answer { status, body: serde_json::from_slice(&bytes).unwrap_or_default() })
    })
}

pub fn json(body: &Value) -> Option<(&'static str, String)> {
    Some(("application/json", body.to_string()))
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use rustls::pki_types::PrivateKeyDer;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::mpsc::{channel, Receiver};

    #[derive(Debug)]
    pub struct Request {
        pub method: String,
        pub path: String,
        /// Lowercase names.
        pub head: String,
        pub body: String,
    }

    fn serve<S: Read + Write>(mut stream: S, handler: &dyn Fn(&Request) -> (u16, String)) -> Option<Request> {
        let (mut seen, mut part) = (vec![], [0; 4096]);
        let request = loop {
            let n = stream.read(&mut part).ok().filter(|n| *n > 0)?;
            seen.extend_from_slice(&part[..n]);
            let text = String::from_utf8_lossy(&seen).to_string();
            let Some((head, body)) = text.split_once("\r\n\r\n") else { continue };
            let (first, rest) = head.split_once("\r\n").unwrap_or((head, ""));
            let rest: String = rest.lines().filter_map(|l| l.split_once(':')).map(|(k, v)| format!("{}:{v}\n", k.to_lowercase())).collect();
            let length = rest.lines().find_map(|l| l.strip_prefix("content-length:")).map_or(0, |l| l.trim().parse().unwrap());
            if body.len() >= length {
                let mut words = first.split(' ').map(String::from);
                break Request { method: words.next()?, path: words.next()?, head: rest, body: body.into() };
            }
        };
        let (status, body) = handler(&request);
        let _ = write!(stream, "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
        let _ = stream.flush();
        Some(request)
    }

    /// A web server on this computer. Its requests can be read later.
    pub fn http(handler: impl Fn(&Request) -> (u16, String) + Send + 'static) -> (String, Receiver<Request>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap().to_string();
        let (sent, seen) = channel();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                if let Some(request) = serve(stream, &handler) {
                    let _ = sent.send(request);
                }
            }
        });
        (address, seen)
    }

    /// Made for these tests only.
    pub const ROOT: &str = "MIIBnDCCAUGgAwIBAgIJAJH82tFyXjVqMAoGCCqGSM49BAMCMDAxCzAJBgNVBAYTAk5MMQ0wCwYDVQQKDARUZXN0MRIwEAYDVQQDDAl0ZXN0LXJvb3QwIBcNMjYxMjI3MTcwMDU3WhgPMjA4MTA5MjkxNzAwNTdaMDAxCzAJBgNVBAYTAk5MMQ0wCwYDVQQKDARUZXN0MRIwEAYDVQQDDAl0ZXN0LXJvb3QwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAAQqS5BcGieyzhUKPiB2rv7KF1pE2x/JPaamXnk8IRKEZ5ihZfhv25dmA7SfBj7mo3+tcaPt2VlxMStZ7Rrhtlk2o0IwQDAPBgNVHRMBAf8EBTADAQH/MA4GA1UdDwEB/wQEAwICBDAdBgNVHQ4EFgQUvYkXz5ZcRopkrWEP+/We0L6beaIwCgYIKoZIzj0EAwIDSQAwRgIhAPFW/8dgoozXsZUSvTnHLuLJvVEI5+Knwvc9jMc9nsL3AiEAvH9TgypQPu56opEXb3V/aG3aRjm9lodmg0fNy8ljozQ=";
    const LEAF: &str = "MIIBijCCATCgAwIBAgIBBzAKBggqhkjOPQQDAjAwMQswCQYDVQQGEwJOTDENMAsGA1UECgwEVGVzdDESMBAGA1UEAwwJdGVzdC1yb290MCAXDTI2MTIyNzE3MDA1N1oYDzIwODEwOTI5MTcwMDU3WjA3MQswCQYDVQQGEwJOTDENMAsGA1UECgwEVGVzdDEZMBcGA1UEAwwQMDAxNzg4ZmZmZTEyMzQ1NjBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABOQ7IAM1IaMRm6NdH9UHYqvc5HF2Hcx+E7uSE38O9O0+2c22xt1BLJwEnqglm8sCq5IVjjetAObejaQDneanf6ejMjAwMAwGA1UdEwEB/wQCMAAwCwYDVR0PBAQDAgeAMBMGA1UdJQQMMAoGCCsGAQUFBwMBMAoGCCqGSM49BAMCA0gAMEUCIG8P3AMFJwVVwta2GYqKTt7FqZsOd6ywXUjp/zXtZuVKAiEAuW3C305LLv9GY+9EfD+gq1byh+pJnkfThoaChLD8oRM=";
    const LEAF_KEY: &str = "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQge6qmvBc0SVN6Z/Kkv8N3qMf2t9RDesaFbcyKmJmahw+hRANCAATkOyADNSGjEZujXR/VB2Kr3ORxdh3MfhO7khN/DvTtPtnNtsbdQSycBJ6oJZvLAquSFY43rQDm3o2kA53mp3+n";
    pub const LEAF_NAME: &str = "001788fffe123456";

    pub fn roots() -> RootCertStore {
        let mut roots = RootCertStore::empty();
        roots.add(STANDARD.decode(ROOT).unwrap().into()).unwrap();
        roots
    }

    /// Like `http`, with a certificate that no public authority signed.
    pub fn https(handler: impl Fn(&Request) -> (u16, String) + Send + 'static) -> (String, Receiver<Request>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap().to_string();
        let (sent, seen) = channel();
        let key = PrivateKeyDer::Pkcs8(STANDARD.decode(LEAF_KEY).unwrap().into());
        let config = rustls::ServerConfig::builder_with_provider(Arc::new(provider()))
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(vec![STANDARD.decode(LEAF).unwrap().into()], key)
            .unwrap();
        let config = Arc::new(config);
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let connection = rustls::ServerConnection::new(Arc::clone(&config)).unwrap();
                if let Some(request) = serve(rustls::StreamOwned::new(connection, stream), &handler) {
                    let _ = sent.send(request);
                }
            }
        });
        (address, seen)
    }

    #[test]
    fn only_finds_addresses_on_this_network() {
        for (address, found) in [
            ("127.0.0.1", "127.0.0.1:80"),
            (" http://192.168.1.4:81/x ", "192.168.1.4:81"),
            ("10.0.0.2", "10.0.0.2:80"),
            ("[::1]:5", "[::1]:5"),
        ] {
            assert_eq!(resolve(address, 80).unwrap().to_string(), found);
        }
        assert_eq!(resolve("127.0.0.1:80", 8123).unwrap().port(), 80);
        for bad in ["8.8.8.8", "", "a b", "172.32.0.1:80", "192.168.1.4@8.8.8.8", "[2001:4860:4860::8888]"] {
            assert!(resolve(bad, 80).is_err(), "{bad}");
        }
    }

    #[test]
    fn knows_a_hub_by_its_certificate() {
        let (address, _seen) = https(|_| (200, "{}".into()));
        let get = |rule| {
            let cert = DeviceCert::new(rule);
            let ok = ask(&client(Trust::Device(cert.clone())).unwrap(), "GET", &format!("https://{address}/"), &[], None).is_ok();
            (ok, cert.seen(), cert.was_refused())
        };
        let (ok, pin, _) = get(Rule::Pinned(None));
        assert!(ok && pin.is_some());
        assert!(get(Rule::Pinned(pin)).0);
        assert_eq!(get(Rule::Pinned(Some("other".into()))), (false, None, true));

        assert_eq!(get(Rule::Signed(roots(), None)), (true, Some(LEAF_NAME.into()), false));
        assert!(get(Rule::Signed(roots(), Some(LEAF_NAME.to_uppercase()))).0);
        assert_eq!(get(Rule::Signed(roots(), Some("001788fffe000000".into()))), (false, None, true));
        assert_eq!(get(Rule::Signed(crate::lights::hue::roots().unwrap(), None)), (false, None, true));
        // Other requests in Glint don't accept it
        assert!(ask(&client(Trust::Web).unwrap(), "GET", &format!("https://{address}/"), &[], None).is_err());
    }
}
