//! RAM, motherboards, coolers, graphics cards and strips, through the OpenRGB app's SDK server.
//! Protocol: https://gitlab.com/CalcProgrammer1/OpenRGB/-/blob/master/Documentation/OpenRGBSDK.md
//!
//! Some modes write to a chip's flash memory, which wears out. Glint only uses the mode named "Direct",
//! which doesn't, and never asks a device to save. It never changes the size of a zone either.
use super::{net, Output, Part, Probed, Rgb, Saved};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{ErrorKind, Read, Write};
use std::net::TcpStream;
use std::time::Duration;

pub const PORT: u16 = 6742;
/// Version 6 isn't released and changes how devices are numbered. The server answers in the older format.
const VERSION: u32 = 5;
const COUNT: u32 = 0;
const DATA: u32 = 1;
const PROTOCOL: u32 = 40;
const CLIENT_NAME: u32 = 50;
const LIST_UPDATED: u32 = 100;
const UPDATE_LEDS: u32 = 1050;
const UPDATE_MODE: u32 = 1101;
const PER_LED: u32 = 1;
const AUTOMATIC_SAVE: u32 = 1 << 9;
/// The whole zone shows one color, however many LEDs hang on it. Some motherboards drive their headers this way.
const ONE_COLOR: u32 = 1;
/// The largest device description is far smaller. Anything bigger isn't OpenRGB.
const MAX_PACKET: usize = 4 << 20;
const MAX_LEDS: usize = 4096;
const NOT_OPENRGB: &str = "Something other than OpenRGB answered at this address.";

struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn take(&mut self, len: usize) -> Option<&'a [u8]> {
        let (taken, rest) = self.0.split_at_checked(len)?;
        self.0 = rest;
        Some(taken)
    }
    fn u16(&mut self) -> Option<usize> {
        self.take(2).map(|b| u16::from_le_bytes([b[0], b[1]]) as usize)
    }
    fn u32(&mut self) -> Option<u32> {
        self.take(4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }
    fn text(&mut self) -> Option<String> {
        let len = self.u16()?;
        let text = self.take(len)?;
        Some(String::from_utf8_lossy(text).trim_end_matches('\0').to_string())
    }
    fn skip_u32(&mut self, count: usize) -> Option<()> {
        self.take(count * 4).map(|_| ())
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct ModeData {
    name: String,
    flags: u32,
    color_mode: u32,
    /// Sent back exactly as it came.
    raw: Vec<u8>,
}

impl ModeData {
    fn read(r: &mut Reader, version: u32) -> Option<Self> {
        let start = r.0;
        let name = r.text()?;
        r.u32()?; // value
        let flags = r.u32()?;
        // Limits of speed and colors, speed and direction. Version 3 added brightness.
        r.skip_u32(if version >= 3 { 9 } else { 6 })?;
        let color_mode = r.u32()?;
        let colors = r.u16()?;
        r.skip_u32(colors)?;
        Some(Self { name, flags, color_mode, raw: start[..start.len() - r.0.len()].to_vec() })
    }

    fn is_safe_direct(&self) -> bool {
        self.name == "Direct" && self.color_mode == PER_LED && self.flags & AUTOMATIC_SAVE == 0
    }
}

struct Zone {
    name: String,
    /// How many colors it takes. 0 until someone sets the size of a header.
    leds: usize,
}

struct Controller {
    name: String,
    active: usize,
    modes: Vec<ModeData>,
    zones: Vec<Zone>,
    colors: Vec<u32>,
}

impl Controller {
    fn read(bytes: &[u8], version: u32) -> Option<Self> {
        let mut r = Reader(bytes);
        r.skip_u32(2)?; // size and type
        let name = r.text()?;
        // Vendor from version 1, then description, version, serial and location
        for _ in 0..if version >= 1 { 5 } else { 4 } {
            r.text()?;
        }
        let mode_count = r.u16()?;
        let active = r.u32()? as usize;
        let modes = (0..mode_count).map(|_| ModeData::read(&mut r, version)).collect::<Option<_>>()?;
        let mut zones = vec![];
        for _ in 0..r.u16()? {
            let name = r.text()?;
            r.skip_u32(3)?; // type, fewest and most LEDs
            let mut leds = r.u32()? as usize;
            let matrix = r.u16()?;
            r.take(matrix)?;
            if version >= 4 {
                for _ in 0..r.u16()? {
                    r.text()?;
                    r.skip_u32(3)?;
                }
            }
            if version >= 5 && r.u32()? & ONE_COLOR != 0 {
                leds = leds.min(1);
            }
            zones.push(Zone { name, leds });
        }
        for _ in 0..r.u16()? {
            r.text()?;
            r.u32()?;
        }
        let colors = (0..r.u16()?).map(|_| r.u32()).collect::<Option<_>>()?;
        Some(Self { name, active, modes, zones, colors })
    }

    fn direct(&self) -> Option<usize> {
        self.modes.iter().position(ModeData::is_safe_direct)
    }
}

struct Connection {
    stream: TcpStream,
    version: u32,
    /// Bytes of a packet that hasn't fully arrived.
    waiting: Vec<u8>,
}

fn lost(e: std::io::Error) -> String {
    match e.kind() {
        ErrorKind::WouldBlock | ErrorKind::TimedOut => "OpenRGB doesn't answer.".into(),
        _ => "The connection to OpenRGB was lost.".into(),
    }
}

impl Connection {
    fn open(address: &str) -> Result<Self, String> {
        let address = net::resolve(address, PORT)?;
        let stream = TcpStream::connect_timeout(&address, Duration::from_secs(2))
            .map_err(|_| "Glint can't reach OpenRGB. Open it, and start the server in its SDK Server tab.".to_string())?;
        let _ = stream.set_nodelay(true);
        stream.set_write_timeout(Some(Duration::from_millis(250))).map_err(lost)?;
        let mut open = Self { stream, version: 0, waiting: vec![] };
        open.send(0, PROTOCOL, &VERSION.to_le_bytes())?;
        // The first versions of OpenRGB don't answer this
        open.stream.set_read_timeout(Some(Duration::from_secs(1))).map_err(lost)?;
        open.version = match open.receive(PROTOCOL) {
            Ok(body) => Reader(&body).u32().ok_or(NOT_OPENRGB)?.min(VERSION),
            Err(e) if e == lost(ErrorKind::TimedOut.into()) => 0,
            Err(e) => return Err(e),
        };
        open.stream.set_read_timeout(Some(Duration::from_secs(5))).map_err(lost)?;
        open.send(0, CLIENT_NAME, b"Glint\0")?;
        Ok(open)
    }

    fn send(&mut self, device: u32, id: u32, body: &[u8]) -> Result<(), String> {
        let mut packet = Vec::with_capacity(16 + body.len());
        packet.extend(b"ORGB");
        for number in [device, id, body.len() as u32] {
            packet.extend(number.to_le_bytes());
        }
        packet.extend(body);
        self.stream.write_all(&packet).map_err(lost)
    }

    /// The next whole packet in what has arrived so far.
    fn next_packet(&mut self) -> Result<Option<(u32, Vec<u8>)>, String> {
        if self.waiting.len() < 16 {
            return Ok(None);
        }
        let mut head = Reader(&self.waiting[4..16]);
        let [_, id, len]: [u32; 3] = std::array::from_fn(|_| head.u32().unwrap_or(0));
        let len = len as usize;
        if !self.waiting.starts_with(b"ORGB") || len > MAX_PACKET {
            return Err(NOT_OPENRGB.into());
        }
        if self.waiting.len() < 16 + len {
            return Ok(None);
        }
        let rest = self.waiting.split_off(16 + len);
        let packet = std::mem::replace(&mut self.waiting, rest);
        Ok(Some((id, packet[16..].to_vec())))
    }

    fn receive(&mut self, wanted: u32) -> Result<Vec<u8>, String> {
        let mut part = [0; 16384];
        loop {
            while let Some((id, body)) = self.next_packet()? {
                if id == wanted {
                    return Ok(body);
                }
            }
            match self.stream.read(&mut part) {
                Ok(0) => return Err(lost(ErrorKind::UnexpectedEof.into())),
                Ok(n) => self.waiting.extend_from_slice(&part[..n]),
                Err(e) if e.kind() == ErrorKind::Interrupted => {}
                Err(e) => return Err(lost(e)),
            }
        }
    }

    /// Whether OpenRGB found or lost devices since the last look, which changes their numbers.
    fn list_changed(&mut self) -> Result<bool, String> {
        self.stream.set_nonblocking(true).map_err(lost)?;
        let mut part = [0; 4096];
        let read = loop {
            match self.stream.read(&mut part) {
                Ok(0) => break Err(lost(ErrorKind::UnexpectedEof.into())),
                Ok(n) => self.waiting.extend_from_slice(&part[..n]),
                Err(e) if e.kind() == ErrorKind::WouldBlock => break Ok(()),
                Err(e) if e.kind() == ErrorKind::Interrupted => {}
                Err(e) => break Err(lost(e)),
            }
        };
        self.stream.set_nonblocking(false).map_err(lost)?;
        read?;
        let mut changed = false;
        while let Some((id, _)) = self.next_packet()? {
            changed |= id == LIST_UPDATED;
        }
        Ok(changed)
    }

    fn controllers(&mut self) -> Result<Vec<Controller>, String> {
        self.send(0, COUNT, &[])?;
        let count = Reader(&self.receive(COUNT)?).u32().ok_or(NOT_OPENRGB)?;
        let version = self.version.to_le_bytes();
        (0..count.min(256))
            .map(|i| {
                self.send(i, DATA, if self.version == 0 { &[] } else { &version })?;
                let body = self.receive(DATA)?;
                Controller::read(&body, self.version).ok_or_else(|| NOT_OPENRGB.to_string())
            })
            .collect()
    }

    fn set_mode(&mut self, device: u32, index: usize, mode: &ModeData) -> Result<(), String> {
        let mut body = vec![];
        body.extend((mode.raw.len() as u32 + 8).to_le_bytes());
        body.extend((index as u32).to_le_bytes());
        body.extend(&mode.raw);
        self.send(device, UPDATE_MODE, &body)
    }

    /// All LEDs of a device at once. OpenRGB skips ahead to the newest colors when a device is slow, which
    /// it doesn't for single zones.
    fn set_colors(&mut self, device: u32, colors: &[u32]) -> Result<(), String> {
        let mut body = Vec::with_capacity(6 + colors.len() * 4);
        body.extend((colors.len() as u32 * 4 + 6).to_le_bytes());
        body.extend((colors.len() as u16).to_le_bytes());
        for color in colors {
            body.extend(color.to_le_bytes());
        }
        self.send(device, UPDATE_LEDS, &body)
    }
}

/// Two sticks of RAM have the same name, so they also get a number.
fn keys(controllers: &[Controller]) -> Vec<(String, u32)> {
    let mut seen: HashMap<&str, u32> = HashMap::new();
    controllers
        .iter()
        .map(|c| {
            let nth = seen.entry(&c.name).or_default();
            *nth += 1;
            (format!("{}#{nth}", c.name), *nth)
        })
        .collect()
}

pub fn probe(address: &str) -> Result<Probed, String> {
    let controllers = Connection::open(address)?.controllers()?;
    let mut parts = vec![];
    for ((key, nth), c) in keys(&controllers).into_iter().zip(&controllers) {
        let nth = if nth > 1 { format!(" {nth}") } else { String::new() };
        for (i, zone) in c.zones.iter().enumerate() {
            let note = match (c.direct(), zone.leds) {
                (None, _) => "no-direct",
                (_, 0) => "no-size",
                _ => "",
            };
            parts.push(Part { id: format!("{key}/{i}"), name: format!("{}{nth}: {}", c.name, zone.name), leds: zone.leds, note: note.into() });
        }
    }
    Ok(Probed { name: "OpenRGB".into(), parts })
}

/// How a device was before Glint changed it.
#[derive(Clone, Serialize, Deserialize)]
struct Before {
    active: usize,
    mode: Option<ModeData>,
    colors: Vec<u32>,
}

type All = HashMap<String, Before>;

impl Before {
    /// Another version of OpenRGB can have other modes, and then only the colors are right.
    fn fit(&mut self, now: &Controller) {
        let same = |m: &ModeData| now.modes.get(self.active).is_some_and(|n| (&n.name, n.raw.len()) == (&m.name, m.raw.len()));
        if !self.mode.as_ref().is_some_and(same) {
            self.mode = None;
        }
    }
}

struct Used {
    device: u32,
    key: String,
    /// Where each used zone is in `colors`.
    zones: Vec<(usize, usize)>,
    /// All LEDs of the device. Zones that aren't used keep their color.
    colors: Vec<u32>,
}

pub struct OpenRgb {
    connection: Connection,
    used: Vec<Used>,
    saved: Saved,
}

pub fn open(address: &str, wanted: Option<&[String]>, saved: &Saved) -> Result<OpenRgb, String> {
    let mut connection = Connection::open(address)?;
    let controllers = connection.controllers()?;
    let (mut used, mut modes) = (vec![], vec![]);
    let mut all: All = saved.get().unwrap_or_default();
    let known = all.len();
    for (i, ((key, _), c)) in keys(&controllers).into_iter().zip(controllers).enumerate() {
        let Some(direct) = c.direct() else { continue };
        let (mut zones, mut start) = (vec![], 0usize);
        for (z, zone) in c.zones.iter().enumerate() {
            let end = start.saturating_add(zone.leds);
            let id = format!("{key}/{z}");
            if zone.leds > 0 && end <= c.colors.len() && wanted.is_none_or(|w| w.contains(&id)) {
                zones.push((start, zone.leds));
            }
            start = end;
        }
        if zones.is_empty() || c.colors.len() > MAX_LEDS {
            continue;
        }
        let first = Before { active: c.active, mode: c.modes.get(c.active).cloned(), colors: c.colors.clone() };
        let before = all.entry(key.clone()).or_insert(first);
        before.fit(&c);
        let colors = if before.colors.len() == c.colors.len() { before.colors.clone() } else { c.colors };
        if c.active != direct {
            modes.push((i as u32, direct, c.modes[direct].clone()));
        }
        used.push(Used { device: i as u32, key, zones, colors });
    }
    if used.is_empty() {
        return Err("OpenRGB has no chosen lights that Glint can use.".into());
    }
    if all.len() != known {
        saved.set(&all);
    }
    for (device, direct, mode) in modes {
        connection.set_mode(device, direct, &mode)?;
    }
    Ok(OpenRgb { connection, used, saved: saved.clone() })
}

/// A device whose only mode is Direct gets back the colors it had at the start.
fn restore(connection: &mut Connection, device: u32, before: &Before) -> Result<(), String> {
    // Going back to a mode that saves itself would write to flash. Its colors come back, the effect doesn't.
    let mode = before.mode.as_ref().filter(|m| !m.is_safe_direct() && m.flags & AUTOMATIC_SAVE == 0);
    if let Some(mode) = mode {
        connection.set_mode(device, before.active, mode)?;
    }
    if mode.is_none_or(|m| m.color_mode == PER_LED) { connection.set_colors(device, &before.colors) } else { Ok(()) }
}

/// After a crash.
pub fn give_back(address: &str, saved: &Saved) -> Result<(), String> {
    let mut connection = Connection::open(address)?;
    let controllers = connection.controllers()?;
    let mut all: All = saved.get().unwrap_or_default();
    for (i, ((key, _), c)) in keys(&controllers).into_iter().zip(&controllers).enumerate() {
        let Some(mut before) = all.remove(&key) else { continue };
        before.fit(c);
        // Zones that Glint didn't use still have the color from before
        let changed: Vec<_> = c.colors.iter().enumerate().filter(|(i, color)| before.colors.get(*i) != Some(color)).map(|(_, color)| Some(unpack(*color))).collect();
        if c.direct() == Some(c.active) && c.colors.len() == before.colors.len() && saved.is_glints(&changed) {
            restore(&mut connection, i as u32, &before)?;
        }
    }
    // OpenRGB may still be looking for the others
    if all.is_empty() { saved.clear() } else { saved.set(&all) }
    Ok(())
}

/// Twice the number is twice the light, like in Glint's own colors.
fn pack(color: Rgb) -> u32 {
    let [r, g, b] = color.map(|v| (v * 255.0).round() as u32);
    r | g << 8 | b << 16
}

fn unpack(color: u32) -> Rgb {
    [0, 8, 16].map(|shift| (color >> shift & 255) as f32 / 255.0)
}

impl Output for OpenRgb {
    fn strips(&self) -> Vec<usize> {
        self.used.iter().flat_map(|u| u.zones.iter().map(|z| z.1)).collect()
    }

    /// RAM hangs on a slow bus, and some motherboards take 90 ms for one change.
    fn gap(&self) -> Duration {
        Duration::from_millis(50)
    }

    fn show(&mut self, colors: &[Rgb]) -> Result<(), String> {
        if self.connection.list_changed()? {
            return Err("OpenRGB's list of devices changed.".into());
        }
        let mut colors = colors.iter();
        for used in &mut self.used {
            let before = used.colors.clone();
            for &(start, len) in &used.zones {
                for (led, color) in used.colors[start..start + len].iter_mut().zip(&mut colors) {
                    *led = pack(*color);
                }
            }
            if used.colors != before {
                self.connection.set_colors(used.device, &used.colors)?;
            }
        }
        Ok(())
    }

    fn release(mut self: Box<Self>) -> Option<std::thread::JoinHandle<()>> {
        let all: All = self.saved.get()?;
        for used in &self.used {
            let Some(before) = all.get(&used.key) else { continue };
            if restore(&mut self.connection, used.device, before).is_err() {
                // Tried again after the next connection
                return None;
            }
        }
        self.saved.clear();
        None
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::sync::mpsc::{channel, Receiver, Sender};

    fn text(out: &mut Vec<u8>, text: &str) {
        out.extend((text.len() as u16 + 1).to_le_bytes());
        out.extend(text.as_bytes());
        out.push(0);
    }

    fn numbers(out: &mut Vec<u8>, values: &[u32]) {
        values.iter().for_each(|v| out.extend(v.to_le_bytes()));
    }

    fn mode(name: &str, flags: u32, color_mode: u32, version: u32) -> Vec<u8> {
        let mut out = vec![];
        text(&mut out, name);
        numbers(&mut out, &[9, flags]);
        numbers(&mut out, &vec![0; if version >= 3 { 9 } else { 6 }]);
        numbers(&mut out, &[color_mode]);
        out.extend(1u16.to_le_bytes());
        numbers(&mut out, &[0x0000ff]);
        out
    }

    /// Zones are (LEDs, flags).
    fn controller(name: &str, active: u32, modes: &[Vec<u8>], zones: &[(u32, u32)], version: u32) -> Vec<u8> {
        let mut out = vec![];
        numbers(&mut out, &[0, 1]);
        for part in [name, "vendor", "description", "version", "serial", "location"].iter().filter(|p| version >= 1 || **p != "vendor") {
            text(&mut out, part);
        }
        out.extend((modes.len() as u16).to_le_bytes());
        numbers(&mut out, &[active]);
        out.extend(modes.concat());
        out.extend((zones.len() as u16).to_le_bytes());
        let mut leds = 0;
        for (i, &(size, flags)) in zones.iter().enumerate() {
            let slots = if flags & ONE_COLOR != 0 { size.min(1) } else { size };
            leds += slots;
            text(&mut out, &format!("Zone {i}"));
            // Before version 5, OpenRGB itself says a zone with one color has one LED
            numbers(&mut out, &[1, 0, 30, if version >= 5 { size } else { slots }]);
            // One zone is a grid
            let grid: &[u32] = if i == 1 { &[1, 2, 0, 1] } else { &[] };
            out.extend((grid.len() as u16 * 4).to_le_bytes());
            numbers(&mut out, grid);
            if version >= 4 {
                out.extend(1u16.to_le_bytes());
                text(&mut out, "Segment");
                numbers(&mut out, &[0, 0, size]);
            }
            if version >= 5 {
                numbers(&mut out, &[flags]);
            }
        }
        out.extend((leds as u16).to_le_bytes());
        for _ in 0..leds {
            text(&mut out, "LED");
            numbers(&mut out, &[0]);
        }
        out.extend((leds as u16).to_le_bytes());
        numbers(&mut out, &vec![0x030201; leds as usize]);
        if version >= 5 {
            out.extend(0u16.to_le_bytes());
            numbers(&mut out, &[0]);
        }
        let size = out.len() as u32;
        out[..4].copy_from_slice(&size.to_le_bytes());
        out
    }

    pub type Packet = (u32, u32, Vec<u8>);

    /// A server with two sticks of RAM that only know Direct, a motherboard whose headers take one color each, a
    /// mouse whose Direct mode writes to flash, and a strip in a mode that does.
    pub fn server(version: u32, connections: usize) -> (String, Receiver<Packet>, Sender<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap().to_string();
        let (packets, seen) = channel();
        let (change, changes) = channel::<()>();
        std::thread::spawn(move || {
            let v = version.min(VERSION);
            let direct = mode("Direct", 1 << 5, PER_LED, v);
            let devices = [
                controller("Dominator Platinum", 0, &[direct.clone()], &[(3, 0)], v),
                controller("Dominator Platinum", 0, &[direct.clone()], &[(3, 0)], v),
                controller("Motherboard", 1, &[direct.clone(), mode("Rainbow", 1, 0, v)], &[(12, 1), (2, 0), (0, 1)], v),
                controller("Mouse", 0, &[mode("Static", 1 << 9, 2, v), mode("Direct", 1 << 9 | 1 << 5, PER_LED, v)], &[(1, 0)], v),
                controller("Strip", 1, &[direct, mode("Flash", 1 << 9, 0, v)], &[(1, 0)], v),
            ];
            for _ in 0..connections {
                let Ok((mut stream, _)) = listener.accept() else { return };
                stream.set_read_timeout(Some(Duration::from_millis(20))).unwrap();
                let (mut waiting, mut part) = (vec![], [0; 4096]);
                let answer = |stream: &mut TcpStream, id: u32, device: u32, body: &[u8]| {
                    let mut out = b"ORGB".to_vec();
                    numbers(&mut out, &[device, id, body.len() as u32]);
                    out.extend(body);
                    let _ = stream.write_all(&out);
                };
                loop {
                    if changes.try_recv().is_ok() {
                        answer(&mut stream, LIST_UPDATED, 0, &[]);
                    }
                    match stream.read(&mut part) {
                        Ok(0) => break,
                        Ok(n) => waiting.extend_from_slice(&part[..n]),
                        Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => continue,
                        Err(_) => break,
                    }
                    while waiting.len() >= 16 {
                        assert_eq!(&waiting[..4], b"ORGB");
                        let mut head = Reader(&waiting[4..16]);
                        let (device, id, len) = (head.u32().unwrap(), head.u32().unwrap(), head.u32().unwrap() as usize);
                        if waiting.len() < 16 + len {
                            break;
                        }
                        let body = waiting[16..16 + len].to_vec();
                        waiting.drain(..16 + len);
                        match id {
                            PROTOCOL if version > 0 => answer(&mut stream, id, 0, &version.to_le_bytes()),
                            COUNT => answer(&mut stream, id, 0, &(devices.len() as u32).to_le_bytes()),
                            DATA => {
                                assert_eq!(body.len(), if version == 0 { 0 } else { 4 });
                                answer(&mut stream, id, device, &devices[device as usize]);
                            }
                            _ => {}
                        }
                        let _ = packets.send((device, id, body));
                    }
                }
            }
        });
        (address, seen, change)
    }

    /// The changes to devices since the last look.
    pub fn changes(seen: &Receiver<Packet>) -> Vec<Packet> {
        let mut all = vec![];
        while let Ok(packet) = seen.recv_timeout(Duration::from_millis(200)) {
            if packet.1 >= 1000 {
                all.push(packet);
            }
        }
        all
    }

    fn ids(packets: &[Packet]) -> Vec<(u32, u32)> {
        packets.iter().map(|p| (p.0, p.1)).collect()
    }

    #[test]
    fn gives_back_after_a_crash_what_is_still_in_direct() {
        let (address, seen, _change) = server(5, 1);
        let saved = Saved::default();
        let before = |leds: usize| Before { active: 0, mode: None, colors: vec![0x0000ff; leds] };
        // The motherboard is in another mode now, so someone chose that. The keyboard isn't found yet
        let all: All = [("Dominator Platinum#2", 3), ("Motherboard#1", 3), ("Keyboard#1", 9)].map(|(key, leds)| (key.to_string(), before(leds))).into();
        saved.set(&all);
        give_back(&address, &saved).unwrap();
        let sent = changes(&seen);
        assert_eq!(ids(&sent), [(1, UPDATE_LEDS)]);
        assert_eq!(sent[0].2[6..10], 0x0000ffu32.to_le_bytes());
        assert_eq!(saved.get::<All>().unwrap().into_keys().collect::<Vec<_>>(), ["Keyboard#1"]);
    }

    #[test]
    fn lists_zones_and_says_what_is_missing() {
        for version in [0, 1, 3, 4, 5, 6] {
            let (address, _seen, _change) = server(version, 1);
            let found = probe(&address).unwrap();
            let parts: Vec<_> = found.parts.iter().map(|p| (p.id.as_str(), p.leds, p.note.as_str())).collect();
            assert_eq!(
                parts,
                [
                    ("Dominator Platinum#1/0", 3, ""),
                    ("Dominator Platinum#2/0", 3, ""),
                    ("Motherboard#1/0", 1, ""),
                    ("Motherboard#1/1", 2, ""),
                    ("Motherboard#1/2", 0, "no-size"),
                    ("Mouse#1/0", 1, "no-direct"),
                    ("Strip#1/0", 1, ""),
                ],
                "version {version}"
            );
            assert_eq!(found.parts[1].name, "Dominator Platinum 2: Zone 0");
        }
    }

    #[test]
    fn uses_only_direct_mode_and_puts_everything_back() {
        let (address, seen, _change) = server(5, 1);
        let saved = Saved::default();
        let mut open = open(&address, None, &saved).unwrap();
        assert_eq!(open.strips(), [3, 3, 1, 2, 1]);
        open.show(&[[1.0, 0.5, 0.0]; 10]).unwrap();
        // Nothing new, so nothing is sent
        open.show(&[[1.0, 0.5, 0.0]; 10]).unwrap();
        let sent = changes(&seen);
        assert_eq!(ids(&sent), [(2, UPDATE_MODE), (4, UPDATE_MODE), (0, UPDATE_LEDS), (1, UPDATE_LEDS), (2, UPDATE_LEDS), (4, UPDATE_LEDS)]);
        assert_eq!(sent[0].2[..4], (sent[0].2.len() as u32).to_le_bytes());
        assert_eq!(sent[0].2[4..8], 0u32.to_le_bytes());
        assert_eq!(sent[2].2[..10], [18, 0, 0, 0, 3, 0, 255, 128, 0, 0]);

        Box::new(open).release();
        let sent = changes(&seen);
        // RAM gets its colors back. So does the strip, because its own mode writes to flash.
        assert_eq!(ids(&sent), [(0, UPDATE_LEDS), (1, UPDATE_LEDS), (2, UPDATE_MODE), (4, UPDATE_LEDS)]);
        assert_eq!(sent[0].2[6..10], 0x030201u32.to_le_bytes());
        assert_eq!(sent[2].2[4..8], 1u32.to_le_bytes());
        assert!(saved.is_empty());
    }

    #[test]
    fn uses_chosen_zones_and_remembers_the_first_look_after_a_lost_connection() {
        let (address, seen, change) = server(4, 2);
        let saved = Saved::default();
        let wanted = ["Motherboard#1/1".to_string()];
        let mut first = open(&address, Some(&wanted), &saved).unwrap();
        assert_eq!(first.strips(), [2]);
        first.show(&[[0.0, 0.0, 1.0]; 2]).unwrap();
        // The other zone of the same device keeps its color
        assert_eq!(changes(&seen)[1].2[6..], [1, 2, 3, 0, 0, 0, 255, 0, 0, 0, 255, 0]);
        change.send(()).unwrap();
        std::thread::sleep(Duration::from_millis(100));
        assert!(first.show(&[[1.0; 3]; 2]).is_err());
        drop(first);
        let mut all: All = saved.get().unwrap();
        all.get_mut("Motherboard#1").unwrap().colors = vec![7; 3];
        saved.set(&all);
        let second = open(&address, Some(&wanted), &saved).unwrap();
        assert_eq!(second.used[0].colors, [7; 3]);
    }

    #[test]
    fn refuses_other_servers_and_broken_data() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap().to_string();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let _ = stream.write_all(b"HTTP/1.1 400 Bad Request\r\n\r\n");
            std::thread::sleep(Duration::from_secs(1));
        });
        assert_eq!(probe(&address).err().unwrap(), NOT_OPENRGB);
        let whole = controller("RAM", 0, &[mode("Direct", 0, 1, 4)], &[(3, 0), (2, 0)], 4);
        assert!(Controller::read(&whole, 4).is_some());
        for len in 0..whole.len() {
            assert!(Controller::read(&whole[..len], 4).is_none());
        }
    }
}
