//! Reads and changes Core Audio objects on macOS: devices, taps, and the apps that use sound.

use objc2::rc::{autoreleasepool, Retained};
use objc2::runtime::{AnyClass, AnyObject};
use objc2::msg_send;
use objc2_foundation::NSString;
use std::ffi::c_void;

#[repr(C)]
pub struct Address {
    selector: u32,
    scope: u32,
    element: u32,
}

#[link(name = "CoreAudio", kind = "framework")]
unsafe extern "C" {
    fn AudioObjectGetPropertyDataSize(
        object: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
    ) -> i32;
    fn AudioObjectGetPropertyData(
        object: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
        data: *mut c_void,
    ) -> i32;
    fn AudioObjectSetPropertyData(
        object: u32,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: u32,
        data: *const c_void,
    ) -> i32;
}

pub const SYSTEM: u32 = 1;
pub const DEFAULT_OUTPUT: Address = address(b"dOut", b"glob");
const NAME: Address = address(b"lnam", b"glob");
pub const SAMPLE_RATE: Address = address(b"nsrt", b"glob");
// Both since macOS 14.2
const PROCESSES: Address = address(b"prs#", b"glob");
const PROCESS_PLAYS: Address = address(b"piro", b"glob");
const PROCESS_ID: Address = address(b"ppid", b"glob");
const PROCESS_BUNDLE_ID: Address = address(b"pbid", b"glob");

pub const fn address(selector: &[u8; 4], scope: &[u8; 4]) -> Address {
    Address { selector: u32::from_be_bytes(*selector), scope: u32::from_be_bytes(*scope), element: 0 }
}

/// Values Core Audio reads and writes as they are.
///
/// # Safety
/// Any bytes must make a valid value.
pub unsafe trait Plain: Copy + Default {}
unsafe impl Plain for u32 {}
unsafe impl Plain for i32 {}
unsafe impl Plain for f32 {}
unsafe impl Plain for f64 {}

pub fn check(status: i32) -> Result<(), String> {
    if status == 0 { Ok(()) } else { Err(format!("CoreAudio error {status}")) }
}

pub fn get<T: Plain>(object: u32, address: &Address) -> Result<T, String> {
    let mut value = T::default();
    let mut size = size_of::<T>() as u32;
    // SAFETY: `value` has room for `size` bytes, and any bytes make a valid value
    check(unsafe {
        AudioObjectGetPropertyData(object, address, 0, std::ptr::null(), &mut size, (&raw mut value).cast())
    })?;
    Ok(value)
}

pub fn set<T: Plain>(object: u32, address: &Address, value: T) -> Result<(), String> {
    // SAFETY: CoreAudio only reads `value`, which has the given size
    check(unsafe {
        AudioObjectSetPropertyData(object, address, 0, std::ptr::null(), size_of::<T>() as u32, (&raw const value).cast())
    })
}

fn get_list(object: u32, address: &Address) -> Result<Vec<u32>, String> {
    let mut size = 0u32;
    // SAFETY: only writes `size`
    check(unsafe { AudioObjectGetPropertyDataSize(object, address, 0, std::ptr::null(), &mut size) })?;
    let mut list = vec![0u32; size as usize / size_of::<u32>()];
    size = (list.len() * size_of::<u32>()) as u32;
    // SAFETY: `list` has room for `size` bytes. Core Audio lowers `size` if the list got shorter.
    check(unsafe {
        AudioObjectGetPropertyData(object, address, 0, std::ptr::null(), &mut size, list.as_mut_ptr().cast())
    })?;
    list.truncate(size as usize / size_of::<u32>());
    Ok(list)
}

fn get_text(object: u32, address: &Address) -> Option<String> {
    let mut text: *mut NSString = std::ptr::null_mut();
    let mut size = size_of::<*mut NSString>() as u32;
    // SAFETY: only used for addresses that hold a CFString, which is the same as an NSString and ours to release
    let text = unsafe {
        check(AudioObjectGetPropertyData(object, address, 0, std::ptr::null(), &mut size, (&raw mut text).cast())).ok()?;
        Retained::from_raw(text)?
    };
    Some(text.to_string())
}

/// The device that the system plays through, as it's called in the sound settings.
pub fn output_name() -> Option<String> {
    get_text(get(SYSTEM, &DEFAULT_OUTPUT).ok()?, &NAME)
}

/// A program that sends sound to the speakers right now.
#[derive(Debug)]
pub struct PlayingProcess {
    pub bundle_id: String,
    pub pid: i32,
}

/// Empty before macOS 14.2, which can't tell.
pub fn playing_processes() -> Vec<PlayingProcess> {
    get_list(SYSTEM, &PROCESSES)
        .unwrap_or_default()
        .into_iter()
        .filter(|&process| get::<u32>(process, &PROCESS_PLAYS).is_ok_and(|plays| plays != 0))
        .filter_map(|process| {
            Some(PlayingProcess {
                bundle_id: get_text(process, &PROCESS_BUNDLE_ID)?,
                pid: get(process, &PROCESS_ID).ok()?,
            })
        })
        .collect()
}

/// The name macOS shows for a running program, like "Safari Graphics and Media".
pub fn process_name(pid: i32) -> Option<String> {
    autoreleasepool(|_| {
        let class = AnyClass::get(c"NSRunningApplication")?;
        // SAFETY: both methods have these types, and either may return nil
        unsafe {
            let app: Option<Retained<AnyObject>> = msg_send![class, runningApplicationWithProcessIdentifier: pid];
            let name: Option<Retained<NSString>> = msg_send![&*app?, localizedName];
            name.map(|name| name.to_string())
        }
    })
}
