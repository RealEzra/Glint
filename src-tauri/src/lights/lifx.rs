//! LIFX lights, straight over the home network: https://lan.developer.lifx.com/docs
//! Strips take a color for each zone, and everything else one color. Lights that are off stay off, because
//! a new color doesn't turn them on.
use super::bulbs::{from_hue, hue_saturation};
use super::{net, Output, Part, Probed, Rgb, Saved, Undo};
use std::net::{Ipv4Addr, SocketAddr, UdpSocket};
use std::ops::ControlFlow::{self, Break, Continue};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const PORT: u16 = 56700;
/// Any number other than 0 and 1. Answers have it too.
const SOURCE: u32 = u32::from_le_bytes(*b"Glnt");
const GET_VERSION: u16 = 32;
const VERSION: u16 = 33;
const ACK: u16 = 45;
const GET_COLOR: u16 = 101;
const SET_COLOR: u16 = 102;
const COLOR: u16 = 107;
const SET_STRIP_EFFECT: u16 = 508;
const SET_ZONES: u16 = 510;
const GET_ZONES: u16 = 511;
const ZONES: u16 = 512;
const GET_TILES: u16 = 701;
const TILES: u16 = 702;
const GET_64: u16 = 707;
const STATE_64: u16 = 711;
const SET_64: u16 = 715;
const SET_TILE_EFFECT: u16 = 719;

const HEAD: usize = 36;
/// Zones in one packet.
const CHUNK: usize = 82;
const MAX_ZONES: usize = 1024;
const TILE_SIZE: usize = 55;
/// LIFX advises at most 20 messages a second.
const GAP: Duration = Duration::from_millis(55);
const LOOK_EVERY: Duration = Duration::from_secs(2);
const LOST_AFTER: Duration = Duration::from_secs(8);
/// LIFX doesn't say whether its brightness is an even amount of light or an even step for the eye. With this much
/// room, a change that the limiter doesn't count stays below a flash in both cases.
pub const FULL: f32 = 0.78;
const LOST: &str = "This LIFX light doesn't answer.";

/// From https://github.com/LIFX/products: lights without colors, and the warmest and coolest white of each.
const WHITE: [(&[u32], u16, u16); 7] = [
    (&[12, 13, 51, 54, 61, 66, 87, 88, 127, 128, 133, 134], 2700, 2700),
    (&[82, 85, 86, 100, 101, 102], 2200, 2200),
    (&[10, 11, 18, 19], 2700, 6500),
    (&[39], 2500, 6500),
    (&[50, 60, 113, 114], 1500, 4000),
    (&[67, 81, 96], 2200, 6500),
    (&[125, 126, 131, 132], 1500, 6500),
];

/// Hue, saturation, brightness and kelvin, as LIFX sends them.
type Hsbk = [u8; 8];

fn hsbk(color: Rgb, whites: Option<(u16, u16)>) -> Hsbk {
    let [r, g, b] = color;
    let peak = r.max(g).max(b);
    let part = |v: f32| (v.clamp(0.0, 1.0) * 65535.0).round() as u16;
    let numbers = match whites {
        Some((warm, cool)) => {
            let blue = if peak > 0.001 { 0.5 - 0.5 * (r - b) / peak } else { 0.5 };
            // As bright as the limiter thinks it is
            let light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            [0, 0, part(light * FULL), warm + ((cool - warm) as f32 * blue) as u16]
        }
        None => {
            let (hue, saturation) = hue_saturation(color);
            [(hue / 360.0 * 65536.0).round() as u32 as u16, part(saturation), part(peak * FULL), 6500]
        }
    };
    let mut out = [0; 8];
    out.chunks_exact_mut(2).zip(numbers).for_each(|(to, n)| to.copy_from_slice(&n.to_le_bytes()));
    out
}

