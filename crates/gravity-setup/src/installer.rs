use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const DEFAULT_PORT: u16 = 7420;
const DEFAULT_DOWNLOAD_URL: &str =
    "https://github.com/meiiie/neko-hub/releases/latest/download/nekohub-windows-x86_64.exe";
const DEFAULT_DESKTOP_DOWNLOAD_URL: &str = "https://github.com/meiiie/neko-hub/releases/latest/download/nekohub-desktop-windows-x86_64.exe";
const DEFAULT_RELAY_URL: &str = "https://nekohub.holilihu.online";
const APP_DISPLAY_VERSION: &str = "2.22.0";
const HUB_DIR_NAME: &str = ".nekohub";
const LEGACY_HUB_DIR_NAME: &str = ".gravity-hub";
const MAX_MIGRATION_DEPTH: usize = 8;

const MIGRATE_FILES: &[&str] = &[
    "auth.token",
    "state.db",
    "state.db-wal",
    "state.db-shm",
    "relay.json",
    "cloudflared.token",
    "sidecar-bridge.json",
];
const MIGRATE_DIRS: &[&str] = &["butler", "accounts", "cli-project", "ios"];

#[derive(Debug, Clone)]
pub struct SetupArgs {
    pub port: u16,
    pub local_bin: Option<PathBuf>,
    pub local_desktop_bin: Option<PathBuf>,
    pub download_url: String,
    pub desktop_download_url: String,
    pub setup_key: Option<String>,
    pub relay_url: String,
    pub preview_only: bool,
    pub preview_error: bool,
    pub no_open_browser: bool,
    /// When set, runs headless as a zero-console native Windows service supervisor
    /// (`~/.nekohub/bin/nekohub-service.exe --supervise --port 7420`) with zero VBScript.
    pub supervise: bool,
    pub data_dir: Option<PathBuf>,
    pub profile_label: Option<String>,
}

impl SetupArgs {
    pub fn parse_from_env() -> Self {
        let mut out = Self {
            port: DEFAULT_PORT,
            local_bin: None,
            local_desktop_bin: None,
            download_url: DEFAULT_DOWNLOAD_URL.to_string(),
            desktop_download_url: DEFAULT_DESKTOP_DOWNLOAD_URL.to_string(),
            setup_key: None,
            relay_url: DEFAULT_RELAY_URL.to_string(),
            preview_only: false,
            preview_error: false,
            no_open_browser: false,
            supervise: false,
            data_dir: None,
            profile_label: None,
        };
        let mut args = std::env::args().skip(1);
        while let Some(arg) = args.next() {
            match arg.as_str() {
                "--preview" => out.preview_only = true,
                "--preview-error" => out.preview_error = true,
                "--no-open" => out.no_open_browser = true,
                "--supervise" => out.supervise = true,
                "--port" => {
                    if let Some(v) = args.next().and_then(|s| s.parse::<u16>().ok()) {
                        out.port = v;
                    }
                }
                "--local-bin" => {
                    if let Some(v) = args.next() {
                        out.local_bin = Some(PathBuf::from(v));
                    }
                }
                "--local-desktop-bin" => {
                    if let Some(v) = args.next() {
                        out.local_desktop_bin = Some(PathBuf::from(v));
                    }
                }
                "--download-url" => {
                    if let Some(v) = args.next() {
                        out.download_url = v;
                    }
                }
                "--desktop-download-url" => {
                    if let Some(v) = args.next() {
                        out.desktop_download_url = v;
                    }
                }
                "--setup-key" => {
                    if let Some(v) = args.next() {
                        out.setup_key = Some(v);
                    }
                }
                "--relay" => {
                    if let Some(v) = args.next() {
                        out.relay_url = v;
                    }
                }
                "--data-dir" => {
                    if let Some(v) = args.next() {
                        out.data_dir = Some(PathBuf::from(v));
                    }
                }
                "--profile-label" => {
                    if let Some(v) = args.next() {
                        out.profile_label = Some(v);
                    }
                }
                _ => {}
            }
        }
        out
    }
}

