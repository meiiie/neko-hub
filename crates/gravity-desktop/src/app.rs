use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use serde::Deserialize;
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::platform::windows::WindowExtWindows;
use tao::window::{Icon as WindowIcon, WindowBuilder};
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{
    Icon as TrayIconImage, MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent,
};
use wry::{NewWindowResponse, WebContext, WebViewBuilder};

use crate::config::{
    APP_VERSION, DEFAULT_RELAY_URL, DeepLinkAction, DesktopArgs, MAX_IPC_LINE_BYTES,
    bind_single_instance_listener, build_desktop_url, constant_time_eq, deserialize_ipc_command,
    is_allowed_internal_url, probe_local_health, try_handoff_to_existing_instance,
};
use crate::dwm::{apply_titlebar_theme, bring_window_to_front};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const MAX_HEALTH_WAIT_ATTEMPTS: usize = 45;
const ICON_PNG_BYTES: &[u8] = include_bytes!("../../../web/public/icon-192.png");

const MENU_OPEN: &str = "open";
const MENU_PAIR: &str = "pair";
const MENU_NEW: &str = "new";
const MENU_OPEN_WEB: &str = "open-web";
const MENU_RESTART_DAEMON: &str = "restart-daemon";
const MENU_OPEN_LOGS: &str = "open-logs";
const MENU_QUIT_DESKTOP: &str = "quit-desktop";
const MENU_QUIT_ALL: &str = "quit-all";

#[derive(Debug, Clone)]
enum UserEvent {
    DaemonReady {
        url: String,
    },
    DaemonFailed {
        reason: String,
    },
    Activate(DeepLinkAction),
    ApplyTheme {
        dark: bool,
    },
    TitleChanged(String),
    TrayMenu(String),
    TrayLeftClick,
    OpenExternal(String),
    FocusWindow,
    ShowToast {
        title: String,
        body: String,
        session_id: Option<String>,
    },
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum WebIpcMessage {
    Theme {
        theme: String,
    },
    OpenExternal {
        url: String,
    },
    Notify {
        title: String,
        body: String,
        #[serde(rename = "sessionId")]
        session_id: Option<String>,
    },
    Focus,
    #[serde(other)]
    Other,
}

pub fn run_desktop_app() {
    let args = DesktopArgs::parse_from_env();

    // 1. Single-instance handoff: if NekoHub Desktop is already running, raise it & forward deep-link.
    if try_handoff_to_existing_instance(&args.data_dir, args.deep_link.as_ref()) {
        return;
    }

    // Handle pair key immediately if launched via `nekohub://pair?key=...`
    if let Some(DeepLinkAction::Pair {
        setup_key: Some(ref key),
        ref relay_url,
    }) = args.deep_link
    {
        run_cloud_pair_cli(&args.data_dir, key, relay_url.as_deref());
    }

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    // 2. Bind single-instance loopback listener for future launches / `nekohub://` deep-links.
    let ipc_guard_path = start_single_instance_server(&args.data_dir, proxy.clone());

    // 3. Decode embedded Neko Core PNG for both Window & System Tray icons.
    let decoded_icon = decode_embedded_icon();
    let window_icon = decoded_icon
        .as_ref()
        .and_then(|(rgba, w, h)| WindowIcon::from_rgba(rgba.clone(), *w, *h).ok());
    let tray_icon_img = decoded_icon
        .as_ref()
        .and_then(|(rgba, w, h)| TrayIconImage::from_rgba(rgba.clone(), *w, *h).ok());

    // 4. Create Native Window (matching Obsidian dark background immediately — zero white flash).
    let mut wb = WindowBuilder::new()
        .with_title("NekoHub")
        .with_inner_size(LogicalSize::new(1280.0, 820.0))
        .with_min_inner_size(LogicalSize::new(420.0, 620.0))
        .with_visible(!args.start_minimized);
    if let Some(icon) = window_icon {
        wb = wb.with_window_icon(Some(icon));
    }
    let window = wb
        .build(&event_loop)
        .expect("failed to build NekoHub Desktop window");
    let hwnd = window.hwnd();
    apply_titlebar_theme(hwnd, true);

    // 5. Build System Tray icon + Vietnamese menu (moved into event_loop closure to guarantee lifetime).
    let tray_menu = build_tray_menu();
    let tray_icon = tray_icon_img.and_then(|icon| {
        TrayIconBuilder::new()
            .with_menu(Box::new(tray_menu))
            .with_tooltip("NekoHub — Multi-AI Studio")
            .with_icon(icon)
            .build()
            .ok()
    });

    let menu_proxy = proxy.clone();
    MenuEvent::set_event_handler(Some(Arc::new(move |ev: MenuEvent| {
        let _ = menu_proxy.send_event(UserEvent::TrayMenu(ev.id.0));
    })));

    let tray_proxy = proxy.clone();
    TrayIconEvent::set_event_handler(Some(move |ev: TrayIconEvent| {
        if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } = ev
        {
            let _ = tray_proxy.send_event(UserEvent::TrayLeftClick);
        }
    }));

