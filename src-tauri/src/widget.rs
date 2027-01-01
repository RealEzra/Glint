//! The desktop mini widget: its window, where it sits, and how it behaves on the desktop.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::CheckMenuItem;
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, State, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry,
};

const LABEL: &str = "mini";
/// How close to a screen edge the widget has to be dropped to snap to it, and the gap it leaves.
const SNAP_WITHIN: f64 = 24.0;
const EDGE_GAP: f64 = 8.0;
/// The widget counts as dropped once it has been still this long. Only Windows says whether the mouse is still held,
/// so elsewhere a pause while dragging has to be longer before it counts.
const SETTLE: Duration = Duration::from_millis(if cfg!(windows) { 150 } else { 1200 });

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Layout {
    Bar,
    #[default]
    Card,
    Large,
}

impl Layout {
    /// Starting, smallest and largest size. Keep in step with `MINI_SIZES` in `src/lib/miniWidget.ts`.
    fn sizes(self) -> [(f64, f64); 3] {
        match self {
            Layout::Bar => [(420.0, 68.0), (280.0, 56.0), (760.0, 96.0)],
            Layout::Card => [(430.0, 168.0), (320.0, 136.0), (760.0, 320.0)],
            Layout::Large => [(340.0, 500.0), (280.0, 380.0), (560.0, 820.0)],
        }
    }

    fn clamp(self, (w, h): (f64, f64)) -> (f64, f64) {
        let [_, min, max] = self.sizes();
        (w.clamp(min.0, max.0), h.clamp(min.1, max.1))
    }
}

/// Position in physical pixels, sizes in logical ones. `width` and `height` are the Card's, as in 0.3 and earlier.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    x: Option<i32>,
    y: Option<i32>,
    width: Option<f64>,
    height: Option<f64>,
    layout: Layout,
    sizes: HashMap<Layout, (f64, f64)>,
}

impl Saved {
    fn size(&self, layout: Layout) -> (f64, f64) {
        let old_card = self.width.zip(self.height).filter(|_| layout == Layout::Card);
        layout.clamp(self.sizes.get(&layout).copied().or(old_card).unwrap_or(layout.sizes()[0]))
    }

    fn set_size(&mut self, layout: Layout, size: (f64, f64)) {
        self.sizes.insert(layout, size);
        if layout == Layout::Card {
            (self.width, self.height) = (Some(size.0), Some(size.1));
        }
    }
}

#[derive(Default)]
pub struct WidgetState {
    saved: Mutex<Saved>,
    /// When the window last moved or changed size, while waiting for it to settle.
    changed_at: Mutex<Option<Instant>>,
    resized: AtomicBool,
    click_through: AtomicBool,
    /// The main window was closed but only hidden, because of the widget or `close_to_tray`.
    main_closed: AtomicBool,
    /// A setting: closing the main window always leaves Glint running in the tray.
    close_to_tray: AtomicBool,
    quitting: AtomicBool,
    tray: Mutex<Option<(CheckMenuItem<Wry>, CheckMenuItem<Wry>)>>,
}

/// What the page can draw over: nothing see-through, the bare desktop, or the desktop blurred.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Surface {
    kind: &'static str,
    radius: u32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

impl Rect {
    fn overlap(&self, o: &Rect) -> f64 {
        let w = (self.x + self.w).min(o.x + o.w) - self.x.max(o.x);
        let h = (self.y + self.h).min(o.y + o.h) - self.y.max(o.y);
        w.max(0.0) * h.max(0.0)
    }

    /// Moved the least it takes to fit inside `area`.
    fn inside(&self, area: &Rect) -> Rect {
        Rect {
            x: self.x.min(area.x + area.w - self.w).max(area.x),
            y: self.y.min(area.y + area.h - self.h).max(area.y),
            ..*self
        }
    }
}

/// A screen without its taskbar, and its scale.
type Screen = (Rect, f64);

