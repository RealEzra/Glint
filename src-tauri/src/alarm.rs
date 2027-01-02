//! Tells the page when its alarm is due. A page in the background gets its own timers late.

use crate::wake::{Awake, Waker, LEAD};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

/// The computer may sleep in between or get another time, so the clock is looked at again and again.
const LONGEST_NAP: Duration = Duration::from_secs(15);
/// The page needs a moment to start the music, and then keeps the computer awake itself.
const HANDS_OVER: Duration = Duration::from_secs(30);

/// Goes up with each change, so an older alarm ends.
static TURN: AtomicU64 = AtomicU64::new(0);

/// How long to sleep until the next look, or nothing when it's time. Both are in milliseconds since 1970.
fn nap(at: u64, now: u64) -> Option<Duration> {
    (at > now).then(|| Duration::from_millis(at - now).min(LONGEST_NAP))
}

/// Nothing turns it off.
#[tauri::command]
pub fn set_alarm(app: AppHandle, at: Option<u64>) {
    let turn = TURN.fetch_add(1, Ordering::Relaxed) + 1;
    let Some(at) = at else { return };
    std::thread::spawn(move || {
        let _waker = Waker::at(at.saturating_sub(LEAD.as_millis() as u64));
        let mut awake = None;
        while TURN.load(Ordering::Relaxed) == turn {
            let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64;
            match nap(at, now) {
                Some(nap) => {
                    if awake.is_none() && at - now <= LEAD.as_millis() as u64 {
                        awake = Some(Awake::now());
                    }
                    std::thread::sleep(nap);
                }
                None => {
                    let _awake = Awake::now();
                    let _ = app.emit_to("main", "glint-alarm", ());
                    std::thread::sleep(HANDS_OVER);
                    return;
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn looks_at_the_clock_often_and_ends_on_time() {
        assert_eq!(nap(100_000, 0), Some(LONGEST_NAP));
        assert_eq!(nap(100_000, 99_500), Some(Duration::from_millis(500)));
        assert_eq!(nap(100_000, 100_000), None);
        // After hours of sleep
        assert_eq!(nap(100_000, 9_000_000), None);
    }
}
