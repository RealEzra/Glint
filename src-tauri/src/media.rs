use serde::{Deserialize, Serialize};
#[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
use std::cell::RefCell;
use std::time::Duration;
#[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos", test))]
use std::time::Instant;

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NativeMediaState {
    pub active: bool,
    pub source_app: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub cover_data_url: Option<String>,
    pub is_playing: bool,
    pub position_ms: u64,
    pub duration_ms: u64,
    /// Only for songs Glint plays itself at another speed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<f64>,
    /// Glint plays this song itself.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub own: bool,
}

#[cfg_attr(not(any(target_os = "windows", target_os = "linux")), allow(dead_code))]
pub fn format_source_app(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return "System Media".to_string();
    }
    let lower = trimmed.to_lowercase();
    if lower.contains("spotify") {
        return "Spotify".to_string();
    }
    if lower.contains("tidal") {
        return "TIDAL".to_string();
    }
    if lower.contains("vlc") {
        return "VLC".to_string();
    }
    if lower.contains("zunemusic")
        || lower.contains("windowsmediaplayer")
        || lower.contains("wmplayer")
        || lower.contains("microsoft.mediaplayer")
    {
        return "Media Player".to_string();
    }
    if lower.contains("applemusic") || lower.contains("itunes") {
        return "Apple Music".to_string();
    }
    if lower.contains("youtubemusic") || lower.contains("ytmusic") {
        return "YouTube Music".to_string();
    }
    if lower.contains("foobar2000") {
        return "foobar2000".to_string();
    }
    if lower.contains("musicbee") {
        return "MusicBee".to_string();
    }
    if lower.contains("aimp") {
        return "AIMP".to_string();
    }
    if lower.contains("winamp") {
        return "Winamp".to_string();
    }
    if lower.contains("qobuz") {
        return "Qobuz".to_string();
    }
    if lower.contains("deezer") {
        return "Deezer".to_string();
    }
    if lower.contains("amazonmusic") || lower.contains("amazon music") {
        return "Amazon Music".to_string();
    }
    if lower.contains("soundcloud") {
        return "SoundCloud".to_string();
    }
    if lower.contains("plexamp") {
        return "Plexamp".to_string();
    }
    if lower.contains("cider") {
        return "Cider".to_string();
    }
    if lower.contains("msedge") || lower == "edge" {
        return "Edge".to_string();
    }
    if lower.contains("chrome") || lower.contains("chromium") {
        return "Chrome".to_string();
    }
    if lower.contains("firefox") {
        return "Firefox".to_string();
    }
    if lower.contains("brave") {
        return "Brave".to_string();
    }
    if lower.contains("opera") {
        return "Opera".to_string();
    }
    if lower.contains("vivaldi") {
        return "Vivaldi".to_string();
    }
    if lower.contains("arc.exe") || lower == "arc" {
        return "Arc".to_string();
    }

    // Strip path, UWP AppUserModelId suffix, and .exe extension
    let base = trimmed
        .rsplit(|c| c == '\\' || c == '/' || c == '!')
        .next()
        .unwrap_or(trimmed);
    let no_uwp = base.split('_').next().unwrap_or(base);
    let no_ext = if no_uwp.to_lowercase().ends_with(".exe") {
        &no_uwp[..no_uwp.len() - 4]
    } else {
        no_uwp
    };
    let cleaned = no_ext.replace(['.', '_', '-'], " ").trim().to_string();
    if cleaned.is_empty() {
        return "System Media".to_string();
    }
    cleaned
        .split_whitespace()
        .map(|w| {
            let mut chars = w.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Whether the windows should hear about this state. While a song just plays on, they count along themselves, so
/// they only need its position now and then. Every message has the cover in it.
#[cfg_attr(not(desktop), allow(dead_code))]
pub fn is_news(told: &NativeMediaState, now: &NativeMediaState, since: Duration) -> bool {
    let moved = NativeMediaState { position_ms: now.position_ms, ..told.clone() };
    if moved != *now {
        return true;
    }
    if !now.is_playing {
        return told.position_ms != now.position_ms;
    }
    // Some players never report more than where the song started, which the windows also know how to handle
    if told.position_ms == now.position_ms {
        return false;
    }
    let expected = told.position_ms + since.as_millis() as u64;
    since >= Duration::from_secs(5) || expected.abs_diff(now.position_ms) > 700
}

/// Players often name a new song before its cover is ready. This looks again a few times, a little later each time.
#[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos", test))]
#[derive(Default)]
struct CoverTries {
    /// The next wait in `WAITS`. None when the cover is fine.
    step: Option<usize>,
    looked_at: Option<Instant>,
    album: String,
}

#[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos", test))]
impl CoverTries {
    const WAITS: [Duration; 5] =
        [Duration::from_secs(1), Duration::from_secs(2), Duration::from_secs(4), Duration::from_secs(8), Duration::from_secs(16)];

    /// Keeps `cover` right for the song `key`, and only calls `read` when there's a reason to.
    fn update(
        &mut self,
        (key, album): (&str, &str),
        (last_key, cover): (&mut String, &mut Option<String>),
        now: Instant,
        read: impl FnOnce() -> Option<String>,
    ) {
        if key != last_key {
            *last_key = key.into();
            let found = read();
            // The same picture on another album is probably still the last song's. Singles and videos often have no album
            let doubtful = found.is_none() || (found == *cover && (album.is_empty() || self.album != album));
            self.step = doubtful.then_some(0);
            self.looked_at = Some(now);
            self.album = album.into();
            *cover = found;
            return;
        }
        let Some(wait) = self.step.and_then(|step| Self::WAITS.get(step)) else { return };
        if self.looked_at.is_some_and(|at| now.saturating_duration_since(at) < *wait) {
            return;
        }
        self.looked_at = Some(now);
        self.step = self.step.map(|step| step + 1);
        if let Some(found) = read() {
            if cover.as_ref() != Some(&found) {
                *cover = Some(found);
                self.step = None;
            }
        }
    }
}

#[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
thread_local! {
    /// The watcher always reads from the same thread.
    static COVER_TRIES: RefCell<CoverTries> = RefCell::default();
}

/// Where a song is now, when its player said where it was at `updated`. Both times count in 100 ns, like Windows does.
#[cfg(any(target_os = "windows", test))]
fn position_now(position_ms: u64, duration_ms: u64, is_playing: bool, rate: f64, updated: i64, now: i64) -> u64 {
    /// Players that never set a time leave it at the year 1601.
    const OLDEST: i64 = 24 * 60 * 60 * 10_000_000;
    let age = now.saturating_sub(updated);
    let mut position = position_ms;
    if is_playing && updated > 0 && (0..OLDEST).contains(&age) {
        let rate = if rate.is_finite() && rate > 0.0 && rate <= 16.0 { rate } else { 1.0 };
        position += (age as f64 / 10_000.0 * rate) as u64;
    }
    if duration_ms > 0 { position.min(duration_ms) } else { position }
}

/// The time now in 100 ns since 1601, which is how Windows counts.
#[cfg(any(target_os = "windows", test))]
fn windows_time(now: std::time::SystemTime) -> i64 {
    const UNIX_START: i64 = 116_444_736_000_000_000;
    let since_1970 = now.duration_since(std::time::UNIX_EPOCH).map_or(0, |d| (d.as_nanos() / 100) as i64);
    UNIX_START + since_1970
}

/// Never found in a title, unlike a tab.
#[cfg(any(target_os = "linux", test))]
const FIELD_END: char = '\u{1f}';
/// After each player, since a title can have more than one line.
#[cfg(any(target_os = "linux", test))]
const PLAYER_END: char = '\u{1e}';

/// What a Linux player says about its song.
#[cfg(any(target_os = "linux", test))]
#[derive(Debug, Default, PartialEq)]
struct PlayerctlSong {
    /// Tells two windows of one app apart, unlike `player`.
    instance: String,
    is_playing: bool,
    position_ms: u64,
    player: String,
    title: String,
    artist: String,
    album: String,
    art_url: String,
    /// 0 for streams, which have no length.
    duration_ms: u64,
}

/// Fields that a player leaves out are empty. Songs without a title and players that are stopped are ignored.
#[cfg(any(target_os = "linux", test))]
fn parse_playerctl(line: &str) -> Option<PlayerctlSong> {
    let mut fields = line.split(FIELD_END).map(|field| field.trim().to_string());
    let mut next = || fields.next().unwrap_or_default();
    let instance = next();
    let status = next();
    let song = PlayerctlSong {
        instance,
        is_playing: status == "Playing",
        position_ms: micros_to_ms(&next()),
        player: next(),
        title: next(),
        artist: next(),
        album: next(),
        art_url: next(),
        duration_ms: micros_to_ms(&next()),
    };
    (!song.title.is_empty() && (song.is_playing || status == "Paused")).then_some(song)
}

/// The player to show and control: one that plays goes first, and then the one already shown.
#[cfg(any(target_os = "linux", test))]
fn pick_playerctl(players: &str, current: Option<&str>) -> Option<PlayerctlSong> {
    players
        .split(PLAYER_END)
        .filter_map(parse_playerctl)
        .min_by_key(|song| (!song.is_playing, Some(song.instance.as_str()) != current))
}

/// Players count in microseconds. For streams, the length is missing, zero, negative or the largest number there is.
#[cfg(any(target_os = "linux", test))]
fn micros_to_ms(micros: &str) -> u64 {
    const LONGEST: f64 = 7.0 * 24.0 * 60.0 * 60.0 * 1_000_000.0;
    match micros.parse::<f64>() {
        Ok(length) if length > 0.0 && length <= LONGEST => (length / 1000.0) as u64,
        _ => 0,
    }
}

/// The path in a `file://` address of this computer.
#[cfg(any(target_os = "linux", test))]
fn file_url_path(url: &str) -> Option<String> {
    let rest = url.strip_prefix("file://")?;
    let path = rest.strip_prefix("localhost").unwrap_or(rest);
    if !path.starts_with('/') {
        return None;
    }
    let mut bytes = Vec::with_capacity(path.len());
    let mut left = path.as_bytes();
    while let [first, rest @ ..] = left {
        let hex = |b: Option<&u8>| b.and_then(|b| (*b as char).to_digit(16));
        match (first, hex(rest.first()), hex(rest.get(1))) {
            (b'%', Some(high), Some(low)) => {
                bytes.push((high * 16 + low) as u8);
                left = &rest[2..];
            }
            _ => {
                bytes.push(*first);
                left = rest;
            }
        }
    }
    String::from_utf8(bytes).ok().filter(|path| !path.contains('\0'))
}

#[cfg(any(target_os = "linux", test))]
const MAX_COVER_BYTES: u64 = 4 * 1024 * 1024;

/// A picture file as a data URL. Players can name any file, so only real pictures of a normal size are read.
#[cfg(any(target_os = "linux", test))]
fn read_cover_file(path: &std::path::Path) -> Option<String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use std::io::Read;
    // Checked before opening, since opening a pipe would wait for its other end
    if !std::fs::metadata(path).is_ok_and(|m| m.is_file() && m.len() <= MAX_COVER_BYTES) {
        return None;
    }
    let mut bytes = Vec::new();
    std::fs::File::open(path).ok()?.take(MAX_COVER_BYTES + 1).read_to_end(&mut bytes).ok()?;
    let mime = image_type(&bytes).filter(|_| bytes.len() as u64 <= MAX_COVER_BYTES)?;
    Some(format!("data:{mime};base64,{}", STANDARD.encode(&bytes)))
}

/// The kind of picture, from how the file starts.
pub(crate) fn image_type(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1a, b'\n', ..] => Some("image/png"),
        [0xff, 0xd8, 0xff, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => None,
    }
}

