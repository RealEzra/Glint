//! Mixtapes together with their music, in one .glinttape file that opens Glint. Inside, it's a plain .zip that isn't
//! compressed, since music hardly gets smaller, so programs for those can open it too. A file from someone else can say anything: of its names only the
//! number and the type count, and each song is checked before it's kept.

use crate::library;
use lofty::file::{AudioFile, FileType};
use lofty::probe::Probe;
use serde::Serialize;
use serde_json::Value;
use std::fs::File;
use std::io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::{async_runtime, AppHandle, Emitter, Manager, State, WebviewWindow};

const TAPE: &str = "mixtape.json";
const ENDING: &str = "glinttape";
const MAX_TAPE: u64 = 200_000;
/// 60 on each side, as in mixtape.ts.
const MAX_SIDE: usize = 60;
/// A .zip with larger ones would need another format.
const MAX_BYTES: u64 = 4_000_000_000;
const TYPES: [&str; 6] = ["mp3", "m4a", "flac", "ogg", "opus", "wav"];
/// In a tape's folder when it was deleted. Its songs go the next time Glint starts, so it can still be taken back.
const DELETED: &str = "deleted";
const NOT_ONE: &str = "This file is damaged or isn't a mixtape from Glint.";

fn text(err: io::Error) -> String {
    match err.kind() {
        io::ErrorKind::StorageFull => "There isn't enough room on the drive.".into(),
        io::ErrorKind::InvalidData => NOT_ONE.into(),
        _ => format!("The file couldn't be read or written: {err}"),
    }
}

fn damaged() -> io::Error {
    io::ErrorKind::InvalidData.into()
}

// ---- The .zip ----

fn crc(before: u32, bytes: &[u8]) -> u32 {
    static TABLE: OnceLock<[u32; 256]> = OnceLock::new();
    let table = TABLE.get_or_init(|| {
        std::array::from_fn(|i| (0..8).fold(i as u32, |c, _| if c & 1 == 1 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 }))
    });
    !bytes.iter().fold(!before, |c, b| table[((c ^ u32::from(*b)) & 0xFF) as usize] ^ (c >> 8))
}

