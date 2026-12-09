use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::Duration;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const DEFAULT_PORT: u16 = 7420;
const DEFAULT_DOWNLOAD_URL: &str =
    "https://github.com/meiiie/neko-hub/releases/latest/download/nekohub-windows-x86_64.exe";
const DEFAULT_RELAY_URL: &str = "https://nekohub.holilihu.online";

#[derive(Debug, Clone)]
pub struct SetupArgs {
    pub port: u16,
    pub local_bin: Option<PathBuf>,
    pub download_url: String,
    pub setup_key: Option<String>,
    pub relay_url: String,
    pub preview_only: bool,
    pub no_open_browser: bool,
}

impl SetupArgs {
    pub fn parse_from_env() -> Self {
        let mut out = Self {
            port: DEFAULT_PORT,
            local_bin: None,
            download_url: DEFAULT_DOWNLOAD_URL.to_string(),
            setup_key: None,
            relay_url: DEFAULT_RELAY_URL.to_string(),
            preview_only: false,
            no_open_browser: false,
        };
        let mut args = std::env::args().skip(1);
        while let Some(arg) = args.next() {
            match arg.as_str() {
                "--preview" => out.preview_only = true,
                "--no-open" => out.no_open_browser = true,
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
                "--download-url" => {
                    if let Some(v) = args.next() {
                        out.download_url = v;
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

fn run_hidden_ps(script: &str) -> Result<String, String> {
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Không thể gọi PowerShell: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if output.status.success() {
        Ok(stdout)
    } else if !stderr.is_empty() {
        Err(stderr
            .lines()
            .next()
            .unwrap_or("Lỗi không xác định")
            .to_string())
    } else {
        Err(format!(
            "Tiến trình thoát với mã {:?}",
            output.status.code()
        ))
    }
}

fn escape_ps_single(value: &str) -> String {
    value.replace('\'', "''")
}

fn find_adjacent_nekohub() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    for name in ["nekohub.exe", "nekohub-windows-x86_64.exe"] {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

pub fn run_install_pipeline(args: SetupArgs, state: Arc<Mutex<UiProgress>>) {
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
    let hub_root = PathBuf::from(&user_profile).join(".gravity-hub");
    let bin_dir = hub_root.join("bin");
    let log_dir = hub_root.join("logs");
    let dst_exe = bin_dir.join("nekohub.exe");
    let vbs_path = hub_root.join("run-server.vbs");
    let token_path = hub_root.join("auth.token");

    std::fs::create_dir_all(&bin_dir)
        .map_err(|e| format!("Không tạo được thư mục cài đặt: {e}"))?;
    std::fs::create_dir_all(&log_dir).map_err(|e| format!("Không tạo được thư mục log: {e}"))?;

    // Step 1: Gracefully stop existing NekoHub binary so atomic swap never locks
    update_ui(state, "Đang chờ cài đặt...", "", None);
    let _ = run_hidden_ps(
        "Stop-ScheduledTask -TaskName 'NekoHub-Server' -ErrorAction SilentlyContinue; \
         Stop-Process -Name 'nekohub','gravity-hub' -Force -ErrorAction SilentlyContinue; \
         Start-Sleep -Milliseconds 450",
    );

    // Step 2: Acquire nekohub.exe (local flag / adjacent bundle / GitHub latest release)
    let tmp_exe = bin_dir.join("nekohub.download.tmp.exe");
    let local_source = args.local_bin.clone().or_else(find_adjacent_nekohub);

    if let Some(src) = local_source {
        update_ui(state, "Đang cài đặt NekoHub...", "", Some(48));
        std::fs::copy(&src, &tmp_exe)
            .map_err(|e| format!("Không sao chép được từ {}: {e}", src.display()))?;
    } else {
        update_ui(state, "Đang tải NekoHub...", "", Some(14));
        let prog_file = bin_dir.join("setup.progress");
        let _ = std::fs::remove_file(&prog_file);

        // Background poller updates UI smoothly as streaming download advances
        let poller_state = Arc::clone(state);
        let poller_path = prog_file.clone();
        let stop_flag = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let stop_clone = Arc::clone(&stop_flag);
        let poller = std::thread::spawn(move || {
            while !stop_clone.load(std::sync::atomic::Ordering::Relaxed) {
                if let Ok(raw) = std::fs::read_to_string(&poller_path)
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
$req.UserAgent = 'NekoHubSetup/2.15'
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
        let _ = std::fs::remove_file(&prog_file);
        dl_res?;
    }

    let size = std::fs::metadata(&tmp_exe).map(|m| m.len()).unwrap_or(0);
    if size < 1_000_000 {
        let _ = std::fs::remove_file(&tmp_exe);
        return Err("Tệp tải về bị thiếu hoặc không hợp lệ.".to_string());
    }

    // Atomic rename-swap so an active sidecar lock never breaks installation
    if dst_exe.exists() {
        let backup = bin_dir.join("nekohub.old.exe");
        let _ = std::fs::remove_file(&backup);
        let _ = std::fs::rename(&dst_exe, &backup);
    }
    std::fs::rename(&tmp_exe, &dst_exe)
        .map_err(|e| format!("Không thể hoàn tất chép tệp nekohub.exe: {e}"))?;

    // Step 3: Optional zero-code Cloud Relay pairing
    if let Some(ref key) = args.setup_key
        && !key.trim().is_empty()
    {
        update_ui(state, "Đang kết nối NekoHub Cloud...", "", Some(68));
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
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Lỗi ghép nối Cloud Relay: {e}"))?;
        if !status.success() {
            return Err("Mã ghép nối Cloud không hợp lệ hoặc đã hết hạn.".to_string());
        }
    }

    // Step 4: Configure User PATH, silent VBS launcher, Scheduled Task & Start Menu shortcut
    update_ui(state, "Đang cài đặt NekoHub...", "", Some(78));
    let log_file = log_dir.join("nekohub.log");
    let vbs_content = build_server_vbs(&dst_exe, args.port, &log_file);
    std::fs::write(&vbs_path, vbs_content)
        .map_err(|e| format!("Không ghi được run-server.vbs: {e}"))?;

    let configure_script = format!(
        r#"
$binDir = '{bin_dir}'
$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if ($userPath -notlike "*$binDir*") {{
    $nextPath = if ([string]::IsNullOrWhiteSpace($userPath)) {{ $binDir }} else {{ "$userPath;$binDir" }}
    [Environment]::SetEnvironmentVariable('Path', $nextPath, 'User')
}}
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument '"{vbs}"'
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 0) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
try {{
    Register-ScheduledTask -TaskName 'NekoHub-Server' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
    Start-ScheduledTask -TaskName 'NekoHub-Server'
}} catch {{
    Start-Process -FilePath 'wscript.exe' -ArgumentList '"{vbs}"'
}}
$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
$lnkPath = Join-Path $startMenu 'NekoHub.lnk'
$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($lnkPath)
$sc.TargetPath = 'http://127.0.0.1:{port}/'
$sc.IconLocation = '{exe},0'
$sc.Description = 'NekoHub — by Neko Core'
$sc.Save()
"#,
        bin_dir = escape_ps_single(&bin_dir.to_string_lossy()),
        vbs = escape_ps_single(&vbs_path.to_string_lossy()),
        port = args.port,
        exe = escape_ps_single(&dst_exe.to_string_lossy()),
    );
    run_hidden_ps(&configure_script)?;

    // Step 5: Wait for local server readiness
    update_ui(state, "Đang khởi động NekoHub...", "", Some(92));
    let ready_script = format!(
        r#"
$ok = $false
for ($i = 0; $i -lt 40; $i++) {{
    Start-Sleep -Milliseconds 350
    try {{
        $r = Invoke-WebRequest -Uri 'http://127.0.0.1:{port}/healthz' -UseBasicParsing -TimeoutSec 2
        if ($r.StatusCode -eq 200) {{ $ok = $true; break }}
    }} catch {{}}
}}
if (-not $ok) {{ throw 'Máy chủ cục bộ không phản hồi trên cổng {port}.' }}
"#,
        port = args.port
    );
    run_hidden_ps(&ready_script)?;

    // Step 6: Launch NekoHub directly into the Devin-style first-run Customize welcome step
    if !args.no_open_browser {
        let target_url = build_launch_url(&token_path, args.port);
        let _ = Command::new("cmd.exe")
            .args(["/C", "start", "", &target_url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }

    Ok(())
}

fn build_server_vbs(dst_exe: &Path, port: u16, log_file: &Path) -> String {
    let exe = dst_exe.display().to_string().replace('"', "\"\"");
    let log = log_file.display().to_string().replace('"', "\"\"");
    format!(
        "Set sh = CreateObject(\"WScript.Shell\")\r\n\
         cmd = \"cmd.exe /c \"\"\"\"{exe}\"\" serve --bind 0.0.0.0:{port} >> \"\"{log}\"\" 2>&1\"\"\"\r\n\
         code = sh.Run(cmd, 0, True)\r\n\
         If code = 0 Then code = 1\r\n\
         WScript.Quit code\r\n"
    )
}

fn build_launch_url(token_path: &Path, port: u16) -> String {
    if let Ok(tok) = std::fs::read_to_string(token_path) {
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
    fn server_vbs_propagates_nonzero_exit_for_task_scheduler_restart() {
        let vbs = build_server_vbs(
            Path::new(r"C:\Users\Admin\.gravity-hub\bin\nekohub.exe"),
            7420,
            Path::new(r"C:\Users\Admin\.gravity-hub\logs\nekohub.log"),
        );
        let cmd_line = vbs.lines().nth(1).unwrap();
        // Every VBS string literal must have an even number of double quotes.
        assert_eq!(cmd_line.matches('"').count() % 2, 0);
        assert!(vbs.contains("code = sh.Run(cmd, 0, True)"));
        assert!(vbs.contains("WScript.Quit code"));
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
