//! Keeps the taskbar button showing the window's own icon, which follows the music.

use std::sync::Mutex;
use windows::core::{BSTR, GUID, HSTRING};
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::PropertiesSystem::{
    IPropertyStore, SHGetPropertyStoreFromParsingName, GPS_DEFAULT, PROPERTYKEY,
};
use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateIcon, DestroyIcon, SendMessageW, HICON, ICON_BIG, WM_SETICON,
};

/// Handle of the icon currently in use, kept so it can be freed once replaced.
static CURRENT_ICON: Mutex<isize> = Mutex::new(0);

/// Windows gives a button the fixed icon of the Start menu shortcut with the same ID, whatever the window sets.
/// The installer's shortcut uses the bundle identifier, so the window needs another one.
const WINDOW_ID: &str = "com.ezra.glint.player";

const LINK_TARGET: PROPERTYKEY =
    PROPERTYKEY { fmtid: GUID::from_u128(0xB9B4B3FC_2B51_4A42_B5D8_324146AFCF25), pid: 2 };
const APP_ID: PROPERTYKEY =
    PROPERTYKEY { fmtid: GUID::from_u128(0x9F4C2855_9F79_4B39_A8D0_E1D42DE1D5F3), pid: 5 };

/// Call before the first window opens. A pinned Glint keeps its pin's ID, or it would get a second button.
pub fn use_live_icon() {
    // On a thread of its own, because this needs COM set up in a way the main thread may not want
    let pinned = std::thread::spawn(|| {
        let pins = std::path::PathBuf::from(std::env::var_os("APPDATA")?)
            .join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar");
        shortcut_id(&pins, &std::env::current_exe().ok()?)
    });
    let pinned = pinned.join().ok().flatten();
    let id = HSTRING::from(pinned.as_deref().unwrap_or(WINDOW_ID));
    let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&id) };
}

/// The ID of the shortcut in `folder` that opens `exe`.
pub fn shortcut_id(folder: &std::path::Path, exe: &std::path::Path) -> Option<String> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let id = std::fs::read_dir(folder).ok().and_then(|files| {
            files.flatten().find_map(|file| {
                let link: IPropertyStore =
                    SHGetPropertyStoreFromParsingName(&HSTRING::from(file.path().as_os_str()), None, GPS_DEFAULT).ok()?;
                let text = |key| BSTR::try_from(&link.GetValue(key).ok()?).ok().map(|s| s.to_string());
                let same = text(&LINK_TARGET)?.eq_ignore_ascii_case(&exe.to_string_lossy());
                same.then(|| text(&APP_ID)).flatten().filter(|id| !id.is_empty())
            })
        });
        CoUninitialize();
        id
    }
}

/// Sets the window's ICON_BIG, for Alt+Tab and, depending on the version of Windows, the taskbar. `rgba` must hold exactly `width * height * 4` bytes.
pub fn set(hwnd: isize, rgba: &[u8], width: u32, height: u32) {
    let mut bgra = rgba.to_vec();
    let mut and_mask = Vec::with_capacity(rgba.len() / 4);
    for px in bgra.chunks_exact_mut(4) {
        px.swap(0, 2);
        and_mask.push(255 - px[3]);
    }

    unsafe {
        let Ok(icon) = CreateIcon(
            None,
            width as i32,
            height as i32,
            1,
            32,
            and_mask.as_ptr(),
            bgra.as_ptr(),
        ) else {
            return;
        };
        SendMessageW(
            HWND(hwnd as *mut _),
            WM_SETICON,
            WPARAM(ICON_BIG as usize),
            LPARAM(icon.0 as isize),
        );
        if let Ok(mut current) = CURRENT_ICON.lock() {
            let previous = std::mem::replace(&mut *current, icon.0 as isize);
            if previous != 0 {
                let _ = DestroyIcon(HICON(previous as *mut _));
            }
        }
    }
}
