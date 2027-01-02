//! Reads MIDI controllers without the web page's own way, which can hand keys over late in the installed app. Each message
//! goes to the page as it comes. Only Windows has it.

use serde::Serialize;
use tauri::ipc::Channel;

/// The three bytes, and when they came, in milliseconds since 1970.
#[derive(Serialize, Clone, Copy, Debug)]
pub struct Heard(u8, u8, u8, f64);

/// The names of the controllers that are plugged in.
#[tauri::command]
pub async fn get_midi_inputs() -> Vec<String> {
    imp::names()
}

/// Listens to all controllers and returns the names of those that could be opened. Ends what was listened to before.
#[tauri::command]
pub async fn start_midi_input(heard: Channel<Heard>) -> Result<Vec<String>, String> {
    imp::start(heard)
}

#[tauri::command]
pub async fn stop_midi_input() {
    imp::stop();
}

/// The bytes of a short message. Clocks and the like come many times a second and mean nothing here.
#[cfg_attr(not(windows), allow(dead_code))]
fn unpack(packed: usize) -> Option<(u8, u8, u8)> {
    let [status, first, second, _] = (packed as u32).to_le_bytes();
    (0x80..0xF0).contains(&status).then_some((status, first, second))
}

#[cfg(windows)]
mod imp {
    use super::{unpack, Heard};
    use std::sync::mpsc::{channel, Sender};
    use std::sync::Mutex;
    use std::time::UNIX_EPOCH;
    use tauri::ipc::Channel;
    use windows::Win32::Media::Audio::{
        midiInClose, midiInGetDevCapsW, midiInGetNumDevs, midiInOpen, midiInReset, midiInStart, CALLBACK_FUNCTION, HMIDIIN, MIDIINCAPSW,
    };

    /// Windows calls this message for each short one.
    const DATA: u32 = 0x3C3;

    struct Input {
        handle: HMIDIIN,
        /// Windows has its address until the input is closed.
        sender: *mut Sender<Heard>,
    }
    // SAFETY: handles can be used from any thread, and the sender is only freed after the input is closed
    unsafe impl Send for Input {}

    impl Drop for Input {
        fn drop(&mut self) {
            unsafe {
                midiInReset(self.handle);
                // While it's still open, a message could come and look for the sender
                if midiInClose(self.handle) == 0 {
                    drop(Box::from_raw(self.sender));
                }
            }
        }
    }

    static OPEN: Mutex<Vec<Input>> = Mutex::new(Vec::new());

    /// Windows waits for this, so it only passes the message on.
    unsafe extern "system" fn on_message(_: HMIDIIN, kind: u32, sender: usize, packed: usize, _: usize) {
        if kind != DATA {
            return;
        }
        let Some((status, first, second)) = unpack(packed) else {
            return;
        };
        let at = UNIX_EPOCH.elapsed().map(|t| t.as_secs_f64() * 1000.0).unwrap_or(0.0);
        // SAFETY: the sender lives until the input is closed
        let sender = unsafe { &*(sender as *const Sender<Heard>) };
        let _ = sender.send(Heard(status, first, second, at));
    }

    fn name(id: u32) -> Option<String> {
        let mut about = MIDIINCAPSW::default();
        let answer = unsafe { midiInGetDevCapsW(id as usize, &mut about, size_of::<MIDIINCAPSW>() as u32) };
        let letters = about.szPname;
        let end = letters.iter().position(|c| *c == 0).unwrap_or(letters.len());
        (answer == 0).then(|| String::from_utf16_lossy(&letters[..end]))
    }

    pub fn names() -> Vec<String> {
        (0..unsafe { midiInGetNumDevs() }).filter_map(name).collect()
    }

    pub fn start(heard: Channel<Heard>) -> Result<Vec<String>, String> {
        let mut open = OPEN.lock().map_err(|e| e.to_string())?;
        // Old drivers let only one listen at a time
        open.clear();
        let (sender, messages) = channel::<Heard>();
        let mut names = Vec::new();
        for id in 0..unsafe { midiInGetNumDevs() } {
            let sender = Box::into_raw(Box::new(sender.clone()));
            let mut handle = HMIDIIN::default();
            let opened = unsafe { midiInOpen(&mut handle, id, on_message as *const () as usize, sender as usize, CALLBACK_FUNCTION) } == 0;
            if !opened {
                drop(unsafe { Box::from_raw(sender) });
                continue;
            }
            let input = Input { handle, sender };
            if unsafe { midiInStart(handle) } == 0 {
                open.push(input);
                names.push(name(id).unwrap_or_else(|| "MIDI controller".into()));
            }
        }
        if names.is_empty() && unsafe { midiInGetNumDevs() } > 0 {
            return Err("Another program is using the MIDI controller.".into());
        }
        // Ends by itself once the last input is closed
        std::thread::Builder::new()
            .name("midi".into())
            .spawn(move || messages.iter().for_each(|message| drop(heard.send(message))))
            .map_err(|e| e.to_string())?;
        Ok(names)
    }

    pub fn stop() {
        if let Ok(mut open) = OPEN.lock() {
            open.clear();
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::Heard;
    use tauri::ipc::Channel;

    pub fn names() -> Vec<String> {
        Vec::new()
    }

    pub fn start(_: Channel<Heard>) -> Result<Vec<String>, String> {
        Err("Only Windows has this.".into())
    }

    pub fn stop() {}
}

#[cfg(test)]
mod tests {
    use super::unpack;

    #[test]
    fn takes_messages_apart_and_leaves_clocks_out() {
        assert_eq!(unpack(0x0064_3C90), Some((0x90, 0x3C, 0x64)));
        assert_eq!(unpack(0x0040_00E1), Some((0xE1, 0x00, 0x40)));
        assert_eq!(unpack(0xF8), None);
        assert_eq!(unpack(0xFE), None);
        assert_eq!(unpack(0x3C), None);
    }
}
