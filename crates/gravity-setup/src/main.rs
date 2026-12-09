#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

#[cfg(windows)]
mod installer;
#[cfg(windows)]
mod win_gui;

#[cfg(windows)]
fn main() {
    let args = installer::SetupArgs::parse_from_env();
    if args.supervise {
        let exit_code = installer::run_service_supervisor(&args);
        std::process::exit(exit_code);
    }
    win_gui::run_setup_window(args);
}

#[cfg(not(windows))]
fn main() {
    eprintln!(
        "NekoHubSetup GUI is Windows-only. On macOS/Linux, run: curl -fsSL https://nekohub.holilihu.online/install.sh | sh"
    );
}