/// `answer` is the bit that asks for an acknowledgement.
fn packet(kind: u16, target: [u8; 8], answer: bool, sequence: u8, body: &[u8]) -> Vec<u8> {
    let everyone = target == [0; 8];
    let mut out = Vec::with_capacity(HEAD + body.len());
    out.extend(((HEAD + body.len()) as u16).to_le_bytes());
    out.extend((1024u16 | 1 << 12 | (everyone as u16) << 13).to_le_bytes());
    out.extend(SOURCE.to_le_bytes());
    out.extend(target);
    out.extend([0; 6]);
    out.extend([(answer as u8) << 1, sequence]);
    out.extend([0; 8]);
    out.extend(kind.to_le_bytes());
    out.extend([0; 2]);
    out.extend(body);
    out
}

struct Answer<'a> {
    kind: u16,
    target: [u8; 8],
    sequence: u8,
    body: &'a [u8],
}

fn number(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes([*bytes.get(at)?, *bytes.get(at + 1)?]))
}

fn read(packet: &[u8]) -> Option<Answer<'_>> {
    let mine = packet.get(4..8)? == SOURCE.to_le_bytes();
    let body = packet.get(HEAD..number(packet, 0)? as usize)?;
    mine.then_some(())?;
    Some(Answer { kind: number(packet, 32)?, target: packet[8..16].try_into().ok()?, sequence: packet[23], body })
}

fn label(state: &[u8]) -> Option<String> {
    let name = String::from_utf8_lossy(state.get(12..44)?).trim_end_matches('\0').trim().to_string();
    Some(if name.is_empty() { "LIFX light".into() } else { name })
}

struct Lamp {
    /// Never waits. Lost packets are normal here, so everything important is sent again.
    socket: UdpSocket,
    target: [u8; 8],
    sequence: u8,
}

impl Lamp {
    fn connect(address: &str) -> Result<Self, String> {
        let at = net::resolve(address, PORT)?;
        let socket = UdpSocket::bind(if at.is_ipv4() { "0.0.0.0:0" } else { "[::]:0" })
            .and_then(|s| s.connect(at).and_then(|()| s.set_nonblocking(true)).map(|()| s))
            .map_err(|e| e.to_string())?;
        Ok(Self { socket, target: [0; 8], sequence: 0 })
    }

    fn send(&mut self, kind: u16, body: &[u8], answer: bool) {
        self.sequence = self.sequence.wrapping_add(1);
        // When it can't be sent, no answer comes either, and that is noticed
        let _ = self.socket.send(&packet(kind, self.target, answer, self.sequence, body));
    }

    /// Asks a few times, until `take` has all it needs.
    fn ask<T>(&mut self, questions: &[(u16, &[u8])], mut take: impl FnMut(&Answer) -> ControlFlow<T>) -> Option<T> {
        let mut buffer = [0; 2048];
        for _ in 0..3 {
            for (kind, body) in questions {
                self.send(*kind, body, false);
            }
            let asked = Instant::now();
            while asked.elapsed() < Duration::from_millis(350) {
                let Ok(len) = self.socket.recv(&mut buffer) else {
                    std::thread::sleep(Duration::from_millis(5));
                    continue;
                };
                if let Some(Break(done)) = read(&buffer[..len]).map(|answer| take(&answer)) {
                    return Some(done);
                }
            }
        }
        None
    }

    /// Sends until the light says that it got it.
    fn send_surely(&mut self, kind: u16, body: &[u8]) -> bool {
        // Tiles don't always confirm this one
        let (tries, wait) = if kind == SET_64 { (2, 100) } else { (4, 200) };
        let mut buffer = [0; 2048];
        for _ in 0..tries {
            self.send(kind, body, true);
            let sent = Instant::now();
            while sent.elapsed() < Duration::from_millis(wait) {
                match self.socket.recv(&mut buffer).ok().and_then(|len| read(&buffer[..len])) {
                    Some(answer) if answer.kind == ACK && answer.sequence == self.sequence => return true,
                    Some(_) => {}
                    None => std::thread::sleep(Duration::from_millis(5)),
                }
            }
        }
        kind == SET_64
    }
}

