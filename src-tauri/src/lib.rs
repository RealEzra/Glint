mod audio;
mod media;
mod server;
#[cfg(desktop)]
mod soloist;

use audio::VisualizerController;
use media::NativeMediaState;
use server::{OverlayState, COMPANION_SERVER_PORT};
#[cfg(desktop)]
use soloist::{SoloistManager, SoloistStatus};
use std::sync::{Arc, RwLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

#[cfg(desktop)]
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    LogicalSize, Size, WebviewWindow,
};

struct SharedOverlay(Arc<RwLock<OverlayState>>);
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

#[cfg(desktop)]
#[tauri::command]
fn set_mini_mode(window: WebviewWindow, enabled: bool) -> Result<(), String> {
    window.set_always_on_top(enabled).map_err(|e| e.to_string())?;
    if enabled {
        window
            .set_size(Size::Logical(LogicalSize { width: 400.0, height: 168.0 }))
            .map_err(|e| e.to_string())?;
    } else {
        window
            .set_size(Size::Logical(LogicalSize { width: 1220.0, height: 800.0 }))
            .map_err(|e| e.to_string())?;
    }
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
            if let Ok(mut guard) = shared.write() {
                guard.media = state.clone();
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
        ui_style: "glass".to_string(),
        ..Default::default()
    }));

    let builder = tauri::Builder::default()
        .manage(SharedOverlay(Arc::clone(&shared_overlay)))
        .manage(SharedVisualizer(Arc::new(VisualizerController::default())))
        .plugin(tauri_plugin_opener::init());

    #[cfg(desktop)]
    let builder = {
        let soloist_mgr = Arc::new(SoloistManager::default());
        let server_state = Arc::clone(&shared_overlay);
        let watcher_state = Arc::clone(&shared_overlay);
        builder
            .manage(SharedSoloist(soloist_mgr))
            .invoke_handler(tauri::generate_handler![
                get_companion_port,
                get_lan_ip,
                get_media_session,
                sync_overlay_media,
                sync_overlay_meta,
                media_toggle_play,
                media_next,
                media_previous,
                media_seek,
                set_mini_mode,
                start_audio_visualizer,
                stop_audio_visualizer,
                get_soloist_status,
                download_soloist,
                start_soloist,
                stop_soloist
            ])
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
                            match shortcut.key {
                                Code::Space => {
                                    std::thread::spawn(move || {
                                        let _ = media::toggle_play();
                                        let _ = app_handle.emit("glint-global-hotkey", "toggle_play");
                                    });
                                }
                                Code::ArrowRight => {
                                    std::thread::spawn(move || {
                                        let _ = media::next_track();
                                        let _ = app_handle.emit("glint-global-hotkey", "next");
                                    });
                                }
                                Code::ArrowLeft => {
                                    std::thread::spawn(move || {
                                        let _ = media::previous_track();
                                        let _ = app_handle.emit("glint-global-hotkey", "previous");
                                    });
                                }
                                _ => {}
                            }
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

                let mut tray_builder = TrayIconBuilder::new()
                    .menu(&menu)
                    .tooltip("Glint Companion")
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
                            std::thread::spawn(|| {
                                let _ = media::toggle_play();
                            });
                        }
                        "next" => {
                            std::thread::spawn(|| {
                                let _ = media::next_track();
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
        set_mini_mode,
        start_audio_visualizer,
        stop_audio_visualizer
    ]);

    builder
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