/// Where to open: the saved spot if it's still on a screen, otherwise the first screen's bottom right corner.
fn place(saved: Option<(i32, i32)>, size: (f64, f64), screens: &[Screen]) -> Option<Rect> {
    let sized = |x: f64, y: f64, scale: f64| Rect { x, y, w: size.0 * scale, h: size.1 * scale };
    if let Some((x, y)) = saved {
        let best = screens
            .iter()
            .map(|(area, scale)| (sized(x as f64, y as f64, *scale), area))
            .max_by(|a, b| a.0.overlap(a.1).total_cmp(&b.0.overlap(b.1)));
        if let Some((rect, area)) = best {
            if rect.overlap(area) > 0.0 {
                return Some(rect.inside(area));
            }
        }
    }
    let (area, scale) = screens.first()?;
    let gap = EDGE_GAP * scale;
    let rect = sized(0.0, 0.0, *scale);
    Some(Rect { x: area.x + area.w - rect.w - gap, y: area.y + area.h - rect.h - gap, ..rect }.inside(area))
}

/// Lines the widget up with any screen edge it was dropped next to.
fn snap(r: Rect, (area, scale): &Screen) -> Rect {
    let axis = |pos: f64, len: f64, start: f64, room: f64| {
        let (near, far) = (start + EDGE_GAP * scale, start + room - len - EDGE_GAP * scale);
        let within = SNAP_WITHIN * scale;
        if (pos - near).abs() <= within {
            near
        } else if (pos - far).abs() <= within {
            far
        } else {
            pos
        }
    };
    Rect { x: axis(r.x, r.w, area.x, area.w), y: axis(r.y, r.h, area.y, area.h), ..r }
}

/// Keeps the edges that are closest to the side of the screen in place, so a corner widget stays in its corner.
fn resize_in_place(r: Rect, w: f64, h: f64, area: &Rect) -> Rect {
    let axis = |pos: f64, old: f64, new: f64, start: f64, room: f64| {
        if pos + old / 2.0 > start + room / 2.0 { pos + old - new } else { pos }
    };
    Rect { x: axis(r.x, r.w, w, area.x, area.w), y: axis(r.y, r.h, h, area.y, area.h), w, h }.inside(area)
}

/// Changes the layout while the widget is closed, and keeps it in its corner as if it were open.
fn switch_layout(saved: &mut Saved, layout: Layout, screens: &[Screen]) {
    let (old, new) = (saved.size(saved.layout), saved.size(layout));
    saved.layout = layout;
    let Some(spot) = saved.x.zip(saved.y) else { return };
    let Some(rect) = place(Some(spot), old, screens) else { return };
    let Some((area, scale)) = screens.iter().max_by(|a, b| rect.overlap(&a.0).total_cmp(&rect.overlap(&b.0))) else { return };
    let moved = resize_in_place(rect, new.0 * scale, new.1 * scale, area);
    (saved.x, saved.y) = (Some(moved.x.round() as i32), Some(moved.y.round() as i32));
}

/// The first one is the main screen.
fn screens(app: &AppHandle) -> Vec<Screen> {
    let primary = app.primary_monitor().ok().flatten().map(|m| *m.position());
    let mut all = app.available_monitors().unwrap_or_default();
    all.sort_by_key(|m| Some(*m.position()) != primary);
    all.iter()
        .map(|m| {
            let a = m.work_area();
            let rect = Rect {
                x: a.position.x as f64,
                y: a.position.y as f64,
                w: a.size.width as f64,
                h: a.size.height as f64,
            };
            (rect, m.scale_factor())
        })
        .collect()
}

fn window_rect(win: &WebviewWindow) -> Option<Rect> {
    if win.is_minimized().unwrap_or(false) {
        return None;
    }
    let (pos, size) = (win.outer_position().ok()?, win.outer_size().ok()?);
    Some(Rect { x: pos.x as f64, y: pos.y as f64, w: size.width as f64, h: size.height as f64 })
}

fn screen_under(app: &AppHandle, r: &Rect) -> Option<Screen> {
    screens(app).into_iter().max_by(|a, b| r.overlap(&a.0).total_cmp(&r.overlap(&b.0)))
}

fn move_to(win: &WebviewWindow, r: Rect) {
    let _ = win.set_position(PhysicalPosition::new(r.x.round() as i32, r.y.round() as i32));
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    crate::devtools::local_data_dir(app).ok().map(|d| d.join("mini_window_pos.json"))
}

