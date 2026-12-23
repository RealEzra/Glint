mod audio;
#[cfg(desktop)]
mod library;
mod media;
mod playlists;
mod server;
mod storage;
#[cfg(target_os = "windows")]
mod taskbar_icon;
#[cfg(desktop)]
mod soloist;

use audio::VisualizerController;
use media::NativeMediaState;
use server::{OverlayState, COMPANION_SERVER_PORT};
#[cfg(desktop)]
use soloist::{SoloistManager, SoloistStatus};
use std::sync::{Arc, RwLock};
#[cfg(desktop)]
use std::time::Duration;
use tauri::{AppHandle, State};
use tauri::{Emitter, Manager};

#[cfg(desktop)]
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    PhysicalPosition, Position, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

struct SharedOverlay(Arc<RwLock<OverlayState>>);
/// Who controls playback right now. The OS media watcher only publishes state for `System`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaOwner {
    #[default]
    System,
    Soloist,
    Local,
}
#[derive(Default)]
pub struct SharedMediaOwner(RwLock<MediaOwner>);

impl SharedMediaOwner {
    pub fn get(&self) -> MediaOwner {
        self.0.read().map(|o| *o).unwrap_or_default()
    }
    #[cfg(desktop)]
    fn set(&self, owner: MediaOwner) {
        if let Ok(mut guard) = self.0.write() {
            *guard = owner;
        }
    }
}

/// A playback command from a shortcut, the tray menu, or a LAN device.
#[derive(Clone, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlRequest {
    action: String,
    position_ms: Option<u64>,
    volume: Option<u8>,
}

impl ControlRequest {
    #[cfg(desktop)]
    fn new(action: &str) -> Self {
        Self { action: action.into(), position_ms: None, volume: None }
    }
}

/// Runs a command on whichever player is in control: the OS media session, or the main window
/// when it is playing through Soloist or local files.
pub fn control_playback(app: &AppHandle, cmd: ControlRequest) -> Result<(), String> {
    let known = ["toggle_play", "next", "previous", "seek", "set_volume"];
    if !known.contains(&cmd.action.as_str()) {
        return Err("Unknown action".into());
    }
    if app.state::<SharedMediaOwner>().get() != MediaOwner::System
        && app.get_webview_window("main").is_some()
    {
        return app.emit_to("main", "glint-control", cmd).map_err(|e| e.to_string());
    }
    match cmd.action.as_str() {
        "toggle_play" => media::toggle_play(),
        "next" => media::next_track(),
        "previous" => media::previous_track(),
        "seek" => media::seek_ms(cmd.position_ms.unwrap_or(0)),
        _ => media::set_volume(cmd.volume.unwrap_or(80)),
    }
}

struct SharedVisualizer(Arc<VisualizerController>);
#[cfg(desktop)]
struct SharedSoloist(Arc<SoloistManager>);

#[tauri::command]
fn get_lan_ip() -> Option<String> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    let ip = socket.local_addr().ok()?.ip();
    if ip.is_loopback() {
        None
    } else {
        Some(ip.to_string())
    }
}

#[cfg(desktop)]
#[tauri::command]
fn get_soloist_status(app: AppHandle, state: State<'_, SharedSoloist>) -> SoloistStatus {
    state.0.status(&app)
}

#[cfg(desktop)]
#[tauri::command]
async fn download_soloist(
    app: AppHandle,
    state: State<'_, SharedSoloist>,
    custom_url: Option<String>,
) -> Result<SoloistStatus, String> {
    let mgr = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || mgr.download(&app, custom_url))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(desktop)]
#[tauri::command]
async fn start_soloist(
    app: AppHandle,
    state: State<'_, SharedSoloist>,
    api_key: String,
    device_name: String,
    ws_addr: String,
) -> Result<SoloistStatus, String> {
    let mgr = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || mgr.start(&app, api_key, device_name, ws_addr))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(desktop)]
#[tauri::command]
fn stop_soloist(app: AppHandle, state: State<'_, SharedSoloist>) -> SoloistStatus {
    state.0.stop();
    state.0.status(&app)
}

#[tauri::command]
async fn start_audio_visualizer(
    app: AppHandle,
    state: State<'_, SharedVisualizer>,
) -> Result<(), String> {
    let controller = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || controller.start(app))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn stop_audio_visualizer(state: State<'_, SharedVisualizer>) {
    state.0.stop();
}

#[tauri::command]
fn get_companion_port() -> u16 {
    COMPANION_SERVER_PORT
}

#[tauri::command]
async fn get_media_session() -> NativeMediaState {
    tauri::async_runtime::spawn_blocking(|| {
        let mut key = String::new();
        let mut cover = None;
        media::read_media_state(&mut key, &mut cover)
    })
    .await
    .unwrap_or_default()
}

