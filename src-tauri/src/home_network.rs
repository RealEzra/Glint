//! Which addresses Glint may talk to without encryption.
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use std::net::{IpAddr, SocketAddr, ToSocketAddrs};

/// Why Glint doesn't connect to a name, for `HomeOnly`.
pub const OUTSIDE: &str = "this name only has addresses outside this network";

/// This computer, or an address that only exists inside a home or office network.
pub fn is_private(host: &str) -> bool {
    if host == "localhost" || host.ends_with(".localhost") {
        return true;
    }
    host.trim_matches(['[', ']']).parse().is_ok_and(is_private_ip)
}

fn is_private_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
        IpAddr::V6(ip) => ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local(),
    }
}

/// A name that routers and devices give out, such as `nas` or `navidrome.local`. The internet has no such names, but
/// only looking it up shows where it leads, so connections to these need `HomeOnly`.
pub fn is_home_name(host: &str) -> bool {
    let is_name = !host.is_empty() && !host.starts_with('[') && host.parse::<IpAddr>().is_err();
    is_name && (!host.contains('.') || [".local", ".lan", ".home.arpa", ".internal", ".fritz.box"].iter().any(|end| host.ends_with(end)))
}

/// Looks up names for connections without encryption, and only uses the addresses inside this network. It runs for
/// each connection, so what was checked is also what Glint connects to.
pub struct HomeOnly;

impl Resolve for HomeOnly {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let look = move || (name.as_str(), 0).to_socket_addrs().map(Vec::from_iter);
            let found = tauri::async_runtime::spawn_blocking(look).await??;
            Ok(only_private(found)?)
        })
    }
}

fn only_private(found: Vec<SocketAddr>) -> Result<Addrs, &'static str> {
    let private: Vec<_> = found.iter().copied().filter(|a| is_private_ip(a.ip())).collect();
    if private.is_empty() && !found.is_empty() { Err(OUTSIDE) } else { Ok(Box::new(private.into_iter())) }
}

/// Anything private only leaves this network encrypted. Clients for http addresses also need `HomeOnly`.
pub fn is_safe(url: &reqwest::Url) -> bool {
    match url.scheme() {
        "https" => url.host_str().is_some(),
        "http" => url.host_str().is_some_and(|host| is_private(host) || is_home_name(host)),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_http_only_goes_to_names_from_home() {
        for ok in ["http://nas:4533", "http://navidrome.local", "http://music.lan", "http://localhost:5000", "http://192.168.1.4", "https://example.com"] {
            assert!(is_safe(&ok.parse().unwrap()), "{ok}");
        }
        for bad in ["http://example.com", "http://local.example.com", "http://notlocal.com", "http://8.8.8.8", "http://134744072", "http://[2001:db8::1]"] {
            assert!(!is_safe(&bad.parse().unwrap()), "{bad}");
        }
    }

    #[test]
    fn names_only_lead_to_addresses_in_this_network() {
        let at = |all: &[&str]| only_private(all.iter().map(|a| SocketAddr::new(a.parse().unwrap(), 0)).collect()).map(|found| found.map(|a| a.ip().to_string()).collect::<Vec<_>>());
        assert_eq!(at(&["192.168.1.4", "fd00::4"]).unwrap(), ["192.168.1.4", "fd00::4"]);
        // Routers such as the FRITZ!Box also give out a device's public IPv6 address
        assert_eq!(at(&["2001:db8::1", "192.168.1.4", "8.8.8.8"]).unwrap(), ["192.168.1.4"]);
        assert_eq!(at(&["2001:db8::1"]), Err(OUTSIDE));
        assert_eq!(at(&["::ffff:8.8.8.8"]), Err(OUTSIDE));
        let look = |name: &str| tauri::async_runtime::block_on(HomeOnly.resolve(name.parse().unwrap()));
        assert!(look("localhost").is_ok_and(|mut found| found.all(|a| a.ip().is_loopback())));
    }
}
