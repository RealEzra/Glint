use serde::Serialize;
use std::collections::VecDeque;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::AppHandle;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const MAX_LOG_LINES: usize = 80;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoloistStatus {
    pub installed: bool,
    pub binary_path: String,
    pub running: bool,
    pub pid: Option<u32>,
    pub expired: bool,
    pub last_error: Option<String>,
    pub logs: Vec<String>,
    pub default_download_url: String,
}

pub struct SoloistManager {
    child: Mutex<Option<Child>>,
    logs: Arc<Mutex<VecDeque<String>>>,
    last_error: Arc<Mutex<Option<String>>>,
    expired: Arc<Mutex<bool>>,
}

impl Default for SoloistManager {
    fn default() -> Self {
        Self {
            child: Mutex::new(None),
            logs: Arc::new(Mutex::new(VecDeque::with_capacity(MAX_LOG_LINES))),
            last_error: Arc::new(Mutex::new(None)),
            expired: Arc::new(Mutex::new(false)),
        }
    }
}

impl Drop for SoloistManager {
    fn drop(&mut self) {
        self.stop();
    }
}

/// From https://developer.spotify.com/documentation/soloist/reference/downloads-and-updates
pub fn default_download_url() -> &'static str {
    if cfg!(target_os = "windows") {
        "https://soloist-builds.spotifycdn.com/soloist_release_windows_x86_64.zip"
    } else if cfg!(target_os = "macos") {
        "https://soloist-builds.spotifycdn.com/soloist_release_osx_arm64.tar.gz"
    } else if cfg!(target_arch = "aarch64") {
        "https://soloist-builds.spotifycdn.com/soloist_release_arm64.tar.gz"
    } else if cfg!(target_arch = "arm") {
        "https://soloist-builds.spotifycdn.com/soloist_release_arm32.tar.gz"
    } else {
        "https://soloist-builds.spotifycdn.com/soloist_release_x86_64.tar.gz"
    }
}

/// Only an encrypted address, since the file is started later. Anything else could also be an option for curl.
fn download_url(custom: Option<String>) -> Result<String, String> {
    let Some(custom) = custom.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) else {
        return Ok(default_download_url().to_string());
    };
    match tauri::Url::parse(&custom) {
        Ok(url) if url.scheme() == "https" && url.has_host() => Ok(url.into()),
        _ => Err("The download address has to start with https://".into()),
    }
}

fn binary_name() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "soloist.exe"
    }
    #[cfg(not(target_os = "windows"))]
    {
        "soloist"
    }
}

fn soloist_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = crate::devtools::local_data_dir(app)
        .map_err(|e| format!("Could not resolve app data dir: {e}"))?;
    Ok(base.join("soloist"))
}

fn find_binary_recursive(dir: &Path, target_name: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            if path
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.eq_ignore_ascii_case(target_name))
                .unwrap_or(false)
            {
                return Some(path);
            }
        } else if path.is_dir() {
            if let Some(found) = find_binary_recursive(&path, target_name) {
                return Some(found);
            }
        }
    }
    None
}

fn resolve_binary_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = soloist_dir(app).ok()?;
    let direct = dir.join(binary_name());
    if direct.is_file() {
        return Some(direct);
    }
    if dir.is_dir() {
        return find_binary_recursive(&dir, binary_name());
    }
    None
}

/// Glint shows what Soloist says, and keeps it for bug reports in the dev tools. The key has no place in there.
fn without_key(line: &str, key: &str) -> String {
    if key.is_empty() { line.to_string() } else { line.replace(key, "(key)") }
}

fn push_log(logs: &Arc<Mutex<VecDeque<String>>>, line: String) {
    if let Ok(mut guard) = logs.lock() {
        if guard.len() >= MAX_LOG_LINES {
            guard.pop_front();
        }
        guard.push_back(line);
    }
}

impl SoloistManager {
    pub fn status(&self, app: &AppHandle) -> SoloistStatus {
        let mut running = false;
        let mut pid = None;

        if let Ok(mut guard) = self.child.lock() {
            if let Some(child) = guard.as_mut() {
                match child.try_wait() {
                    Ok(None) => {
                        running = true;
                        pid = Some(child.id());
                    }
                    Ok(Some(exit_status)) => {
                        let code = exit_status.code().unwrap_or(-1);
                        if code == 10 {
                            if let Ok(mut exp) = self.expired.lock() {
                                *exp = true;
                            }
                            if let Ok(mut err) = self.last_error.lock() {
                                *err = Some(
                                    "Soloist build expired (90-day limit). Click Download to fetch the latest build."
                                        .to_string(),
                                );
                            }
                        } else if !exit_status.success() {
                            if let Ok(mut err) = self.last_error.lock() {
                                if err.is_none() {
                                    *err = Some(format!("Soloist exited with code {code}."));
                                }
                            }
                        }
                        push_log(&self.logs, format!("[glint] Soloist exited (code {code})."));
                        *guard = None;
                    }
                    Err(_) => {
                        *guard = None;
                    }
                }
            }
        }

        let bin = resolve_binary_path(app);
        let installed = bin.is_some();
        let binary_path = bin
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| {
                soloist_dir(app)
                    .map(|d| d.join(binary_name()).to_string_lossy().to_string())
                    .unwrap_or_default()
            });