#[derive(Debug, Clone)]
pub struct UiProgress {
    pub title: String,
    pub subtitle: String,
    /// `None` = smooth indeterminate glide; `Some(0..=100)` = monotonic determinate target.
    pub target_percent: Option<u8>,
    pub failed: bool,
    pub finished: bool,
}

impl Default for UiProgress {
    fn default() -> Self {
        Self {
            title: "Đang chờ cài đặt...".to_string(),
            subtitle: String::new(),
            target_percent: None,
            failed: false,
            finished: false,
        }
    }
}

/// Zero-console native Windows supervisor replacing legacy VBScript wrappers.
/// Launches `nekohub.exe serve` with `CREATE_NO_WINDOW` and UTF-8 rotating logs,
/// then exits with a non-zero status on unexpected child exit so Windows Task Scheduler
/// `-RestartCount 999` recovers reliably without ever flashing a console window.
pub fn run_service_supervisor(args: &SetupArgs) -> i32 {
    let Ok(user_profile) = std::env::var("USERPROFILE") else {
        return 2;
    };
    let hub_root = args
        .data_dir
        .clone()
        .unwrap_or_else(|| PathBuf::from(&user_profile).join(HUB_DIR_NAME));
    let bin_dir = hub_root.join("bin");
    let log_dir = hub_root.join("logs");
    let _ = fs::create_dir_all(&log_dir);
    let server_exe = bin_dir.join("nekohub.exe");
    let log_file = log_dir.join("nekohub.log");

    if !server_exe.is_file() {
        append_setup_log(
            &log_dir,
            &format!(
                "supervisor: missing server binary at {}",
                server_exe.display()
            ),
        );
        return 3;
    }

    let mut cmd = Command::new(&server_exe);
    cmd.arg("serve")
        .arg("--bind")
        .arg(format!("0.0.0.0:{}", args.port))
        .arg("--data-dir")
        .arg(&hub_root)
        .arg("--log-file")
        .arg(&log_file);
    if let Some(ref label) = args.profile_label
        && !label.trim().is_empty()
    {
        cmd.arg("--profile-label").arg(label.trim());
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW);

    match cmd.status() {
        Ok(status) => {
            let code = status.code().unwrap_or(1);
            // Always return non-zero on unexpected exit so Windows Task Scheduler triggers RestartCount.
            if code == 0 { 1 } else { code }
        }
        Err(err) => {
            append_setup_log(
                &log_dir,
                &format!("supervisor: failed to spawn nekohub.exe: {err}"),
            );
            4
        }
    }
}

/// Strictly monotonic progress update (never moves backward once determinate).
fn update_ui(state: &Arc<Mutex<UiProgress>>, title: &str, subtitle: &str, percent: Option<u8>) {
    if let Ok(mut guard) = state.lock() {
        guard.title = title.to_string();
        guard.subtitle = subtitle.to_string();
        guard.target_percent = match (guard.target_percent, percent) {
            (Some(prev), Some(next)) => Some(prev.max(next.min(100))),
            (None, Some(next)) => Some(next.min(100)),
            (prev, None) => prev,
        };
        guard.failed = false;
    }
}

fn set_error(state: &Arc<Mutex<UiProgress>>, msg: &str) {
    if let Ok(mut guard) = state.lock() {
        guard.title = "Không thể hoàn tất cài đặt".to_string();
        guard.subtitle = msg.to_string();
        guard.target_percent = Some(0);
        guard.failed = true;
    }
}

/// Encodes a PowerShell script as UTF-16LE Base64 for `-EncodedCommand`, completely
/// eliminating Windows 5.1 OEM codepage mojibake and command-line quoting hazards.
pub(crate) fn encode_ps_utf16le_base64(script: &str) -> String {
    let wrapped = format!(
        "[Console]::InputEncoding = [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)\r\n\
         $OutputEncoding = [Console]::OutputEncoding\r\n\
         $ErrorActionPreference = 'Stop'\r\n\
         {script}"
    );
    let mut bytes = Vec::with_capacity(wrapped.len() * 2);
    for unit in wrapped.encode_utf16() {
        bytes.extend_from_slice(&unit.to_le_bytes());
    }
    base64_encode(&bytes)
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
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
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn run_hidden_ps(script: &str) -> Result<String, String> {
    let encoded = encode_ps_utf16le_base64(script);
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-EncodedCommand",
            &encoded,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Không thể khởi chạy PowerShell: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if output.status.success() {
        Ok(stdout)
    } else if !stderr.is_empty() {
        let first_line = stderr
            .lines()
            .find(|l| !l.trim().is_empty())
            .unwrap_or("Lỗi tác vụ hệ thống");
        Err(first_line.to_string())
    } else {
        Err(format!(
            "Tiến trình cài đặt thoát với mã {:?}",
            output.status.code()
        ))
    }
}

fn escape_ps_single(value: &str) -> String {
    value.replace('\'', "''")
}

fn append_setup_log(log_dir: &Path, line: &str) {
    let _ = fs::create_dir_all(log_dir);
    let path = log_dir.join("setup.log");
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "{line}");
    }
}