    // 6. Persistent WebView2 profile inside ~/.nekohub/webview2 (isolated from Edge).
    let webview_dir = args.data_dir.join("webview2");
    let _ = fs::create_dir_all(&webview_dir);
    let mut web_context = WebContext::new(Some(webview_dir));

    let daemon_already_up = probe_local_health(args.port);
    let initial_url = build_desktop_url(
        args.port,
        &args.data_dir,
        args.welcome,
        args.deep_link.as_ref(),
    );

    let init_script = format!(
        "window.__NEKOHUB_DESKTOP__ = {{ platform: 'windows', version: '{APP_VERSION}' }};"
    );

    let ipc_proxy = proxy.clone();
    let nav_proxy = proxy.clone();
    let new_win_proxy = proxy.clone();
    let title_proxy = proxy.clone();
    let allowed_port = args.port;

    let mut builder = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_background_color((0x11, 0x11, 0x14, 0xff))
        .with_initialization_script(&init_script)
        .with_ipc_handler(move |req| {
            let body = req.body();
            if let Ok(msg) = serde_json::from_str::<WebIpcMessage>(body) {
                match msg {
                    WebIpcMessage::Theme { theme } => {
                        let _ = ipc_proxy.send_event(UserEvent::ApplyTheme {
                            dark: theme != "light",
                        });
                    }
                    WebIpcMessage::OpenExternal { url } => {
                        if url.starts_with("http://") || url.starts_with("https://") {
                            let _ = ipc_proxy.send_event(UserEvent::OpenExternal(url));
                        }
                    }
                    WebIpcMessage::Notify {
                        title,
                        body,
                        session_id,
                    } => {
                        let _ = ipc_proxy.send_event(UserEvent::ShowToast {
                            title,
                            body,
                            session_id,
                        });
                    }
                    WebIpcMessage::Focus => {
                        let _ = ipc_proxy.send_event(UserEvent::FocusWindow);
                    }
                    WebIpcMessage::Other => {}
                }
            }
        })
        .with_navigation_handler(move |url| {
            if is_allowed_internal_url(&url, allowed_port) {
                true
            } else {
                if url.starts_with("http://") || url.starts_with("https://") {
                    let _ = nav_proxy.send_event(UserEvent::OpenExternal(url));
                }
                false
            }
        })
        .with_new_window_req_handler(move |url, _features| {
            if url.starts_with("http://") || url.starts_with("https://") {
                let _ = new_win_proxy.send_event(UserEvent::OpenExternal(url));
            }
            NewWindowResponse::Deny
        })
        .with_document_title_changed_handler(move |title| {
            let _ = title_proxy.send_event(UserEvent::TitleChanged(title));
        });

    if daemon_already_up {
        builder = builder.with_url(&initial_url);
    } else {
        builder = builder.with_html(splash_html("Đang khởi động máy chủ NekoHub...", false));
        spawn_daemon_bootstrap(
            args.data_dir.clone(),
            args.port,
            args.welcome,
            args.deep_link.clone(),
            proxy.clone(),
        );
    }