        SoloistStatus {
            installed,
            binary_path,
            running,
            pid,
            expired: self.expired.lock().map(|g| *g).unwrap_or(false),
            last_error: self.last_error.lock().ok().and_then(|g| g.clone()),
            logs: self
                .logs
                .lock()
                .map(|g| g.iter().cloned().collect())
                .unwrap_or_default(),
            default_download_url: default_download_url().to_string(),
        }
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
                push_log(&self.logs, "[glint] Stopped Spotify Soloist.".to_string());
            }
        }
    }

    pub fn download(&self, app: &AppHandle, custom_url: Option<String>) -> Result<SoloistStatus, String> {
        // An Intel version of Glint can also run on an Apple Silicon Mac, but that's rare
        if cfg!(all(target_os = "macos", target_arch = "x86_64")) && custom_url.as_ref().is_none_or(|u| u.trim().is_empty()) {
            return Err("Spotify only makes Soloist for Macs with Apple silicon.".into());
        }
        let url = download_url(custom_url)?;
        self.stop();

        let dir = soloist_dir(app)?;
        fs::create_dir_all(&dir).map_err(|e| format!("Failed to create soloist folder: {e}"))?;

        push_log(&self.logs, format!("[glint] Downloading Soloist from {url}..."));

        let is_zip = url.to_lowercase().ends_with(".zip");
        let is_targz = url.to_lowercase().ends_with(".tar.gz") || url.to_lowercase().ends_with(".tgz");
        let archive_name = if is_zip {
            "soloist_download.zip"
        } else if is_targz {
            "soloist_download.tar.gz"
        } else {
            binary_name()
        };
        let archive_path = dir.join(archive_name);

        let mut curl_cmd = Command::new(if cfg!(target_os = "windows") {
            "curl.exe"
        } else {
            "curl"
        });
        // Also when the address leads to another one
        curl_cmd.args(["-fsSL", "--proto", "=https", "--retry", "2", "-o"]);
        curl_cmd.arg(&archive_path);
        curl_cmd.args(["--", &url]);
        #[cfg(target_os = "windows")]
        curl_cmd.creation_flags(CREATE_NO_WINDOW);

        let out = curl_cmd
            .output()
            .map_err(|e| format!("Failed to run curl: {e}"))?;

        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let msg = if stderr.is_empty() {
                format!("Download failed with exit code {:?}", out.status.code())
            } else {
                format!("Download failed: {stderr}")
            };
            if let Ok(mut err) = self.last_error.lock() {
                *err = Some(msg.clone());
            }
            push_log(&self.logs, format!("[glint] {msg}"));
            return Err(msg);
        }

        if is_zip {
            push_log(&self.logs, "[glint] Extracting Soloist archive...".to_string());
            #[cfg(target_os = "windows")]
            {
                let mut ps = Command::new("powershell");
                ps.args([
                    "-NoProfile",
                    "-Command",
                    &format!(
                        "$ProgressPreference='SilentlyContinue'; Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
                        archive_path.to_string_lossy().replace('\'', "''"),
                        dir.to_string_lossy().replace('\'', "''")
                    ),
                ]);
                ps.creation_flags(CREATE_NO_WINDOW);
                let res = ps
                    .output()
                    .map_err(|e| format!("Failed to extract zip: {e}"))?;
                if !res.status.success() {
                    return Err(format!(
                        "Failed to extract zip: {}",
                        String::from_utf8_lossy(&res.stderr).trim()
                    ));
                }
            }
            #[cfg(not(target_os = "windows"))]
            {
                let res = Command::new("unzip")
                    .args(["-o"])
                    .arg(&archive_path)
                    .arg("-d")
                    .arg(&dir)
                    .output()
                    .map_err(|e| format!("Failed to run unzip: {e}"))?;
                if !res.status.success() {
                    return Err("Failed to unzip Soloist archive.".to_string());
                }
            }
            let _ = fs::remove_file(&archive_path);
        } else if is_targz {
            push_log(&self.logs, "[glint] Extracting Soloist tar.gz...".to_string());
            let mut tar = Command::new("tar");
            tar.args(["-xzf"]).arg(&archive_path).arg("-C").arg(&dir);
            #[cfg(target_os = "windows")]
            tar.creation_flags(CREATE_NO_WINDOW);
            let res = tar
                .output()
                .map_err(|e| format!("Failed to run tar: {e}"))?;
            if !res.status.success() {
                return Err(format!(
                    "Failed to extract tar.gz: {}",
                    String::from_utf8_lossy(&res.stderr).trim()
                ));
            }
            let _ = fs::remove_file(&archive_path);
        }

        let found = resolve_binary_path(app).ok_or_else(|| {
            format!(
                "Downloaded archive did not contain {} in {}.",
                binary_name(),
                dir.to_string_lossy()
            )
        })?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = fs::metadata(&found) {
                let mut perms = meta.permissions();
                perms.set_mode(0o755);
                let _ = fs::set_permissions(&found, perms);
            }
        }

        if let Ok(mut exp) = self.expired.lock() {
            *exp = false;
        }
        if let Ok(mut err) = self.last_error.lock() {
            *err = None;
        }
        push_log(
            &self.logs,
            format!("[glint] Soloist ready at {}", found.to_string_lossy()),
        );
        Ok(self.status(app))
    }

    pub fn start(
        &self,
        app: &AppHandle,
        api_key: String,
        device_name: String,
        ws_addr: String,
    ) -> Result<SoloistStatus, String> {
        let key = api_key.trim().to_string();
        if key.is_empty() {
            return Err("Enter your Spotify Soloist API key (spak_...) first.".to_string());
        }

        let bin = resolve_binary_path(app).ok_or_else(|| {
            "Spotify Soloist is not installed yet. Click Download Soloist first.".to_string()
        })?;

        self.stop();

        if let Ok(mut err) = self.last_error.lock() {
            *err = None;
        }
        if let Ok(mut exp) = self.expired.lock() {
            *exp = false;
        }

        let clean_name = if device_name.trim().is_empty() {
            "Glint".to_string()
        } else {
            device_name.trim().to_string()
        };

        let clean_ws = ws_addr
            .trim()
            .trim_start_matches("ws://")
            .trim_start_matches("wss://")
            .trim_end_matches('/')
            .to_string();
        let bind_ws = if clean_ws.is_empty() {
            "127.0.0.1:9090".to_string()
        } else {
            clean_ws
        };

        let mut cmd = Command::new(&bin);
        cmd.args([
            "--device-name",
            &clean_name,
            "--api-key",
            &key,
            "--ws",
            &bind_ws,
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start Soloist: {e}"))?;

        push_log(
            &self.logs,
            format!("[glint] Started Soloist (device=\"{clean_name}\", ws={bind_ws})"),
        );

        if let Some(stdout) = child.stdout.take() {
            let logs_ref = Arc::clone(&self.logs);
            let key = key.clone();
            std::thread::spawn(move || {
                let reader = BufReader::new(stdout);
                for line in reader.lines().flatten() {
                    if !line.trim().is_empty() {
                        push_log(&logs_ref, without_key(&line, &key));
                    }
                }
            });
        }

        if let Some(stderr) = child.stderr.take() {
            let logs_ref = Arc::clone(&self.logs);
            let err_ref = Arc::clone(&self.last_error);
            std::thread::spawn(move || {
                let reader = BufReader::new(stderr);
                for line in reader.lines().flatten() {
                    if !line.trim().is_empty() {
                        let line = without_key(&line, &key);
                        if line.to_lowercase().contains("error")
                            || line.to_lowercase().contains("expired")
                        {
                            if let Ok(mut g) = err_ref.lock() {
                                *g = Some(line.clone());
                            }
                        }
                        push_log(&logs_ref, line);
                    }
                }
            });
        }

        if let Ok(mut guard) = self.child.lock() {
            *guard = Some(child);
        }

        Ok(self.status(app))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_key_is_never_in_what_soloist_says() {
        let key = "spak_madeup_0123456789";
        for line in ["args: --api-key spak_madeup_0123456789 --ws x", "error: invalid key 'spak_madeup_0123456789'", "spak_madeup_0123456789spak_madeup_0123456789"] {
            let shown = without_key(line, key);
            assert!(!shown.contains("madeup") && shown.contains("(key)"), "{shown}");
        }
        assert_eq!(without_key("Connected", key), "Connected");
        assert_eq!(without_key("Connected", ""), "Connected");
    }

    #[test]
    fn downloads_only_from_encrypted_addresses() {
        assert_eq!(download_url(None).unwrap(), default_download_url());
        assert_eq!(download_url(Some("  ".into())).unwrap(), default_download_url());
        assert_eq!(download_url(Some(default_download_url().into())).unwrap(), default_download_url());
        assert_eq!(download_url(Some(" HTTPS://example.com/a.zip ".into())).unwrap(), "https://example.com/a.zip");
        for url in ["http://example.com/a.zip", "file:///C:/a.zip", "ftp://example.com/a", "example.com/a.zip", "-K", "--config=C:\\a", "-ohttps://example.com", "https://"] {
            assert!(download_url(Some(url.into())).is_err(), "{url}");
        }
    }
}