/// Copies exactly `size` bytes and returns their checksum.
fn copy(from: &mut impl Read, to: &mut impl Write, size: u64) -> io::Result<u32> {
    let mut buffer = vec![0; 256 * 1024];
    let (mut left, mut sum) = (size, 0);
    while left > 0 {
        let most = left.min(buffer.len() as u64) as usize;
        let read = from.read(&mut buffer[..most])?;
        if read == 0 {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        to.write_all(&buffer[..read])?;
        sum = crc(sum, &buffer[..read]);
        left -= read as u64;
    }
    Ok(sum)
}

struct Entry {
    name: String,
    crc: u32,
    size: u32,
    /// Where its header begins.
    at: u32,
}

impl Entry {
    /// What both of its headers have in common.
    fn shared(&self) -> Vec<u8> {
        let mut b = Vec::new();
        // Version 2.0, names in UTF-8, not compressed, and no date
        for part in [20u16, 0x0800, 0, 0, 0x21] {
            b.extend(part.to_le_bytes());
        }
        for part in [self.crc, self.size, self.size] {
            b.extend(part.to_le_bytes());
        }
        b.extend((self.name.len() as u16).to_le_bytes());
        b.extend(0u16.to_le_bytes());
        b
    }
}

/// Writes the parts one after another.
fn pack(out: &Path, tape: &str, songs: &[(String, PathBuf)]) -> io::Result<()> {
    let mut file = BufWriter::new(File::create(out)?);
    let mut entries = Vec::new();
    let mut add = |file: &mut BufWriter<File>, name: &str, from: &mut dyn Read, size: u64| -> io::Result<()> {
        let at = file.stream_position()?;
        if at + size > MAX_BYTES {
            return Err(io::Error::other("it would be larger than 4 GB"));
        }
        let mut entry = Entry { name: name.into(), crc: 0, size: size as u32, at: at as u32 };
        let write = |file: &mut BufWriter<File>, entry: &Entry| -> io::Result<()> {
            file.write_all(b"PK\x03\x04")?;
            file.write_all(&entry.shared())?;
            file.write_all(entry.name.as_bytes())
        };
        write(file, &entry)?;
        entry.crc = copy(&mut { from }, file, size)?;
        // The checksum goes before the song, but is only known after it
        let end = file.stream_position()?;
        file.seek(SeekFrom::Start(at))?;
        write(file, &entry)?;
        file.seek(SeekFrom::Start(end))?;
        entries.push(entry);
        Ok(())
    };
    add(&mut file, TAPE, &mut tape.as_bytes(), tape.len() as u64)?;
    for (name, path) in songs {
        let mut song = File::open(path)?;
        let size = song.metadata()?.len();
        add(&mut file, name, &mut song, size)?;
    }
    let start = file.stream_position()?;
    for entry in &entries {
        file.write_all(b"PK\x01\x02\x14\x00")?;
        file.write_all(&entry.shared())?;
        file.write_all(&[0; 10])?;
        file.write_all(&entry.at.to_le_bytes())?;
        file.write_all(entry.name.as_bytes())?;
    }
    let size = (file.stream_position()? - start) as u32;
    let count = (entries.len() as u16).to_le_bytes();
    file.write_all(b"PK\x05\x06\0\0\0\0")?;
    file.write_all(&count)?;
    file.write_all(&count)?;
    file.write_all(&size.to_le_bytes())?;
    file.write_all(&(start as u32).to_le_bytes())?;
    file.write_all(&[0; 2])?;
    file.into_inner().map_err(|e| e.into_error())?.sync_all()
}

fn number(bytes: &[u8], at: usize, size: usize) -> io::Result<u64> {
    let part = bytes.get(at..at + size).ok_or_else(damaged)?;
    Ok(part.iter().rev().fold(0, |sum, b| sum << 8 | u64::from(*b)))
}

/// Lists what's in a .zip. Only ones like Glint's own, where everything lies open.
fn entries(file: &mut File) -> io::Result<Vec<Entry>> {
    let length = file.metadata()?.len();
    let tail = length.min(65_557);
    file.seek(SeekFrom::Start(length - tail))?;
    let mut end = Vec::new();
    file.take(tail).read_to_end(&mut end)?;
    let at = end.windows(4).rposition(|w| w == b"PK\x05\x06").ok_or_else(damaged)?;
    let (count, size, start) = (number(&end, at + 10, 2)?, number(&end, at + 12, 4)?, number(&end, at + 16, 4)?);
    if count > 400 || size > 1_000_000 || start + size > length {
        return Err(damaged());
    }
    let mut list = Vec::new();
    file.seek(SeekFrom::Start(start))?;
    file.take(size).read_to_end(&mut list)?;
    let (mut found, mut at, mut total) = (Vec::new(), 0, 0);
    for _ in 0..count {
        if list.get(at..at + 4) != Some(b"PK\x01\x02") {
            return Err(damaged());
        }
        let [flags, method] = [number(&list, at + 8, 2)?, number(&list, at + 10, 2)?];
        let [packed, size] = [number(&list, at + 20, 4)?, number(&list, at + 24, 4)?];
        let [name, extra, note] = [number(&list, at + 28, 2)?, number(&list, at + 30, 2)?, number(&list, at + 32, 2)?];
        let bytes = list.get(at + 46..at + 46 + name as usize).ok_or_else(damaged)?;
        total += size;
        // With a password or compressed. Parts can't add up to more than the file either.
        if flags & 1 == 1 || method != 0 || packed != size || total > start {
            return Err(io::Error::other("it was changed by another program. Ask for the original file"));
        }
        found.push(Entry {
            name: String::from_utf8_lossy(bytes).into_owned(),
            crc: number(&list, at + 16, 4)? as u32,
            size: size as u32,
            at: number(&list, at + 42, 4)? as u32,
        });
        at += 46 + (name + extra + note) as usize;
    }
    Ok(found)
}

/// Copies one part out of the .zip, and checks that it arrived whole.
fn unpack(file: &mut File, entry: &Entry, to: &mut impl Write) -> io::Result<()> {
    let mut head = [0; 30];
    file.seek(SeekFrom::Start(u64::from(entry.at)))?;
    file.read_exact(&mut head)?;
    if !head.starts_with(b"PK\x03\x04") {
        return Err(damaged());
    }
    file.seek(SeekFrom::Current((number(&head, 26, 2)? + number(&head, 28, 2)?) as i64))?;
    if copy(file, to, u64::from(entry.size))? != entry.crc {
        return Err(damaged());
    }
    Ok(())
}

// ---- The songs ----

fn type_of(name: &str) -> Option<&'static str> {
    let (_, end) = name.rsplit_once('.')?;
    TYPES.into_iter().find(|t| end.eq_ignore_ascii_case(t))
}

