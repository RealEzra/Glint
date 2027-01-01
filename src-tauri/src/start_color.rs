//! The window's color until the page is there. It's the page's own background from last time.

use std::path::{Path, PathBuf};
use tauri::{window::Color, AppHandle, Manager, WebviewWindow};

fn file(app: &AppHandle) -> Option<PathBuf> {
    Some(crate::devtools::data_dir(app).ok()?.join("window-color.txt"))
}

/// Nothing for anything other than #rrggbb. Losing this file does no harm.
fn parse(text: &str) -> Option<Color> {
    let text = text.trim();
    (text.len() == 7 && text.starts_with('#')).then(|| text.parse().ok())?
}

fn read(path: &Path) -> Option<Color> {
    parse(&std::fs::read_to_string(path).ok()?)
}

/// Called right after the window was made.
pub fn apply(app: &AppHandle) {
    let color = file(app).and_then(|path| read(&path));
    if let (Some(window), Some(color)) = (app.get_webview_window("main"), color) {
        let _ = window.set_background_color(Some(color));
    }
}

#[tauri::command]
pub fn remember_background(app: AppHandle, window: WebviewWindow, color: String) -> Result<(), String> {
    let parsed = parse(&color).ok_or("That isn't a color.")?;
    if window.label() != "main" {
        return Ok(());
    }
    // Also shows at the edges while the window is made larger
    window.set_background_color(Some(parsed)).map_err(|e| e.to_string())?;
    let path = file(&app).ok_or("There's no app data folder.")?;
    if read(&path) == Some(parsed) {
        return Ok(());
    }
    std::fs::write(path, color).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_full_hex_colors() {
        assert_eq!(parse("#0b0c10\n"), Some(Color(11, 12, 16, 255)));
        assert_eq!(parse("#fff"), None);
        assert_eq!(parse("#zzzzzz"), None);
        assert_eq!(parse("0b0c10ff"), None);
        assert_eq!(parse(""), None);
    }
}
