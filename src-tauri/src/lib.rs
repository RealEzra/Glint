#[cfg(desktop)]
mod alarm;
mod app_links;
mod audio;
#[cfg(desktop)]
mod backup_folder;
mod backups;
#[cfg(target_os = "macos")]
mod core_audio;
mod devtools;
#[cfg(desktop)]
mod discord;
// Android lists its music itself, and only reads tags with this
#[cfg_attr(not(desktop), allow(dead_code, unused_macros, unused_imports))]
mod library;
#[cfg(desktop)]
mod guests;
#[cfg(desktop)]
mod host_remote;
#[cfg(desktop)]
mod lan_address;
#[cfg(desktop)]
mod lights;
#[cfg(desktop)]
mod home_network;
#[cfg(desktop)]
mod md5;
mod media;
#[cfg(desktop)]
mod midi;
#[cfg(desktop)]
mod output;
// Android has no server for other screens
#[cfg_attr(not(desktop), allow(dead_code))]
mod overlay;
#[cfg(desktop)]
mod lrclib;
#[cfg(desktop)]
mod now_playing;
#[cfg(desktop)]
mod pairing;
mod playlists;
mod problems;
#[cfg(desktop)]
mod queue;
#[cfg(desktop)]
mod karaoke;
#[cfg(desktop)]
mod quiz;
#[cfg(desktop)]
mod remote;
mod server;
#[cfg(desktop)]
mod shortcuts;
mod storage;
#[cfg(desktop)]
mod start_color;
#[cfg(desktop)]
mod stream;
#[cfg(desktop)]
mod subsonic;
mod sylt;
#[cfg(target_os = "windows")]
mod taskbar_icon;
#[cfg(desktop)]
mod tape_music;
#[cfg(desktop)]
mod wake;
#[cfg(desktop)]
mod soloist;
#[cfg(any(target_os = "android", test))]
mod song_file;
#[cfg(desktop)]
mod translate;
#[cfg(desktop)]
mod tv;
#[cfg(desktop)]
mod widget;
#[cfg(target_os = "windows")]
mod webview_guard;

use audio::VisualizerController;
use media::NativeMediaState;
use overlay::OverlayState;
#[cfg(desktop)]
use overlay::TimedLyrics;
use server::COMPANION_SERVER_PORT;
#[cfg(desktop)]
use soloist::{SoloistManager, SoloistStatus};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};
#[cfg(desktop)]
use std::time::Duration;
use std::time::Instant;
use tauri::{AppHandle, State};
use tauri::{Emitter, Manager};

#[cfg(desktop)]
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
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
/// The main window is in a Jam, so play, next, previous and seek are for everyone in it.
#[derive(Default)]
struct SharedInJam(AtomicBool);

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
    let known = ["toggle_play", "next", "previous", "seek", "set_volume", "toggle_shuffle", "cycle_repeat"];
    if !known.contains(&cmd.action.as_str()) {
        return Err("Unknown action".into());
    }
    let for_jam = cmd.action != "set_volume" && app.state::<SharedInJam>().0.load(Ordering::Relaxed);
    if (for_jam || app.state::<SharedMediaOwner>().get() != MediaOwner::System)
        && app.get_webview_window("main").is_some()
    {
        return app.emit_to("main", "glint-control", cmd).map_err(|e| e.to_string());
    }
    match cmd.action.as_str() {
        "toggle_play" => media::toggle_play(),
        "next" => media::next_track(),
        "previous" => media::previous_track(),
        "seek" => media::seek_ms(cmd.position_ms.unwrap_or(0)),
        "set_volume" => media::set_volume(cmd.volume.unwrap_or(80)),
        _ => Err("This player can't shuffle or repeat from here".into()),
    }
}

struct SharedVisualizer(Arc<VisualizerController>);
#[cfg(desktop)]
struct SharedSoloist(Arc<SoloistManager>);

/// Soloist would keep running without Glint and hold on to its port. Tauri doesn't drop its state, so this stops it.
#[cfg(desktop)]
fn before_quit(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    webview_guard::let_go();
    if let Some(soloist) = app.try_state::<SharedSoloist>() {
        soloist.0.stop();
    }
    now_playing::quit(app);
    lights::quit(app);
}

#[cfg(desktop)]
// Looks through folders for the program
#[tauri::command(async)]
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
    tauri::async_runtime::spawn_blocking(move || controller.start(app, audio::AudioUser::Window))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn stop_audio_visualizer(state: State<'_, SharedVisualizer>) {
    state.0.stop(audio::AudioUser::Window);
}

