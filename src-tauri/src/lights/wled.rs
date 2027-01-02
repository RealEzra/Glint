//! LED strips and bulbs that run WLED. The colors go over UDP, and WLED returns to its own look by itself
//! when they stop: https://kno.wled.ge/interfaces/udp-realtime/
//! They would also light up a strip that is off, so Glint asks whether it's on. WLED only counts what people do
//! as on or off, never these colors.
use super::{net, Output, Part, Probed, Rgb};
use reqwest::Client;
use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

/// Seconds after the last colors until WLED takes over again.
const TIMEOUT: u8 = 2;
const DRGB: u8 = 2;
const DNRGB: u8 = 4;
/// The most LEDs in one packet of each kind.
const DRGB_MAX: usize = 490;
const DNRGB_MAX: usize = 489;
const MAX_LEDS: usize = 4096;
/// The colors themselves don't say whether they arrive. After this many questions without an answer, nobody is there.
const LOST_AFTER: u32 = 3;
const LOOK_EVERY: Duration = Duration::from_millis(if cfg!(test) { 100 } else { 3000 });

struct Info {
    name: String,
    leds: usize,
    port: u16,
}

fn info(address: &str) -> Result<Info, String> {
    let at = net::resolve(address, 80)?;
    let client = net::client(net::Trust::Web)?;
    let answer = net::ask(&client, "GET", &format!("http://{at}/json/info"), &[], None).map_err(|_| "Glint can't reach WLED at this address.")?;
    let leds = answer.body["leds"]["count"].as_u64().filter(|_| answer.is_ok() && answer.body["ver"].is_string());
    Ok(Info {
        leds: leds.ok_or("This address isn't a WLED light.")? as usize,
        name: answer.body["name"].as_str().unwrap_or("WLED").into(),
        port: answer.body["udpport"].as_u64().and_then(|p| p.try_into().ok()).filter(|p| *p != 0).unwrap_or(21324),
    })
}

pub fn probe(address: &str) -> Result<Probed, String> {
    let info = info(address)?;
    Ok(Probed { parts: vec![Part { id: "all".into(), name: info.name.clone(), leds: info.leds, note: String::new() }], name: info.name })
}

/// None when WLED doesn't say, and an error when it doesn't answer at all.
fn is_on(client: &Client, at: SocketAddr) -> Result<Option<bool>, String> {
    let answer = net::ask(client, "GET", &format!("http://{at}/json/state"), &[], None)?;
    Ok(answer.body["on"].as_bool().filter(|_| answer.is_ok()))
}

struct Switch {
    on: AtomicBool,
    missed: AtomicU32,
}

/// Keeps looking whether it's on, on a thread of its own, for as long as the light is in use.
fn follow_switch(at: SocketAddr) -> Result<Arc<Switch>, String> {
    let client = net::client(net::Trust::Web)?;
    // One that never says is used like one that is on
    let on = is_on(&client, at).ok().flatten().unwrap_or(true);
    let switch = Arc::new(Switch { on: on.into(), missed: 0.into() });
    let theirs = Arc::downgrade(&switch);
    std::thread::spawn(move || loop {
        std::thread::sleep(LOOK_EVERY);
        if theirs.strong_count() == 0 {
            return;
        }
        let now = is_on(&client, at);
        let Some(switch) = theirs.upgrade() else { return };
        // Without an answer, the last one still counts, so a lost request doesn't light up a strip that is off
        match now {
            Ok(now) => {
                switch.missed.store(0, Ordering::Relaxed);
                if let Some(now) = now {
                    switch.on.store(now, Ordering::Relaxed);
                }
            }
            Err(_) => {
                switch.missed.fetch_add(1, Ordering::Relaxed);
            }
        }
    });
    Ok(switch)
}

pub struct Wled {
    socket: UdpSocket,
    leds: usize,
    switch: Arc<Switch>,
}

pub fn open(address: &str) -> Result<Wled, String> {
    let info = info(address)?;
    let mut at = net::resolve(address, 80)?;
    let switch = follow_switch(at)?;
    at.set_port(info.port);
    let socket = UdpSocket::bind(if at.is_ipv4() { "0.0.0.0:0" } else { "[::]:0" })
        .and_then(|s| s.connect(at).and_then(|()| s.set_nonblocking(true)).map(|()| s))
        .map_err(|e| e.to_string())?;
    Ok(Wled { socket, leds: info.leds.clamp(1, MAX_LEDS), switch })
}

fn packets(colors: &[Rgb], timeout: u8) -> Vec<Vec<u8>> {
    let bytes = |colors: &[Rgb]| colors.iter().flat_map(|c| c.map(|v| (v * 255.0).round() as u8)).collect::<Vec<_>>();
    if colors.len() <= DRGB_MAX {
        return vec![[vec![DRGB, timeout], bytes(colors)].concat()];
    }
    colors
        .chunks(DNRGB_MAX)
        .enumerate()
        .map(|(i, chunk)| {
            let [high, low] = ((i * DNRGB_MAX) as u16).to_be_bytes();
            [vec![DNRGB, timeout, high, low], bytes(chunk)].concat()
        })
        .collect()
}

impl Output for Wled {
    fn strips(&self) -> Vec<usize> {
        vec![self.leds]
    }