fn load(app: &AppHandle) -> Saved {
    file(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

fn write(app: &AppHandle, saved: &Saved) {
    let (Some(path), Ok(json)) = (file(app), serde_json::to_string(saved)) else { return };
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(path, json);
}

#[cfg(windows)]
fn mouse_held() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
    // With swapped buttons, dragging uses the other physical one
    [VK_LBUTTON, VK_RBUTTON].iter().any(|b| unsafe { GetAsyncKeyState(b.0 as i32) } < 0)
}

#[cfg(not(windows))]
fn mouse_held() -> bool {
    false
}

/// Moving sends dozens of events, so this waits for the last one before snapping and saving.
fn window_changed(app: &AppHandle, resized: bool) {
    let state = app.state::<WidgetState>();
    if resized {
        state.resized.store(true, Ordering::Relaxed);
    }
    let waiting = state.changed_at.lock().unwrap().replace(Instant::now()).is_some();
    if waiting {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let state = app.state::<WidgetState>();
        loop {
            std::thread::sleep(Duration::from_millis(60));
            let mut changed_at = state.changed_at.lock().unwrap();
            if changed_at.is_some_and(|at| at.elapsed() >= SETTLE) && !mouse_held() {
                *changed_at = None;
                break;
            }
        }
        settled(&app);
    });
}

fn settled(app: &AppHandle) {
    let state = app.state::<WidgetState>();
    let resized = state.resized.swap(false, Ordering::Relaxed);
    let Some(win) = app.get_webview_window(LABEL) else { return };
    let Some(mut rect) = window_rect(&win) else { return };
    let Some(screen) = screen_under(app, &rect) else { return };
    if !resized {
        let snapped = snap(rect, &screen);
        if snapped != rect {
            move_to(&win, snapped);
            rect = snapped;
        }
    }
    let scale = win.scale_factor().unwrap_or(1.0);
    let mut saved = state.saved.lock().unwrap();
    let before = saved.clone();
    (saved.x, saved.y) = (Some(rect.x as i32), Some(rect.y as i32));
    let layout = saved.layout;
    saved.set_size(layout, ((rect.w / scale).round(), (rect.h / scale).round()));
    if *saved != before {
        write(app, &saved);
    }
}

/// Windows turns blurred windows into flat ones while its "Transparency effects" setting is off.
#[cfg(windows)]
fn blur_available() -> bool {
    windows::UI::ViewManagement::UISettings::new()
        .and_then(|s| s.AdvancedEffectsEnabled())
        .unwrap_or(false)
}

#[cfg(windows)]
fn dress(win: &WebviewWindow) -> Surface {
    use tauri::window::{Effect, EffectsBuilder};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
    };
    let blur = blur_available();
    // Tauri's acrylic goes flat whenever the window isn't focused, which for a widget is nearly always
    let _ = if blur {
        win.set_effects(EffectsBuilder::new().effect(Effect::Blur).build())
    } else {
        win.set_effects(None)
    };
    // Tauri's own shadow would paint the window's background solid, but rounded corners bring one along
    let rounded = win.hwnd().is_ok_and(|hwnd| unsafe {
        DwmSetWindowAttribute(
            HWND(hwnd.0),
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &DWMWCP_ROUND as *const _ as _,
            size_of_val(&DWMWCP_ROUND) as u32,
        )
        .is_ok()
    });
    let radius = if rounded { 8 } else if blur { 0 } else { 14 };
    Surface { kind: if blur { "blur" } else { "clear" }, radius }
}

#[cfg(target_os = "macos")]
fn dress(win: &WebviewWindow) -> Surface {
    use tauri::window::{Effect, EffectState, EffectsBuilder};
    let effects = EffectsBuilder::new().effect(Effect::HudWindow).state(EffectState::Active).radius(14.0).build();
    let blur = win.set_effects(effects).is_ok();
    Surface { kind: if blur { "blur" } else { "clear" }, radius: 14 }
}