    let webview = builder
        .build(&window)
        .expect("failed to create WebView2 instance");

    let app_data_dir = args.data_dir.clone();
    let app_port = args.port;
    let loop_proxy = proxy.clone();

    event_loop.run(move |event, _, control_flow| {
        let _keep_tray = &tray_icon;
        *control_flow = ControlFlow::Wait;

        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                // Close [X] hides to System Tray so daemon & iPhone bridge stay alive 24/7.
                window.set_visible(false);
            }
            Event::UserEvent(user_event) => match user_event {
                UserEvent::DaemonReady { url } => {
                    let _ = webview.load_url(&url);
                }
                UserEvent::DaemonFailed { reason } => {
                    let _ = webview.load_html(&splash_html(&reason, true));
                }
                UserEvent::ApplyTheme { dark } => {
                    apply_titlebar_theme(hwnd, dark);
                }
                UserEvent::TitleChanged(title) => {
                    let clean = title.trim();
                    if !clean.is_empty() {
                        window.set_title(clean);
                    }
                }
                UserEvent::FocusWindow | UserEvent::TrayLeftClick => {
                    window.set_visible(true);
                    window.set_minimized(false);
                    bring_window_to_front(hwnd);
                }
                UserEvent::OpenExternal(url) => {
                    open_external_url(&url);
                }
                UserEvent::ShowToast {
                    title,
                    body,
                    session_id,
                } => {
                    spawn_windows_toast(title, body, session_id);
                }
                UserEvent::Activate(action) => {
                    window.set_visible(true);
                    window.set_minimized(false);
                    bring_window_to_front(hwnd);
                    handle_desktop_action(&webview, &app_data_dir, app_port, action);
                }
                UserEvent::TrayMenu(id) => match id.as_str() {
                    MENU_OPEN => {
                        window.set_visible(true);
                        window.set_minimized(false);
                        bring_window_to_front(hwnd);
                    }
                    MENU_PAIR => {
                        window.set_visible(true);
                        window.set_minimized(false);
                        bring_window_to_front(hwnd);
                        let _ = webview.evaluate_script(
                            "window.__nekohubDesktopAction && window.__nekohubDesktopAction('pair');",
                        );
                    }
                    MENU_NEW => {
                        window.set_visible(true);
                        window.set_minimized(false);
                        bring_window_to_front(hwnd);
                        let _ = webview.evaluate_script(
                            "window.__nekohubDesktopAction && window.__nekohubDesktopAction('new');",
                        );
                    }
                    MENU_OPEN_WEB => {
                        let url = build_desktop_url(app_port, &app_data_dir, false, None);
                        open_external_url(&url);
                    }
                    MENU_RESTART_DAEMON => {
                        let _ = webview.load_html(&splash_html(
                            "Đang khởi động lại máy chủ nền NekoHub...",
                            false,
                        ));
                        restart_daemon_and_reload(
                            app_data_dir.clone(),
                            app_port,
                            loop_proxy.clone(),
                        );
                    }
                    MENU_OPEN_LOGS => {
                        let logs_dir = app_data_dir.join("logs");
                        let _ = fs::create_dir_all(&logs_dir);
                        let _ = Command::new("explorer.exe")
                            .arg(&logs_dir)
                            .creation_flags(CREATE_NO_WINDOW)
                            .spawn();
                    }
                    MENU_QUIT_DESKTOP => {
                        if let Some(ref p) = ipc_guard_path {
                            let _ = fs::remove_file(p);
                        }
                        *control_flow = ControlFlow::Exit;
                    }
                    MENU_QUIT_ALL => {
                        stop_local_daemon(&app_data_dir);
                        if let Some(ref p) = ipc_guard_path {
                            let _ = fs::remove_file(p);
                        }
                        *control_flow = ControlFlow::Exit;
                    }
                    _ => {}
                },
            },
            Event::LoopDestroyed => {
                if let Some(ref p) = ipc_guard_path {
                    let _ = fs::remove_file(p);
                }
            }
            _ => {}
        }
    });
}