enum Shape {
    One,
    Strip(Vec<Hsbk>),
    /// The width and height of each.
    Tiles(Vec<(u8, u8)>),
}

struct Info {
    name: String,
    color: Hsbk,
    whites: Option<(u16, u16)>,
    shape: Shape,
}

impl Info {
    fn leds(&self) -> usize {
        if let Shape::Strip(zones) = &self.shape { zones.len() } else { 1 }
    }
}

fn info(lamp: &mut Lamp) -> Result<Info, String> {
    let (mut state, mut product) = (None, None);
    let found = lamp.ask(&[(GET_COLOR, &[]), (GET_VERSION, &[])], |answer| {
        match answer.kind {
            COLOR => state = label(answer.body).zip(answer.body.get(..8).and_then(|color| color.try_into().ok())),
            VERSION => product = answer.body.get(4..8).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]])),
            _ => {}
        }
        if state.is_some() && product.is_some() { Break(answer.target) } else { Continue(()) }
    });
    lamp.target = found.ok_or("Glint can't find a LIFX light at this address.")?;
    let ((name, color), product) = state.zip(product).ok_or(LOST)?;
    let whites = WHITE.iter().find(|(ids, ..)| ids.contains(&product)).map(|(_, warm, cool)| (*warm, *cool));
    let shape = if whites.is_some() { Shape::One } else { shape(lamp) };
    Ok(Info { name, color, whites, shape })
}

/// Lights only answer the question that fits them, and bulbs neither. Strips from before 2018 don't either, and
/// they show one color.
fn shape(lamp: &mut Lamp) -> Shape {
    let mut zones: Vec<Option<Hsbk>> = vec![];
    let found = lamp.ask(&[(GET_ZONES, &[]), (GET_TILES, &[])], |answer| match answer.kind {
        ZONES => {
            let (Some(count), Some(first)) = (number(answer.body, 0), number(answer.body, 2)) else { return Continue(()) };
            zones.resize((count as usize).min(MAX_ZONES), None);
            let colors = answer.body.get(5..).unwrap_or_default().chunks_exact(8).take(CHUNK);
            for (zone, color) in zones.iter_mut().skip(first as usize).zip(colors) {
                *zone = color.try_into().ok();
            }
            match zones.iter().copied().collect::<Option<Vec<_>>>() {
                Some(all) if !all.is_empty() => Break(Shape::Strip(all)),
                _ => Continue(()),
            }
        }
        TILES => {
            let count = answer.body.get(1 + 16 * TILE_SIZE).map_or(0, |n| *n as usize);
            let tiles = answer.body.get(1..).unwrap_or_default().chunks_exact(TILE_SIZE).take(count.min(16));
            let sizes: Vec<_> = tiles.map(|t| (t[16], t[17])).filter(|(w, h)| (1..=64).contains(w) && *h > 0).collect();
            if sizes.is_empty() { Continue(()) } else { Break(Shape::Tiles(sizes)) }
        }
        _ => Continue(()),
    });
    found.unwrap_or(Shape::One)
}

fn one(color: Hsbk, fade: Duration) -> Vec<u8> {
    [&[0][..], &color, &(fade.as_millis() as u32).to_le_bytes()].concat()
}

fn zones(colors: &[Hsbk], fade: Duration) -> Vec<Vec<u8>> {
    let count = colors.chunks(CHUNK).count();
    colors
        .chunks(CHUNK)
        .enumerate()
        .map(|(i, chunk)| {
            let mut out = (fade.as_millis() as u32).to_le_bytes().to_vec();
            // Long strips change all at once, with the last packet
            out.push((i + 1 == count) as u8);
            out.extend(((i * CHUNK) as u16).to_le_bytes());
            out.push(chunk.len() as u8);
            out.extend(chunk.concat());
            out.resize(8 + CHUNK * 8, 0);
            out
        })
        .collect()
}

