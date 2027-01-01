//! Which speakers or headphones songs come out of.

#[cfg(target_os = "windows")]
use std::sync::Mutex;
use tauri::WebviewWindow;

/// The device Glint's own songs were sent to, for the visualizer and the lights. Nothing while they follow the system.
#[cfg(target_os = "windows")]
static LISTENED: Mutex<Option<String>> = Mutex::new(None);

#[cfg(target_os = "windows")]
pub fn listened() -> Option<String> {
    LISTENED.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

#[tauri::command]
pub fn listen_to_output(name: Option<String>) {
    #[cfg(target_os = "windows")]
    {
        *LISTENED.lock().unwrap_or_else(|e| e.into_inner()) = name;
    }
    #[cfg(not(target_os = "windows"))]
    let _ = name;
}

/// The page adds the maker's number or "(Bluetooth)" to what Windows calls a device.
#[cfg(any(target_os = "windows", test))]
pub fn is_named(label: &str, name: &str) -> bool {
    !name.is_empty() && label.strip_prefix(name).is_some_and(|rest| rest.is_empty() || rest.starts_with(" ("))
}

/// Lets the page see the names of speakers and play through one of them. The browser has a permission just for that,
/// but nobody could give it by hand, so other apps ask for the microphone. This leaves the microphone alone.
/// False where the webview can't do it.
#[tauri::command(async)]
pub fn allow_output_choice(window: WebviewWindow) -> bool {
    #[cfg(target_os = "windows")]
    return allow(&window).unwrap_or(false);
    #[cfg(not(target_os = "windows"))]
    {
        let _ = window;
        false
    }
}

#[cfg(target_os = "windows")]
fn allow(window: &WebviewWindow) -> Option<bool> {
    use std::{sync::mpsc, time::Duration};
    use webview2_com::{CallDevToolsProtocolMethodCompletedHandler, CoTaskMemPWSTR};
    let permission = serde_json::json!({
        "origin": window.url().ok()?.origin().ascii_serialization(),
        "permission": { "name": "speaker-selection" },
        "setting": "granted",
    });
    let (tell, told) = mpsc::channel();
    window
        .with_webview(move |view| {
            let method = CoTaskMemPWSTR::from("Browser.setPermission");
            let params = CoTaskMemPWSTR::from(permission.to_string().as_str());
            let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, _| {
                let _ = tell.send(result.is_ok());
                Ok(())
            }));
            // SAFETY: this runs on the thread of the webview, and both texts live until the call is over
            unsafe {
                if let Ok(page) = view.controller().CoreWebView2() {
                    let _ = page.CallDevToolsProtocolMethod(*method.as_ref().as_pcwstr(), *params.as_ref().as_pcwstr(), &done);
                }
            }
        })
        .ok()?;
    told.recv_timeout(Duration::from_secs(10)).ok()
}

/// The device that the system plays through, where the page can't find that out.
#[tauri::command(async)]
pub fn get_output_device() -> Option<String> {
    #[cfg(target_os = "macos")]
    return crate::core_audio::output_name();
    #[cfg(target_os = "linux")]
    {
        let out = std::process::Command::new("wpctl").args(["inspect", "@DEFAULT_AUDIO_SINK@"]).output().ok()?;
        return described(&String::from_utf8_lossy(&out.stdout));
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    None
}

/// What PipeWire calls a device, from a line like `  * node.description = "Built-in Audio"`.
#[cfg(any(target_os = "linux", test))]
fn described(text: &str) -> Option<String> {
    let line = text.lines().find_map(|l| l.trim_start_matches([' ', '*']).strip_prefix("node.description"))?;
    let name = line.trim_start().strip_prefix('=')?.trim().trim_matches('"');
    (!name.is_empty()).then(|| name.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_device_the_page_means() {
        assert!(is_named("Speakers (Test Audio)", "Speakers (Test Audio)"));
        assert!(is_named("Headphones (Test Pods) (Bluetooth)", "Headphones (Test Pods)"));
        assert!(is_named("Speakers (Test DAC) (1234:abcd)", "Speakers (Test DAC)"));
        assert!(!is_named("Speakers (Test DAC 2)", "Speakers (Test DAC"));
        assert!(!is_named("Speakers", ""));
    }

    #[test]
    fn reads_what_pipewire_says() {
        let text = "id 52, type PipeWire:Interface:Node\n    audio.channels = \"2\"\n  * node.description = \"Built-in Audio Analog Stereo\"\n  * node.name = \"alsa_output.pci\"\n";
        assert_eq!(described(text).as_deref(), Some("Built-in Audio Analog Stereo"));
        assert_eq!(described("  * node.description = \"\"\n"), None);
        assert_eq!(described("Translate ID error\n"), None);
    }
}
