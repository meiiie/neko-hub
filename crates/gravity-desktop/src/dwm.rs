//! Minimal Win32 DWM titlebar theming & foreground activation helpers.
//! Synchronizes the native Windows 10/11 titlebar with NekoHub Obsidian (#111114)
//! and Paper (#f6f6f8) themes in real time.

use std::ffi::c_void;
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::Graphics::Dwm::{
    DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE,
    DwmSetWindowAttribute,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{SW_RESTORE, SetForegroundWindow, ShowWindow};

/// Pack RGB into Win32 `COLORREF` (`0x00BBGGRR`).
const fn colorref(r: u8, g: u8, b: u8) -> u32 {
    (r as u32) | ((g as u32) << 8) | ((b as u32) << 16)
}

/// Applies Obsidian (`#111114`) or Paper (`#f6f6f8`) native titlebar styling via DWM.
pub fn apply_titlebar_theme(hwnd_raw: isize, dark: bool) {
    let hwnd = hwnd_raw as HWND;
    if hwnd.is_null() {
        return;
    }

    let dark_flag: i32 = if dark { 1 } else { 0 };
    // NekoHub Obsidian (#111114) vs Paper (#f6f6f8)
    let caption: u32 = if dark {
        colorref(0x11, 0x11, 0x14)
    } else {
        colorref(0xf6, 0xf6, 0xf8)
    };
    let text: u32 = if dark {
        colorref(0xf4, 0xf4, 0xf6)
    } else {
        colorref(0x18, 0x18, 0x1b)
    };
    let border: u32 = if dark {
        colorref(0x27, 0x27, 0x2a)
    } else {
        colorref(0xe4, 0xe4, 0xe7)
    };

    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE as u32,
            (&raw const dark_flag).cast::<c_void>(),
            std::mem::size_of::<i32>() as u32,
        );
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_CAPTION_COLOR as u32,
            (&raw const caption).cast::<c_void>(),
            std::mem::size_of::<u32>() as u32,
        );
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_TEXT_COLOR as u32,
            (&raw const text).cast::<c_void>(),
            std::mem::size_of::<u32>() as u32,
        );
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR as u32,
            (&raw const border).cast::<c_void>(),
            std::mem::size_of::<u32>() as u32,
        );
    }
}

/// Restores (if minimized) and brings the native window to the foreground.
pub fn bring_window_to_front(hwnd_raw: isize) {
    let hwnd = hwnd_raw as HWND;
    if hwnd.is_null() {
        return;
    }
    unsafe {
        let _ = ShowWindow(hwnd, SW_RESTORE);
        let _ = SetForegroundWindow(hwnd);
    }
}
