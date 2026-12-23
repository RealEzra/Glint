//! Sets a window's ICON_BIG, which Windows uses for the taskbar and Alt+Tab.

use std::sync::Mutex;
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateIcon, DestroyIcon, SendMessageW, HICON, ICON_BIG, WM_SETICON,
};

/// Handle of the icon currently in use, kept so it can be freed once replaced.
static CURRENT_ICON: Mutex<isize> = Mutex::new(0);

/// `rgba` must hold exactly `width * height * 4` bytes.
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