/// Sends the samples themselves to the Studio while the visualizers listen. It has to ask again every few seconds.
#[cfg(desktop)]
#[tauri::command]
fn start_audio_samples(on_samples: tauri::ipc::Channel<tauri::ipc::InvokeResponseBody>) {
    audio::samples::start(on_samples);
}

#[cfg(desktop)]
#[tauri::command]
fn keep_audio_samples() -> bool {
    audio::samples::keep()
}

#[cfg(desktop)]
#[tauri::command]
fn stop_audio_samples() {
    audio::samples::stop();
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

#[cfg(desktop)]
#[tauri::command]
fn set_in_jam(state: State<'_, SharedInJam>, on: bool) {
    state.0.store(on, Ordering::Relaxed);
}

#[tauri::command]
fn sync_overlay_media(state: State<'_, SharedOverlay>, media: NativeMediaState) {
    if let Ok(mut guard) = state.0.write() {
        guard.set_media(media, Instant::now());
    }
}

#[tauri::command]
fn sync_lyrics(state: State<'_, SharedOverlay>, lyrics: serde_json::Value) {
    if let Ok(mut guard) = state.0.write() {
        guard.set_lyrics(lyrics);
    }
}

/// The shown lines of the playing song, so the stream overlay can follow them on its own.
#[cfg(desktop)]
#[tauri::command]
fn sync_overlay_lyrics(state: State<'_, SharedOverlay>, lyrics: TimedLyrics) {
    if let Ok(mut guard) = state.0.write() {
        guard.set_timed_lyrics(lyrics);
    }
}

/// Whether a stream overlay that shows lyrics is open.
#[cfg(desktop)]
#[tauri::command]
fn overlay_wants_lyrics(state: State<'_, SharedOverlay>) -> bool {
    state.0.read().is_ok_and(|s| s.wants_lyrics(Instant::now()))
}

#[tauri::command]
fn sync_overlay_meta(
    state: State<'_, SharedOverlay>,
    current_lyric: String,
    next_lyric: String,
    accent_hex: String,
    ui_style: String,
    rainbow: Option<overlay::Rainbow>,
) {
    if let Ok(mut guard) = state.0.write() {
        guard.current_lyric = current_lyric;
        guard.next_lyric = next_lyric;
        guard.accent_hex = accent_hex;
        guard.rainbow = rainbow;
        guard.ui_style = ui_style;
    }
}

#[cfg(desktop)]
#[tauri::command]
fn sync_overlay_looks(state: State<'_, SharedOverlay>, looks: std::collections::HashMap<String, String>) {
    if let Ok(mut guard) = state.0.write() {
        guard.looks = looks;
    }
}

#[cfg(desktop)]
#[tauri::command]
fn sync_volume(state: State<'_, SharedOverlay>, volume: u8) {
    if let Ok(mut guard) = state.0.write() {
        guard.volume = Some(volume.min(100));
    }
}

/// None for both when the player in control can't shuffle and repeat.
#[cfg(desktop)]
#[tauri::command]
fn sync_play_modes(state: State<'_, SharedOverlay>, shuffle: Option<bool>, repeat: Option<String>) {
    if let Ok(mut guard) = state.0.write() {
        guard.shuffle = shuffle;
        guard.repeat = repeat;
    }
}

#[cfg(desktop)]
#[tauri::command]
fn sync_surprises(state: State<'_, SharedOverlay>, on: bool) {
    if let Ok(mut guard) = state.0.write() {
        guard.surprises = on;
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
fn build_updater(
    app: &AppHandle,
    channel: &str,
) -> Result<tauri_plugin_updater::Updater, String> {
    use tauri_plugin_updater::UpdaterExt;
    let is_dev = channel == "dev";
    // Each one is tried until one answers. GitHub always serves its newest stable release at the last address.
    let endpoints = [
        if is_dev { "https://glintmedia.app/updates/dev.json" } else { "https://glintmedia.app/updates/stable.json" },
        "https://github.com/RealEzra/Glint/releases/latest/download/latest.json",
    ]
    .iter()
    .map(|url| url.parse::<tauri::Url>().map_err(|e| format!("Invalid updater URL: {e}")))
    .collect::<Result<Vec<_>, _>>()?;
    app.updater_builder()
        .endpoints(endpoints)
        .map_err(|e| e.to_string())?
        // On Windows the installer ends Glint without `RunEvent::Exit`. This replaces the plugin's own cleanup, so that's here too
        .on_before_exit({
            let app = app.clone();
            move || {
                before_quit(&app);
                app.cleanup_before_exit();
            }
        })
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
async fn find_update(
    app: &AppHandle,
    channel: &str,
) -> Result<Option<tauri_plugin_updater::Update>, String> {
    use tauri_plugin_updater::Error;
    match build_updater(app, channel)?.check().await {
        // A new release fills up as each system's build finishes, so this one just isn't there yet
        Err(Error::TargetNotFound(_) | Error::TargetsNotFound(_)) => Ok(None),
        result => result.map_err(|e| e.to_string()),
    }
}

#[cfg(desktop)]
#[tauri::command]
async fn check_for_update(app: AppHandle, channel: String) -> Result<Option<String>, String> {
    Ok(find_update(&app, &channel).await?.map(|u| u.version))
}

#[cfg(desktop)]
#[tauri::command]
async fn install_update(app: AppHandle, channel: String) -> Result<bool, String> {
    if let Some(update) = find_update(&app, &channel).await? {
        update
            .download_and_install(|_, _| {}, || {})
            .await
            .map_err(|e| e.to_string())?;
        Ok(true)
    } else {
        Ok(false)
    }
}

/// Asks the system each time, since people can also change this in its own settings.
#[cfg(desktop)]
#[tauri::command]
async fn get_autostart(app: AppHandle) -> Result<bool, String> {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[cfg(desktop)]
#[tauri::command]
async fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_autostart::ManagerExt;
    let autostart = app.autolaunch();
    if enabled { autostart.enable() } else { autostart.disable() }.map_err(|e| e.to_string())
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
            // Tauri only sets the small icon. Newer Windows 11 shows that one on the taskbar, older ones the big one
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
        let mut told: Option<(NativeMediaState, Instant)> = None;

        loop {
            // One bad answer from the system shouldn't stop Glint from following other apps
            let read = std::panic::AssertUnwindSafe(|| media::read_media_state(&mut last_key, &mut last_cover));
            let Ok(state) = std::panic::catch_unwind(read) else {
                std::thread::sleep(Duration::from_secs(2));
                continue;
            };
            if app.state::<SharedMediaOwner>().get() == MediaOwner::System {
                if let Ok(mut guard) = shared.write() {
                    guard.set_media(state.clone(), Instant::now());
                }
            }
            let now = Instant::now();
            if told.as_ref().is_none_or(|(last, at)| media::is_news(last, &state, now.duration_since(*at))) {
                let _ = app.emit("media-session-update", state.clone());
                told = Some((state, now));
            }
            std::thread::sleep(Duration::from_millis(550));
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    problems::watch_for_crashes();
    #[cfg(target_os = "windows")]
    taskbar_icon::use_live_icon();

    let context = tauri::generate_context!();
    let shared_overlay = Arc::new(RwLock::new(OverlayState::new("#1db954", "material")));

    let builder = tauri::Builder::default()
        .manage(SharedOverlay(Arc::clone(&shared_overlay)))
        .manage(SharedMediaOwner::default())
        .manage(SharedInJam::default())
        .manage(playlists::PlaylistLock::default())
        .manage(SharedVisualizer(Arc::new(VisualizerController::default())))
        .plugin(tauri_plugin_opener::init())
        .manage(app_links::AppLinks::default());

    #[cfg(desktop)]
    let builder = {
        let soloist_mgr = Arc::new(SoloistManager::default());
        let server_state = Arc::clone(&shared_overlay);
        let watcher_state = Arc::clone(&shared_overlay);
        // Opening Glint while it's in the tray brings its window back. `tauri dev` can still run next to an installed Glint.
        let builder = if tauri::is_dev() {
            builder
        } else {
            builder.plugin(tauri_plugin_single_instance::init(|app, args, folder| {
                widget::show_main(app);
                #[cfg(target_os = "windows")]
                webview_guard::check(app);
                tape_music::open(app, args.into_iter().skip(1), std::path::Path::new(&folder));
            }))
        };
        builder
            .plugin(tauri_plugin_deep_link::init())
            .plugin(devtools::plugin(&devtools::prepare(&context.config().identifier)))
            .manage(SharedSoloist(soloist_mgr))
            .manage(widget::WidgetState::default())
            .manage(tv::TvState::default())
            .manage(shortcuts::ActiveShortcuts::default())
            .on_window_event(widget::on_main_window_event)
            .manage(library::SharedLibrary(Arc::default()))
            .manage(subsonic::MusicServer::default())
            .manage(tape_music::ChosenTape::default())
            .register_asynchronous_uri_scheme_protocol(subsonic::SCHEME, subsonic::serve)
            .invoke_handler(tauri::generate_handler![
                app_links::take_app_link,
                get_companion_port,
                lan_address::get_lan_addresses,
                get_media_session,
                set_media_owner,
                set_in_jam,
                sync_overlay_media,
                sync_lyrics,
                sync_overlay_lyrics,
                overlay_wants_lyrics,
                sync_overlay_meta,
                sync_overlay_looks,
                sync_volume,
                sync_play_modes,
                sync_surprises,
                media_toggle_play,
                media_next,
                media_previous,
                media_seek,
                media_get_volume,
                media_set_volume,
                check_for_update,
                install_update,
                set_app_icon,
                shortcuts::set_shortcuts,
                get_autostart,
                set_autostart,
                widget::set_close_to_tray,
                widget::set_mini_mode,
                widget::configure_widget,
                widget::set_widget_size,
                widget::set_widget_click_through,
                widget::get_widget_status,
                widget::set_widget_layout,
                widget::show_main_window,
                start_color::remember_background,
                tv::get_displays,
                tv::open_tv,
                tv::close_tv,
                tv::set_tv_awake,
                start_audio_visualizer,
                stop_audio_visualizer,
                start_audio_samples,
                keep_audio_samples,
                stop_audio_samples,
                alarm::set_alarm,
                wake::get_wake_info,
                wake::open_wake_settings,
                wake::keep_awake,
                output::allow_output_choice,
                output::get_output_device,
                output::listen_to_output,
                midi::get_midi_inputs,
                midi::start_midi_input,
                midi::stop_midi_input,
                get_soloist_status,
                download_soloist,
                start_soloist,
                stop_soloist,
                library::pick_local_media,
                library::load_local_media,
                library::prepare_local_track,
                library::get_local_cover,
                library::get_track_details,
                library::get_local_lyrics,
                library::library_load,
                library::library_add_folders,
                library::library_remove_folder,
                library::library_rescan,
                playlists::load_playlists,
                playlists::save_playlists,
                queue::load_queue,
                queue::save_queue,
                storage::save_file,
                storage::take_damaged_files,
                backups::list_backups,
                backups::write_backup,
                backups::finish_backup,
                backups::read_backup,
                backups::delete_backups,
                backup_folder::get_backup_folder,
                backup_folder::pick_backup_folder,
                backup_folder::copy_backup_to_folder,
                backup_folder::leave_backup_folder,
                devtools::get_dev_info,
                devtools::choose_dev_data,
                devtools::set_dev_tools,
                devtools::open_dev_window,
                problems::report_problem,
                problems::get_problem_report,
                server::get_server_status,
                server::retry_server,
                remote::answer_remote_request,
                remote::ask_library,
                remote::get_library_cover,
                karaoke::ask_karaoke,
                quiz::ask_quiz,
                quiz::get_quiz_cover,
                stream::get_stream_tools,
                stream::set_stream_tools,
                stream::reset_stream_key,
                stream::sync_stream_requests,
                stream::get_stream_requests,
                now_playing::get_now_playing_files,
                now_playing::set_now_playing_files,
                now_playing::pick_now_playing_folder,
                now_playing::use_now_playing_folder,
                now_playing::write_now_playing,
                guests::get_jukebox,
                guests::set_jukebox,
                pairing::get_pairing,
                pairing::create_pairing_link,
                pairing::remove_paired_devices,
                pairing::set_allow_all_devices,
                pairing::set_device_permissions,
                lrclib::get_lyrics_puzzle,
                lrclib::publish_lyrics,
                translate::translate_lyrics,
                tape_music::save_tape_with_music,
                tape_music::pick_tape_file,
                tape_music::take_tape_file,
                tape_music::keep_tape_music,
                tape_music::list_tape_music,
                tape_music::forget_tape_music,
                subsonic::get_music_server,
                subsonic::test_music_server,
                subsonic::connect_music_server,
                subsonic::disconnect_music_server,
                subsonic::connect_jam_server,
                subsonic::get_jam_server,
                subsonic::disconnect_jam_server,
                subsonic::ask_music_server,
                subsonic::get_server_cover,
                discord::set_discord_status,
                discord::get_discord_state,
                lights::get_lights,
                lights::save_lights,
                lights::add_light,
                lights::cancel_add_light,
                lights::remove_light,
                lights::refresh_light,
                lights::find_lights,
                lights::test_light,
                lights::preview_lights,
                lights::set_lights_song,
                lights::set_lights_rise,
                lights::set_lights_bow,
                lights::set_lights_build,
                lights::set_lights_sink,
                lights::set_lights_hand
            ])
            .plugin(tauri_plugin_autostart::Builder::new().build())
            .plugin(tauri_plugin_dialog::init())
            .plugin(tauri_plugin_process::init())
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(
                tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(shortcuts::on_shortcut)
                    .build(),
            )
            .setup(move |app| {
                problems::start(app.handle());
                devtools::start(app.handle());
                start_color::apply(app.handle());
                #[cfg(target_os = "windows")]
                webview_guard::start(app.handle());
                app_links::start(app.handle());
                tape_music::open(app.handle(), std::env::args_os().skip(1).filter_map(|a| a.into_string().ok()), &std::env::current_dir().unwrap_or_default());
                let paired_devices = devtools::data_dir(app.handle())?.join("paired-devices.json");
                let pairing = Arc::new(pairing::Pairing::new(paired_devices));
                app.manage(Arc::clone(&pairing));
                app.manage(remote::SharedRemote::default());
                app.manage(quiz::SharedQuiz::default());
                app.manage(karaoke::SharedKaraoke::default());
                app.manage(now_playing::NowPlayingFiles::new(devtools::data_dir(app.handle())?.join("now-playing.json")));
                app.manage(backup_folder::BackupFolder::new(devtools::data_dir(app.handle())?.join("backup-folder.json")));
                let stream_tools = stream::SharedStreamTools::new(stream::StreamTools::new(devtools::data_dir(app.handle())?.join("stream-tools.json")));
                app.manage(Arc::clone(&stream_tools));
                let guests = guests::SharedGuests::default();
                app.manage(Arc::clone(&guests));
                let server_status = server::SharedServerStatus::default();
                app.manage(Arc::clone(&server_status));
                server::start_companion_server(app.handle().clone(), server_state, pairing, stream_tools, guests, server_status);
                start_media_watcher(app.handle().clone(), watcher_state);
                lights::start(app.handle())?;

                let show_item = MenuItem::with_id(app, "show", "Show or hide Glint", true, None::<&str>)?;
                let play_item = MenuItem::with_id(app, "toggle_play", "Play or pause", true, None::<&str>)?;
                let next_item = MenuItem::with_id(app, "next", "Next song", true, None::<&str>)?;
                let widget_item = CheckMenuItem::with_id(app, "widget", "Mini widget", true, false, None::<&str>)?;
                let click_item = CheckMenuItem::with_id(app, "click_through", "Click through widget", false, false, None::<&str>)?;
                let separators = [PredefinedMenuItem::separator(app)?, PredefinedMenuItem::separator(app)?];
                let quit_item = MenuItem::with_id(app, "quit", "Quit Glint", true, None::<&str>)?;
                let menu = Menu::with_items(
                    app,
                    &[
                        &show_item, &widget_item, &click_item, &separators[0], &play_item, &next_item,
                        &separators[1], &quit_item,
                    ],
                )?;
                widget::use_tray_items(app.handle(), widget_item, click_item);

                let mut tray_builder = TrayIconBuilder::with_id("glint-tray")
                    .menu(&menu)
                    .tooltip("Glint")
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "show" => {
                            if let Some(w) = app.get_webview_window("main") {
                                if w.is_visible().unwrap_or(true) {
                                    let _ = w.hide();
                                } else {
                                    widget::show_main(app);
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
                        "widget" => widget::toggle(app),
                        "click_through" => widget::toggle_click_through(app),
                        "quit" => widget::quit(app),
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            widget::show_main(tray.app_handle());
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
    let builder = builder.plugin(tauri_plugin_deep_link::init()).setup(|app| {
        problems::start(app.handle());
        devtools::start(app.handle());
        app_links::start(app.handle());
        Ok(())
    }).invoke_handler(tauri::generate_handler![
        app_links::take_app_link,
        get_companion_port,
        get_media_session,
        sync_overlay_media,
        sync_lyrics,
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
        playlists::save_playlists,
        storage::take_damaged_files,
        backups::list_backups,
        backups::write_backup,
        backups::finish_backup,
        backups::read_backup,
        backups::delete_backups,
        problems::report_problem,
        problems::get_problem_report,
        devtools::get_dev_info,
        devtools::choose_dev_data,
        devtools::set_dev_tools
    ]);

    builder
        .build(context)
        .expect("error while running tauri application")
        .run(|_app, _event| {
            #[cfg(desktop)]
            if let tauri::RunEvent::Exit = _event {
                before_quit(_app);
            }
            // A mixtape that was opened in the Finder
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &_event {
                if tape_music::open(_app, urls.iter().map(ToString::to_string), std::path::Path::new("/")) {
                    widget::show_main(_app);
                }
            }
            // Clicking the Dock icon while the window is hidden
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { has_visible_windows: false, .. } = _event {
                widget::show_main(_app);
            }
        });
}