/// The volume in what `pactl get-sink-volume` says, such as `Volume: front-left: 48231 /  74% / -8.00 dB, ...`.
#[cfg(any(target_os = "linux", test))]
fn pactl_percent(said: &str) -> Option<u8> {
    let percent = said.split_whitespace().find_map(|word| word.strip_suffix('%')?.parse::<u32>().ok())?;
    Some(percent.min(100) as u8)
}

#[cfg(target_os = "windows")]
mod platform {
    use super::{format_source_app, image_type, position_now, windows_time, NativeMediaState, COVER_TRIES};
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
    use std::time::{Instant, SystemTime};
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession,
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Storage::Streams::{Buffer, InputStreamOptions};

    fn is_session_playing(session: &GlobalSystemMediaTransportControlsSession) -> bool {
        session
            .GetPlaybackInfo()
            .and_then(|info| info.PlaybackStatus())
            .map(|s| s == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
            .unwrap_or(false)
    }

    fn pick_session() -> Option<GlobalSystemMediaTransportControlsSession> {
        let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
            .ok()?
            .get()
            .ok()?;

        // 1. Prefer the OS current session if it is actively playing
        if let Ok(current) = manager.GetCurrentSession() {
            if is_session_playing(&current) {
                return Some(current);
            }
        }

        // 2. Otherwise pick whichever active media session is currently playing (TIDAL, VLC, Media Player, Spotify, etc.)
        if let Ok(sessions) = manager.GetSessions() {
            for i in 0..sessions.Size().unwrap_or(0) {
                if let Ok(session) = sessions.GetAt(i) {
                    if is_session_playing(&session) {
                        return Some(session);
                    }
                }
            }
        }

        // 3. Fall back to the most recently active OS media session
        manager.GetCurrentSession().ok()
    }

    fn read_thumbnail_data_url(
        session: &GlobalSystemMediaTransportControlsSession,
    ) -> Option<String> {
        let props = session.TryGetMediaPropertiesAsync().ok()?.get().ok()?;
        let thumb_ref = props.Thumbnail().ok()?;
        let stream = thumb_ref.OpenReadAsync().ok()?.get().ok()?;
        let size = stream.Size().ok()? as u32;
        if size == 0 || size > 4 * 1024 * 1024 {
            return None;
        }
        let buffer = Buffer::Create(size).ok()?;
        let read_buf = stream
            .ReadAsync(&buffer, size, InputStreamOptions::None)
            .ok()?
            .get()
            .ok()?;
        let len = read_buf.Length().ok()? as usize;
        if len == 0 {
            return None;
        }

        let reader = windows::Storage::Streams::DataReader::FromBuffer(&read_buf).ok()?;
        let mut bytes = vec![0u8; len];
        reader.ReadBytes(&mut bytes).ok()?;

        let mime = image_type(&bytes).unwrap_or("image/jpeg");
        Some(format!("data:{};base64,{}", mime, BASE64.encode(&bytes)))
    }

    pub fn read_media_state(
        last_track_key: &mut String,
        last_cover: &mut Option<String>,
    ) -> NativeMediaState {
        let Some(session) = pick_session() else {
            return NativeMediaState::default();
        };

        let raw_source = session
            .SourceAppUserModelId()
            .map(|s| s.to_string())
            .unwrap_or_default();
        let source_app = format_source_app(&raw_source);

        let props = match session.TryGetMediaPropertiesAsync().and_then(|op| op.get()) {
            Ok(p) => p,
            Err(_) => return NativeMediaState::default(),
        };

        let title = props.Title().map(|s| s.to_string()).unwrap_or_default();
        let artist = props.Artist().map(|s| s.to_string()).unwrap_or_default();
        let album = props.AlbumTitle().map(|s| s.to_string()).unwrap_or_default();

        if title.is_empty() {
            return NativeMediaState::default();
        }

        let track_key = format!("{}::{}::{}", title, artist, album);
        COVER_TRIES.with_borrow_mut(|tries| {
            tries.update((&track_key, &album), (&mut *last_track_key, &mut *last_cover), Instant::now(), || {
                read_thumbnail_data_url(&session)
            })
        });

        let is_playing = is_session_playing(&session);
        // Most players leave this out, which is an error here
        let rate = session
            .GetPlaybackInfo()
            .and_then(|info| info.PlaybackRate())
            .and_then(|rate| rate.Value())
            .unwrap_or(1.0);

        let (position_ms, duration_ms) = session
            .GetTimelineProperties()
            .map(|tl| {
                let pos = tl.Position().map(|t| (t.Duration / 10_000).max(0) as u64).unwrap_or(0);
                let end = tl.EndTime().map(|t| (t.Duration / 10_000).max(0) as u64).unwrap_or(0);
                // Players only report their position now and then, together with the time they did
                let updated = tl.LastUpdatedTime().map(|t| t.UniversalTime).unwrap_or(0);
                (position_now(pos, end, is_playing, rate, updated, windows_time(SystemTime::now())), end)
            })
            .unwrap_or((0, 0));

        NativeMediaState {
            active: true,
            source_app,
            title,
            artist,
            album,
            cover_data_url: last_cover.clone(),
            is_playing,
            position_ms,
            duration_ms,
            speed: None,
            own: false,
        }
    }

    pub fn toggle_play() -> Result<(), String> {
        let session = pick_session().ok_or("No active media session")?;
        session.TryTogglePlayPauseAsync().map_err(|e| e.to_string())?.get().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn next_track() -> Result<(), String> {
        let session = pick_session().ok_or("No active media session")?;
        session.TrySkipNextAsync().map_err(|e| e.to_string())?.get().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn previous_track() -> Result<(), String> {
        let session = pick_session().ok_or("No active media session")?;
        session.TrySkipPreviousAsync().map_err(|e| e.to_string())?.get().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn seek_ms(position_ms: u64) -> Result<(), String> {
        let session = pick_session().ok_or("No active media session")?;
        let ticks = (position_ms as i64) * 10_000;
        session.TryChangePlaybackPositionAsync(ticks).map_err(|e| e.to_string())?.get().map_err(|e| e.to_string())?;
        Ok(())
    }

    fn with_endpoint_volume<T, F>(f: F) -> Result<T, String>
    where
        F: FnOnce(&windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume) -> Result<T, String>,
    {
        use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
        use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
        use windows::Win32::System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
        };

        unsafe {
            let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
            let should_uninit = hr.is_ok();
            let res = (|| {
                let enumerator: IMMDeviceEnumerator =
                    CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                        .map_err(|e| format!("MMDeviceEnumerator failed: {e}"))?;
                let device = enumerator
                    .GetDefaultAudioEndpoint(eRender, eConsole)
                    .map_err(|e| format!("Default render endpoint failed: {e}"))?;
                let endpoint: IAudioEndpointVolume = device
                    .Activate(CLSCTX_ALL, None)
                    .map_err(|e| format!("IAudioEndpointVolume failed: {e}"))?;
                f(&endpoint)
            })();
            if should_uninit {
                CoUninitialize();
            }
            res
        }
    }

    pub fn get_volume() -> Result<u8, String> {
        with_endpoint_volume(|ep| unsafe {
            let muted = ep.GetMute().map(|m| m.as_bool()).unwrap_or(false);
            if muted {
                return Ok(0);
            }
            let scalar = ep
                .GetMasterVolumeLevelScalar()
                .map_err(|e| format!("GetMasterVolumeLevelScalar failed: {e}"))?;
            Ok((scalar * 100.0).round().clamp(0.0, 100.0) as u8)
        })
    }

    pub fn set_volume(percent: u8) -> Result<(), String> {
        let clamped = percent.min(100);
        with_endpoint_volume(|ep| unsafe {
            let scalar = (clamped as f32) / 100.0;
            if clamped > 0 {
                let _ = ep.SetMute(false, std::ptr::null());
            }
            ep.SetMasterVolumeLevelScalar(scalar, std::ptr::null())
                .map_err(|e| format!("SetMasterVolumeLevelScalar failed: {e}"))?;
            Ok(())
        })
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::{file_url_path, format_source_app, pactl_percent, pick_playerctl, read_cover_file, NativeMediaState, COVER_TRIES};
    use std::path::Path;
    use std::process::Command;
    use std::sync::{Mutex, PoisonError};
    use std::time::Instant;

    /// The player that Glint shows and controls.
    static CURRENT: Mutex<Option<String>> = Mutex::new(None);

    fn control(args: &[&str]) -> Result<(), String> {
        let mut command = Command::new("playerctl");
        // Without a name, playerctl takes the first one it finds
        if let Some(player) = CURRENT.lock().unwrap_or_else(PoisonError::into_inner).as_ref() {
            command.args(["-p", player]);
        }
        let done = command.args(args).output().is_ok_and(|output| output.status.success());
        done.then_some(()).ok_or_else(|| "playerctl not available".into())
    }

    pub fn read_media_state(
        last_track_key: &mut String,
        last_cover: &mut Option<String>,
    ) -> NativeMediaState {
        // Split at FIELD_END and PLAYER_END. When one player gives an error, the ones before it are still there
        let players = Command::new("playerctl")
            .args([
                "--all-players",
                "metadata",
                "--format",
                "{{playerInstance}}\u{1f}{{status}}\u{1f}{{position}}\u{1f}{{playerName}}\u{1f}{{title}}\u{1f}{{artist}}\u{1f}{{album}}\u{1f}{{mpris:artUrl}}\u{1f}{{mpris:length}}\u{1e}",
            ])
            .output()
            .map(|output| String::from_utf8_lossy(&output.stdout).into_owned())
            .unwrap_or_default();
        let picked = {
            let mut current = CURRENT.lock().unwrap_or_else(PoisonError::into_inner);
            let picked = pick_playerctl(&players, current.as_deref());
            *current = picked.as_ref().map(|song| song.instance.clone());
            picked
        };
        let Some(song) = picked else {
            return NativeMediaState::default();
        };

        let track_key = format!("{}::{}::{}::{}", song.title, song.artist, song.album, song.art_url);
        COVER_TRIES.with_borrow_mut(|tries| {
            tries.update((&track_key, &song.album), (&mut *last_track_key, &mut *last_cover), Instant::now(), || {
                if song.art_url.starts_with("http://") || song.art_url.starts_with("https://") {
                    return Some(song.art_url.clone());
                }
                read_cover_file(Path::new(&file_url_path(&song.art_url)?))
            })
        });

        NativeMediaState {
            active: true,
            source_app: format_source_app(&song.player),
            title: song.title,
            artist: song.artist,
            album: song.album,
            cover_data_url: last_cover.clone(),
            is_playing: song.is_playing,
            position_ms: song.position_ms,
            duration_ms: song.duration_ms,
            speed: None,
            own: false,
        }
    }

    pub fn toggle_play() -> Result<(), String> {
        control(&["play-pause"])
    }

    pub fn next_track() -> Result<(), String> {
        control(&["next"])
    }

    pub fn previous_track() -> Result<(), String> {
        control(&["previous"])
    }

    pub fn seek_ms(position_ms: u64) -> Result<(), String> {
        let secs = format!("{:.2}", position_ms as f64 / 1000.0);
        control(&["position", &secs])
    }

    pub fn get_volume() -> Result<u8, String> {
        if let Ok(out) = Command::new("wpctl").args(["get-volume", "@DEFAULT_AUDIO_SINK@"]).output() {
            if out.status.success() {
                let txt = String::from_utf8_lossy(&out.stdout);
                if txt.contains("[MUTED]") {
                    return Ok(0);
                }
                if let Some(num) = txt.split_whitespace().nth(1).and_then(|s| s.parse::<f32>().ok()) {
                    return Ok((num * 100.0).round().clamp(0.0, 100.0) as u8);
                }
            }
        }
        // Without PipeWire
        let ask = |what: &str| {
            let out = Command::new("pactl").env("LC_ALL", "C").args([what, "@DEFAULT_SINK@"]).output().ok()?;
            out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
        };
        if let Some(percent) = ask("get-sink-volume").and_then(|said| pactl_percent(&said)) {
            let is_muted = ask("get-sink-mute").is_some_and(|said| said.contains("yes"));
            return Ok(if is_muted { 0 } else { percent });
        }
        Err("Unable to read system volume".into())
    }

    pub fn set_volume(percent: u8) -> Result<(), String> {
        let pct = format!("{}%", percent.min(100));
        if Command::new("wpctl")
            .args(["set-volume", "@DEFAULT_AUDIO_SINK@", &pct])
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
        {
            return Ok(());
        }
        if Command::new("pactl")
            .args(["set-sink-volume", "@DEFAULT_SINK@", &pct])
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
        {
            return Ok(());
        }
        Err("Neither wpctl nor pactl available".into())
    }
}

#[cfg(target_os = "macos")]
#[path = "media_macos.rs"]
mod platform;

#[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
mod platform {
    use super::NativeMediaState;
    pub fn read_media_state(_k: &mut String, _c: &mut Option<String>) -> NativeMediaState {
        NativeMediaState::default()
    }
    pub fn toggle_play() -> Result<(), String> {
        Err("Unsupported platform".into())
    }
    pub fn next_track() -> Result<(), String> {
        Err("Unsupported platform".into())
    }
    pub fn previous_track() -> Result<(), String> {
        Err("Unsupported platform".into())
    }
    pub fn seek_ms(_position_ms: u64) -> Result<(), String> {
        Err("Unsupported platform".into())
    }
    pub fn get_volume() -> Result<u8, String> {
        Err("Unsupported platform".into())
    }
    pub fn set_volume(_percent: u8) -> Result<(), String> {
        Err("Unsupported platform".into())
    }
}

pub fn read_media_state(k: &mut String, c: &mut Option<String>) -> NativeMediaState {
    platform::read_media_state(k, c)
}
pub fn toggle_play() -> Result<(), String> {
    platform::toggle_play()
}
pub fn next_track() -> Result<(), String> {
    platform::next_track()
}
pub fn previous_track() -> Result<(), String> {
    platform::previous_track()
}
pub fn seek_ms(ms: u64) -> Result<(), String> {
    platform::seek_ms(ms)
}
pub fn get_volume() -> Result<u8, String> {
    platform::get_volume()
}
pub fn set_volume(percent: u8) -> Result<(), String> {
    platform::set_volume(percent)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECOND: i64 = 10_000_000;

    fn song(position_ms: u64, is_playing: bool) -> NativeMediaState {
        NativeMediaState { active: true, title: "Song".into(), position_ms, is_playing, ..Default::default() }
    }

    #[test]
    fn tells_the_windows_only_what_they_cannot_know() {
        let after = Duration::from_millis;
        assert!(!is_news(&song(1000, true), &song(1550, true), after(550)));
        assert!(!is_news(&song(1000, true), &song(1000, true), after(60_000)));
        // Seeking, falling behind, and a correction now and then
        assert!(is_news(&song(1000, true), &song(30_000, true), after(550)));
        assert!(is_news(&song(9000, true), &song(0, true), after(550)));
        assert!(is_news(&song(1000, true), &song(6000, true), after(5000)));
        // Pausing, and seeking while paused
        assert!(is_news(&song(1000, true), &song(1550, false), after(550)));
        assert!(is_news(&song(1000, false), &song(1550, false), after(550)));
        assert!(!is_news(&song(1000, false), &song(1000, false), after(550)));
        let covered = NativeMediaState { cover_data_url: Some("data:".into()), ..song(1550, true) };
        assert!(is_news(&song(1000, true), &covered, after(550)));
    }

    /// Looks every half second for a minute. Returns when the cover was read, and the last one.
    fn watch(tries: &mut CoverTries, key: &str, album: &str, state: &mut (String, Option<String>), cover: impl Fn(u64) -> Option<String>) -> Vec<u64> {
        let start = Instant::now();
        let mut reads = Vec::new();
        for ms in (0..60_000).step_by(500) {
            tries.update((key, album), (&mut state.0, &mut state.1), start + Duration::from_millis(ms), || {
                reads.push(ms);
                cover(ms)
            });
        }
        reads
    }

    #[test]
    fn looks_again_for_late_covers_but_not_forever() {
        let (mut tries, mut state) = (CoverTries::default(), (String::new(), None));
        assert_eq!(watch(&mut tries, "a", "A", &mut state, |_| Some("one".into())), [0]);
        assert_eq!(watch(&mut tries, "b", "A", &mut state, |ms| (ms >= 3000).then(|| "two".into())), [0, 1000, 3000]);
        assert_eq!(state.1.as_deref(), Some("two"));
        assert_eq!(watch(&mut tries, "none", "B", &mut state, |_| None), [0, 1000, 3000, 7000, 15_000, 31_000]);
        assert_eq!(state.1, None);
    }

    #[test]
    fn replaces_the_last_songs_cover_once_the_new_one_loads() {
        let (mut tries, mut state) = (CoverTries::default(), (String::new(), None));
        watch(&mut tries, "a", "A", &mut state, |_| Some("one".into()));
        let late = |ms| Some(if ms < 1000 { "one" } else { "two" }.to_string());
        assert_eq!(watch(&mut tries, "b", "B", &mut state, late), [0, 1000]);
        assert_eq!(state.1.as_deref(), Some("two"));
        // Songs of one album share a cover
        assert_eq!(watch(&mut tries, "c", "B", &mut state, |_| Some("two".into())), [0]);
        // Two videos without an album
        watch(&mut tries, "d", "", &mut state, |_| Some("three".into()));
        assert_eq!(watch(&mut tries, "e", "", &mut state, |ms| Some(if ms < 1000 { "three" } else { "four" }.into())), [0, 1000]);
        assert_eq!(state.1.as_deref(), Some("four"));
    }

    #[test]
    fn reads_the_volume_from_pactl() {
        assert_eq!(pactl_percent("Volume: front-left: 48231 /  74% / -8.00 dB,   front-right: 48231 /  74% / -8.00 dB\n        balance 0.00"), Some(74));
        assert_eq!(pactl_percent("Volume: mono: 98304 / 150% / 10.57 dB"), Some(100));
        assert_eq!(pactl_percent("Volume: "), None);
    }

    #[test]
    fn moves_the_position_on_only_while_playing() {
        let now = 134_000_000 * SECOND;
        assert_eq!(position_now(10_000, 60_000, true, 1.0, now - 5 * SECOND, now), 15_000);
        assert_eq!(position_now(10_000, 60_000, true, 2.0, now - 5 * SECOND, now), 20_000);
        assert_eq!(position_now(10_000, 60_000, false, 1.0, now - 5 * SECOND, now), 10_000);
        assert_eq!(position_now(10_000, 60_000, true, 1.0, now - 500 * SECOND, now), 60_000);
        assert_eq!(position_now(10_000, 0, true, 1.0, now - 5 * SECOND, now), 15_000);
        // No time, one in the future, one from days ago, and useless speeds
        for updated in [0, -1, i64::MIN, now + SECOND, now - 48 * 60 * 60 * SECOND] {
            assert_eq!(position_now(10_000, 60_000, true, 1.0, updated, now), 10_000, "{updated}");
        }
        for rate in [0.0, -1.0, f64::NAN, f64::INFINITY] {
            assert_eq!(position_now(10_000, 60_000, true, rate, now - SECOND, now), 11_000);
        }
    }

    #[test]
    fn counts_time_like_windows() {
        let y2024 = std::time::UNIX_EPOCH + Duration::from_secs(1_704_067_200);
        assert_eq!(windows_time(y2024), 133_485_408_000_000_000);
    }

    #[test]
    fn reads_songs_with_tabs_and_streams_without_a_length() {
        let line = |fields: &[&str]| fields.join(&FIELD_END.to_string());
        let song = parse_playerctl(&line(&["vlc", "Playing", "1500000", "vlc", "A\tB\n:: C", "Artist", "Album", "file:///a.png", "61000000"])).unwrap();
        assert_eq!((song.title.as_str(), song.artist.as_str(), song.duration_ms), ("A\tB\n:: C", "Artist", 61_000));
        assert_eq!((song.is_playing, song.position_ms), (true, 1500));
        for length in ["", "0", "-1", "9223372036854775807", "nope", "NaN"] {
            let stream = parse_playerctl(&line(&["vlc", "Paused", "", "vlc", "Radio", "", "", "", length])).unwrap();
            assert_eq!((stream.title.as_str(), stream.duration_ms), ("Radio", 0), "{length}");
        }
        // Even when the empty fields at the end are gone
        assert_eq!(parse_playerctl(&line(&["vlc", "Paused", "", "vlc", "Radio"])).unwrap().duration_ms, 0);
        assert_eq!(parse_playerctl(&line(&["vlc", "Playing", "0", "vlc", "", "Artist"])), None);
        assert_eq!(parse_playerctl(""), None);
    }

    #[test]
    fn follows_the_linux_player_that_plays() {
        let player = |instance: &str, status: &str| {
            let app = instance.split('.').next().unwrap();
            // playerctl ends each one with a line break
            format!("{}{PLAYER_END}\n", [instance, status, "0", app, "Two\nlines"].join(&FIELD_END.to_string()))
        };
        let pick = |players: &[(&str, &str)], current| {
            let all: String = players.iter().map(|(instance, status)| player(instance, status)).collect();
            pick_playerctl(&all, current).map(|song| song.instance)
        };
        let (tab, other_tab) = ("firefox.instance_1_10", "firefox.instance_1_20");
        // A paused tab, or a stopped player, doesn't hide the one that plays
        assert_eq!(pick(&[(tab, "Paused"), ("spotify", "Playing")], Some(tab)).as_deref(), Some("spotify"));
        assert_eq!(pick(&[("vlc", "Stopped"), ("spotify", "Paused")], None).as_deref(), Some("spotify"));
        // Once paused, it stays, also next to another window of the same app
        assert_eq!(pick(&[(tab, "Paused"), ("spotify", "Paused")], Some("spotify")).as_deref(), Some("spotify"));
        assert_eq!(pick(&[(tab, "Paused"), (other_tab, "Paused")], Some(other_tab)).as_deref(), Some(other_tab));
        assert_eq!(pick(&[(tab, "Playing"), (other_tab, "Playing")], Some(other_tab)).as_deref(), Some(other_tab));
        assert_eq!(pick(&[(tab, "Paused"), (other_tab, "Paused")], Some("gone")).as_deref(), Some(tab));
        assert_eq!(pick(&[("vlc", "Stopped")], Some("vlc")), None);
        assert_eq!(pick(&[], None), None);
    }

    #[test]
    fn finds_the_file_in_an_address() {
        let path = |url: &str| file_url_path(url);
        assert_eq!(path("file:///tmp/a%20b%C3%A9.png").as_deref(), Some("/tmp/a bé.png"));
        assert_eq!(path("file://localhost/tmp/a.png").as_deref(), Some("/tmp/a.png"));
        assert_eq!(path("file:///tmp/100%.png").as_deref(), Some("/tmp/100%.png"));
        assert_eq!(path("file:///tmp/%+1%2.png").as_deref(), Some("/tmp/%+1%2.png"));
        for url in ["file://server/a.png", "file:///a%00.png", "file:///%ff.png", "/tmp/a.png", "https://a.b/c.png", "file://", ""] {
            assert_eq!(path(url), None, "{url}");
        }
    }

    #[test]
    fn reads_only_pictures_of_a_normal_size() {
        let dir = std::env::temp_dir().join(format!("glint-covers-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = |name: &str, bytes: &[u8]| {
            std::fs::write(dir.join(name), bytes).unwrap();
            read_cover_file(&dir.join(name))
        };
        assert_eq!(file("a.jpg", &[0xff, 0xd8, 0xff, 0xe0]).as_deref(), Some("data:image/jpeg;base64,/9j/4A=="));
        assert_eq!(file("secret.png", b"root:x:0:0"), None);
        assert_eq!(file("empty.png", b""), None);
        let mut large = vec![0u8; MAX_COVER_BYTES as usize + 1];
        large[..3].copy_from_slice(&[0xff, 0xd8, 0xff]);
        assert_eq!(file("large.jpg", &large), None);
        assert_eq!(read_cover_file(&dir), None);
        assert_eq!(read_cover_file(&dir.join("missing.jpg")), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
