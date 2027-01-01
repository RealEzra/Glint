//! Looks for lights on this network, only when someone presses the button. Hubs answer a short question over
//! multicast DNS (RFC 6762) straight to Glint. LIFX and Govee lights have their own questions.
use super::{govee, lifx, net, openrgb, Kind};
use serde::Serialize;
use std::collections::BTreeMap;
use std::net::{Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::time::{Duration, Instant};

const SERVICES: [(&str, Kind); 4] =
    [("_home-assistant", Kind::Hass), ("_wled", Kind::Wled), ("_hue", Kind::Hue), ("_ihsp", Kind::Dirigera)];
const LISTEN: Duration = Duration::from_secs(3);
const PTR: u16 = 12;
const SRV: u16 = 33;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Found {
    pub kind: Kind,
    pub name: String,
    pub address: String,
}

fn question() -> Vec<u8> {
    let mut out = vec![0, 0, 0, 0, 0, SERVICES.len() as u8, 0, 0, 0, 0, 0, 0];
    for (service, _) in SERVICES {
        for label in [service, "_tcp", "local"] {
            out.push(label.len() as u8);
            out.extend(label.as_bytes());
        }
        // PTR, and please answer this computer only
        out.extend([0, 0, PTR as u8, 0x80, 1]);
    }
    out
}

/// Reads a name, which can point back to an earlier one. Returns where it ends.
fn name(packet: &[u8], mut at: usize) -> Option<(Vec<String>, usize)> {
    let (mut labels, mut end) = (vec![], None);
    for _ in 0..64 {
        let len = *packet.get(at)? as usize;
        if len == 0 {
            return Some((labels, end.unwrap_or(at + 1)));
        }
        if len >= 0xc0 {
            end = end.or(Some(at + 2));
            at = (len & 0x3f) << 8 | *packet.get(at + 1)? as usize;
        } else {
            labels.push(String::from_utf8_lossy(packet.get(at + 1..at + 1 + len)?).into_owned());
            at += len + 1;
        }
    }
    None
}

fn read(packet: &[u8], from: SocketAddr) -> Option<Vec<Found>> {
    let number = |at: usize| packet.get(at..at + 2).map(|b| u16::from_be_bytes([b[0], b[1]]));
    let mut at = 12;
    for _ in 0..number(4)? {
        at = name(packet, at)?.1 + 4;
    }
    let (mut names, mut ports) = (vec![], vec![]);
    for _ in 0..number(6)?.checked_add(number(8)?)?.checked_add(number(10)?)? {
        let (owner, data) = name(packet, at)?;
        let (kind, len) = (number(data)?, number(data + 8)? as usize);
        let body = data + 10;
        if kind == PTR {
            let of = SERVICES.iter().find(|(s, _)| owner.first().is_some_and(|o| o.eq_ignore_ascii_case(s)));
            if let (Some((_, kind)), Some(label)) = (of, name(packet, body)?.0.first()) {
                names.push((*kind, label.clone()));
            }
        } else if kind == SRV {
            ports.push((owner.first()?.clone(), number(body + 4)?));
        }
        at = body + len;
    }
    Some(
        names
            .into_iter()
            .map(|(kind, name)| {
                let port = ports.iter().find(|(n, _)| *n == name).map(|p| p.1).filter(|_| matches!(kind, Kind::Hass | Kind::Wled));
                let mut at = from;
                at.set_port(port.unwrap_or(0));
                let address = if port.is_some() { at.to_string() } else { from.ip().to_string() };
                Found { kind, name: name.chars().take(60).collect(), address }
            })
            .collect(),
    )
}

/// A socket that sends multicast to the network with this address of the computer. Windows and Linux do that for every
/// socket with this address, but a Mac wants to be told.
pub fn socket_on(from: Ipv4Addr) -> std::io::Result<UdpSocket> {
    let socket = UdpSocket::bind((from, 0))?;
    if !from.is_unspecified() {
        socket2::SockRef::from(&socket).set_multicast_if_v4(&from)?;
    }
    Ok(socket)
}

/// Asks on the network with this address of the computer, and listens there.
fn ask(from: Ipv4Addr, group: SocketAddr, time: Duration) -> std::io::Result<Vec<Found>> {
    let socket = socket_on(from)?;
    socket.set_read_timeout(Some(Duration::from_millis(200)))?;
    let start = Instant::now();
    let (mut found, mut asked, mut buffer): (Vec<Found>, _, _) = (vec![], 0, [0; 9000]);
    let mut failed = None;
    while start.elapsed() < time {
        // Asked twice, because Wi-Fi drops multicast easily. A Mac refuses until someone allows it, so that's tried again.
        if asked == 0 || asked == 1 && start.elapsed() > time / 3 {
            match socket.send_to(&question(), group) {
                Ok(_) => asked += 1,
                Err(e) => failed = Some(e),
            }
        }
        let Ok((len, from)) = socket.recv_from(&mut buffer) else { continue };
        for new in read(&buffer[..len], from).filter(|_| net::is_private(from.ip())).unwrap_or_default() {
            if !found.contains(&new) {
                found.push(new);
            }
        }
    }
    match failed {
        Some(e) if asked == 0 => Err(e),
        _ => Ok(found),
    }
}

pub fn find() -> Result<Vec<Found>, String> {
    let mut found = vec![];
    let here = SocketAddr::from((Ipv4Addr::LOCALHOST, openrgb::PORT));
    if TcpStream::connect_timeout(&here, Duration::from_millis(300)).is_ok() {
        found.push(Found { kind: Kind::Openrgb, name: "OpenRGB on this computer".into(), address: here.to_string() });
    }
    let group = SocketAddr::from(([224, 0, 0, 251], 5353));
    // The system sends such questions to one network only, and with a VPN or virtual machines that's often not the
    // one at home. The first is the system's own choice, as a fallback.
    let mut networks = vec![Ipv4Addr::UNSPECIFIED];
    networks.extend(crate::lan_address::private_ips().into_iter().take(8));
    let (hubs, lifx, govee) = std::thread::scope(|s| {
        let hubs: Vec<_> = networks.iter().map(|from| s.spawn(move || ask(*from, group, LISTEN))).collect();
        let lifx: Vec<_> = networks.iter().map(|from| s.spawn(|| lifx::find(*from, lifx::everyone(), LISTEN).unwrap_or_default())).collect();
        let govee = govee::find(&networks, govee::everyone(), LISTEN).unwrap_or_default();
        let hubs = hubs.into_iter().filter_map(|h| h.join().ok()?.ok()).reduce(|all, more| all.into_iter().chain(more).collect());
        let lifx: BTreeMap<SocketAddr, String> = lifx.into_iter().flat_map(|l| l.join().unwrap_or_default()).collect();
        (hubs, lifx, govee)
    });
    found.extend(lifx.into_iter().map(|(at, name)| Found { kind: Kind::Lifx, name, address: at.ip().to_string() }));
    found.extend(govee.into_iter().map(|(at, name)| Found { kind: Kind::Govee, name, address: at.to_string() }));
    match hubs {
        // A hub can answer on more than one network
        Some(more) => {
            for new in more {
                if !found.contains(&new) {
                    found.push(new);
                }
            }
        }
        None if found.is_empty() => return Err("Glint can't search your network. You can still type an address.".into()),
        None => {}
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answer() -> Vec<u8> {
        let mut out = vec![0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 1];
        out.extend(b"\x05_wled\x04_tcp\x05local\0");
        out.extend([0, 12, 0, 1, 0, 0, 0, 10, 0, 7]);
        let instance = out.len() as u8;
        out.extend(b"\x04Desk\xc0\x0c");
        out.extend([0xc0, instance, 0, 33, 0, 1, 0, 0, 0, 10, 0, 7, 0, 0, 0, 0, 0, 81, 0]);
        out
    }

    #[test]
    fn asks_and_reads_answers() {
        let lamp = UdpSocket::bind("127.0.0.1:0").unwrap();
        let group = lamp.local_addr().unwrap();
        std::thread::spawn(move || {
            let mut buffer = [0; 1000];
            while let Ok((len, from)) = lamp.recv_from(&mut buffer) {
                assert_eq!(name(&buffer[..len], 12).unwrap().0, ["_home-assistant", "_tcp", "local"]);
                lamp.send_to(&answer(), from).unwrap();
            }
        });
        let found = ask(Ipv4Addr::UNSPECIFIED, group, Duration::from_millis(600)).unwrap();
        assert_eq!(found, [Found { kind: Kind::Wled, name: "Desk".into(), address: "127.0.0.1:81".into() }]);
    }

    /// What "Find lights" counts on: a question leaves through the network whose address it's sent from. These never
    /// leave this computer.
    #[test]
    fn questions_go_to_the_network_they_are_sent_from() {
        let group = Ipv4Addr::new(239, 255, 71, 76);
        for from in crate::lan_address::private_ips() {
            let ear = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).unwrap();
            ear.join_multicast_v4(&group, &from).unwrap();
            ear.set_read_timeout(Some(Duration::from_secs(1))).unwrap();
            let mouth = socket_on(from).unwrap();
            mouth.set_multicast_ttl_v4(0).unwrap();
            match mouth.send_to(b"hello", (group, ear.local_addr().unwrap().port())) {
                // Since version 15, a Mac says this to programs that nobody allowed to use the network, like tests on GitHub
                Err(e) if cfg!(target_os = "macos") && e.kind() == std::io::ErrorKind::HostUnreachable => continue,
                sent => sent.unwrap(),
            };
            let mut buffer = [0; 10];
            let (len, seen) = ear.recv_from(&mut buffer).unwrap_or_else(|e| panic!("{from}: {e}"));
            assert_eq!((&buffer[..len], seen.ip()), (&b"hello"[..], from.into()));
        }
    }

    #[test]
    fn broken_answers_do_no_harm() {
        let from = "192.168.1.2:5353".parse().unwrap();
        let whole = answer();
        assert_eq!(read(&whole, from).unwrap().len(), 1);
        for len in 0..whole.len() - 1 {
            assert!(read(&whole[..len], from).is_none(), "{len}");
        }
        // A name that points at itself
        assert!(name(&[0xc0, 0], 0).is_none());
    }
}
