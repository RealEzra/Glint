//! The TV and wall display view, full screen on one of this computer's displays.

use crate::widget;
use serde::Serialize;
use std::collections::HashSet;
#[cfg(target_os = "macos")]
use std::process::{Child, Command};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, Monitor, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

pub const LABEL: &str = "tv";

#[derive(Default)]
pub struct TvState {
    /// The display it's shown on.
    shown_on: Mutex<Option<String>>,
    /// The windows that want the display to stay on, since the Ambient player and this view can both be open.
    want_awake: Mutex<HashSet<String>>,
    #[cfg(target_os = "macos")]
    awake: Mutex<Option<Child>>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Display {
    /// Where it is, since not every system gives displays a name that stays the same.
    id: String,
    width: u32,
    height: u32,
    main: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Displays {
    displays: Vec<Display>,
    shown_on: Option<String>,
}

fn id_of(m: &Monitor) -> String {
    format!("{},{}", m.position().x, m.position().y)
}

/// The main display first, then from left to right.
fn in_order(mut displays: Vec<(Display, (i32, i32))>) -> Vec<Display> {
    displays.sort_by_key(|(d, at)| (!d.main, *at));
    displays.into_iter().map(|(d, _)| d).collect()
}

#[tauri::command]
pub async fn get_displays(app: AppHandle, state: State<'_, TvState>) -> Result<Displays, String> {
    let main = app.primary_monitor().ok().flatten().map(|m| id_of(&m));
    let displays = app
        .available_monitors()
        .map_err(|e| e.to_string())?
        .iter()
        .map(|m| {
            let id = id_of(m);
            let main = main.as_ref() == Some(&id);
            (Display { id, width: m.size().width, height: m.size().height, main }, (m.position().x, m.position().y))
        })
        .collect();
    Ok(Displays { displays: in_order(displays), shown_on: state.shown_on.lock().unwrap().clone() })
}

fn set_full_screen(win: &WebviewWindow, on: Option<&Monitor>) -> tauri::Result<()> {
    // The Mac's own full screen moves the window to a space of its own, which can turn the other displays black
    #[cfg(target_os = "macos")]
    return win.set_simple_fullscreen(on.is_some());
    #[cfg(not(target_os = "macos"))]
    match on {
        Some(m) => win.set_fullscreen_on_monitor(m.position().cast()),
        None => win.set_fullscreen(false),
    }
}

/// Fills one display. Opening it again moves it.
#[tauri::command]
pub async fn open_tv(app: AppHandle, display: String) -> Result<(), String> {
    let monitor = app
        .available_monitors()
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|m| id_of(m) == display)
        .ok_or("That display isn't connected anymore.")?;
    let win = match app.get_webview_window(LABEL) {
        Some(win) => {
            let _ = set_full_screen(&win, None);
            win
        }
        None => {
            let win = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("index.html?mode=tv".into()))
                .title("Glint on another display")
                .decorations(false)
                .background_color(tauri::window::Color(0, 0, 0, 255))
                .visible(false)
                .build()
                .map_err(|e| e.to_string())?;
            let handle = app.clone();
            win.on_window_event(move |event| match event {
                // Without this, the Mac's Dock and menu bar would stay hidden
                WindowEvent::CloseRequested { .. } => {
                    if let Some(win) = handle.get_webview_window(LABEL) {
                        let _ = set_full_screen(&win, None);
                    }
                }
                WindowEvent::Destroyed => closed(&handle),
                _ => {}
            });
            win
        }
    };
    win.set_position(*monitor.position()).map_err(|e| e.to_string())?;
    let _ = win.set_size(*monitor.size());
    // macOS only knows which display a window is on once it's visible
    win.show().map_err(|e| e.to_string())?;
    set_full_screen(&win, Some(&monitor)).map_err(|e| e.to_string())?;
    let _ = win.set_focus();
    *app.state::<TvState>().shown_on.lock().unwrap() = Some(display);
    Ok(())
}

#[tauri::command]
pub async fn close_tv(app: AppHandle) -> Result<(), String> {
    match app.get_webview_window(LABEL) {
        Some(win) => win.close().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

fn closed(app: &AppHandle) {
    let state = app.state::<TvState>();
    *state.shown_on.lock().unwrap() = None;
    want_awake(&state, LABEL, false);
    widget::other_window_closed(app, LABEL);
}

/// Keeps the display on while any window wants that. False where the page has to do that itself.
#[tauri::command]
pub async fn set_tv_awake(window: WebviewWindow, state: State<'_, TvState>, awake: bool) -> Result<bool, String> {
    Ok(want_awake(&state, window.label(), awake))
}

fn want_awake(state: &TvState, window: &str, awake: bool) -> bool {
    let mut windows = state.want_awake.lock().unwrap();
    if awake {
        windows.insert(window.to_string());
    } else {
        windows.remove(window);
    }
    keep_awake(state, !windows.is_empty())
}

/// macOS comes with a program for this. It also stops by itself when Glint does.
#[cfg(target_os = "macos")]
fn keep_awake(state: &TvState, awake: bool) -> bool {
    let mut running = state.awake.lock().unwrap();
    if awake {
        if running.is_none() {
            *running = Command::new("/usr/bin/caffeinate").args(["-d", "-w", &std::process::id().to_string()]).spawn().ok();
        }
    } else if let Some(mut child) = running.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    running.is_some()
}

#[cfg(not(target_os = "macos"))]
fn keep_awake(_state: &TvState, _awake: bool) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_the_main_display_first() {
        let display = |x: i32, y: i32, main| (Display { id: format!("{x},{y}"), width: 1920, height: 1080, main }, (x, y));
        let ids: Vec<_> = in_order(vec![display(1920, 0, false), display(-1920, 0, false), display(0, 0, true)])
            .into_iter()
            .map(|d| d.id)
            .collect();
        assert_eq!(ids, ["0,0", "-1920,0", "1920,0"]);
    }

    #[test]
    fn stays_awake_until_no_window_wants_it() {
        let state = TvState::default();
        let wanted = |state: &TvState| !state.want_awake.lock().unwrap().is_empty();
        want_awake(&state, "main", true);
        want_awake(&state, LABEL, true);
        want_awake(&state, "main", false);
        assert!(wanted(&state));
        want_awake(&state, LABEL, false);
        want_awake(&state, LABEL, false);
        assert!(!wanted(&state));
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn stops_keeping_the_display_on() {
        let state = TvState::default();
        assert!(keep_awake(&state, true));
        assert!(keep_awake(&state, true));
        assert!(!keep_awake(&state, false));
        assert!(!keep_awake(&state, false));
    }
}
