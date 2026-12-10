#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod config;
#[cfg(windows)]
mod app;
#[cfg(windows)]
mod dwm;

#[cfg(windows)]
fn main() {
    app::run_desktop_app();
}

#[cfg(not(windows))]
fn main() {
    eprintln!(
        "NekoHub Native Desktop shell currently targets Windows (WebView2). Run `nekohub serve` on macOS/Linux."
    );
}