#[cfg(desktop)]
#[tauri::command]
fn set_media_owner(state: State<'_, SharedMediaOwner>, owner: MediaOwner) {
    state.set(owner);
}

#[tauri::command]
fn sync_overlay_media(state: State<'_, SharedOverlay>, media: NativeMediaState) {
    if let Ok(mut guard) = state.0.write() {
        guard.media = media;
    }
}

#[tauri::command]
fn sync_overlay_meta(
    state: State<'_, SharedOverlay>,
    current_lyric: String,
    next_lyric: String,
    accent_hex: String,
    ui_style: String,
) {
    if let Ok(mut guard) = state.0.write() {
        guard.current_lyric = current_lyric;
        guard.next_lyric = next_lyric;
        guard.accent_hex = accent_hex;
        guard.ui_style = ui_style;
    }
}

#[tauri::command]
async fn media_toggle_play() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(media::toggle_play)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn media_next() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(media::next_track)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn media_previous() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(media::previous_track)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn media_seek(position_ms: u64) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || media::seek_ms(position_ms))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn media_get_volume() -> Result<u8, String> {
    tauri::async_runtime::spawn_blocking(media::get_volume)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn media_set_volume(volume_percent: u8) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || media::set_volume(volume_percent))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(desktop)]
#[derive(serde::Serialize, serde::Deserialize, Clone, Copy)]
struct MiniWindowBounds {
    x: i32,
    y: i32,
    #[serde(default)]
    width: Option<u32>,
    #[serde(default)]
    height: Option<u32>,
}

#[cfg(desktop)]
fn mini_pos_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path()
        .app_local_data_dir()
        .ok()
        .map(|d| d.join("mini_window_pos.json"))
}

#[cfg(desktop)]
fn load_mini_bounds(app: &AppHandle) -> Option<MiniWindowBounds> {
    let path = mini_pos_file(app)?;
    let raw = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

#[cfg(desktop)]
fn save_mini_bounds(app: &AppHandle, bounds: MiniWindowBounds) {
    if let Some(path) = mini_pos_file(app) {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string(&bounds) {
            let _ = std::fs::write(path, json);
        }
    }
}

#[cfg(desktop)]
fn build_updater(
    app: &AppHandle,
    channel: &str,
) -> Result<tauri_plugin_updater::Updater, String> {
    use tauri_plugin_updater::UpdaterExt;
    let is_dev = channel == "dev";
    let endpoint = if is_dev {
        "https://glintmedia.app/updates/dev.json"
    } else {
        "https://glintmedia.app/updates/stable.json"
    };
    let parsed: tauri::Url = endpoint
        .parse()
        .map_err(|e| format!("Invalid updater URL: {e}"))?;
    app.updater_builder()
        .endpoints(vec![parsed])
        .map_err(|e| e.to_string())?
        .version_comparator(move |current, remote| {
            if remote.version > current {
                return true;
            }
            // On the dev channel, allow switching from a base build (e.g. 0.1.0)
            // to a same-base prerelease (e.g. 0.1.0-dev.4)
            if is_dev
                && !remote.version.pre.is_empty()
                && remote.version != current
                && current.pre.is_empty()
                && remote.version.major == current.major
                && remote.version.minor == current.minor
                && remote.version.patch == current.patch
            {
                return true;
            }
            false
        })
        .build()
        .map_err(|e| e.to_string())
}

#[cfg(desktop)]
#[tauri::command]
async fn check_for_update(app: AppHandle, channel: String) -> Result<Option<String>, String> {
    let updater = build_updater(&app, &channel)?;
    let update = updater.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|u| u.version))
}

#[cfg(desktop)]
#[tauri::command]
async fn install_update(app: AppHandle, channel: String) -> Result<bool, String> {
    let updater = build_updater(&app, &channel)?;
    if let Some(update) = updater.check().await.map_err(|e| e.to_string())? {
        update
            .download_and_install(|_, _| {}, || {})
            .await
            .map_err(|e| e.to_string())?;
        Ok(true)
    } else {
        Ok(false)
    }
}

