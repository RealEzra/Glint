//! Govee lights that have "LAN Control" turned on in the Govee Home app: https://app-h5.govee.com/user-manual/wlan-guide
//! The official commands give the whole light one color. Its brightness stays as it was set in the app.
use super::lifx::FULL;
use super::{net, Output, Part, Probed, Rgb, Saved, Undo};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::{Arc, Mutex, PoisonError, Weak};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const SCAN_PORT: u16 = 4001;
/// Lights always answer to this port, so all of them share one socket.
const ANSWER_PORT: u16 = if cfg!(test) { 0 } else { 4002 };
const PORT: u16 = 4003;
const LOOK_EVERY: Duration = Duration::from_secs(1);
const LOST_AFTER: Duration = Duration::from_secs(8);

#[derive(Clone, Copy, Debug, PartialEq)]
struct State {
    on: bool,
    color: [u8; 3],
    /// 0 while it shows a color.
    kelvin: u16,
}

#[derive(Default)]
struct Heard {
    states: HashMap<IpAddr, (Instant, State)>,
    models: HashMap<IpAddr, String>,
}

struct Mailbox {
    socket: UdpSocket,
    heard: Mutex<Heard>,
}

static MAILBOX: Mutex<Weak<Mailbox>> = Mutex::new(Weak::new());

/// Open while at least one light is in use.
fn mailbox() -> Result<Arc<Mailbox>, String> {
    let mut shared = MAILBOX.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(open) = shared.upgrade() {
        return Ok(open);
    }
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, ANSWER_PORT))
        .map_err(|_| "Another app on this computer is already using Govee lights. Close it, then try again.")?;
    socket.set_read_timeout(Some(Duration::from_millis(200))).map_err(|e| e.to_string())?;
    let open = Arc::new(Mailbox { socket, heard: Mutex::default() });
    *shared = Arc::downgrade(&open);
    let mine = Arc::downgrade(&open);
    std::thread::spawn(move || {
        let mut buffer = [0; 4096];
        while let Some(open) = mine.upgrade() {
            match open.socket.recv_from(&mut buffer) {
                Ok((len, from)) => open.take(&buffer[..len], from.ip()),
                Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
                // Windows reports lights that are gone like this
                Err(_) => std::thread::sleep(Duration::from_millis(20)),
            }
        }
    });
    Ok(open)
}

fn state(data: &Value) -> Option<State> {
    let part = |key: &str| data["color"][key].as_u64().and_then(|v| v.try_into().ok());
    Some(State {
        on: data["onOff"].as_u64()? == 1,
        color: [part("r")?, part("g")?, part("b")?],
        kelvin: data["colorTemInKelvin"].as_u64().and_then(|k| k.try_into().ok()).unwrap_or(0),
    })
}

fn message(command: &str, data: Value) -> Vec<u8> {
    json!({ "msg": { "cmd": command, "data": data } }).to_string().into_bytes()
}

fn scan() -> Vec<u8> {
    message("scan", json!({ "account_topic": "reserve" }))
}

impl Mailbox {
    fn take(&self, packet: &[u8], from: IpAddr) {
        let end = packet.iter().rposition(|b| *b != 0).map_or(0, |i| i + 1);
        let Ok(answer) = serde_json::from_slice::<Value>(&packet[..end]) else { return };
        if !net::is_private(from) {
            return;
        }
        let (Ok(mut heard), data) = (self.heard.lock(), &answer["msg"]["data"]) else { return };
        match answer["msg"]["cmd"].as_str() {
            Some("devStatus") => {
                if let Some(state) = state(data) {
                    heard.states.insert(from, (Instant::now(), state));
                }
            }
            Some("scan") => {
                let model: String = data["sku"].as_str().unwrap_or_default().chars().filter(char::is_ascii_alphanumeric).take(12).collect();
                heard.models.insert(from, format!("Govee {model}").trim().into());
            }
            _ => {}
        }
    }

    fn send(&self, to: SocketAddr, command: &str, data: Value) {
        // When it can't be sent, no answer comes either, and that is noticed
        let _ = self.socket.send_to(&message(command, data), to);
    }

    fn scan(&self, to: SocketAddr) {
        let _ = self.socket.send_to(&scan(), to);
    }

    fn last(&self, at: SocketAddr) -> Option<(Instant, State)> {
        self.heard.lock().ok()?.states.get(&at.ip()).copied()
    }

