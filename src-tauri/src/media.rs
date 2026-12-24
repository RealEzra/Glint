use serde::{Deserialize, Serialize};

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

#[cfg(target_os = "windows")]
mod platform {
    use super::{format_source_app, NativeMediaState};
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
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

        let mime = if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
            "image/png"
        } else {
            "image/jpeg"
        };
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
        if track_key != *last_track_key {
            *last_track_key = track_key;
            *last_cover = read_thumbnail_data_url(&session);
        }

        let is_playing = session
            .GetPlaybackInfo()
            .and_then(|info| info.PlaybackStatus())
            .map(|s| s == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)
            .unwrap_or(false);

        let (position_ms, duration_ms) = session
            .GetTimelineProperties()
            .map(|tl| {
                let pos = tl.Position().map(|t| (t.Duration / 10_000).max(0) as u64).unwrap_or(0);
                let end = tl.EndTime().map(|t| (t.Duration / 10_000).max(0) as u64).unwrap_or(0);
                (pos, end)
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
    use super::{format_source_app, NativeMediaState};
    use std::process::Command;

    fn run_playerctl(args: &[&str]) -> Option<String> {
        let output = Command::new("playerctl").args(args).output().ok()?;
        if !output.status.success() {
            return None;
        }
        Some(String::from_utf8_lossy(&output.stdout).trim().to_string())
    }

    pub fn read_media_state(
        _last_track_key: &mut String,
        _last_cover: &mut Option<String>,
    ) -> NativeMediaState {
        let status = match run_playerctl(&["status"]) {
            Some(s) if s == "Playing" || s == "Paused" => s,
            _ => return NativeMediaState::default(),
        };

        let meta = run_playerctl(&[
            "metadata",
            "--format",
            "{{playerName}}\t{{title}}\t{{artist}}\t{{album}}\t{{mpris:artUrl}}\t{{mpris:length}}",
        ]);

        let Some(line) = meta else {
            return NativeMediaState::default();
        };

        let parts: Vec<&str> = line.split('\t').collect();
        if parts.len() < 6 || parts[1].is_empty() {
            return NativeMediaState::default();
        }

        let pos_sec: f64 = run_playerctl(&["position"]).and_then(|s| s.parse().ok()).unwrap_or(0.0);
        let dur_us: u64 = parts[5].parse().unwrap_or(0);
        let art_url = if parts[4].starts_with("http") {
            Some(parts[4].to_string())
        } else {
            None
        };

        NativeMediaState {
            active: true,
            source_app: format_source_app(parts[0]),
            title: parts[1].to_string(),
            artist: parts[2].to_string(),
            album: parts[3].to_string(),
            cover_data_url: art_url,
            is_playing: status == "Playing",
            position_ms: (pos_sec * 1000.0) as u64,
            duration_ms: dur_us / 1000,
            speed: None,
        }
    }

    pub fn toggle_play() -> Result<(), String> {
        run_playerctl(&["play-pause"]).ok_or("playerctl not available")?;
        Ok(())
    }

    pub fn next_track() -> Result<(), String> {
        run_playerctl(&["next"]).ok_or("playerctl not available")?;
        Ok(())
    }

    pub fn previous_track() -> Result<(), String> {
        run_playerctl(&["previous"]).ok_or("playerctl not available")?;
        Ok(())
    }

    pub fn seek_ms(position_ms: u64) -> Result<(), String> {
        let secs = format!("{:.2}", position_ms as f64 / 1000.0);
        run_playerctl(&["position", &secs]).ok_or("playerctl not available")?;
        Ok(())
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

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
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