/// What brings the light back to how it is now.
fn undo(lamp: &mut Lamp, info: &Info) -> Result<Undo, String> {
    let fade = Duration::from_secs(1);
    let sizes = match &info.shape {
        Shape::One => return Ok(vec![(SET_COLOR, one(info.color, fade))]),
        Shape::Strip(colors) => return Ok(zones(colors, fade).into_iter().map(|body| (SET_ZONES, body)).collect()),
        Shape::Tiles(sizes) => sizes,
    };
    let mut out = vec![];
    for (tile, (width, height)) in (0u8..).zip(sizes) {
        for y in (0..*height).step_by((64 / width) as usize) {
            let colors = lamp.ask(&[(GET_64, &[tile, 1, 0, 0, y, *width])], |answer| match answer.body.get(5..5 + 64 * 8) {
                Some(colors) if answer.kind == STATE_64 && (answer.body[0], answer.body[3]) == (tile, y) => Break(colors.to_vec()),
                _ => Continue(()),
            });
            let start = [&[tile, 1, 0, 0, y, *width][..], &(fade.as_millis() as u32).to_le_bytes()].concat();
            out.push((SET_64, [start, colors.ok_or(LOST)?].concat()));
        }
    }
    Ok(out)
}

pub fn probe(address: &str) -> Result<Probed, String> {
    let info = info(&mut Lamp::connect(address)?)?;
    let note = match info.whites {
        None => "",
        Some((warm, cool)) if warm == cool => "brightness",
        Some(_) => "warmth",
    };
    Ok(Probed { parts: vec![Part { id: "all".into(), name: info.name.clone(), leds: info.leds(), note: note.into() }], name: info.name })
}

pub struct Lifx {
    lamp: Lamp,
    leds: usize,
    is_strip: bool,
    whites: Option<(u16, u16)>,
    saved: Saved,
    heard: Instant,
    looked: Instant,
}

pub fn open(address: &str, saved: &Saved) -> Result<Lifx, String> {
    let mut lamp = Lamp::connect(address)?;
    let info = info(&mut lamp)?;
    // After a lost connection it still shows Glint's colors
    if saved.is_empty() {
        saved.set(&undo(&mut lamp, &info)?);
    }
    // The light's own effects would go on moving Glint's colors
    match info.shape {
        Shape::One => {}
        Shape::Strip(_) => drop(lamp.send_surely(SET_STRIP_EFFECT, &[0; 59])),
        Shape::Tiles(_) => drop(lamp.send_surely(SET_TILE_EFFECT, &[0; 188])),
    }
    let now = Instant::now();
    let is_strip = matches!(info.shape, Shape::Strip(_));
    Ok(Lifx { lamp, leds: info.leds(), is_strip, whites: info.whites, saved: saved.clone(), heard: now, looked: now })
}

fn send_back(lamp: &mut Lamp, saved: &Saved) {
    if saved.get::<Undo>().unwrap_or_default().iter().all(|(kind, body)| lamp.send_surely(*kind, body)) {
        saved.clear();
    }
}

/// The color that Glint may have sent, or None when it's another white than Glint uses.
fn from_hsbk(color: &Hsbk) -> Option<Rgb> {
    let part = |i: usize| u16::from_le_bytes([color[i], color[i + 1]]) as f32 / 65535.0;
    let is_glints = number(color, 6) == Some(6500);
    is_glints.then(|| from_hue(part(0) * 360.0, part(2)).map(|v| v * part(4)))
}

/// After a crash. A light that is off gets its color back too, which doesn't turn it on.
pub fn give_back(address: &str, saved: &Saved) -> Result<(), String> {
    let mut lamp = Lamp::connect(address)?;
    let info = info(&mut lamp)?;
    let seen: Vec<_> = match &info.shape {
        // Too little to go by
        _ if info.whites.is_some() => vec![],
        Shape::Strip(zones) => zones.iter().map(from_hsbk).collect(),
        _ => vec![from_hsbk(&info.color)],
    };
    if saved.is_glints(&seen) {
        send_back(&mut lamp, saved);
    } else {
        saved.clear();
    }
    Ok(())
}