    /// How the light is now, or None when it doesn't answer.
    fn look(&self, at: SocketAddr) -> Option<State> {
        let start = Instant::now();
        for _ in 0..4 {
            self.send(at, "devStatus", json!({}));
            let asked = Instant::now();
            while asked.elapsed() < Duration::from_millis(400) {
                if let Some((_, state)) = self.last(at).filter(|(heard, _)| *heard >= start) {
                    return Some(state);
                }
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        None
    }
}

impl State {
    /// The command that brings back how it is now.
    fn back(&self) -> Value {
        match self {
            // Scenes look like this. Which one it was isn't known, so it becomes warm white
            Self { color: [0, 0, 0], kelvin: 0, .. } => color([0; 3], 2700),
            Self { kelvin: 0, .. } => color(self.color, 0),
            _ => color([0; 3], self.kelvin),
        }
    }
}

fn color([r, g, b]: [u8; 3], kelvin: u16) -> Value {
    json!({ "color": { "r": r, "g": g, "b": b }, "colorTemInKelvin": kelvin })
}

fn connect(address: &str) -> Result<(Arc<Mailbox>, SocketAddr, State), String> {
    let at = net::resolve(address, PORT)?;
    let mailbox = mailbox()?;
    let state = mailbox.look(at).ok_or("This Govee light doesn't answer. Check that LAN Control is on for it in the Govee Home app.")?;
    Ok((mailbox, at, state))
}

pub fn probe(address: &str) -> Result<Probed, String> {
    let (mailbox, at, _) = connect(address)?;
    let model = || mailbox.heard.lock().ok()?.models.get(&at.ip()).cloned();
    // Not every light says what it is when it's asked directly
    if model().is_none() {
        mailbox.scan((at.ip(), SCAN_PORT).into());
        std::thread::sleep(Duration::from_millis(500));
    }
    let name = model().unwrap_or_else(|| "Govee light".into());
    Ok(Probed { parts: vec![Part { id: "all".into(), name: name.clone(), leds: 1, note: String::new() }], name })
}

pub struct Govee {
    mailbox: Arc<Mailbox>,
    at: SocketAddr,
    saved: Saved,
    opened: Instant,
    looked: Instant,
}

pub fn open(address: &str, saved: &Saved) -> Result<Govee, String> {
    let (mailbox, at, _) = connect(address)?;
    let now = Instant::now();
    Ok(Govee { mailbox, at, saved: saved.clone(), opened: now, looked: now })
}

/// After a crash.
pub fn give_back(address: &str, saved: &Saved) -> Result<(), String> {
    let light = open(address, saved)?;
    let (_, now) = light.mailbox.last(light.at).ok_or("This Govee light doesn't answer.")?;
    let color = now.color.map(|v| v as f32 / 255.0);
    if !now.on || !saved.is_glints(&[(now.kelvin == 0).then_some(color)]) {
        saved.clear();
    } else if let Some(busy) = Box::new(light).release() {
        let _ = busy.join();
    }
    Ok(())
}

impl Output for Govee {
    fn strips(&self) -> Vec<usize> {
        vec![1]
    }

    /// Govee doesn't say how much its lights can take, so this is careful.
    fn gap(&self) -> Duration {
        Duration::from_millis(100)
    }

    fn keep_alive(&self) -> Option<Duration> {
        Some(LOOK_EVERY)
    }

    fn show(&mut self, colors: &[Rgb]) -> Result<(), String> {
        let last = self.mailbox.last(self.at);
        if last.map_or(self.opened, |(heard, _)| heard).elapsed() > LOST_AFTER {
            return Err("This Govee light doesn't answer.".into());
        }
        if self.looked.elapsed() >= LOOK_EVERY {
            self.looked = Instant::now();
            self.mailbox.send(self.at, "devStatus", json!({}));
        }
        // A color can turn some lights on, and one that is off should stay off
        if let (Some((_, now @ State { on: true, .. })), Some(wanted)) = (last, colors.first()) {
            // Only from a light that is on: one that is off can say it's black, which isn't how it was.
            // After a lost connection it still shows Glint's colors, and what was saved before that is right
            if self.saved.is_empty() {
                self.saved.set::<Undo>(&vec![(0, now.back().to_string().into_bytes())]);
            }
            self.mailbox.send(self.at, "colorwc", color(wanted.map(|v| (v * FULL * 255.0).round() as u8), 0));
        }
        Ok(())
    }

    fn release(self: Box<Self>) -> Option<JoinHandle<()>> {
        Some(std::thread::spawn(move || {
            // Commands get no answer, so it's sent twice
            for _ in 0..2 {
                match self.mailbox.look(self.at) {
                    // Tried again after the next connection
                    None => return,
                    Some(State { on: false, .. }) => break,
                    Some(_) => {}
                }
                for (_, back) in self.saved.get::<Undo>().unwrap_or_default() {
                    self.mailbox.send(self.at, "colorwc", serde_json::from_slice(&back).unwrap_or_default());
                }
                std::thread::sleep(Duration::from_millis(150));
            }
            self.saved.clear();
        }))
    }
}

/// Every Govee light that answers within this time, on the networks with these addresses of the computer.
pub fn find(networks: &[Ipv4Addr], everyone: SocketAddr, time: Duration) -> Result<Vec<(IpAddr, String)>, String> {
    let mailbox = mailbox()?;
    let others: Vec<_> = networks.iter().filter(|from| !from.is_unspecified()).filter_map(|from| super::find::socket_on(*from).ok()).collect();
    for _ in 0..3 {
        mailbox.scan(everyone);
        // The answers all come to the mailbox
        for socket in &others {
            let _ = socket.send_to(&scan(), everyone);
        }
        std::thread::sleep(time / 3);
    }
    let heard = mailbox.heard.lock().map_err(|e| e.to_string())?;
    Ok(heard.models.iter().map(|(at, model)| (*at, model.clone())).collect())
}

pub fn everyone() -> SocketAddr {
    (Ipv4Addr::new(239, 255, 255, 250), SCAN_PORT).into()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One test, because lights on one computer have the same address.
    #[test]
    fn colors_a_light_that_is_on_and_puts_it_back() {
        let lamp = UdpSocket::bind("127.0.0.1:0").unwrap();
        let at = lamp.local_addr().unwrap();
        let on = Arc::new(Mutex::new(true));
        let shows = Arc::new(Mutex::new([9, 8, 7]));
        let seen = Arc::new(Mutex::new(vec![]));
        let (theirs, showing, log) = (on.clone(), shows.clone(), seen.clone());
        std::thread::spawn(move || {
            let mut buffer = [0; 4096];
            while let Ok((len, from)) = lamp.recv_from(&mut buffer) {
                let got: Value = serde_json::from_slice(&buffer[..len]).unwrap();
                let [r, g, b] = *showing.lock().unwrap();
                let answer = match got["msg"]["cmd"].as_str().unwrap() {
                    "scan" => json!({ "ip": "127.0.0.1", "device": "1F:80", "sku": "H6159" }),
                    "devStatus" => json!({ "onOff": *theirs.lock().unwrap() as u8, "brightness": 40, "color": { "r": r, "g": g, "b": b }, "colorTemInKelvin": 0 }),
                    _ => {
                        log.lock().unwrap().push(got["msg"].clone());
                        continue;
                    }
                };
                lamp.send_to(json!({ "msg": { "cmd": got["msg"]["cmd"], "data": answer } }).to_string().as_bytes(), from).unwrap();
            }
        });
        assert_eq!(find(&[Ipv4Addr::UNSPECIFIED], at, Duration::from_millis(300)).unwrap(), [(at.ip(), "Govee H6159".into())]);
        let undo = Saved::default();
        let play = || {
            let mut open = open(&at.to_string(), &undo).unwrap();
            open.show(&[[1.0, 0.0, 0.5]]).unwrap();
            Box::new(open).release().unwrap().join().unwrap();
            std::thread::sleep(Duration::from_millis(50));
            assert!(undo.is_empty());
            std::mem::take(&mut *seen.lock().unwrap())
        };
        let sent = play();
        assert_eq!(sent.len(), 3);
        assert_eq!(sent[0], json!({ "cmd": "colorwc", "data": { "color": { "r": 199, "g": 0, "b": 99 }, "colorTemInKelvin": 0 } }));
        assert_eq!(sent[2]["data"], color([9, 8, 7], 0));
        *on.lock().unwrap() = false;
        assert!(play().is_empty());

        // One that is off when the song starts and says it's black, then goes on with its own color
        *shows.lock().unwrap() = [0; 3];
        let mut open = open(&at.to_string(), &undo).unwrap();
        open.show(&[[1.0, 0.0, 0.5]]).unwrap();
        assert!(undo.is_empty());
        (*on.lock().unwrap(), *shows.lock().unwrap()) = (true, [1, 2, 3]);
        std::thread::sleep(LOOK_EVERY);
        open.show(&[[1.0, 0.0, 0.5]]).unwrap();
        std::thread::sleep(Duration::from_millis(100));
        open.show(&[[1.0, 0.0, 0.5]]).unwrap();
        Box::new(open).release().unwrap().join().unwrap();
        std::thread::sleep(Duration::from_millis(50));
        let sent = std::mem::take(&mut *seen.lock().unwrap());
        assert_eq!(sent.len(), 3);
        assert_eq!(sent[2]["data"], color([1, 2, 3], 0));

        // After a crash: still Glint's red, a color that someone chose, and off
        for (is_on, color, gives_back) in [(true, [150, 0, 0], true), (true, [0, 0, 200], false), (false, [150, 0, 0], false)] {
            let kept = crate::lights::Kept::default();
            kept.song([[1.0, 0.0, 0.0]; 3]);
            let saved = kept.of(&Default::default());
            saved.set::<Undo>(&vec![(0, super::color([4, 5, 6], 0).to_string().into_bytes())]);
            (*on.lock().unwrap(), *shows.lock().unwrap()) = (is_on, color);
            give_back(&at.to_string(), &saved).unwrap();
            std::thread::sleep(Duration::from_millis(50));
            let sent = std::mem::take(&mut *seen.lock().unwrap());
            assert!(saved.is_empty());
            assert_eq!(sent.first().map(|s| s["data"].clone()), gives_back.then(|| super::color([4, 5, 6], 0)), "{color:?}");
        }

        // Broken answers do no harm
        let mailbox = mailbox().unwrap();
        for bad in ["", "\0\0", "[]", "{\"msg\":1}", r#"{"msg":{"cmd":"devStatus","data":{"onOff":1,"color":{"r":300,"g":0,"b":0}}}}"#] {
            mailbox.take(bad.as_bytes(), "10.0.0.9".parse().unwrap());
        }
        assert!(mailbox.last("10.0.0.9:1".parse().unwrap()).is_none());
    }
}