#[cfg(desktop)]
#[tauri::command]
async fn set_mini_mode(app: AppHandle, enabled: bool) -> Result<(), String> {
    if !enabled {
        if let Some(existing) = app.get_webview_window("mini") {
            let _ = existing.close();
        }
        return Ok(());
    }

    if let Some(existing) = app.get_webview_window("mini") {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let saved = load_mini_bounds(&app);
    let init_w = saved
        .and_then(|b| b.width)
        .map(|w| (w as f64).clamp(320.0, 760.0))
        .unwrap_or(430.0);
    let init_h = saved
        .and_then(|b| b.height)
        .map(|h| (h as f64).clamp(136.0, 320.0))
        .unwrap_or(168.0);

    let builder = WebviewWindowBuilder::new(
        &app,
        "mini",
        WebviewUrl::App("index.html".into()),
    )
    .title("Glint Mini")
    .inner_size(init_w, init_h)
    .min_inner_size(320.0, 136.0)
    .max_inner_size(760.0, 320.0)
    .resizable(true)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .background_color(tauri::window::Color(11, 12, 16, 255));

    let win = builder.build().map_err(|e| e.to_string())?;
    if let Some(b) = saved {
        if b.x > -10000 && b.y > -10000 {
            let _ = win.set_position(Position::Physical(PhysicalPosition { x: b.x, y: b.y }));
        }
    }

    let app_handle = app.clone();
    let win_for_events = win.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::Moved(pos) => {
            if pos.x > -10000 && pos.y > -10000 {
                let size = win_for_events.inner_size().ok();
                let scale = win_for_events.scale_factor().unwrap_or(1.0);
                save_mini_bounds(
                    &app_handle,
                    MiniWindowBounds {
                        x: pos.x,
                        y: pos.y,
                        width: size.map(|s| (s.width as f64 / scale).round() as u32),
                        height: size.map(|s| (s.height as f64 / scale).round() as u32),
                    },
                );
            }
        }
        WindowEvent::Resized(size) => {
            if size.width > 100 && size.height > 80 {
                let pos = win_for_events.outer_position().ok();
                let scale = win_for_events.scale_factor().unwrap_or(1.0);
                let prev = load_mini_bounds(&app_handle);
                save_mini_bounds(
                    &app_handle,
                    MiniWindowBounds {
                        x: pos.map(|p| p.x).or_else(|| prev.map(|p| p.x)).unwrap_or(100),
                        y: pos.map(|p| p.y).or_else(|| prev.map(|p| p.y)).unwrap_or(100),
                        width: Some((size.width as f64 / scale).round() as u32),
                        height: Some((size.height as f64 / scale).round() as u32),
                    },
                );
            }
        }
        _ => {}
    });

    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