fn find_adjacent_nekohub() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    for name in [
        "nekohub-daemon.exe",
        "nekohub-windows-x86_64.exe",
        "nekohub.exe",
    ] {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn find_adjacent_desktop_app() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    for name in ["NekoHubApp.exe", "nekohub-desktop-windows-x86_64.exe"] {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

/// Pure-Rust HTTP `/healthz` readiness probe (zero PowerShell overhead, guaranteed UTF-8 errors).
fn probe_local_health(port: u16) -> bool {
    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port);
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(800)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(800)));
    let req =
        format!("GET /healthz HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = [0u8; 256];
    match stream.read(&mut buf) {
        Ok(n) if n > 0 => {
            let head = String::from_utf8_lossy(&buf[..n]);
            head.starts_with("HTTP/1.1 200") || head.starts_with("HTTP/1.0 200")
        }
        _ => false,
    }
}

/// Idempotently migrates durable user state from legacy `~/.gravity-hub` into `~/.nekohub`.
fn migrate_legacy_state_if_needed(user_profile: &Path, hub_root: &Path, log_dir: &Path) {
    let legacy = user_profile.join(LEGACY_HUB_DIR_NAME);
    if !legacy.is_dir() {
        return;
    }
    if hub_root.join(".migrated-from-legacy").is_file() || hub_root.join("auth.token").is_file() {
        return;
    }
    let _ = fs::create_dir_all(hub_root);
    let mut copied = 0usize;
    for name in MIGRATE_FILES {
        let src = legacy.join(name);
        let dst = hub_root.join(name);
        if src.is_file() && !dst.exists() {
            let tmp = dst.with_extension("migrate.tmp");
            if fs::copy(&src, &tmp).is_ok() && fs::rename(&tmp, &dst).is_ok() {
                copied += 1;
            }
        }
    }
    for dir_name in MIGRATE_DIRS {
        let src = legacy.join(dir_name);
        let dst = hub_root.join(dir_name);
        if src.is_dir() {
            copied += copy_dir_missing(&src, &dst, 0);
        }
    }
    let marker_tmp = hub_root.join(".migrated-from-legacy.tmp");
    let marker_dst = hub_root.join(".migrated-from-legacy");
    if fs::write(&marker_tmp, format!("migrated_from={}\n", legacy.display())).is_ok() {
        let _ = fs::rename(&marker_tmp, &marker_dst);
    }
    append_setup_log(
        log_dir,
        &format!(
            "migrated {copied} legacy entries into {}",
            hub_root.display()
        ),
    );
}

fn copy_dir_missing(src: &Path, dst: &Path, depth: usize) -> usize {
    if depth >= MAX_MIGRATION_DEPTH {
        return 0;
    }
    if fs::create_dir_all(dst).is_err() {
        return 0;
    }
    let Ok(entries) = fs::read_dir(src) else {
        return 0;
    };
    let mut copied = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.ends_with(".tmp") || name_str.ends_with(".vbs") {
            continue;
        }
        let src_path = entry.path();
        let dst_path = dst.join(&name);
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_dir() {
            copied += copy_dir_missing(&src_path, &dst_path, depth + 1);
        } else if ft.is_file() && !dst_path.exists() {
            let tmp = dst_path.with_extension("migrate.tmp");
            if fs::copy(&src_path, &tmp).is_ok() && fs::rename(&tmp, &dst_path).is_ok() {
                copied += 1;
            }
        }
    }
    copied
}