fn handle_desktop_action(
    webview: &wry::WebView,
    data_dir: &Path,
    port: u16,
    action: DeepLinkAction,
) {
    match action {
        DeepLinkAction::Open => {}
        DeepLinkAction::NewConversation => {
            let _ = webview.evaluate_script(
                "window.__nekohubDesktopAction && window.__nekohubDesktopAction('new');",
            );
        }
        DeepLinkAction::Session { session_id } => {
            let escaped = serde_json::to_string(&session_id).unwrap_or_else(|_| "\"\"".to_string());
            let js =
                format!("window.__nekohubOpenSession && window.__nekohubOpenSession({escaped});");
            let _ = webview.evaluate_script(&js);
        }
        DeepLinkAction::Pair {
            setup_key,
            relay_url,
        } => {
            if let Some(key) = setup_key {
                run_cloud_pair_cli(data_dir, &key, relay_url.as_deref());
                let url = build_desktop_url(
                    port,
                    data_dir,
                    false,
                    Some(&DeepLinkAction::Pair {
                        setup_key: None,
                        relay_url: None,
                    }),
                );
                let _ = webview.load_url(&url);
            } else {
                let _ = webview.evaluate_script(
                    "window.__nekohubDesktopAction && window.__nekohubDesktopAction('pair');",
                );
            }
        }
    }
}

fn build_tray_menu() -> Menu {
    let menu = Menu::new();
    let _ = menu.append(&MenuItem::with_id(MENU_OPEN, "Mở NekoHub", true, None));
    let _ = menu.append(&MenuItem::with_id(
        MENU_PAIR,
        "Ghép điện thoại (QR)",
        true,
        None,
    ));
    let _ = menu.append(&MenuItem::with_id(MENU_NEW, "Hội thoại mới", true, None));
    let _ = menu.append(&PredefinedMenuItem::separator());
    let _ = menu.append(&MenuItem::with_id(
        MENU_OPEN_WEB,
        "Mở trên trình duyệt (Web)",
        true,
        None,
    ));
    let _ = menu.append(&MenuItem::with_id(
        MENU_RESTART_DAEMON,
        "Khởi động lại máy chủ nền",
        true,
        None,
    ));
    let _ = menu.append(&MenuItem::with_id(
        MENU_OPEN_LOGS,
        "Mở thư mục nhật ký",
        true,
        None,
    ));
    let _ = menu.append(&PredefinedMenuItem::separator());
    let _ = menu.append(&MenuItem::with_id(
        MENU_QUIT_DESKTOP,
        "Thoát cửa sổ Desktop (giữ nền cho điện thoại)",
        true,
        None,
    ));
    let _ = menu.append(&MenuItem::with_id(
        MENU_QUIT_ALL,
        "Dừng hoàn toàn NekoHub",
        true,
        None,
    ));
    menu
}

fn decode_embedded_icon() -> Option<(Vec<u8>, u32, u32)> {
    let decoder = png::Decoder::new(std::io::Cursor::new(ICON_PNG_BYTES));
    let mut reader = decoder.read_info().ok()?;
    let mut buf = vec![0u8; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buf).ok()?;
    let bytes = &buf[..info.buffer_size()];
    let rgba = match info.color_type {
        png::ColorType::Rgba => bytes.to_vec(),
        png::ColorType::Rgb => {
            let mut out = Vec::with_capacity((info.width * info.height * 4) as usize);
            for chunk in bytes.chunks_exact(3) {
                out.extend_from_slice(&[chunk[0], chunk[1], chunk[2], 255]);
            }
            out
        }
        _ => return None,
    };
    Some((rgba, info.width, info.height))
}