/// See-through windows depend on the desktop on Linux, and turn black without support.
#[cfg(not(any(windows, target_os = "macos")))]
fn dress(_win: &WebviewWindow) -> Surface {
    Surface { kind: "solid", radius: 0 }
}

fn open(app: &AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }

    let saved = load(app);
    let size = saved.size(saved.layout);
    let spot = place(saved.x.zip(saved.y), size, &screens(app));
    let [_, min, max] = saved.layout.sizes();
    *app.state::<WidgetState>().saved.lock().unwrap() = saved;

    let builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title("Glint Mini")
        .inner_size(size.0, size.1)
        .min_inner_size(min.0, min.1)
        .max_inner_size(max.0, max.1)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false);
    #[cfg(any(windows, target_os = "macos"))]
    let builder = builder.transparent(true);
    #[cfg(windows)]
    let builder = builder.shadow(false);
    #[cfg(not(any(windows, target_os = "macos")))]
    let builder = builder.background_color(tauri::window::Color(11, 12, 16, 255));

    let win = builder.build().map_err(|e| e.to_string())?;
    if let Some(spot) = spot {
        move_to(&win, spot);
    }
    dress(&win);
    let _ = win.show();
    let _ = win.set_focus();

    let handle = app.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::Moved(_) => window_changed(&handle, false),
        WindowEvent::Resized(_) => window_changed(&handle, true),
        WindowEvent::Destroyed => closed(&handle),
        _ => {}
    });
    sync_tray(app, true);
    Ok(())
}

fn closed(app: &AppHandle) {
    let state = app.state::<WidgetState>();
    if state.quitting.load(Ordering::Relaxed) {
        return;
    }
    state.click_through.store(false, Ordering::Relaxed);
    sync_tray(app, false);
    other_window_closed(app, LABEL);
}

/// Without this, Glint would keep running with no window at all, which only makes sense if it was asked to.
pub fn other_window_closed(app: &AppHandle, closed: &str) {
    let state = app.state::<WidgetState>();
    if state.main_closed.load(Ordering::Relaxed)
        && !state.close_to_tray.load(Ordering::Relaxed)
        && !state.quitting.load(Ordering::Relaxed)
        && !needs_main(app, Some(closed))
    {
        show_main(app);
    }
}

/// The main window plays local music and answers the widget and the TV view. A window that just closed can still be listed.
fn needs_main(app: &AppHandle, closed: Option<&str>) -> bool {
    [LABEL, crate::tv::LABEL].iter().any(|label| Some(*label) != closed && app.get_webview_window(label).is_some())
}

/// What Settings shows about the widget.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetStatus {
    open: bool,
    click_through: bool,
}

/// Tells the tray and Settings. A window that's just closing can still be listed, so this is told instead of looking.
fn sync_tray(app: &AppHandle, open: bool) {
    let state = app.state::<WidgetState>();
    let click_through = open && state.click_through.load(Ordering::Relaxed);
    let _ = app.emit_to("main", "glint-widget-status", WidgetStatus { open, click_through });
    if let Some((widget, through)) = &*state.tray.lock().unwrap() {
        let _ = widget.set_checked(open);
        let _ = through.set_enabled(open);
        let _ = through.set_checked(click_through);
    }
}

/// Lets the widget keep its tray items up to date.
pub fn use_tray_items(app: &AppHandle, widget: CheckMenuItem<Wry>, click_through: CheckMenuItem<Wry>) {
    *app.state::<WidgetState>().tray.lock().unwrap() = Some((widget, click_through));
}

/// Safe to call from menu and shortcut handlers, which can't create windows themselves.
pub fn toggle(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let enabled = app.get_webview_window(LABEL).is_none();
        let _ = set_mini_mode(app, enabled).await;
    });
}

pub fn toggle_click_through(app: &AppHandle) {
    let on = app.state::<WidgetState>().click_through.load(Ordering::Relaxed);
    let _ = apply_click_through(app, !on);
}

fn apply_click_through(app: &AppHandle, on: bool) -> Result<(), String> {
    let win = app.get_webview_window(LABEL);
    let state = app.state::<WidgetState>();
    let Some(win) = win else {
        sync_tray(app, false);
        return Ok(());
    };
    win.set_ignore_cursor_events(on).map_err(|e| e.to_string())?;
    state.click_through.store(on, Ordering::Relaxed);
    sync_tray(app, true);
    let _ = win.emit("glint-widget-click-through", on);
    Ok(())
}

