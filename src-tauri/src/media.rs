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
}

#[cfg(target_os = "windows")]
mod platform {
    use super::NativeMediaState;
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession,
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Storage::Streams::{Buffer, InputStreamOptions};

    fn pick_session() -> Option<GlobalSystemMediaTransportControlsSession> {
        let manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
            .ok()?
            .get()
            .ok()?;

        if let Ok(sessions) = manager.GetSessions() {
            for i in 0..sessions.Size().unwrap_or(0) {
                if let Ok(session) = sessions.GetAt(i) {
                    if let Ok(app_id) = session.SourceAppUserModelId() {
                        if app_id.to_string().to_lowercase().contains("spotify") {
                            return Some(session);
                        }
                    }
                }
            }
        }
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

        let source_app = session
            .SourceAppUserModelId()
            .map(|s| s.to_string())
            .unwrap_or_else(|_| "Windows Media".to_string());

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
}

#[cfg(target_os = "linux")]
mod platform {
    use super::NativeMediaState;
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
            source_app: parts[0].to_string(),
            title: parts[1].to_string(),
            artist: parts[2].to_string(),
            album: parts[3].to_string(),
            cover_data_url: art_url,
            is_playing: status == "Playing",
            position_ms: (pos_sec * 1000.0) as u64,
            duration_ms: dur_us / 1000,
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