/// "07 Anyone - Anything.mp3" is the seventh song. The rest of the name is only for people.
fn place_of(name: &str) -> Option<(usize, &'static str)> {
    let digits: String = name.chars().take(4).take_while(char::is_ascii_digit).collect();
    let place = digits.parse::<usize>().ok().filter(|n| (1..=MAX_SIDE * 2).contains(n))?;
    Some((place - 1, type_of(name)?))
}

/// The parts of an MP4 file between two places: what they are, and where their insides begin and end.
fn boxes(file: &mut (impl Read + Seek), mut at: u64, end: u64) -> io::Result<Vec<([u8; 4], u64, u64)>> {
    let mut found = Vec::new();
    while at + 8 <= end && found.len() < 10_000 {
        let mut head = [0; 16];
        file.seek(SeekFrom::Start(at))?;
        file.read_exact(&mut head[..8])?;
        let mut size = u64::from(u32::from_be_bytes([head[0], head[1], head[2], head[3]]));
        let mut inside = 8;
        if size == 1 {
            file.read_exact(&mut head[8..])?;
            size = head[8..].iter().fold(0, |sum, b| sum << 8 | u64::from(*b));
            inside = 16;
        } else if size == 0 {
            size = end - at;
        }
        if size < inside || size > end - at {
            return Err(damaged());
        }
        found.push(([head[4], head[5], head[6], head[7]], at + inside, at + size));
        at += size;
    }
    Ok(found)
}

/// Whether an MP4 file is locked to whoever bought or rented it. Nobody else can play it then. `None` when it doesn't say.
fn is_locked(file: &mut (impl Read + Seek), length: u64) -> Option<bool> {
    let mut level = vec![(0, length)];
    for name in [b"moov", b"trak", b"mdia", b"minf", b"stbl", b"stsd"] {
        let mut next = Vec::new();
        for (from, to) in level {
            next.extend(boxes(file, from, to).ok()?.into_iter().filter(|b| &b.0 == name).map(|b| (b.1, b.2)));
        }
        level = next;
    }
    let mut locked = None;
    for (from, to) in level {
        // After its version and how many there are
        for (kind, ..) in boxes(file, from + 8, to).ok()? {
            locked = Some(locked == Some(true) || matches!(&kind, b"drms" | b"drmi" | b"drmt" | b"enca" | b"encv"));
        }
    }
    locked
}

/// Whether this file can go to someone else.
fn can_give(path: &Path) -> bool {
    let Ok(mut file) = File::open(path) else { return false };
    let mut head = [0; 12];
    let is_mp4 = file.read_exact(&mut head).is_ok() && &head[4..8] == b"ftyp";
    let named = type_of(&path.to_string_lossy());
    if !is_mp4 && named != Some("m4a") {
        return named.is_some();
    }
    let length = file.metadata().map(|m| m.len()).unwrap_or(0);
    is_locked(&mut BufReader::new(file), length) == Some(false)
}

/// Whether a file from someone else is really the kind of music that it says, and can be played.
fn is_song(path: &Path, named: &str) -> bool {
    let length = library::unless_it_panics(|| {
        let probe = Probe::open(path).ok()?.guess_file_type().ok()?;
        let fits = match probe.file_type()? {
            FileType::Mpeg => named == "mp3",
            FileType::Mp4 => named == "m4a",
            FileType::Flac => named == "flac",
            FileType::Vorbis | FileType::Speex => named == "ogg",
            FileType::Opus => named == "opus" || named == "ogg",
            FileType::Wav => named == "wav",
            _ => false,
        };
        fits.then_some(())?;
        Some(probe.read().ok()?.properties().duration())
    });
    length.is_some_and(|d| !d.is_zero()) && can_give(path)
}

/// Title and artist of each song, side A first.
fn songs_on(tape: &str) -> Option<Vec<(String, String)>> {
    let tape: Value = serde_json::from_str(tape).ok()?;
    if tape["app"] != "glint" || tape["kind"] != "mixtape" {
        return None;
    }
    let mut songs = Vec::new();
    for side in tape["sides"].as_array()?.iter().take(2) {
        let side = side.as_array().filter(|s| s.len() <= MAX_SIDE)?;
        songs.extend(side.iter().map(|s| (s["title"].as_str().unwrap_or_default().into(), s["artist"].as_str().unwrap_or_default().into())));
    }
    Some(songs)
}

/// Letters, digits and a few signs, so it's a fine name for a file everywhere.
fn plain(name: &str, most: usize) -> String {
    let kept: String = name.chars().map(|c| if c.is_alphanumeric() || "-_'&()".contains(c) { c } else { ' ' }).collect();
    let words: String = kept.split_whitespace().collect::<Vec<_>>().join(" ");
    words.chars().take(most).collect::<String>().trim().into()
}