fn atomic_swap_file(src_tmp: &Path, dst: &Path, backup_name: &str) -> Result<(), String> {
    if dst.exists()
        && let Some(parent) = dst.parent()
    {
        let mut backup = parent.join(backup_name);
        if backup.exists() && fs::remove_file(&backup).is_err() {
            // An older long-lived child (e.g., `sidecar-bridge`) may still hold the previous `.old.exe`.
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_secs());
            backup = parent.join(format!("{backup_name}.{}.{stamp}", std::process::id()));
        }
        fs::rename(dst, &backup).map_err(|e| {
            format!(
                "Không thể di chuyển tệp cũ {} sang {}: {e}",
                dst.display(),
                backup.display()
            )
        })?;
    }
    fs::rename(src_tmp, dst)
        .map_err(|e| format!("Không thể hoàn tất chép tệp {}: {e}", dst.display()))
}

pub fn run_install_pipeline(args: SetupArgs, state: Arc<Mutex<UiProgress>>) {
    if args.preview_error {
        update_ui(&state, "Đang khởi động NekoHub...", "", Some(84));
        std::thread::sleep(Duration::from_millis(600));
        set_error(
            &state,
            "Máy chủ cục bộ không phản hồi trên cổng 7420. Kiểm tra nhật ký tại ~/.nekohub/logs/nekohub.log.",
        );
        return;
    }

    if args.preview_only {
        // One clean, strictly monotonic Chrome-style journey (never jumps backward).
        let stages: &[(&str, &str, Option<u8>, u64)] = &[
            ("Đang chờ cài đặt...", "", None, 1100),
            ("Đang tải NekoHub...", "", Some(18), 550),
            ("Đang tải NekoHub...", "", Some(46), 700),
            ("Đang cài đặt NekoHub...", "", Some(74), 850),
            ("Đang khởi động NekoHub...", "", Some(92), 750),
            ("Đã sẵn sàng", "", Some(100), 1200),
        ];
        for (title, sub, pct, wait_ms) in stages {
            update_ui(&state, title, sub, *pct);
            std::thread::sleep(Duration::from_millis(*wait_ms));
        }
        if let Ok(mut guard) = state.lock() {
            guard.finished = true;
        }
        return;
    }

    if let Err(err) = execute_silent_install(&args, &state) {
        if let Ok(user_profile) = std::env::var("USERPROFILE") {
            let hub_root = args
                .data_dir
                .clone()
                .unwrap_or_else(|| PathBuf::from(user_profile).join(HUB_DIR_NAME));
            append_setup_log(&hub_root.join("logs"), &format!("INSTALL_ERROR: {err}"));
        }
        set_error(&state, &err);
        return;
    }

    if let Ok(mut guard) = state.lock() {
        guard.title = "Đã sẵn sàng".to_string();
        guard.subtitle = String::new();
        guard.target_percent = Some(100);
        guard.finished = true;
    }
}