    fn gap(&self) -> Duration {
        Duration::from_millis(33)
    }

    fn keep_alive(&self) -> Option<Duration> {
        Some(Duration::from_millis(800))
    }

    fn show(&mut self, colors: &[Rgb]) -> Result<(), String> {
        if !self.switch.on.load(Ordering::Relaxed) {
            return Ok(());
        }
        for packet in packets(colors, TIMEOUT) {
            match self.socket.send(&packet) {
                Err(e) if e.kind() != std::io::ErrorKind::WouldBlock => return Err("WLED can't be reached.".into()),
                _ => {}
            }
        }
        Ok(())
    }

    fn problem(&self) -> Option<String> {
        let lost = self.switch.missed.load(Ordering::Relaxed) >= LOST_AFTER;
        lost.then(|| "This WLED light doesn't answer. Check that it has power, and that its address is still the same.".into())
    }

    fn release(self: Box<Self>) -> Option<std::thread::JoinHandle<()>> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lights::net::tests::http;

    #[test]
    fn sends_colors_that_run_out_by_themselves() {
        let lamp = UdpSocket::bind("127.0.0.1:0").unwrap();
        lamp.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let port = lamp.local_addr().unwrap().port();
        let (address, _) = http(move |_| (200, format!(r#"{{"ver":"0.15.0","name":"Desk","udpport":{port},"leds":{{"count":3}}}}"#)));
        assert_eq!(probe(&address).unwrap().parts[0].leds, 3);
        let mut open = open(&address).unwrap();
        assert_eq!(open.strips(), [3]);
        open.show(&[[1.0, 0.0, 0.5]; 3]).unwrap();
        let mut got = [0; 100];
        let n = lamp.recv(&mut got).unwrap();
        assert_eq!(got[..n], [2, 2, 255, 0, 128, 255, 0, 128, 255, 0, 128]);
    }

    #[test]
    fn a_strip_that_is_off_stays_off_until_someone_turns_it_on() {
        let lamp = UdpSocket::bind("127.0.0.1:0").unwrap();
        lamp.set_read_timeout(Some(Duration::from_millis(100))).unwrap();
        let port = lamp.local_addr().unwrap().port();
        let state = Arc::new(std::sync::Mutex::new((200, r#"{"on":false}"#)));
        let theirs = Arc::clone(&state);
        let (address, _) = http(move |request| match request.path.as_str() {
            "/json/state" => {
                let (status, body) = *theirs.lock().unwrap();
                (status, body.into())
            }
            _ => (200, format!(r#"{{"ver":"0.15.0","udpport":{port},"leds":{{"count":1}}}}"#)),
        });
        let lights_up = |light: &mut Wled| {
            light.show(&[[1.0; 3]]).unwrap();
            lamp.recv(&mut [0; 100]).is_ok()
        };
        let mut light = open(&address).unwrap();
        assert!(!lights_up(&mut light));
        let mut turn = |to| {
            *state.lock().unwrap() = to;
            std::thread::sleep(LOOK_EVERY * 5);
            lights_up(&mut light)
        };
        assert!(turn((200, r#"{"on":true}"#)));
        assert!(!turn((200, r#"{"on":false}"#)));
        // A failed answer changes nothing
        assert!(!turn((500, "")));
        assert!(turn((200, r#"{"on":true}"#)));
        assert!(turn((500, "")));
        // One that never says is used as before
        assert!(lights_up(&mut open(&address).unwrap()));
    }

    #[test]
    fn says_when_nobody_answers_any_more() {
        let lamp = UdpSocket::bind("127.0.0.1:0").unwrap();
        let port = lamp.local_addr().unwrap().port();
        let there = Arc::new(AtomicBool::new(true));
        let theirs = Arc::clone(&there);
        // Without an answer, the connection just closes
        let (address, _) = http(move |_| {
            assert!(theirs.load(Ordering::Relaxed), "unplugged, by a test");
            (200, format!(r#"{{"ver":"0.15.0","udpport":{port},"on":true,"leds":{{"count":1}}}}"#))
        });
        let mut light = open(&address).unwrap();
        std::thread::sleep(LOOK_EVERY * 5);
        assert_eq!(light.problem(), None);
        there.store(false, Ordering::Relaxed);
        // Windows itself tries a closed address for two seconds
        for _ in 0..150 {
            if light.problem().is_none() {
                std::thread::sleep(Duration::from_millis(100));
            }
        }
        assert!(light.problem().is_some_and(|p| p.contains("doesn't answer")));
        // It's still used, in case it only doesn't answer questions
        assert!(light.show(&[[1.0; 3]]).is_ok());
    }

    #[test]
    fn splits_long_strips() {
        let sent = packets(&vec![[1.0; 3]; 1000], 2);
        assert_eq!(sent.iter().map(Vec::len).collect::<Vec<_>>(), [4 + 489 * 3, 4 + 489 * 3, 4 + 22 * 3]);
        assert_eq!(sent[2][..4], [4, 2, 3, 210]);
        assert_eq!(packets(&vec![[1.0; 3]; 490], 2).len(), 1);
    }

    #[test]
    fn refuses_other_devices() {
        let (address, _) = http(|_| (200, r#"{"leds":{"count":3}}"#.into()));
        assert!(probe(&address).is_err());
    }
}