fn song_name(place: usize, (title, artist): &(String, String), kind: &str) -> String {
    let (title, artist) = (plain(title, 60), plain(artist, 40));
    let name = [artist, title].into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join(" - ");
    format!("{:02} {}.{kind}", place + 1, if name.is_empty() { "Song" } else { &name })
}

fn read_tape(path: &Path) -> Result<(String, Vec<Entry>), String> {
    let mut file = File::open(path).map_err(text)?;
    let mut start = [0; 2];
    let is_zip = file.read_exact(&mut start).is_ok() && &start == b"PK";
    let (bytes, entries) = if is_zip {
        let entries = entries(&mut file).map_err(text)?;
        let tape = entries.iter().find(|e| e.name == TAPE && u64::from(e.size) <= MAX_TAPE).ok_or(NOT_ONE)?;
        let mut bytes = Vec::new();
        unpack(&mut file, tape, &mut bytes).map_err(text)?;
        (bytes, entries)
    } else {
        // Without the music
        file.rewind().map_err(text)?;
        let mut bytes = Vec::new();
        file.take(MAX_TAPE + 1).read_to_end(&mut bytes).map_err(text)?;
        (bytes, Vec::new())
    };
    let tape = String::from_utf8(bytes).ok().filter(|t| t.len() as u64 <= MAX_TAPE).ok_or(NOT_ONE)?;
    Ok((tape, entries.into_iter().filter(|e| place_of(&e.name).is_some()).collect()))
}

/// Writes the songs into `folder`, which is new. Each is where it was on the tape, and `None` is one that can't be played.
/// Nothing is left when something goes wrong.
fn write_songs(tape_file: &Path, folder: &Path, name: impl Fn(usize, &(String, String), &str) -> String) -> Result<Vec<Option<PathBuf>>, String> {
    let (tape, entries) = read_tape(tape_file)?;
    let songs = songs_on(tape.trim_start_matches('\u{feff}')).ok_or(NOT_ONE)?;
    let mut kept: Vec<Option<PathBuf>> = vec![None; songs.len()];
    let mut file = File::open(tape_file).map_err(text)?;
    let mut write_all = || -> io::Result<()> {
        for entry in &entries {
            let Some((place, kind)) = place_of(&entry.name) else { continue };
            let Some(song) = songs.get(place).filter(|_| kept[place].is_none()) else { continue };
            let path = folder.join(name(place, song, kind));
            let mut out = File::options().write(true).create_new(true).open(&path)?;
            let written = unpack(&mut file, entry, &mut out);
            drop(out);
            match written {
                Ok(()) if is_song(&path, kind) => kept[place] = Some(path),
                Err(err) if !matches!(err.kind(), io::ErrorKind::InvalidData | io::ErrorKind::UnexpectedEof) => {
                    let _ = std::fs::remove_file(&path);
                    return Err(err);
                }
                _ => std::fs::remove_file(&path)?,
            }
        }
        Ok(())
    };
    let result = write_all();
    if result.is_err() || kept.iter().all(Option::is_none) {
        for path in kept.iter().flatten() {
            let _ = std::fs::remove_file(path);
        }
        let _ = std::fs::remove_dir(folder);
    }
    result.map(|()| kept).map_err(text)
}

// ---- Songs that are only on a tape ----

/// Not with the settings, since those can follow someone to another computer.
fn tapes(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::devtools::local_data_dir(app).map_err(|e| e.to_string())?.join("tapes"))
}

fn is_id(id: &str) -> bool {
    id.len() == 36 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
}

fn is_ours(name: &str) -> bool {
    place_of(name).is_some_and(|(place, kind)| name == format!("{:02}.{kind}", place + 1))
}

fn is_in(tapes: &Path, path: &str) -> bool {
    let parts: Vec<_> = Path::new(path).components().rev().take(2).filter_map(|p| p.as_os_str().to_str()).collect();
    let [name, id] = parts[..] else { return false };
    is_id(id) && is_ours(name) && tapes.join(id).join(name).to_str() == Some(path)
}

/// Whether this is a song that came with a mixtape.
pub fn is_one(app: &AppHandle, path: &str) -> bool {
    tapes(app).is_ok_and(|tapes| is_in(&tapes, path))
}