fn execute_silent_install(args: &SetupArgs, state: &Arc<Mutex<UiProgress>>) -> Result<(), String> {
    let user_profile = std::env::var("USERPROFILE")
        .map_err(|_| "Không xác định được thư mục người dùng USERPROFILE.".to_string())?;
    let user_profile_path = PathBuf::from(&user_profile);
    let hub_root = args
        .data_dir
        .clone()
        .unwrap_or_else(|| user_profile_path.join(HUB_DIR_NAME));
    let bin_dir = hub_root.join("bin");
    let log_dir = hub_root.join("logs");
    let dst_exe = bin_dir.join("nekohub.exe");
    let desktop_exe = bin_dir.join("NekoHubApp.exe");
    let service_exe = bin_dir.join("nekohub-service.exe");
    let token_path = hub_root.join("auth.token");

    fs::create_dir_all(&bin_dir).map_err(|e| format!("Không tạo được thư mục cài đặt: {e}"))?;
    fs::create_dir_all(&log_dir).map_err(|e| format!("Không tạo được thư mục nhật ký: {e}"))?;

    append_setup_log(&log_dir, "=== NekoHubSetup start ===");
    migrate_legacy_state_if_needed(&user_profile_path, &hub_root, &log_dir);

    // Step 1: Gracefully stop existing NekoHub desktop/server/supervisor (never kill Antigravity sidecar-bridge!)
    update_ui(state, "Đang chờ cài đặt...", "", None);
    let _ = run_hidden_ps(
        "foreach ($t in @('NekoHub-Server','GravityHub-Server')) { \
             Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue \
         }; \
         Get-CimInstance Win32_Process -Filter \"Name='NekoHubApp.exe' OR Name='nekohub-service.exe'\" -ErrorAction SilentlyContinue | \
             ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; \
         Get-CimInstance Win32_Process -Filter \"Name='nekohub.exe' OR Name='gravity-hub.exe'\" -ErrorAction SilentlyContinue | \
             Where-Object { $_.CommandLine -notlike '*sidecar-bridge*' } | \
             ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; \
         Start-Sleep -Milliseconds 450",
    );

    // Step 2: Acquire nekohub.exe (local flag / adjacent bundle / GitHub latest release)
    let tmp_exe = bin_dir.join("nekohub.download.tmp.exe");
    let local_source = args.local_bin.clone().or_else(find_adjacent_nekohub);

    if let Some(src) = local_source {
        update_ui(state, "Đang cài đặt NekoHub...", "", Some(48));
        fs::copy(&src, &tmp_exe)
            .map_err(|e| format!("Không sao chép được từ {}: {e}", src.display()))?;
    } else {
        update_ui(state, "Đang tải NekoHub...", "", Some(14));
        let prog_file = bin_dir.join("setup.progress");
        let _ = fs::remove_file(&prog_file);

        let poller_state = Arc::clone(state);
        let poller_path = prog_file.clone();
        let stop_flag = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let stop_clone = Arc::clone(&stop_flag);
        let poller = std::thread::spawn(move || {
            while !stop_clone.load(std::sync::atomic::Ordering::Relaxed) {
                if let Ok(raw) = fs::read_to_string(&poller_path)
                    && let Ok(dl_pct) = raw.trim().parse::<u8>()
                {
                    let mapped = 14 + (u16::from(dl_pct.min(100)) * 46 / 100) as u8;
                    update_ui(&poller_state, "Đang tải NekoHub...", "", Some(mapped));
                }
                std::thread::sleep(Duration::from_millis(120));
            }
        });

        let dl_script = format!(
            r#"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$req = [System.Net.HttpWebRequest]::Create('{url}')
$req.UserAgent = 'NekoHubSetup/2.21'
$resp = $req.GetResponse()
$total = $resp.ContentLength
$inStream = $resp.GetResponseStream()
$outStream = [System.IO.File]::Create('{dst}')
$buf = New-Object byte[] 65536
$read = 0L
$lastPct = -1
try {{
    while (($n = $inStream.Read($buf, 0, $buf.Length)) -gt 0) {{
        $outStream.Write($buf, 0, $n)
        $read += $n
        if ($total -gt 0) {{
            $pct = [int](($read * 100L) / $total)
            if ($pct -ne $lastPct) {{
                $lastPct = $pct
                [System.IO.File]::WriteAllText('{prog}', "$pct")
            }}
        }}
    }}
}} finally {{
    $outStream.Dispose()
    $inStream.Dispose()
    $resp.Dispose()
}}
"#,
            url = escape_ps_single(&args.download_url),
            dst = escape_ps_single(&tmp_exe.to_string_lossy()),
            prog = escape_ps_single(&prog_file.to_string_lossy()),
        );
        let dl_res = run_hidden_ps(&dl_script);
        stop_flag.store(true, std::sync::atomic::Ordering::Relaxed);
        let _ = poller.join();
        let _ = fs::remove_file(&prog_file);
        if let Err(raw) = dl_res {
            append_setup_log(&log_dir, &format!("download error: {raw}"));
            return Err("Không thể tải tệp NekoHub từ GitHub. Kiểm tra kết nối mạng.".to_string());
        }
    }

    let size = fs::metadata(&tmp_exe).map(|m| m.len()).unwrap_or(0);
    if size < 1_000_000 {
        let _ = fs::remove_file(&tmp_exe);
        return Err("Tệp tải về bị thiếu hoặc không hợp lệ.".to_string());
    }

    atomic_swap_file(&tmp_exe, &dst_exe, "nekohub.old.exe")?;

    // Step 2b: Acquire Native Desktop App (`NekoHubApp.exe` — WebView2 + System Tray)
    let tmp_desktop = bin_dir.join("NekoHubApp.download.tmp.exe");
    let local_desktop = args
        .local_desktop_bin
        .clone()
        .or_else(find_adjacent_desktop_app);
    let mut desktop_installed = false;
    if let Some(src_desktop) = local_desktop {
        update_ui(
            state,
            "Đang cài đặt ứng dụng NekoHub Desktop...",
            "",
            Some(64),
        );
        fs::copy(&src_desktop, &tmp_desktop).map_err(|e| {
            format!(
                "Không sao chép được ứng dụng Desktop từ {}: {e}",
                src_desktop.display()
            )
        })?;
        desktop_installed = true;
    } else if !args.desktop_download_url.trim().is_empty() {
        update_ui(state, "Đang tải ứng dụng NekoHub Desktop...", "", Some(62));
        let dl_desktop_script = format!(
            r#"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$req = [System.Net.HttpWebRequest]::Create('{url}')
$req.UserAgent = 'NekoHubSetup/2.22'
$resp = $req.GetResponse()
$inStream = $resp.GetResponseStream()
$outStream = [System.IO.File]::Create('{dst}')
$buf = New-Object byte[] 65536
try {{
    while (($n = $inStream.Read($buf, 0, $buf.Length)) -gt 0) {{
        $outStream.Write($buf, 0, $n)
    }}
}} finally {{
    $outStream.Dispose()
    $inStream.Dispose()
    $resp.Dispose()
}}
"#,
            url = escape_ps_single(&args.desktop_download_url),
            dst = escape_ps_single(&tmp_desktop.to_string_lossy()),
        );
        match run_hidden_ps(&dl_desktop_script) {
            Ok(_) => {
                let dsize = fs::metadata(&tmp_desktop).map(|m| m.len()).unwrap_or(0);
                if dsize >= 500_000 {
                    desktop_installed = true;
                } else {
                    let _ = fs::remove_file(&tmp_desktop);
                    append_setup_log(&log_dir, "desktop app download invalid/too small; skipping");
                }
            }
            Err(raw) => {
                let _ = fs::remove_file(&tmp_desktop);
                append_setup_log(&log_dir, &format!("desktop app download skipped: {raw}"));
            }
        }
    }
    if desktop_installed {
        atomic_swap_file(&tmp_desktop, &desktop_exe, "NekoHubApp.old.exe")?;
    }

    // Install self as zero-console native Windows service supervisor (~410 KB, zero VBScript)
    if let Ok(self_exe) = std::env::current_exe()
        && self_exe != service_exe
    {
        let tmp_svc = bin_dir.join("nekohub-service.tmp.exe");
        fs::copy(&self_exe, &tmp_svc)
            .map_err(|e| format!("Không cài đặt được trình chạy nền NekoHub: {e}"))?;
        atomic_swap_file(&tmp_svc, &service_exe, "nekohub-service.old.exe")?;
    }

    // Step 3: Optional zero-code Cloud Relay pairing
    if let Some(ref key) = args.setup_key
        && !key.trim().is_empty()
    {
        update_ui(state, "Đang kết nối NekoHub Cloud...", "", Some(70));
        let host = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "My-PC".to_string());
        let status = Command::new(&dst_exe)
            .args([
                "connect",
                "--key",
                key.trim(),
                "--relay",
                args.relay_url.trim(),
                "--name",
                &host,
                "--data-dir",
                &hub_root.to_string_lossy(),
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Lỗi ghép nối Cloud Relay: {e}"))?;
        if !status.success() {
            return Err("Mã ghép nối Cloud không hợp lệ hoặc đã hết hạn.".to_string());
        }
    }

    // Step 4: Configure User PATH, Scheduled Task, Native Desktop Shortcuts, Add/Remove Programs & nekohub:// protocol
    update_ui(state, "Đang cài đặt NekoHub...", "", Some(80));
    let svc_args = build_service_task_arguments(args.port, &hub_root);
    let primary_app_exe = if desktop_exe.is_file() {
        &desktop_exe
    } else {
        &dst_exe
    };
    let configure_script = format!(
        r#"
$binDir = '{bin_dir}'
$hubRoot = '{hub_root}'
$desktopExe = '{primary_exe}'
$daemonExe = '{daemon_exe}'
$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if ($userPath -notlike "*$binDir*") {{
    $nextPath = if ([string]::IsNullOrWhiteSpace($userPath)) {{ $binDir }} else {{ "$userPath;$binDir" }}
    [Environment]::SetEnvironmentVariable('Path', $nextPath, 'User')
}}
$action = New-ScheduledTaskAction -Execute '{svc_exe}' -Argument '{svc_args}'
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 0) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
try {{
    Unregister-ScheduledTask -TaskName 'GravityHub-Server' -Confirm:$false -ErrorAction SilentlyContinue
    Register-ScheduledTask -TaskName 'NekoHub-Server' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
    Start-ScheduledTask -TaskName 'NekoHub-Server'
}} catch {{
    Start-Process -FilePath '{svc_exe}' -ArgumentList '{svc_args}'
}}
$ws = New-Object -ComObject WScript.Shell
$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
$desktopDir = [Environment]::GetFolderPath('Desktop')
foreach ($lnkDir in @($startMenu, $desktopDir)) {{
    if (-not [string]::IsNullOrWhiteSpace($lnkDir) -and (Test-Path $lnkDir)) {{
        $lnkPath = Join-Path $lnkDir 'NekoHub.lnk'
        $sc = $ws.CreateShortcut($lnkPath)
        $sc.TargetPath = $desktopExe
        $sc.WorkingDirectory = $binDir
        $sc.IconLocation = "$desktopExe,0"
        $sc.Description = 'NekoHub — Multi-AI Desktop Studio by Neko Core'
        $sc.Save()
    }}
}}
# Register Windows Installed Apps (Add/Remove Programs) entry under HKCU
$uninstKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NekoHub'
New-Item -Path $uninstKey -Force | Out-Null
Set-ItemProperty -Path $uninstKey -Name 'DisplayName' -Value 'NekoHub'
Set-ItemProperty -Path $uninstKey -Name 'DisplayVersion' -Value '{app_ver}'
Set-ItemProperty -Path $uninstKey -Name 'Publisher' -Value 'Neko Core'
Set-ItemProperty -Path $uninstKey -Name 'DisplayIcon' -Value "$desktopExe,0"
Set-ItemProperty -Path $uninstKey -Name 'InstallLocation' -Value $hubRoot
Set-ItemProperty -Path $uninstKey -Name 'UninstallString' -Value "`"$daemonExe`" uninstall"
Set-ItemProperty -Path $uninstKey -Name 'URLInfoAbout' -Value 'https://nekohub.holilihu.online'
Set-ItemProperty -Path $uninstKey -Name 'NoModify' -Type DWord -Value 1
Set-ItemProperty -Path $uninstKey -Name 'NoRepair' -Type DWord -Value 1
# Register nekohub:// URI deep-link protocol handler
$protoKey = 'HKCU:\Software\Classes\nekohub'
New-Item -Path "$protoKey\DefaultIcon" -Force | Out-Null
New-Item -Path "$protoKey\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path $protoKey -Name '(Default)' -Value 'URL:NekoHub Protocol'
Set-ItemProperty -Path $protoKey -Name 'URL Protocol' -Value ''
Set-ItemProperty -Path "$protoKey\DefaultIcon" -Name '(Default)' -Value "$desktopExe,0"
Set-ItemProperty -Path "$protoKey\shell\open\command" -Name '(Default)' -Value "`"$desktopExe`" `"%1`""
"#,
        bin_dir = escape_ps_single(&bin_dir.to_string_lossy()),
        hub_root = escape_ps_single(&hub_root.to_string_lossy()),
        primary_exe = escape_ps_single(&primary_app_exe.to_string_lossy()),
        daemon_exe = escape_ps_single(&dst_exe.to_string_lossy()),
        svc_exe = escape_ps_single(&service_exe.to_string_lossy()),
        svc_args = escape_ps_single(&svc_args),
        app_ver = APP_DISPLAY_VERSION,
    );
    if let Err(raw) = run_hidden_ps(&configure_script) {
        append_setup_log(&log_dir, &format!("configure error: {raw}"));
        return Err(
            "Không thể đăng ký dịch vụ nền NekoHub-Server. Kiểm tra ~/.nekohub/logs/setup.log."
                .to_string(),
        );
    }

    // Step 5: Pure-Rust readiness check on http://127.0.0.1:<port>/healthz
    update_ui(state, "Đang khởi động NekoHub...", "", Some(92));
    let mut ready = false;
    for _ in 0..45 {
        if probe_local_health(args.port) {
            ready = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(350));
    }
    if !ready {
        append_setup_log(
            &log_dir,
            &format!("healthz probe timed out on 127.0.0.1:{}", args.port),
        );
        return Err(format!(
            "Máy chủ cục bộ không phản hồi trên cổng {}. Kiểm tra nhật ký tại ~/.nekohub/logs/nekohub.log.",
            args.port
        ));
    }

    append_setup_log(&log_dir, "=== NekoHubSetup complete ===");

    // Step 6: Launch Native NekoHub Desktop App directly (zero browser tab!)
    if !args.no_open_browser {
        if desktop_exe.is_file() {
            let launch_args = build_desktop_launch_args(args.port, &hub_root, true);
            let _ = Command::new(&desktop_exe)
                .args(&launch_args)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn();
        } else {
            let target_url = build_launch_url(&token_path, args.port);
            let _ = Command::new("cmd.exe")
                .args(["/C", "start", "", &target_url])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
        }
    }

    Ok(())
}