pub fn show_main(app: &AppHandle) {
    app.state::<WidgetState>().main_closed.store(false, Ordering::Relaxed);
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
    }
}

/// Closing the main window only hides it while another window needs it or Glint should stay in the tray.
pub fn on_main_window_event(window: &tauri::Window, event: &WindowEvent) {
    let app = window.app_handle();
    let state = app.state::<WidgetState>();
    if window.label() != "main"
        || (!needs_main(app, None) && !state.close_to_tray.load(Ordering::Relaxed))
    {
        return;
    }
    if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        let _ = window.hide();
        state.main_closed.store(true, Ordering::Relaxed);
    }
}

pub fn quit(app: &AppHandle) {
    app.state::<WidgetState>().quitting.store(true, Ordering::Relaxed);
    app.exit(0);
}

#[tauri::command]
pub fn set_close_to_tray(state: State<'_, WidgetState>, enabled: bool) {
    state.close_to_tray.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
pub async fn set_mini_mode(app: AppHandle, enabled: bool) -> Result<(), String> {
    if enabled {
        return open(&app);
    }
    if let Some(win) = app.get_webview_window(LABEL) {
        win.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The main window says which layout is picked, so the widget opens at the right size. An open one is told by `configure_widget`.
#[tauri::command]
pub async fn set_widget_layout(app: AppHandle, layout: Layout) {
    if app.get_webview_window(LABEL).is_some() {
        return;
    }
    let mut saved = load(&app);
    if saved.layout != layout {
        switch_layout(&mut saved, layout, &screens(&app));
        write(&app, &saved);
    }
}

#[tauri::command]
pub fn get_widget_status(app: AppHandle, state: State<'_, WidgetState>) -> WidgetStatus {
    let open = app.get_webview_window(LABEL).is_some();
    WidgetStatus { open, click_through: open && state.click_through.load(Ordering::Relaxed) }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetOptions {
    layout: Layout,
    always_on_top: bool,
    locked: bool,
}

/// Called by the widget when it opens and whenever one of these settings changes.
#[tauri::command]
pub async fn configure_widget(app: AppHandle, options: WidgetOptions) -> Result<Surface, String> {
    let win = app.get_webview_window(LABEL).ok_or("The widget is closed")?;
    let _ = win.set_always_on_top(options.always_on_top);
    let size = {
        let state = app.state::<WidgetState>();
        let mut saved = state.saved.lock().unwrap();
        let changed = saved.layout != options.layout;
        saved.layout = options.layout;
        changed.then(|| saved.size(options.layout))
    };
    if let Some(size) = size {
        let [_, min, max] = options.layout.sizes();
        let _ = win.set_min_size(None::<LogicalSize<f64>>);
        let _ = win.set_max_size(None::<LogicalSize<f64>>);
        resize(&app, &win, size);
        let _ = win.set_min_size(Some(LogicalSize::new(min.0, min.1)));
        let _ = win.set_max_size(Some(LogicalSize::new(max.0, max.1)));
    }
    let _ = win.set_resizable(!options.locked);
    Ok(dress(&win))
}

fn resize(app: &AppHandle, win: &WebviewWindow, (w, h): (f64, f64)) {
    let scale = win.scale_factor().unwrap_or(1.0);
    let spot = window_rect(win).and_then(|r| {
        screen_under(app, &r).map(|(area, _)| resize_in_place(r, w * scale, h * scale, &area))
    });
    let _ = win.set_size(LogicalSize::new(w, h));
    if let Some(spot) = spot {
        move_to(win, spot);
    }
}

#[tauri::command]
pub async fn set_widget_size(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    let win = app.get_webview_window(LABEL).ok_or("The widget is closed")?;
    let layout = app.state::<WidgetState>().saved.lock().unwrap().layout;
    resize(&app, &win, layout.clamp((width, height)));
    Ok(())
}

#[tauri::command]
pub async fn set_widget_click_through(app: AppHandle, enabled: bool) -> Result<(), String> {
    apply_click_through(&app, enabled)
}

#[tauri::command]
pub async fn show_main_window(app: AppHandle) {
    show_main(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    const HD: Screen = (Rect { x: 0.0, y: 0.0, w: 1920.0, h: 1040.0 }, 1.0);
    const LEFT_2X: Screen = (Rect { x: -3840.0, y: 0.0, w: 3840.0, h: 2100.0 }, 2.0);
    const CARD: (f64, f64) = (430.0, 168.0);

    fn at(x: f64, y: f64) -> Rect {
        Rect { x, y, w: 430.0, h: 168.0 }
    }

    #[test]
    fn opens_where_it_was_left_if_that_is_still_on_a_screen() {
        assert_eq!(place(Some((700, 300)), CARD, &[HD]), Some(at(700.0, 300.0)));
        // Half off the edge comes back in
        assert_eq!(place(Some((1800, 1000)), CARD, &[HD]), Some(at(1490.0, 872.0)));
        // On the second, sharper screen
        let r = place(Some((-2000, 100)), CARD, &[HD, LEFT_2X]).unwrap();
        assert_eq!((r.x, r.y, r.w), (-2000.0, 100.0, 860.0));
        // That screen was unplugged
        assert_eq!(place(Some((-2000, 100)), CARD, &[HD]), Some(at(1482.0, 864.0)));
        assert_eq!(place(None, CARD, &[HD]), Some(at(1482.0, 864.0)));
        assert_eq!(place(None, CARD, &[]), None);
    }

    #[test]
    fn snaps_only_near_an_edge() {
        assert_eq!(snap(at(20.0, 500.0), &HD), at(8.0, 500.0));
        assert_eq!(snap(at(1470.0, 880.0), &HD), at(1482.0, 864.0));
        assert_eq!(snap(at(600.0, 400.0), &HD), at(600.0, 400.0));
        // Already in place
        assert_eq!(snap(at(8.0, 8.0), &HD), at(8.0, 8.0));
        // Never pulled away from a screen edge it was pushed far past
        assert_eq!(snap(at(-200.0, 300.0), &HD), at(-200.0, 300.0));
    }

    #[test]
    fn a_corner_widget_stays_in_its_corner_when_its_size_changes() {
        let r = resize_in_place(at(1482.0, 864.0), 340.0, 500.0, &HD.0);
        assert_eq!((r.x + r.w, r.y + r.h), (1912.0, 1032.0));
        let r = resize_in_place(at(8.0, 8.0), 340.0, 500.0, &HD.0);
        assert_eq!((r.x, r.y), (8.0, 8.0));
    }

    #[test]
    fn a_layout_picked_while_closed_keeps_the_corner() {
        let mut saved = Saved { x: Some(1482), y: Some(864), ..Saved::default() };
        switch_layout(&mut saved, Layout::Large, &[HD]);
        assert_eq!(saved.layout, Layout::Large);
        assert_eq!((saved.x, saved.y), (Some(1912 - 340), Some(1032 - 500)));
        // Never opened yet, so it still starts in the default corner
        let mut fresh = Saved::default();
        switch_layout(&mut fresh, Layout::Bar, &[HD]);
        assert_eq!((fresh.layout, fresh.x), (Layout::Bar, None));
    }

    #[test]
    fn reads_the_old_file_and_keeps_a_size_for_each_layout() {
        let mut saved: Saved = serde_json::from_str(r#"{"x":5,"y":6,"width":500,"height":200}"#).unwrap();
        assert_eq!(saved.layout, Layout::Card);
        assert_eq!(saved.size(Layout::Card), (500.0, 200.0));
        assert_eq!(saved.size(Layout::Bar), (420.0, 68.0));
        saved.set_size(Layout::Bar, (9999.0, 1.0));
        let back: Saved = serde_json::from_str(&serde_json::to_string(&saved).unwrap()).unwrap();
        assert_eq!(back, saved);
        assert_eq!(back.size(Layout::Bar), (760.0, 56.0));
        assert_eq!(back.size(Layout::Card), (500.0, 200.0));
    }
}