fn list(tapes: &Path) -> Vec<String> {
    let names = |dir: &Path| -> Vec<String> {
        let all = std::fs::read_dir(dir).into_iter().flatten().flatten();
        all.filter_map(|e| e.file_name().into_string().ok()).collect()
    };
    let mut found = Vec::new();
    for folder in names(tapes).into_iter().filter(|id| is_id(id)).map(|id| tapes.join(id)) {
        let songs = names(&folder).into_iter().filter(|n| is_ours(n)).map(|n| folder.join(n));
        if folder.join(DELETED).exists() {
            // Only what Glint put there, one by one
            songs.for_each(|song| drop(std::fs::remove_file(song)));
            let _ = std::fs::remove_file(folder.join(DELETED));
            let _ = std::fs::remove_dir(&folder);
        } else {
            found.extend(songs.filter_map(|song| song.to_str().map(Into::into)));
        }
    }
    found
}

fn forget(tapes: &Path, id: &str, forget: bool) -> io::Result<()> {
    let folder = tapes.join(id);
    if !is_id(id) || !folder.is_dir() {
        return Ok(());
    }
    let mark = folder.join(DELETED);
    if forget {
        File::create(mark).map(drop)
    } else if mark.exists() {
        std::fs::remove_file(mark)
    } else {
        Ok(())
    }
}

// ---- For the page ----

/// Files that someone chose or opened with Glint. Their paths stay here.
#[derive(Default)]
pub struct ChosenTape {
    /// The one that the page asks about.
    chosen: Mutex<Option<PathBuf>>,
    /// Opened from the desktop, until the page is there to ask.
    opened: Mutex<Option<PathBuf>>,
}

fn is_tape(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case(ENDING))
}

/// The mixtape in what the system starts Glint with. Linux may write it as an address.
fn tape_in(args: impl IntoIterator<Item = String>, folder: &Path) -> Option<PathBuf> {
    args.into_iter()
        .map(|arg| match tauri::Url::parse(&arg) {
            Ok(url) if url.scheme() == "file" => url.to_file_path().unwrap_or_default(),
            _ => folder.join(arg),
        })
        .find(|path| is_tape(path))
}

/// Remembers a mixtape that was opened from the desktop. False when there's none.
pub fn open(app: &AppHandle, args: impl IntoIterator<Item = String>, folder: &Path) -> bool {
    let Some(path) = tape_in(args, folder) else { return false };
    *app.state::<ChosenTape>().opened.lock().unwrap_or_else(|e| e.into_inner()) = Some(path);
    let _ = app.emit_to("main", crate::app_links::EVENT, ());
    true
}

#[derive(Serialize)]
pub struct Chosen {
    tape: String,
    songs: usize,
    bytes: u64,
}

#[derive(Serialize)]
pub struct Kept {
    /// Where each song is now, side A first. `None` for those that weren't in the file or can't be played.
    files: Vec<Option<String>>,
    /// The folder that the library should have, if the songs went there.
    folder: Option<String>,
}

async fn work<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// Asks where to save a tape and its songs in one file. Returns the places of songs that can't be given away, or nothing
/// when the person closed the window.
#[tauri::command]
pub async fn save_tape_with_music(
    window: WebviewWindow,
    library: State<'_, library::SharedLibrary>,
    name: String,
    tape: String,
    songs: Vec<Option<String>>,
) -> Result<Option<Vec<usize>>, String> {
    use tauri_plugin_dialog::DialogExt;
    let names = songs_on(&tape).filter(|n| n.len() == songs.len() && tape.len() as u64 <= MAX_TAPE).ok_or(NOT_ONE)?;
    let library = std::sync::Arc::clone(&library.0);
    work(move || {
        let app = window.app_handle();
        let (mut parts, mut left_out) = (Vec::new(), Vec::new());
        for (place, path) in songs.into_iter().enumerate() {
            let Some(path) = path else { continue };
            let kind = type_of(&path).filter(|_| library.allows(app, &path) && can_give(Path::new(&path)));
            match kind {
                Some(kind) => parts.push((song_name(place, &names[place], kind), PathBuf::from(path))),
                None => left_out.push(place),
            }
        }
        if parts.is_empty() {
            return Err("None of these songs can go into a file. They're protected, or Glint can't read them.".into());
        }
        let dialog = window.dialog().file().set_parent(&window);
        let Some(path) = dialog.set_file_name(name).add_filter("Glint mixtape", &[ENDING]).blocking_save_file() else {
            return Ok(None);
        };
        let path = path.into_path().map_err(|e| e.to_string())?;
        if !is_tape(&path) {
            return Err("Choose a name that ends with .glinttape.".into());
        }
        // It can be many megabytes
        let _ = window.emit("glint-tape-saving", ());
        let temp = path.with_extension("glinttape.tmp");
        pack(&temp, &tape, &parts).and_then(|()| std::fs::rename(&temp, &path)).map_err(|err| {
            let _ = std::fs::remove_file(&temp);
            text(err)
        })?;
        Ok(Some(left_out))
    })
    .await
}

