//! Which of this computer's addresses phones and TVs at home can reach.
use std::net::{Ipv4Addr, UdpSocket};

#[derive(Clone, Debug, Default, PartialEq, serde::Serialize)]
pub struct LanAddress {
    /// What the system calls the adapter, like "Wi-Fi" or "en0".
    name: String,
    ip: String,
}

struct Adapter {
    name: String,
    ip: Ipv4Addr,
    /// Wi-Fi or a cable, not a VPN or a virtual machine.
    real: bool,
    /// Leads to a router. None where the system doesn't say.
    router: Option<bool>,
}

/// All addresses, the best one for other devices first.
#[tauri::command]
pub async fn get_lan_addresses() -> Vec<LanAddress> {
    tauri::async_runtime::spawn_blocking(|| sort(adapters(), internet_address())).await.unwrap_or_default()
}

/// The own addresses on every private network, for questions that go out to all of them.
#[cfg(desktop)]
pub fn private_ips() -> Vec<Ipv4Addr> {
    let mut found: Vec<_> = adapters().into_iter().map(|a| a.ip).filter(Ipv4Addr::is_private).collect();
    found.sort();
    found.dedup();
    found
}

/// The address that leads to the internet. With a VPN on, that's often the VPN's. Nothing is sent.
fn internet_address() -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    match socket.local_addr().ok()?.ip() {
        std::net::IpAddr::V4(ip) => Some(ip),
        _ => None,
    }
}

fn sort(mut found: Vec<Adapter>, internet: Option<Ipv4Addr>) -> Vec<LanAddress> {
    if let Some(ip) = internet.filter(|ip| found.iter().all(|a| a.ip != *ip)) {
        found.push(Adapter { name: "Network".into(), ip, real: false, router: None });
    }
    // Link-local addresses belong to adapters that got none from a router
    found.retain(|a| !a.ip.is_loopback() && !a.ip.is_link_local() && !a.ip.is_unspecified());
    found.sort_by_key(|a| {
        let usual = a.ip.octets()[0] == 192;
        std::cmp::Reverse((a.real && a.ip.is_private(), a.router != Some(false), internet == Some(a.ip), a.ip.is_private(), usual))
    });
    found.into_iter().map(|a| LanAddress { name: a.name, ip: a.ip.to_string() }).collect()
}

/// VPNs and virtual machines whose adapters say they are network cards.
fn sounds_virtual(name: &str) -> bool {
    let name = name.to_lowercase();
    ["virtual", "vpn", "tap-", "tunnel", "wireguard", "wintun", "hyper-v", "vmware", "docker", "tailscale", "zerotier"].iter().any(|word| name.contains(word))
}

#[cfg(windows)]
fn adapters() -> Vec<Adapter> {
    use windows::Win32::NetworkManagement::IpHelper::{
        GAA_FLAG_INCLUDE_GATEWAYS, GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST, GetAdaptersAddresses,
        IF_TYPE_ETHERNET_CSMACD, IF_TYPE_IEEE80211, IP_ADAPTER_ADDRESSES_LH,
    };
    use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;
    use windows::Win32::Networking::WinSock::{AF_INET, SOCKADDR_IN};

    let flags = GAA_FLAG_INCLUDE_GATEWAYS | GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
    let mut size = 32 * 1024u32;
    let mut found = Vec::new();
    // The list can grow between two calls
    for _ in 0..3 {
        let mut buffer = vec![0u64; size.div_ceil(8) as usize];
        let first = buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
        // SAFETY: the buffer has the size it says and is aligned, and everything read below points into it
        unsafe {
            match GetAdaptersAddresses(AF_INET.0.into(), flags, None, Some(first), &mut size) {
                0 => {}
                111 => continue, // ERROR_BUFFER_OVERFLOW, and `size` now says how much it needs
                _ => break,
            }
            let mut next = first;
            while let Some(adapter) = next.as_ref() {
                next = adapter.Next;
                if adapter.OperStatus != IfOperStatusUp {
                    continue;
                }
                let name = adapter.FriendlyName.to_string().unwrap_or_default();
                let about = adapter.Description.to_string().unwrap_or_default();
                let real = matches!(adapter.IfType, IF_TYPE_ETHERNET_CSMACD | IF_TYPE_IEEE80211) && !sounds_virtual(&about) && !sounds_virtual(&name);
                let mut address = adapter.FirstUnicastAddress;
                while let Some(one) = address.as_ref() {
                    address = one.Next;
                    let Some(at) = one.Address.lpSockaddr.as_ref() else { continue };
                    if at.sa_family == AF_INET {
                        let at = &*one.Address.lpSockaddr.cast::<SOCKADDR_IN>();
                        let ip = Ipv4Addr::from(u32::from_be(at.sin_addr.S_un.S_addr));
                        found.push(Adapter { name: name.clone(), ip, real, router: Some(!adapter.FirstGatewayAddress.is_null()) });
                    }
                }
            }
        }
        break;
    }
    found
}

