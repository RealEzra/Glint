//! Wakes a sleeping computer for the alarm, and keeps it awake while that rings. Only Windows lets an app do this
//! without an administrator. The power plan can forbid it, so the alarm's window asks what is allowed.

use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

/// Disks, sound and Wi-Fi need a moment after waking up.
pub const LEAD: Duration = Duration::from_secs(60);
/// Nobody snoozes this long, so the end must have been lost.
const LONGEST_RING: Duration = Duration::from_secs(3 * 60 * 60);
const LOOK: Duration = Duration::from_secs(5);

/// What the power plan says about waking up for apps.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WakeInfo {
    /// Null when this system can't do it at all.
    plugged_in: Option<bool>,
    /// Null without a battery.
    on_battery: Option<bool>,
}

/// Windows counts tenths of a microsecond since 1601.
#[cfg(any(windows, test))]
fn windows_time(unix_ms: u64) -> i64 {
    ((unix_ms + 11_644_473_600_000) * 10_000) as i64
}

#[cfg(windows)]
mod system {
    use super::{windows_time, WakeInfo};
    use windows::core::{GUID, PCWSTR};
    use windows::Win32::Foundation::{CloseHandle, LocalFree, HANDLE, HLOCAL};
    use windows::Win32::System::Power::{
        GetSystemPowerStatus, PowerGetActiveScheme, PowerReadACValueIndex, PowerReadDCValueIndex, SetThreadExecutionState, ES_CONTINUOUS, ES_SYSTEM_REQUIRED, SYSTEM_POWER_STATUS,
    };
    use windows::Win32::System::Registry::HKEY;
    use windows::Win32::System::Threading::{CreateWaitableTimerExW, SetWaitableTimer, TIMER_ALL_ACCESS};

    const SLEEP: GUID = GUID::from_u128(0x238c9fa8_0aad_41ed_83f4_97be242c8f20);
    const WAKE_TIMERS: GUID = GUID::from_u128(0xbd3b718a_0680_4d9d_8ab2_e1d2b4ac806d);
    /// The others are "off", and "only important ones", which are updates.
    const ALLOWED: u32 = 1;
    const NO_BATTERY: u8 = 128;

    /// Wakes the computer once, for as long as it isn't dropped.
    pub struct Waker(HANDLE);

    impl Waker {
        pub fn at(unix_ms: u64) -> Option<Self> {
            unsafe {
                let timer = Self(CreateWaitableTimerExW(None, PCWSTR::null(), 0, TIMER_ALL_ACCESS.0).ok()?);
                SetWaitableTimer(timer.0, &windows_time(unix_ms), 0, None, None, true).ok()?;
                Some(timer)
            }
        }
    }

    impl Drop for Waker {
        fn drop(&mut self) {
            let _ = unsafe { CloseHandle(self.0) };
        }
    }

    /// Without this a computer that woke up by itself sleeps again after two minutes. It ends with the thread too.
    pub struct Awake;

    impl Awake {
        pub fn now() -> Self {
            unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) };
            Self
        }
    }

    impl Drop for Awake {
        fn drop(&mut self) {
            unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
        }
    }

    pub fn info() -> WakeInfo {
        unsafe {
            let mut plan: *mut GUID = std::ptr::null_mut();
            if PowerGetActiveScheme(HKEY::default(), &mut plan).is_err() || plan.is_null() {
                return WakeInfo { plugged_in: None, on_battery: None };
            }
            let (mut plugged, mut battery) = (0u32, 0u32);
            let knows_plugged = PowerReadACValueIndex(HKEY::default(), Some(plan), Some(&SLEEP), Some(&WAKE_TIMERS), &mut plugged).is_ok();
            let knows_battery = PowerReadDCValueIndex(HKEY::default(), Some(plan), Some(&SLEEP), Some(&WAKE_TIMERS), &mut battery) == 0;
            let _ = LocalFree(HLOCAL(plan.cast()));
            let mut status = SYSTEM_POWER_STATUS::default();
            let has_battery = GetSystemPowerStatus(&mut status).is_ok() && status.BatteryFlag & NO_BATTERY == 0;
            WakeInfo { plugged_in: knows_plugged.then_some(plugged == ALLOWED), on_battery: (knows_battery && has_battery).then_some(battery == ALLOWED) }
        }
    }

    /// The advanced settings of the power plan, where wake timers are.
    pub fn open_settings() -> std::io::Result<()> {
        let windows = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
        std::process::Command::new(std::path::Path::new(&windows).join("System32\\control.exe")).arg("powercfg.cpl,,3").spawn().map(|_| ())
    }
}

#[cfg(not(windows))]
mod system {
    use super::WakeInfo;

    pub struct Waker;
    impl Waker {
        pub fn at(_: u64) -> Option<Self> {
            None
        }
    }

    pub struct Awake;
    impl Awake {
        pub fn now() -> Self {
            Self
        }
    }

    pub fn info() -> WakeInfo {
        WakeInfo { plugged_in: None, on_battery: None }
    }

    pub fn open_settings() -> std::io::Result<()> {
        Err(std::io::ErrorKind::Unsupported.into())
    }
}

pub use system::{Awake, Waker};

#[tauri::command(async)]
pub fn get_wake_info() -> WakeInfo {
    system::info()
}

#[tauri::command(async)]
pub fn open_wake_settings() -> Result<(), String> {
    system::open_settings().map_err(|e| e.to_string())
}

/// Goes up with each change, so an older one ends.
static TURN: AtomicU64 = AtomicU64::new(0);

/// Keeps the computer awake while the alarm rings or is snoozed. The screen may still go dark.
#[tauri::command]
pub fn keep_awake(on: bool) {
    let turn = TURN.fetch_add(1, Ordering::Relaxed) + 1;
    if !on {
        return;
    }
    std::thread::spawn(move || {
        let _awake = Awake::now();
        for _ in 0..LONGEST_RING.as_secs() / LOOK.as_secs() {
            std::thread::sleep(LOOK);
            if TURN.load(Ordering::Relaxed) != turn {
                return;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_time_like_windows() {
        // January 1, 1970 and 2000
        assert_eq!(windows_time(0), 116_444_736_000_000_000);
        assert_eq!(windows_time(946_684_800_000), 125_911_584_000_000_000);
    }

    /// Far away, and taken back right after.
    #[cfg(windows)]
    #[test]
    fn windows_takes_the_timer() {
        assert!(Waker::at(4_000_000_000_000).is_some());
        // Whatever this computer's plan says, asking works
        let _ = system::info();
    }
}