/// Asks for a mixtape, with or without music, and reads what's on it. Nothing is kept yet.
#[tauri::command]
pub async fn pick_tape_file(window: WebviewWindow) -> Result<Option<Chosen>, String> {
    use tauri_plugin_dialog::DialogExt;
    work(move || {
        let dialog = window.dialog().file().set_parent(&window);
        let Some(path) = dialog.add_filter("Mixtape", &[ENDING, "zip", "json"]).blocking_pick_file() else {
            return Ok(None);
        };
        let path = path.into_path().map_err(|e| e.to_string())?;
        choose(window.app_handle(), path).map(Some)
    })
    .await
}

fn choose(app: &AppHandle, path: PathBuf) -> Result<Chosen, String> {
    let (tape, entries) = read_tape(&path)?;
    *app.state::<ChosenTape>().chosen.lock().unwrap_or_else(|e| e.into_inner()) = Some(path);
    Ok(Chosen { tape, songs: entries.len(), bytes: entries.iter().map(|e| u64::from(e.size)).sum() })
}

/// The mixtape that someone opened from the desktop, once.
#[tauri::command]
pub async fn take_tape_file(window: WebviewWindow) -> Result<Option<Chosen>, String> {
    if window.label() != "main" {
        return Ok(None);
    }
    work(move || {
        let app = window.app_handle();
        let opened = app.state::<ChosenTape>().opened.lock().unwrap_or_else(|e| e.into_inner()).take();
        opened.map(|path| choose(app, path)).transpose()
    })
    .await
}

/// A new folder for a tape's songs, where someone finds them without Glint too.
fn library_folder(music: &Path, label: &str) -> io::Result<(PathBuf, PathBuf)> {
    let root = music.join("Glint mixtapes");
    std::fs::create_dir_all(&root)?;
    let label = Some(plain(label, 50)).filter(|l| !l.is_empty()).unwrap_or_else(|| "Untitled".into());
    for copy in 1..1000 {
        let folder = root.join(if copy == 1 { format!("{label} (mixtape)") } else { format!("{label} (mixtape {copy})") });
        match std::fs::create_dir(&folder) {
            Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {}
            other => return other.map(|()| (root, folder)),
        }
    }
    Err(io::ErrorKind::AlreadyExists.into())
}

/// Keeps the songs of the chosen file, either only for the tape with this ID or for the whole library.
#[tauri::command]
pub async fn keep_tape_music(app: AppHandle, id: String, library: bool) -> Result<Kept, String> {
    work(move || {
        let chosen = app.state::<ChosenTape>().chosen.lock().unwrap_or_else(|e| e.into_inner()).take();
        let chosen = chosen.ok_or("Choose the file again.")?;
        let shown = |p: &PathBuf| p.to_string_lossy().into_owned();
        let (files, folder) = if library {
            let (tape, _) = read_tape(&chosen)?;
            let label = serde_json::from_str::<Value>(&tape).ok().and_then(|t| t["label"].as_str().map(String::from));
            let music = app.path().audio_dir().map_err(|_| "Glint can't find your Music folder.")?;
            let (root, folder) = library_folder(&music, &label.unwrap_or_default()).map_err(text)?;
            (write_songs(&chosen, &folder, song_name)?, Some(shown(&root)))
        } else {
            if !is_id(&id) {
                return Err(NOT_ONE.into());
            }
            let folder = tapes(&app)?.join(id);
            std::fs::create_dir_all(tapes(&app)?).and_then(|()| std::fs::create_dir(&folder)).map_err(text)?;
            (write_songs(&chosen, &folder, |place, _, kind| format!("{:02}.{kind}", place + 1))?, None)
        };
        let folder = folder.filter(|_| files.iter().any(Option::is_some));
        Ok(Kept { files: files.iter().map(|f| f.as_ref().map(shown)).collect(), folder })
    })
    .await
}

/// The songs that came with mixtapes. Called once when the page starts, when deleted tapes can't be taken back anymore.
#[tauri::command]
pub async fn list_tape_music(app: AppHandle) -> Result<Vec<String>, String> {
    work(move || Ok(list(&tapes(&app)?))).await
}