impl Output for Lifx {
    fn strips(&self) -> Vec<usize> {
        vec![self.leds]
    }

    fn gap(&self) -> Duration {
        GAP * self.leds.div_ceil(CHUNK) as u32
    }

    fn keep_alive(&self) -> Option<Duration> {
        Some(LOOK_EVERY)
    }

    fn show(&mut self, colors: &[Rgb]) -> Result<(), String> {
        let mut buffer = [0; 2048];
        while let Ok(len) = self.lamp.socket.recv(&mut buffer) {
            if read(&buffer[..len]).is_some() {
                self.heard = Instant::now();
            }
        }
        if self.heard.elapsed() > LOST_AFTER {
            return Err(LOST.into());
        }
        if self.looked.elapsed() >= LOOK_EVERY {
            self.looked = Instant::now();
            self.lamp.send(GET_COLOR, &[], false);
        }
        let colors: Vec<Hsbk> = colors.iter().map(|c| hsbk(*c, self.whites)).collect();
        if self.is_strip {
            zones(&colors, GAP).iter().for_each(|body| self.lamp.send(SET_ZONES, body, false));
        } else if let Some(color) = colors.first() {
            self.lamp.send(SET_COLOR, &one(*color, GAP), false);
        }
        Ok(())
    }

    fn release(mut self: Box<Self>) -> Option<JoinHandle<()>> {
        Some(std::thread::spawn(move || {
            // When it doesn't answer, this is tried again after the next connection
            send_back(&mut self.lamp, &self.saved);
        }))
    }
}

/// Every LIFX light that answers within this time, on the network with this address of the computer.
pub fn find(from: Ipv4Addr, everyone: SocketAddr, time: Duration) -> std::io::Result<Vec<(SocketAddr, String)>> {
    let socket = UdpSocket::bind((from, 0))?;
    socket.set_broadcast(true)?;
    socket.set_read_timeout(Some(Duration::from_millis(100)))?;
    let start = Instant::now();
    let (mut found, mut asked, mut buffer): (Vec<(SocketAddr, String)>, _, _) = (vec![], 0, [0; 2048]);
    while start.elapsed() < time {
        if start.elapsed() >= time / 3 * asked {
            socket.send_to(&packet(GET_COLOR, [0; 8], false, asked as u8, &[]), everyone)?;
            asked += 1;
        }
        let Ok((len, from)) = socket.recv_from(&mut buffer) else { continue };
        let name = read(&buffer[..len]).filter(|a| a.kind == COLOR).and_then(|a| label(a.body));
        if let Some(name) = name.filter(|_| net::is_private(from.ip()) && found.iter().all(|(at, _)| *at != from)) {
            found.push((from, name));
        }
    }
    Ok(found)
}

