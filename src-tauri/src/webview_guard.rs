//! Keeps Glint from getting stuck on Windows. The page runs in other processes, and when those hang, they can outlive
//! Glint. The next start would share them and only show an empty window.

use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2, COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED, COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE,
};
use webview2_com::{CoTaskMemPWSTR, ExecuteScriptCompletedHandler, ProcessFailedEventHandler};
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOB_OBJECT_LIMIT,
};
use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE};

/// The page gets this long to answer when someone opens Glint again. A busy computer needs a few seconds after sleep.
const ANSWER_WITHIN: Duration = Duration::from_secs(12);
/// A page that keeps crashing isn't loaded again and again.
const MOST_RELOADS: u32 = 3;
/// Glint doesn't restart itself when this happens right after the start, or it could go on forever.
const SETTLED: Duration = Duration::from_secs(60);

/// Windows ends what's in it once Glint is gone, however that happened. Never closed here.
static JOB: AtomicIsize = AtomicIsize::new(0);
static BROWSER: AtomicU32 = AtomicU32::new(0);
static ASKING: AtomicBool = AtomicBool::new(false);
static RELOADS: AtomicU32 = AtomicU32::new(0);

/// Called once, when the main window is there.
pub fn start(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let app = app.clone();
    let began = Instant::now();
    let _ = window.with_webview(move |view| {
        // SAFETY: this runs on the thread of the webview
        let Ok(page) = (unsafe { view.controller().CoreWebView2() }) else {
            return;
        };
        let mut browser = 0;
        if unsafe { page.BrowserProcessId(&mut browser) }.is_ok() && browser != 0 {
            BROWSER.store(browser, Ordering::Relaxed);
            if let Err(err) = tie(browser) {
                crate::problems::warn("webview", format!("Windows didn't tie the page to Glint: {err}"));
            }
        }
        watch(&page, app, began);
    });
}

fn tie(process: u32) -> windows::core::Result<()> {
    unsafe {
        let job = CreateJobObjectW(None, None)?;
        limit(job, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE)?;
        let handle = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, false, process)?;
        let tied = AssignProcessToJobObject(job, handle);
        let _ = CloseHandle(handle);
        tied?;
        JOB.store(job.0 as isize, Ordering::Relaxed);
    }
    Ok(())
}

unsafe fn limit(job: HANDLE, flags: JOB_OBJECT_LIMIT) -> windows::core::Result<()> {
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = flags;
    unsafe { SetInformationJobObject(job, JobObjectExtendedLimitInformation, (&raw const limits).cast(), size_of_val(&limits) as u32) }
}

/// Before Glint closes as it should. The page then ends by itself, and can still save what it wanted to.
pub fn let_go() {
    let job = JOB.swap(0, Ordering::Relaxed);
    if job != 0 {
        let _ = unsafe { limit(HANDLE(job as *mut _), JOB_OBJECT_LIMIT(0)) };
    }
}

fn watch(page: &ICoreWebView2, app: AppHandle, began: Instant) {
    let again = page.clone();
    let on_failed = ProcessFailedEventHandler::create(Box::new(move |_, about| {
        let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
        if let Some(about) = about {
            unsafe { about.ProcessFailedKind(&mut kind)? };
        }
        crate::problems::warn("webview", format!("A process of the page failed, kind {}", kind.0));
        match kind {
            COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED if RELOADS.fetch_add(1, Ordering::Relaxed) < MOST_RELOADS => unsafe { again.Reload()? },
            COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED if began.elapsed() > SETTLED => app.request_restart(),
            // It may only be busy. Someone who finds it stuck opens Glint again, and then it has to answer
            COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE => {}
            _ => {}
        }
        Ok(())
    }));
    let mut token = 0;
    let _ = unsafe { page.add_ProcessFailed(&on_failed, &mut token) };
}

/// Someone opened Glint while it was running. If its page is stuck, showing the window again wouldn't help, so Glint restarts.
pub fn check(app: &AppHandle) {
    if ASKING.swap(true, Ordering::Relaxed) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let stuck = app.get_webview_window("main").is_some_and(|window| !answers(&window));
        ASKING.store(false, Ordering::Relaxed);
        if !stuck {
            return;
        }
        crate::problems::warn("webview", "The page didn't answer, so Glint restarted");
        // It may be too stuck to close
        let browser = BROWSER.load(Ordering::Relaxed);
        if let Ok(handle) = unsafe { OpenProcess(PROCESS_TERMINATE, false, browser) } {
            unsafe {
                let _ = TerminateProcess(handle, 1);
                let _ = CloseHandle(handle);
            }
        }
        app.request_restart();
    });
}

fn answers(window: &WebviewWindow) -> bool {
    let (tell, told) = mpsc::channel();
    let asked = window.with_webview(move |view| {
        let script = CoTaskMemPWSTR::from("1");
        let done = ExecuteScriptCompletedHandler::create(Box::new(move |_, _| {
            let _ = tell.send(());
            Ok(())
        }));
        // SAFETY: this runs on the thread of the webview, and the text lives until the call is over
        unsafe {
            if let Ok(page) = view.controller().CoreWebView2() {
                let _ = page.ExecuteScript(*script.as_ref().as_pcwstr(), &done);
            }
        }
    });
    asked.is_ok() && told.recv_timeout(ANSWER_WITHIN).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};

    fn sleeper() -> std::process::Child {
        Command::new("ping").args(["-n", "30", "127.0.0.1"]).stdout(Stdio::null()).spawn().unwrap()
    }

    fn ended(child: &mut std::process::Child, within: Duration) -> bool {
        let began = Instant::now();
        while began.elapsed() < within {
            if child.try_wait().unwrap().is_some() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        false
    }

    /// One test, since both use the same job.
    #[test]
    fn what_is_tied_ends_with_glint_unless_it_was_let_go() {
        // Glint is gone: Windows closes its handles
        let mut child = sleeper();
        tie(child.id()).unwrap();
        let _ = unsafe { CloseHandle(HANDLE(JOB.swap(0, Ordering::Relaxed) as *mut _)) };
        assert!(ended(&mut child, Duration::from_secs(5)));

        let mut child = sleeper();
        tie(child.id()).unwrap();
        let job = JOB.load(Ordering::Relaxed);
        let_go();
        let _ = unsafe { CloseHandle(HANDLE(job as *mut _)) };
        assert!(!ended(&mut child, Duration::from_millis(500)));
        child.kill().unwrap();
        let _ = child.wait();
    }
}