#[tauri::command(async)]
pub fn forget_tape_music(app: AppHandle, id: String, forget: bool) -> Result<(), String> {
    self::forget(&tapes(&app)?, &id, forget).map_err(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::tests::{temp, write_wav};

    const ID: &str = "0b7c1e52-3f0a-4c51-9a53-6d1f2a7f9e10";

    fn tape(songs: &[&str]) -> String {
        let songs: Vec<_> = songs.iter().map(|t| serde_json::json!({ "title": t, "artist": "Ann/../B:C" })).collect();
        serde_json::json!({ "app": "glint", "kind": "mixtape", "format": 1, "label": "Für dich", "sides": [songs, []] }).to_string()
    }

    fn folder(name: &str) -> PathBuf {
        let dir = temp(name);
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn mp4_box(name: &[u8; 4], inside: &[u8]) -> Vec<u8> {
        [&(inside.len() as u32 + 8).to_be_bytes()[..], name, inside].concat()
    }

    fn mp4(codec: &[u8; 4]) -> Vec<u8> {
        let stsd = mp4_box(b"stsd", &[&[0, 0, 0, 0, 0, 0, 0, 1][..], &mp4_box(codec, &[0; 28])].concat());
        let inside = [b"stbl", b"minf", b"mdia", b"trak", b"moov"].into_iter().fold(stsd, |inside, name| mp4_box(name, &inside));
        [mp4_box(b"ftyp", b"M4A \0\0\0\0"), inside].concat()
    }

    #[test]
    fn checksums_are_the_usual_ones() {
        assert_eq!(crc(0, b"123456789"), 0xCBF4_3926);
        assert_eq!(crc(crc(0, b"1234"), b"56789"), 0xCBF4_3926);
    }

    #[test]
    fn songs_come_back_as_they_were() {
        let dir = folder("tape-round");
        let (a, b, file) = (dir.join("a.wav"), dir.join("b.wav"), dir.join("t.zip"));
        write_wav(&a, 1);
        write_wav(&b, 2);
        let text = tape(&["One", "Missing", "Three?*"]);
        let names = songs_on(&text).unwrap();
        pack(&file, &text, &[(song_name(0, &names[0], "wav"), a.clone()), (song_name(2, &names[2], "wav"), b.clone())]).unwrap();
        let (read, entries) = read_tape(&file).unwrap();
        assert_eq!(read, text);
        assert_eq!(entries.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), ["01 Ann B C - One.wav", "03 Ann B C - Three.wav"]);

        let out = dir.join("out");
        std::fs::create_dir(&out).unwrap();
        let kept = write_songs(&file, &out, song_name).unwrap();
        assert_eq!(std::fs::read(kept[0].as_ref().unwrap()).unwrap(), std::fs::read(a).unwrap());
        assert_eq!(std::fs::read(kept[2].as_ref().unwrap()).unwrap(), std::fs::read(b).unwrap());
        assert!(kept[1].is_none() && kept.len() == 3);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn names_in_a_file_lead_nowhere() {
        let dir = folder("tape-names");
        let (song, file, out) = (dir.join("a.wav"), dir.join("t.zip"), dir.join("out"));
        write_wav(&song, 1);
        let fake = dir.join("fake.mp3");
        std::fs::write(&fake, b"MZ this is a program").unwrap();
        let bad = ["../../evil.wav", "/evil.wav", "C:\\evil.wav", "00 a.wav", "121 a.wav", "9999999999 a.wav", "01 a.exe", "01", "a.wav"];
        for name in bad {
            assert!(place_of(name).is_none(), "{name}");
        }
        let mut parts: Vec<_> = bad.iter().map(|n| (n.to_string(), song.clone())).collect();
        parts.extend([
            ("01/../../../evil.wav".into(), song.clone()),
            ("01 again.wav".into(), song.clone()),
            ("02 fake.mp3".into(), fake.clone()),
            ("02 wrong type.mp3".into(), song.clone()),
            // Not on the tape
            ("09 x.wav".into(), song.clone()),
        ]);
        pack(&file, &tape(&["One", "Two"]), &parts).unwrap();
        std::fs::create_dir(&out).unwrap();
        let kept = write_songs(&file, &out, |place, _, kind| format!("{:02}.{kind}", place + 1)).unwrap();
        assert_eq!(kept, [Some(out.join("01.wav")), None]);
        assert_eq!(std::fs::read_dir(&out).unwrap().count(), 1);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 4);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn damaged_files_leave_nothing_behind() {
        let dir = folder("tape-damaged");
        let (song, file, out) = (dir.join("a.wav"), dir.join("t.zip"), dir.join("out"));
        write_wav(&song, 1);
        pack(&file, &tape(&["One"]), &[("01.wav".into(), song)]).unwrap();
        let whole = std::fs::read(&file).unwrap();
        // One changed byte in the song, which its checksum finds
        let mut bytes = whole.clone();
        let middle = bytes.len() / 2;
        bytes[middle] ^= 1;
        std::fs::write(&file, &bytes).unwrap();
        std::fs::create_dir(&out).unwrap();
        assert_eq!(write_songs(&file, &out, song_name).unwrap(), [None]);
        assert!(!out.exists());
        // Cut off or changed anywhere in its lists: an error at most
        for cut in (0..whole.len()).step_by(997).chain(whole.len() - 200..whole.len()) {
            std::fs::write(&file, &whole[..cut]).unwrap();
            // The last two bytes only say that there's no comment
            assert!(read_tape(&file).is_err() || cut == 0 || cut > whole.len() - 3, "{cut}");
        }
        for at in whole.len() - 200..whole.len() {
            let mut bytes = whole.clone();
            bytes[at] ^= 0xFF;
            std::fs::write(&file, &bytes).unwrap();
            let _ = read_tape(&file);
        }
        for text in ["{}", "[]", "PK", "{\"app\":\"glint\"}"] {
            std::fs::write(&file, text).unwrap();
            assert!(write_songs(&file, &out, song_name).is_err());
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn protected_songs_stay_at_home() {
        let dir = folder("tape-locked");
        let give = |name: &str, bytes: &[u8]| {
            std::fs::write(dir.join(name), bytes).unwrap();
            can_give(&dir.join(name))
        };
        assert!(give("free.m4a", &mp4(b"mp4a")) && give("free2.m4a", &mp4(b"alac")));
        // Whatever it's called
        for (name, codec) in [("a.m4a", b"drms"), ("b.m4a", b"enca"), ("c.mp3", b"drms")] {
            assert!(!give(name, &mp4(codec)), "{name}");
        }
        assert!(!give("odd.m4a", b"nothing in here") && !give("cut.m4a", &mp4(b"mp4a")[..60]) && !give("list.txt", b"x"));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn deleted_tapes_can_be_taken_back_until_the_next_start() {
        let dir = folder("tape-list");
        let home = dir.join(ID);
        std::fs::create_dir_all(&home).unwrap();
        for name in ["01.wav", "mine.txt"] {
            std::fs::write(home.join(name), b"x").unwrap();
        }
        let song = home.join("01.wav").to_string_lossy().into_owned();
        assert!(is_in(&dir, &song));
        let above = home.join("..").join(ID).join("01.wav").to_string_lossy().into_owned();
        for other in [above.as_str(), &song.replace("01.wav", "mine.txt"), &song.replace(ID, "x"), "01.wav", ""] {
            assert!(!is_in(&dir, other), "{other}");
        }
        forget(&dir, ID, true).unwrap();
        forget(&dir, ID, false).unwrap();
        assert_eq!(list(&dir), [song]);
        forget(&dir, ID, true).unwrap();
        forget(&dir, "../x", true).unwrap();
        assert!(list(&dir).is_empty());
        // Something else in there isn't Glint's to delete
        assert!(home.join("mine.txt").exists() && !home.join("01.wav").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn finds_the_tape_that_glint_was_opened_with() {
        let dir = std::env::temp_dir();
        let find = |args: &[&str]| tape_in(args.iter().map(ToString::to_string), &dir);
        let path = dir.join("Für dich.GlintTape");
        assert_eq!(find(&["glint.exe", path.to_str().unwrap()]), Some(path.clone()));
        assert_eq!(find(&["glint", "Für dich.GlintTape"]), Some(path.clone()));
        assert_eq!(find(&["glint", tauri::Url::from_file_path(&path).unwrap().as_str()]), Some(path));
        for other in ["glint://jam/ABCD-2345", "https://a.example/x.glinttape.exe", "--autostart", "song.mp3", ""] {
            assert_eq!(find(&["glint", other]), None, "{other}");
        }
    }

    #[test]
    fn folders_in_the_library_get_safe_new_names() {
        let dir = folder("tape-folder");
        let names: Vec<_> = ["../../x", "CON", "../../x", "..."].into_iter().map(|l| library_folder(&dir, l).unwrap().1.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(names, ["x (mixtape)", "CON (mixtape)", "x (mixtape 2)", "Untitled (mixtape)"]);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
