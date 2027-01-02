//! Links such as glint://jam/ABCD-2345 that open Glint. Any website can use one, so the page checks each of them and only
//! ever asks. Here they wait until the page is there.
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_deep_link::DeepLinkExt;

pub const EVENT: &str = "app-link";
/// A mixtape in a link has at most 8,000 characters.
const MAX_LINK: usize = 9_000;

#[derive(Default)]
struct Waiting {
    link: Option<String>,
    /// The link that Glint was started with has been asked for. It stays known to the system, and should only count once.
    began: bool,
}

#[derive(Default)]
pub struct AppLinks(Mutex<Waiting>);

/// Only the two kinds there are. The page looks at the rest.
fn is_known(link: &str) -> bool {
    link.len() <= MAX_LINK && ["glint://jam/", "glint://tape#", "glint://tape/#"].iter().any(|start| link.starts_with(start))
}

impl AppLinks {
    fn keep(&self, link: &str) -> bool {
        let known = is_known(link);
        if known {
            self.0.lock().unwrap_or_else(|e| e.into_inner()).link = Some(link.to_string());
        }
        known
    }

    fn take(&self, started_with: impl FnOnce() -> Option<String>) -> Option<String> {
        let mut waiting = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let first = !std::mem::replace(&mut waiting.began, true);
        waiting.link.take().or_else(|| if first { started_with().filter(|link| is_known(link)) } else { None })
    }
}

/// Listens for links from now on.
pub fn start(app: &AppHandle) {
    // An AppImage isn't installed, so nobody else tells the system about it
    #[cfg(target_os = "linux")]
    if !tauri::is_dev() {
        let app = app.clone();
        std::thread::spawn(move || {
            if let Err(err) = app.deep_link().register_all() {
                eprintln!("Links can't open Glint: {err}");
            }
        });
    }
    let handle = app.clone();
    app.deep_link().on_open_url(move |event| {
        let links = handle.state::<AppLinks>();
        if !event.urls().iter().any(|url| links.keep(url.as_str())) {
            return;
        }
        #[cfg(desktop)]
        crate::widget::show_main(&handle);
        // Without the link, because every window hears this
        let _ = handle.emit_to("main", EVENT, ());
    });
}

/// The link that someone opened, once.
#[tauri::command]
pub async fn take_app_link(app: AppHandle, window: WebviewWindow, links: State<'_, AppLinks>) -> Result<Option<String>, ()> {
    if window.label() != "main" {
        return Ok(None);
    }
    Ok(links.take(|| app.deep_link().get_current().ok().flatten().and_then(|urls| urls.first().map(ToString::to_string))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_known_links() {
        let links = AppLinks::default();
        for other in ["https://example.com", "glint://", "glint://settings", "glint://jam", "file:///c:/x", &format!("glint://tape#{}", "a".repeat(MAX_LINK))] {
            assert!(!links.keep(other), "{other}");
        }
        assert_eq!(links.take(|| None), None);
        assert!(links.keep("glint://jam/ABCD-2345"));
        assert!(links.keep("glint://tape#1abc"));
        assert_eq!(links.take(|| None).as_deref(), Some("glint://tape#1abc"));
        assert_eq!(links.take(|| None), None);
    }

    #[test]
    fn the_first_link_counts_once() {
        let links = AppLinks::default();
        let first = || Some("glint://jam/ABCD-2345".to_string());
        assert_eq!(links.take(first), first());
        assert_eq!(links.take(first), None);
        assert_eq!(AppLinks::default().take(|| Some("glint://evil".into())), None);
    }
}
