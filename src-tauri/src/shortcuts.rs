//! Keyboard shortcuts that work while other apps are in front. The page keeps the settings and sends them here.
use std::{collections::HashMap, sync::Mutex};

use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

use crate::{control_playback, widget, ControlRequest};

/// The action behind each registered shortcut.
#[derive(Default)]
pub struct ActiveShortcuts(Mutex<HashMap<u32, String>>);

pub fn on_shortcut(app: &AppHandle, shortcut: &Shortcut, event: ShortcutEvent) {
    if event.state() != ShortcutState::Pressed {
        return;
    }
    let action = app
        .state::<ActiveShortcuts>()
        .0
        .lock()
        .ok()
        .and_then(|active| active.get(&shortcut.id()).cloned());
    match action.as_deref() {
        Some("widget") => widget::toggle(app),
        Some("click_through") => widget::toggle_click_through(app),
        Some("toggle_play" | "next" | "previous") => {
            let (app, action) = (app.clone(), action.unwrap_or_default());
            std::thread::spawn(move || {
                let _ = control_playback(&app, ControlRequest::new(&action));
                let _ = app.emit("glint-global-hotkey", action);
            });
        }
        _ => {}
    }
}

/// Replaces every shortcut, and returns the actions whose keys couldn't be used, usually because another app has them.
#[tauri::command]
pub fn set_shortcuts(
    app: AppHandle,
    active: State<'_, ActiveShortcuts>,
    shortcuts: HashMap<String, String>,
) -> Vec<String> {
    let _ = app.global_shortcut().unregister_all();
    let mut registered = HashMap::new();
    let mut failed = Vec::new();
    for (action, keys) in shortcuts {
        if keys.is_empty() {
            continue;
        }
        match keys.parse::<Shortcut>() {
            Ok(shortcut) if app.global_shortcut().register(shortcut).is_ok() => {
                registered.insert(shortcut.id(), action);
            }
            _ => failed.push(action),
        }
    }
    if let Ok(mut current) = active.0.lock() {
        *current = registered;
    }
    failed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_keys_the_page_sends() {
        for keys in [
            "Ctrl+Alt+KeyP", "Ctrl+Alt+ArrowRight", "Ctrl+Alt+Shift+Digit1", "Super+Comma", "F9",
            "Ctrl+NumpadAdd", "Alt+BracketLeft", "Ctrl+Backquote", "Ctrl+Space", "Ctrl+PageUp",
        ] {
            assert!(keys.parse::<Shortcut>().is_ok(), "{keys}");
        }
    }
}