#[cfg(unix)]
fn adapters() -> Vec<Adapter> {
    let mut found = Vec::new();
    let mut first: *mut libc::ifaddrs = std::ptr::null_mut();
    // SAFETY: the list is only read before it's freed, and each pointer is checked first
    unsafe {
        if libc::getifaddrs(&mut first) != 0 {
            return found;
        }
        let mut next = first;
        while let Some(adapter) = next.as_ref() {
            next = adapter.ifa_next;
            let is_up = adapter.ifa_flags & libc::IFF_UP as libc::c_uint != 0;
            let Some(at) = adapter.ifa_addr.as_ref().filter(|at| is_up && i32::from(at.sa_family) == libc::AF_INET) else { continue };
            let at = &*std::ptr::from_ref(at).cast::<libc::sockaddr_in>();
            let name = std::ffi::CStr::from_ptr(adapter.ifa_name).to_string_lossy().into_owned();
            let ip = Ipv4Addr::from(u32::from_be(at.sin_addr.s_addr));
            found.push(Adapter { real: is_real(&name), router: None, name, ip });
        }
        libc::freeifaddrs(first);
    }
    found
}

/// VPNs are called utun on a Mac, and virtual machines bridge.
#[cfg(target_os = "macos")]
fn is_real(name: &str) -> bool {
    name.starts_with("en") && !sounds_virtual(name)
}

/// Only real network cards have a device behind them.
#[cfg(all(unix, not(target_os = "macos")))]
fn is_real(name: &str) -> bool {
    !sounds_virtual(name) && std::path::Path::new("/sys/class/net").join(name).join("device").exists()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn adapter(name: &str, ip: &str, real: bool, router: Option<bool>) -> Adapter {
        Adapter { name: name.into(), ip: ip.parse().unwrap(), real, router }
    }
    fn order(found: Vec<Adapter>, internet: &str) -> Vec<String> {
        sort(found, internet.parse().ok()).into_iter().map(|a| a.name).collect()
    }

    #[test]
    fn a_vpn_or_virtual_machine_never_comes_before_the_home_network() {
        // The VPN takes all traffic, so the way to the internet is its own
        let vpn = |router| adapter("NordLynx", "10.5.0.2", false, router);
        for router in [None, Some(true)] {
            assert_eq!(order(vec![vpn(router), adapter("Wi-Fi", "192.168.1.20", true, router)], "10.5.0.2"), ["Wi-Fi", "NordLynx"]);
        }
        // Virtual networks lead nowhere
        let virtual_switch = adapter("vEthernet", "172.20.0.1", true, Some(false));
        assert_eq!(order(vec![virtual_switch, adapter("Ethernet", "10.0.0.5", true, Some(true))], ""), ["Ethernet", "vEthernet"]);
        // Two real ones: the one in use
        let both = vec![adapter("Ethernet", "192.168.1.5", true, Some(true)), adapter("Wi-Fi", "192.168.1.20", true, Some(true))];
        assert_eq!(order(both, "192.168.1.20"), ["Wi-Fi", "Ethernet"]);
    }

    #[test]
    fn works_without_internet_or_a_list() {
        assert_eq!(order(vec![adapter("Wi-Fi", "192.168.1.20", true, None)], ""), ["Wi-Fi"]);
        assert_eq!(sort(Vec::new(), "192.168.1.20".parse().ok()), [LanAddress { name: "Network".into(), ip: "192.168.1.20".into() }]);
        let useless = vec![adapter("lo", "127.0.0.1", true, None), adapter("Ethernet 2", "169.254.3.4", true, Some(false))];
        assert!(order(useless, "").is_empty());
        assert!(sounds_virtual("TAP-Windows Adapter V9") && sounds_virtual("Hyper-V Virtual Ethernet Adapter"));
        assert!(!sounds_virtual("Intel(R) Wi-Fi 6 AX200 160MHz") && !sounds_virtual("Realtek PCIe GbE Family Controller"));
    }

    #[test]
    fn reads_the_adapters_of_this_computer() {
        let found = adapters();
        assert!(found.iter().all(|a| !a.name.is_empty()));
        assert!(internet_address().is_none_or(|ip| found.iter().any(|a| a.ip == ip)));
    }
}