pub(crate) fn build_desktop_launch_args(port: u16, data_dir: &Path, welcome: bool) -> Vec<String> {
    let mut out = vec![
        "--port".to_string(),
        port.to_string(),
        "--data-dir".to_string(),
        data_dir.to_string_lossy().to_string(),
    ];
    if welcome {
        out.push("--welcome".to_string());
    }
    out
}

pub(crate) fn build_service_task_arguments(port: u16, data_dir: &Path) -> String {
    format!(
        "--supervise --port {port} --data-dir \"{}\"",
        data_dir.display()
    )
}

fn build_launch_url(token_path: &Path, port: u16) -> String {
    if let Ok(tok) = fs::read_to_string(token_path) {
        let trimmed = tok.trim();
        if !trimmed.is_empty() {
            return format!("http://127.0.0.1:{port}/?welcome=1#token={trimmed}");
        }
    }
    format!("http://127.0.0.1:{port}/?welcome=1")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_powershell_single_quotes_safely() {
        assert_eq!(
            escape_ps_single("C:\\Users\\O'Brien\\app"),
            "C:\\Users\\O''Brien\\app"
        );
    }

    #[test]
    fn builds_welcome_launch_url_with_or_without_token() {
        let missing = Path::new("nonexistent-token-file-xyz");
        assert_eq!(
            build_launch_url(missing, 7420),
            "http://127.0.0.1:7420/?welcome=1"
        );
    }

    #[test]
    fn encodes_vietnamese_powershell_to_valid_utf16le_base64() {
        let b64 = encode_ps_utf16le_base64("Write-Output 'Tiếng Việt 100%'");
        assert!(!b64.is_empty());
        assert_eq!(b64.len() % 4, 0);
        assert!(
            b64.bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
        );
    }

    #[test]
    fn service_task_arguments_never_invoke_vbscript() {
        let args = build_service_task_arguments(7420, Path::new(r"C:\Users\Admin\.nekohub"));
        assert!(args.starts_with("--supervise --port 7420"));
        assert!(args.contains(".nekohub"));
        assert!(!args.to_ascii_lowercase().contains(".vbs"));
    }

    #[test]
    fn progress_updates_stay_strictly_monotonic() {
        let state = Arc::new(Mutex::new(UiProgress::default()));
        update_ui(&state, "Downloading", "", Some(40));
        update_ui(&state, "Glitch", "", Some(12));
        assert_eq!(state.lock().unwrap().target_percent, Some(40));
        update_ui(&state, "Installing", "", Some(78));
        assert_eq!(state.lock().unwrap().target_percent, Some(78));
    }
}