fn start_single_instance_server(
    data_dir: &Path,
    proxy: EventLoopProxy<UserEvent>,
) -> Option<PathBuf> {
    let (listener, secret, ipc_path) = bind_single_instance_listener(data_dir)?;
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
            let mut reader = BufReader::new((&stream).take(MAX_IPC_LINE_BYTES));
            let mut line = String::new();
            if reader.read_line(&mut line).is_ok() {
                let mut parts = line.trim().splitn(2, ' ');
                let token = parts.next().unwrap_or("");
                let rest = parts.next().unwrap_or("OPEN");
                if constant_time_eq(token, &secret) {
                    let action = deserialize_ipc_command(rest);
                    let _ = proxy.send_event(UserEvent::Activate(action));
                    let mut out = stream;
                    let _ = out.write_all(b"OK\n");
                }
            }
        }
    });
    Some(ipc_path)
}

fn spawn_daemon_bootstrap(
    data_dir: PathBuf,
    port: u16,
    welcome: bool,
    deep_link: Option<DeepLinkAction>,
    proxy: EventLoopProxy<UserEvent>,
) {
    std::thread::spawn(move || {
        ensure_daemon_started(&data_dir, port);
        for _ in 0..MAX_HEALTH_WAIT_ATTEMPTS {
            if probe_local_health(port) {
                let url = build_desktop_url(port, &data_dir, welcome, deep_link.as_ref());
                let _ = proxy.send_event(UserEvent::DaemonReady { url });
                return;
            }
            std::thread::sleep(Duration::from_millis(300));
        }
        let _ = proxy.send_event(UserEvent::DaemonFailed {
            reason: format!(
                "Máy chủ cục bộ không phản hồi trên cổng {port}. Kiểm tra nhật ký tại ~/.nekohub/logs/nekohub.log hoặc chọn 'Khởi động lại máy chủ nền' ở khay hệ thống."
            ),
        });
    });
}

fn restart_daemon_and_reload(data_dir: PathBuf, port: u16, proxy: EventLoopProxy<UserEvent>) {
    std::thread::spawn(move || {
        stop_local_daemon(&data_dir);
        std::thread::sleep(Duration::from_millis(500));
        ensure_daemon_started(&data_dir, port);
        for _ in 0..MAX_HEALTH_WAIT_ATTEMPTS {
            if probe_local_health(port) {
                let url = build_desktop_url(port, &data_dir, false, None);
                let _ = proxy.send_event(UserEvent::DaemonReady { url });
                return;
            }
            std::thread::sleep(Duration::from_millis(300));
        }
        let _ = proxy.send_event(UserEvent::DaemonFailed {
            reason: format!("Không thể khởi động lại máy chủ NekoHub trên cổng {port}."),
        });
    });
}

fn find_daemon_exe(data_dir: &Path, name: &str) -> Option<PathBuf> {
    if let Ok(self_exe) = std::env::current_exe()
        && let Some(dir) = self_exe.parent()
    {
        let sibling = dir.join(name);
        if sibling.is_file() {
            return Some(sibling);
        }
    }
    let installed = data_dir.join("bin").join(name);
    if installed.is_file() {
        return Some(installed);
    }
    None
}