async fn set_app_icon(
    app: AppHandle,
    rgba: Vec<u8>,
    width: u32,
    height: u32,
) -> Result<(), String> {
    if width == 0 || height == 0 || rgba.len() != (width as usize) * (height as usize) * 4 {
        return Err("Invalid icon RGBA buffer".into());
    }
    let app_handle = app.clone();
    app.run_on_main_thread(move || {
        let img = tauri::image::Image::new_owned(rgba, width, height);
        if let Some(win) = app_handle.get_webview_window("main") {
            let _ = win.set_icon(img.clone());
            // Tauri only sets the small title-bar icon on Windows; the taskbar uses the big one
            #[cfg(target_os = "windows")]
            if let Ok(hwnd) = win.hwnd() {
                taskbar_icon::set(hwnd.0 as isize, img.rgba(), width, height);
            }
        }
        if let Some(mini) = app_handle.get_webview_window("mini") {
            let _ = mini.set_icon(img.clone());
        }
        if let Some(tray) = app_handle.tray_by_id("glint-tray") {
            let _ = tray.set_icon(Some(img));
        }
    })
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
fn set_app_icon(_rgba: Vec<u8>, _width: u32, _height: u32) -> Result<(), String> {
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
fn set_mini_mode(_enabled: bool) -> Result<(), String> {
    Ok(())
}

#[cfg(desktop)]
fn start_media_watcher(app: AppHandle, shared: Arc<RwLock<OverlayState>>) {
    std::thread::spawn(move || {
        let mut last_key = String::new();
        let mut last_cover: Option<String> = None;
        let mut last_state: Option<NativeMediaState> = None;

        loop {
            let state = media::read_media_state(&mut last_key, &mut last_cover);
            if app.state::<SharedMediaOwner>().get() == MediaOwner::System {
                if let Ok(mut guard) = shared.write() {
                    guard.media = state.clone();
                }
            }
            if last_state.as_ref() != Some(&state) {
                let _ = app.emit("media-session-update", state.clone());
                last_state = Some(state);
            }
            std::thread::sleep(Duration::from_millis(550));
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let shared_overlay = Arc::new(RwLock::new(OverlayState {
        accent_hex: "#1db954".to_string(),
        ui_style: "material".to_string(),
        ..Default::default()
    }));

    let builder = tauri::Builder::default()
        .manage(SharedOverlay(Arc::clone(&shared_overlay)))
        .manage(SharedMediaOwner::default())
        .manage(playlists::PlaylistLock::default())
        .manage(SharedVisualizer(Arc::new(VisualizerController::default())))
        .plugin(tauri_plugin_opener::init());

    #[cfg(desktop)]
    let builder = {
        let soloist_mgr = Arc::new(SoloistManager::default());
        let server_state = Arc::clone(&shared_overlay);
        let watcher_state = Arc::clone(&shared_overlay);
        builder
            .manage(SharedSoloist(soloist_mgr))
            .manage(library::SharedLibrary(Arc::default()))
            .invoke_handler(tauri::generate_handler![
                get_companion_port,
                get_lan_ip,
                get_media_session,
                set_media_owner,
                sync_overlay_media,
                sync_overlay_meta,
                media_toggle_play,
                media_next,
                media_previous,
                media_seek,
                media_get_volume,
                media_set_volume,
                check_for_update,
                install_update,
                set_app_icon,
                set_mini_mode,
                start_audio_visualizer,
                stop_audio_visualizer,
                get_soloist_status,
                download_soloist,
                start_soloist,
                stop_soloist,
                library::pick_local_media,
                library::load_local_media,
                library::prepare_local_track,
                library::get_local_cover,
                library::library_load,
                library::library_add_folders,
                library::library_remove_folder,
                library::library_rescan,
                playlists::load_playlists,
                playlists::save_playlists
            ])
            .plugin(tauri_plugin_dialog::init())
            .plugin(tauri_plugin_process::init())
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(
                tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(|app, shortcut, event| {
                        use tauri_plugin_global_shortcut::{Code, Modifiers, ShortcutState};
                        if event.state() != ShortcutState::Pressed {
                            return;
                        }
                        if shortcut.mods.contains(Modifiers::CONTROL | Modifiers::SHIFT) {
                            let app_handle = app.clone();
                            let action = match shortcut.key {
                                Code::Space => "toggle_play",
                                Code::ArrowRight => "next",
                                Code::ArrowLeft => "previous",
                                _ => return,
                            };
                            std::thread::spawn(move || {
                                let _ = control_playback(&app_handle, ControlRequest::new(action));
                                let _ = app_handle.emit("glint-global-hotkey", action);
                            });
                        }
                    })
                    .build(),
            )
            .setup(move |app| {
                server::start_companion_server(app.handle().clone(), server_state);
                start_media_watcher(app.handle().clone(), watcher_state);

                {
                    use tauri_plugin_global_shortcut::GlobalShortcutExt;
                    let _ = app.global_shortcut().register("Ctrl+Shift+Space");
                    let _ = app.global_shortcut().register("Ctrl+Shift+Right");
                    let _ = app.global_shortcut().register("Ctrl+Shift+Left");
                }

                let show_item = MenuItem::with_id(app, "show", "Show / Hide Glint", true, None::<&str>)?;
                let play_item = MenuItem::with_id(app, "toggle_play", "Play / Pause", true, None::<&str>)?;
                let next_item = MenuItem::with_id(app, "next", "Next Track", true, None::<&str>)?;
                let quit_item = MenuItem::with_id(app, "quit", "Quit Glint", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&show_item, &play_item, &next_item, &quit_item])?;

                let mut tray_builder = TrayIconBuilder::with_id("glint-tray")
                    .menu(&menu)
                    .tooltip("Glint — Media Companion")
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "show" => {
                            if let Some(w) = app.get_webview_window("main") {
                                if w.is_visible().unwrap_or(true) {
                                    let _ = w.hide();
                                } else {
                                    let _ = w.show();
                                    let _ = w.set_focus();
                                }
                            }
                        }
                        "toggle_play" => {
                            let app = app.clone();
                            std::thread::spawn(move || {
                                let _ = control_playback(&app, ControlRequest::new("toggle_play"));
                            });
                        }
                        "next" => {
                            let app = app.clone();
                            std::thread::spawn(move || {
                                let _ = control_playback(&app, ControlRequest::new("next"));
                            });
                        }
                        "quit" => app.exit(0),
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            if let Some(w) = tray.app_handle().get_webview_window("main") {
                                let _ = w.show();
                                let _ = w.set_focus();
                            }
                        }
                    });

                if let Some(icon) = app.default_window_icon().cloned() {
                    tray_builder = tray_builder.icon(icon);
                }
                let _ = tray_builder.build(app)?;
                Ok(())
            })
    };

    #[cfg(not(desktop))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        get_companion_port,
        get_lan_ip,
        get_media_session,
        sync_overlay_media,
        sync_overlay_meta,
        media_toggle_play,
        media_next,
        media_previous,
        media_seek,
        media_get_volume,
        media_set_volume,
        set_app_icon,
        set_mini_mode,
        start_audio_visualizer,
        stop_audio_visualizer,
        playlists::load_playlists,
        playlists::save_playlists
    ]);

    builder
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