pub fn everyone() -> SocketAddr {
    (Ipv4Addr::BROADCAST, PORT).into()
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::sync::mpsc::{channel, Receiver};

    const SERIAL: [u8; 8] = [0xd0, 0x73, 0xd5, 1, 2, 3, 0, 0];
    pub const BEFORE: Hsbk = [1, 2, 3, 4, 5, 6, 0xac, 0x0d];

    #[derive(Clone, Copy, PartialEq)]
    enum Fake {
        Bulb,
        White,
        Strip,
        Tile,
        /// Leaves most of its answer out.
        Short,
    }

    /// A light on this computer. It loses every third packet.
    fn light(fake: Fake) -> (SocketAddr, Receiver<(u16, Vec<u8>)>) {
        let socket = UdpSocket::bind("127.0.0.1:0").unwrap();
        let at = socket.local_addr().unwrap();
        let (sent, seen) = channel();
        std::thread::spawn(move || {
            let mut buffer = [0; 2048];
            let mut count = 0;
            let mut shows = BEFORE;
            while let Ok((len, from)) = socket.recv_from(&mut buffer) {
                count += 1;
                if count % 3 == 0 {
                    continue;
                }
                let got = &buffer[..len];
                assert_eq!(number(got, 0), Some(len as u16));
                let tagged = got[3] & 0x20 != 0;
                assert_eq!(tagged, got[8..16] == [0; 8]);
                assert_eq!((got[2], got[3] & 0xdf), (0, 0x14));
                let kind = number(got, 32).unwrap();
                let body = got[HEAD..].to_vec();
                let answer = |kind: u16, body: &[u8]| {
                    socket.send_to(&packet(kind, SERIAL, false, got[23], body), from).unwrap();
                };
                match kind {
                    GET_VERSION => answer(VERSION, &[[1, 0, 0, 0], [if fake == Fake::White { 50 } else { 55 }, 0, 0, 0], [0; 4]].concat()),
                    GET_COLOR => {
                        let mut state = [0; 52];
                        state[..8].copy_from_slice(&shows);
                        state[12..16].copy_from_slice(b"Desk");
                        answer(COLOR, if fake == Fake::Short { &state[..4] } else { &state });
                    }
                    GET_ZONES if fake == Fake::Strip => {
                        for (first, n) in [(0u16, 82u8), (82, 18)] {
                            let mut state = [&100u16.to_le_bytes()[..], &first.to_le_bytes(), &[n]].concat();
                            state.extend(BEFORE.repeat(82));
                            answer(ZONES, &state);
                        }
                    }
                    GET_TILES if fake == Fake::Tile => {
                        let mut state = vec![0; 2 + 16 * TILE_SIZE];
                        (state[1 + 16], state[1 + 17], state[1 + 16 * TILE_SIZE]) = (16, 8, 1);
                        answer(TILES, &state);
                    }
                    GET_64 => answer(STATE_64, &[vec![body[0], 0, 0, body[4], body[5]], BEFORE.repeat(64)].concat()),
                    SET_COLOR => shows.copy_from_slice(&body[1..9]),
                    _ => {}
                }
                if got[22] & 2 != 0 {
                    answer(ACK, &[]);
                }
                let _ = sent.send((kind, body));
            }
        });
        (at, seen)
    }

    pub fn bulb() -> (SocketAddr, Receiver<(u16, Vec<u8>)>) {
        light(Fake::Bulb)
    }

    fn play(fake: Fake) -> (usize, Vec<(u16, Vec<u8>)>) {
        let (at, seen) = light(fake);
        let undo = Saved::default();
        let mut open = open(&at.to_string(), &undo).unwrap();
        let leds = open.strips()[0];
        for _ in 0..3 {
            open.show(&vec![[1.0, 0.0, 0.0]; leds]).unwrap();
        }
        Box::new(open).release().unwrap().join().unwrap();
        assert!(undo.is_empty());
        (leds, seen.try_iter().filter(|(kind, _)| ![GET_VERSION, GET_COLOR, GET_ZONES, GET_TILES, GET_64].contains(kind)).collect())
    }

    #[test]
    fn colors_a_bulb_and_puts_it_back() {
        let (leds, sent) = play(Fake::Bulb);
        assert_eq!(leds, 1);
        assert!(sent.iter().all(|(kind, body)| *kind == SET_COLOR && body.len() == 13));
        assert_eq!(sent[0].1[1..5], [0, 0, 255, 255]);
        assert_eq!(sent.last().unwrap().1[1..9], BEFORE);
    }

    #[test]
    fn gets_its_color_back_after_a_crash_unless_someone_changed_it() {
        let (at, seen) = light(Fake::Bulb);
        let kept = crate::lights::Kept::default();
        kept.song([[1.0, 0.0, 0.0]; 3]);
        let saved = kept.of(&Default::default());
        let crash = |after: Option<Hsbk>| {
            let mut light = open(&at.to_string(), &saved).unwrap();
            let before = saved.get::<Undo>().unwrap();
            // Every third packet gets lost
            (0..3).for_each(|_| light.show(&[[1.0, 0.0, 0.0]]).unwrap());
            if let Some(color) = after {
                assert!(light.lamp.send_surely(SET_COLOR, &one(color, GAP)));
            }
            drop(light);
            std::thread::sleep(Duration::from_millis(50));
            seen.try_iter().for_each(drop);
            give_back(&at.to_string(), &saved).unwrap();
            assert!(saved.is_empty());
            let sent: Vec<_> = seen.try_iter().filter(|(kind, _)| *kind == SET_COLOR).map(|(_, body)| body).collect();
            assert!(sent.iter().all(|body| *body == before[0].1));
            sent.len()
        };
        assert!(crash(None) > 0);
        let blue = hsbk([0.0, 0.0, 1.0], None);
        assert_eq!(crash(Some(blue)), 0);
        // The same red, as another kind of white than Glint sends
        let mut white = hsbk([1.0, 0.0, 0.0], None);
        white[6..].copy_from_slice(&2700u16.to_le_bytes());
        assert_eq!(crash(Some(white)), 0);
        assert!(give_back("127.0.0.1:9", &saved).is_err());
    }

    #[test]
    fn colors_each_zone_of_a_long_strip() {
        let (leds, sent) = play(Fake::Strip);
        assert_eq!(leds, 100);
        assert_eq!((sent[0].0, sent[0].1.len()), (SET_STRIP_EFFECT, 59));
        let zones: Vec<_> = sent[1..].iter().filter(|(kind, _)| *kind == SET_ZONES).collect();
        assert!(zones.iter().all(|(_, body)| body.len() == 664));
        // Applied with the second half
        let (_, last) = zones.last().unwrap();
        assert_eq!(last[4..8], [1, 82, 0, 18]);
        assert_eq!(last[8..16], BEFORE);
        assert_eq!(last[8 + 18 * 8..][..8], [0; 8]);
    }

    #[test]
    fn tiles_get_their_picture_back() {
        let (leds, sent) = play(Fake::Tile);
        assert_eq!(leds, 1);
        assert_eq!((sent[0].0, sent[0].1.len()), (SET_TILE_EFFECT, 188));
        let back: Vec<_> = sent.iter().filter(|(kind, _)| *kind == SET_64).collect();
        assert!(back.iter().all(|(_, body)| body.len() == 522));
        // 16 wide and 8 high takes two packets
        assert!([0, 4].iter().all(|y| back.iter().any(|(_, body)| body[4] == *y)));
    }

    #[test]
    fn white_bulbs_only_follow_warmth_and_brightness() {
        let (at, _seen) = light(Fake::White);
        let found = probe(&at.to_string()).unwrap();
        assert_eq!((found.name.as_str(), found.parts[0].note.as_str()), ("Desk", "warmth"));
        let kelvin = |c| u16::from_le_bytes(hsbk(c, Some((1500, 4000)))[6..].try_into().unwrap());
        assert_eq!((kelvin([1.0, 0.0, 0.0]), kelvin([0.0, 0.0, 1.0])), (1500, 4000));
        assert_eq!(hsbk([0.0, 1.0, 0.0], None)[..4], [0x55, 0x55, 255, 255]);
        assert_eq!(hsbk([0.0; 3], None)[4..6], [0, 0]);
    }

    #[test]
    fn an_answer_that_is_cut_off_is_no_light() {
        let (at, _seen) = light(Fake::Short);
        assert_eq!(probe(&at.to_string()).err().as_deref(), Some("Glint can't find a LIFX light at this address."));
    }

    #[test]
    fn finds_lights_and_ignores_the_rest() {
        let (at, _seen) = light(Fake::Bulb);
        assert_eq!(find(Ipv4Addr::UNSPECIFIED, at, Duration::from_millis(600)).unwrap(), [(at, "Desk".into())]);
        let silent = UdpSocket::bind("127.0.0.1:0").unwrap();
        assert!(probe(&silent.local_addr().unwrap().to_string()).is_err());
        let whole = packet(COLOR, SERIAL, false, 1, &[0; 52]);
        assert!(read(&whole).is_some());
        for len in 0..whole.len() {
            assert!(read(&whole[..len]).is_none(), "{len}");
        }
    }
}