fn ensure_daemon_started(data_dir: &Path, port: u16) {
    // 1. Prefer registered Windows Scheduled Task (`NekoHub-Server`) so supervisor keeps it alive.
    let task_ok = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            "Start-ScheduledTask -TaskName 'NekoHub-Server' -ErrorAction Stop",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .is_ok_and(|s| s.success());
    if task_ok {
        return;
    }

    // 2. Fallback: launch nekohub-service.exe --supervise directly.
    if let Some(svc) = find_daemon_exe(data_dir, "nekohub-service.exe") {
        let _ = Command::new(svc)
            .args([
                "--supervise",
                "--port",
                &port.to_string(),
                "--data-dir",
                &data_dir.to_string_lossy(),
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
        return;
    }

    // 3. Final fallback: launch nekohub.exe serve directly.
    if let Some(bin) = find_daemon_exe(data_dir, "nekohub.exe") {
        let log_file = data_dir.join("logs").join("nekohub.log");
        let _ = Command::new(bin)
            .args([
                "serve",
                "--bind",
                &format!("0.0.0.0:{port}"),
                "--data-dir",
                &data_dir.to_string_lossy(),
                "--log-file",
                &log_file.to_string_lossy(),
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
}

fn stop_local_daemon(data_dir: &Path) {
    if let Some(bin) = find_daemon_exe(data_dir, "nekohub.exe") {
        let _ = Command::new(bin)
            .args(["stop", "--data-dir", &data_dir.to_string_lossy()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }
}

fn run_cloud_pair_cli(data_dir: &Path, setup_key: &str, relay_url: Option<&str>) {
    let Some(bin) = find_daemon_exe(data_dir, "nekohub.exe") else {
        return;
    };
    let host = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "My-PC".to_string());
    let relay = relay_url.unwrap_or(DEFAULT_RELAY_URL);
    let _ = Command::new(bin)
        .args([
            "connect",
            "--key",
            setup_key.trim(),
            "--relay",
            relay.trim(),
            "--name",
            &host,
            "--data-dir",
            &data_dir.to_string_lossy(),
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status();
}

fn open_external_url(url: &str) {
    let _ = Command::new("cmd.exe")
        .args(["/C", "start", "", url])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
}

fn xml_escape(input: &str) -> String {
    input
        .chars()
        .take(240)
        .flat_map(|c| match c {
            '&' => "&amp;".chars().collect::<Vec<_>>(),
            '<' => "&lt;".chars().collect(),
            '>' => "&gt;".chars().collect(),
            '"' => "&quot;".chars().collect(),
            '\'' => "&apos;".chars().collect(),
            _ => vec![c],
        })
        .collect()
}

fn encode_utf16le_base64(script: &str) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut bytes = Vec::with_capacity(script.len() * 2);
    for unit in script.encode_utf16() {
        bytes.extend_from_slice(&unit.to_le_bytes());
    }
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = if chunk.len() > 1 {
            u32::from(chunk[1])
        } else {
            0
        };
        let b2 = if chunk.len() > 2 {
            u32::from(chunk[2])
        } else {
            0
        };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((triple >> 6) & 0x3f) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(triple & 0x3f) as usize] as char
        } else {
            '='
        });
    }
    out
}

/// Dispatches a native Windows Toast notification (UTF-8/Vietnamese safe via `-EncodedCommand`)
/// whose click activation invokes `nekohub://session/<id>` to raise NekoHub Desktop directly.
fn spawn_windows_toast(title: String, body: String, session_id: Option<String>) {
    std::thread::spawn(move || {
        let safe_title = xml_escape(&title);
        let safe_body = xml_escape(&body);
        let launch_uri = match session_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(sid) => format!("nekohub://session/{}", xml_escape(sid)),
            None => "nekohub://open".to_string(),
        };
        let ps = format!(
            r#"
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml('<toast launch="{launch_uri}" activationType="protocol"><visual><binding template="ToastGeneric"><text>{safe_title}</text><text>{safe_body}</text></binding></visual></toast>')
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('NekoHub').Show($toast)
"#
        );
        let encoded = encode_utf16le_base64(&ps);
        let _ = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-EncodedCommand",
                &encoded,
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    });
}

fn splash_html(message: &str, is_error: bool) -> String {
    let accent = if is_error { "#ef4444" } else { "#6366f1" };
    let safe_msg = message
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    format!(
        r#"<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<title>NekoHub</title>
<style>
  html, body {{
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: #111114; color: #f4f4f6;
    font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    display: flex; align-items: center; justify-content: center;
  }}
  .card {{
    text-align: center; max-width: 420px; padding: 32px;
  }}
  .dot {{
    width: 12px; height: 12px; border-radius: 999px;
    background: {accent}; margin: 0 auto 18px;
    box-shadow: 0 0 24px {accent};
  }}
  h1 {{ font-size: 18px; font-weight: 600; margin: 0 0 10px; }}
  p {{ font-size: 13.5px; line-height: 1.55; color: #a1a1aa; margin: 0; }}
</style>
</head>
<body>
  <div class="card">
    <div class="dot"></div>
    <h1>NekoHub</h1>
    <p>{safe_msg}</p>
  </div>
</body>
</html>"#
    )
}
