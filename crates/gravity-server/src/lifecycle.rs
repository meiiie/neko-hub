use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use gravity_adapter::{discover_agy_binary, discover_harness_binary};
use gravity_protocol::ProviderKind;
use gravity_vault::VaultRoots;
use tracing_subscriber::fmt::MakeWriter;

/// `TigerStyle` explicit upper bound per log file (5 MiB, max 2 files = 10 MiB total).
pub const MAX_LOG_BYTES: u64 = 5 * 1024 * 1024;

/// Exclusive single-instance OS file lock + PID marker for a `nekohub` data directory.
/// Automatically releases the OS lock and cleans up `nekohub.pid` on drop or process exit.
pub struct InstanceLock {
    _lock_file: File,
    pid_path: PathBuf,
}

impl InstanceLock {
    pub fn acquire(data_dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(data_dir)
            .map_err(|e| format!("Không tạo được thư mục dữ liệu {}: {e}", data_dir.display()))?;

        let lock_path = data_dir.join("nekohub.lock");
        let pid_path = data_dir.join("nekohub.pid");

        let lock_file = OpenOptions::new()
            .create(true)
            .read(true)
            .write(true)
            .truncate(false)
            .open(&lock_path)
            .map_err(|e| format!("Không mở được khóa tiến trình {}: {e}", lock_path.display()))?;

        match lock_file.try_lock() {
            Ok(()) => {}
            Err(TryLockError::WouldBlock) => {
                let existing_pid =
                    read_pid(&pid_path).map_or_else(|| "không rõ".to_string(), |p| p.to_string());
                return Err(format!(
                    "NekoHub đang chạy tại {} (PID {existing_pid}). Dùng `nekohub stop` trước khi khởi động phiên bản mới.",
                    data_dir.display()
                ));
            }
            Err(TryLockError::Error(err)) => {
                return Err(format!(
                    "Lỗi khóa tiến trình {}: {err}",
                    lock_path.display()
                ));
            }
        }

        let tmp_pid = data_dir.join("nekohub.pid.tmp");
        let pid_text = format!("{}\n", std::process::id());
        if fs::write(&tmp_pid, &pid_text).is_ok() {
            let _ = fs::rename(&tmp_pid, &pid_path);
        }

        Ok(Self {
            _lock_file: lock_file,
            pid_path,
        })
    }
}

impl Drop for InstanceLock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.pid_path);
    }
}

pub fn read_pid(pid_path: &Path) -> Option<u32> {
    fs::read_to_string(pid_path)
        .ok()
        .and_then(|s| s.trim().parse::<u32>().ok())
}

/// Checks whether another process currently holds `nekohub.lock` without modifying it.
pub fn is_instance_lock_held(data_dir: &Path) -> bool {
    let lock_path = data_dir.join("nekohub.lock");
    let Ok(file) = OpenOptions::new().read(true).write(true).open(&lock_path) else {
        return false;
    };
    matches!(file.try_lock(), Err(TryLockError::WouldBlock))
}

struct RotatingLogInner {
    path: PathBuf,
    backup_path: PathBuf,
    max_bytes: u64,
    current_bytes: u64,
    file: Option<File>,
}

impl RotatingLogInner {
    fn new(path: PathBuf, max_bytes: u64) -> io::Result<Self> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let backup_path = PathBuf::from(format!("{}.1", path.display()));
        let current_bytes = fs::metadata(&path).map_or(0, |m| m.len());
        let file = OpenOptions::new().create(true).append(true).open(&path)?;
        Ok(Self {
            path,
            backup_path,
            max_bytes: max_bytes.max(1024),
            current_bytes,
            file: Some(file),
        })
    }

    fn rotate_if_needed(&mut self, incoming_len: u64) -> io::Result<()> {
        if self.current_bytes.saturating_add(incoming_len) <= self.max_bytes {
            return Ok(());
        }
        // Drop active file handle before renaming on Windows.
        self.file = None;
        let _ = fs::remove_file(&self.backup_path);
        if self.path.is_file() {
            let _ = fs::rename(&self.path, &self.backup_path);
        }
        let fresh = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&self.path)?;
        self.file = Some(fresh);
        self.current_bytes = 0;
        Ok(())
    }

    fn write_all_bytes(&mut self, buf: &[u8]) -> io::Result<()> {
        self.rotate_if_needed(buf.len() as u64)?;
        if let Some(ref mut f) = self.file {
            f.write_all(buf)?;
            self.current_bytes = self.current_bytes.saturating_add(buf.len() as u64);
        }
        Ok(())
    }

    fn flush(&mut self) -> io::Result<()> {
        if let Some(ref mut f) = self.file {
            f.flush()?;
        }
        Ok(())
    }
}

/// Thread-safe, bounded UTF-8 rotating log sink compatible with `tracing_subscriber`.
#[derive(Clone)]
pub struct RotatingLogMakeWriter {
    inner: Arc<Mutex<RotatingLogInner>>,
}

impl RotatingLogMakeWriter {
    pub fn open(path: PathBuf, max_bytes: u64) -> io::Result<Self> {
        Ok(Self {
            inner: Arc::new(Mutex::new(RotatingLogInner::new(path, max_bytes)?)),
        })
    }
}

pub struct RotatingLogGuard {
    inner: Arc<Mutex<RotatingLogInner>>,
}

impl Write for RotatingLogGuard {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if let Ok(mut guard) = self.inner.lock() {
            guard.write_all_bytes(buf)?;
        }
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        if let Ok(mut guard) = self.inner.lock() {
            guard.flush()?;
        }
        Ok(())
    }
}

impl<'a> MakeWriter<'a> for RotatingLogMakeWriter {
    type Writer = RotatingLogGuard;

    fn make_writer(&'a self) -> Self::Writer {
        RotatingLogGuard {
            inner: Arc::clone(&self.inner),
        }
    }
}

/// Cross-platform graceful shutdown signal (Ctrl+C, SIGTERM on Unix, Ctrl+Break/Close on Windows).
pub async fn shutdown_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut sigterm = signal(SignalKind::terminate()).ok();
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            () = async {
                if let Some(ref mut s) = sigterm {
                    s.recv().await;
                } else {
                    std::future::pending::<()>().await;
                }
            } => {}
        }
    }
    #[cfg(windows)]
    {
        let mut ctrl_break = tokio::signal::windows::ctrl_break().ok();
        let mut ctrl_close = tokio::signal::windows::ctrl_close().ok();
        let mut ctrl_shutdown = tokio::signal::windows::ctrl_shutdown().ok();
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            () = async {
                if let Some(ref mut s) = ctrl_break {
                    s.recv().await;
                } else {
                    std::future::pending::<()>().await;
                }
            } => {}
            () = async {
                if let Some(ref mut s) = ctrl_close {
                    s.recv().await;
                } else {
                    std::future::pending::<()>().await;
                }
            } => {}
            () = async {
                if let Some(ref mut s) = ctrl_shutdown {
                    s.recv().await;
                } else {
                    std::future::pending::<()>().await;
                }
            } => {}
        }
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}

/// Stops any running `NekoHub` daemon associated with `data_dir` (plus OS background task on Windows).
pub fn run_stop(data_dir: &Path) -> Result<String, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "foreach ($t in @('NekoHub-Server','GravityHub-Server')) { Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue }",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }

    let pid_path = data_dir.join("nekohub.pid");
    let Some(pid) = read_pid(&pid_path) else {
        return Ok("Không tìm thấy tiến trình NekoHub đang chạy.".to_string());
    };

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }

    #[cfg(unix)]
    {
        let _ = std::process::Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .status();
    }

    for _ in 0..15 {
        if !is_instance_lock_held(data_dir) {
            break;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    let _ = fs::remove_file(&pid_path);
    Ok(format!("Đã dừng NekoHub (PID {pid})."))
}

/// Unregisters background auto-start tasks & shortcuts. Preserves user state unless `purge == true`.
pub fn run_uninstall(data_dir: &Path, purge: bool) -> Result<String, String> {
    let _ = run_stop(data_dir);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let script = r"
foreach ($t in @('NekoHub-Server','GravityHub-Server')) {
    Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $t -Confirm:$false -ErrorAction SilentlyContinue
}
Get-Process -Name 'NekoHubApp','nekohub-service' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
$startLnk = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\NekoHub.lnk'
$deskLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'NekoHub.lnk'
foreach ($lnk in @($startLnk, $deskLnk)) {
    if ($lnk -and (Test-Path $lnk)) { Remove-Item -Force $lnk -ErrorAction SilentlyContinue }
}
Remove-Item -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NekoHub' -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -Path 'HKCU:\Software\Classes\nekohub' -Recurse -Force -ErrorAction SilentlyContinue
";
        let _ = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(home) = dirs::home_dir() {
            let plist = home
                .join("Library")
                .join("LaunchAgents")
                .join("online.holilihu.nekohub.plist");
            if plist.is_file() {
                let _ = std::process::Command::new("launchctl")
                    .args(["unload", &plist.to_string_lossy()])
                    .status();
                let _ = fs::remove_file(&plist);
            }
        }
    }

    #[cfg(target_os = "linux")]
    {
        let _ = std::process::Command::new("systemctl")
            .args(["--user", "disable", "--now", "nekohub.service"])
            .status();
        if let Some(home) = dirs::home_dir() {
            let unit = home
                .join(".config")
                .join("systemd")
                .join("user")
                .join("nekohub.service");
            let _ = fs::remove_file(unit);
        }
    }

    let _ = fs::remove_file(data_dir.join("run-server.vbs"));
    if purge {
        let _ = fs::remove_dir_all(data_dir);
        return Ok(format!(
            "Đã gỡ hoàn toàn dịch vụ NekoHub và xóa dữ liệu tại {}.",
            data_dir.display()
        ));
    }

    Ok(format!(
        "Đã gỡ dịch vụ nền NekoHub (giữ lại cấu hình/token tại {}; thêm `--purge` để xóa sạch).",
        data_dir.display()
    ))
}

/// Runs a structured read-only diagnostics check suitable for support and CI smoke checks.
pub async fn run_doctor(data_dir: &Path, port: u16, agy_bin: Option<&Path>) -> serde_json::Value {
    let pid_path = data_dir.join("nekohub.pid");
    let pid = read_pid(&pid_path);
    let lock_active = is_instance_lock_held(data_dir);
    let log_file = data_dir.join("logs").join("nekohub.log");
    let log_bytes = fs::metadata(&log_file).map_or(0, |m| m.len());
    let token_present = data_dir.join("auth.token").is_file();
    let relay_configured = data_dir.join("relay.json").is_file();
    let legacy_dir_exists =
        dirs::home_dir().is_some_and(|h| h.join(gravity_protocol::LEGACY_HUB_DIR_NAME).is_dir());

    let health_url = format!("http://127.0.0.1:{port}/healthz");
    let local_health_ok = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(2))
        .build()
        .ok()
        .map(|client| async move {
            client
                .get(&health_url)
                .send()
                .await
                .is_ok_and(|r| r.status().is_success())
        });
    let health_ok = match local_health_ok {
        Some(fut) => fut.await,
        None => false,
    };

    let vault = VaultRoots::discover_default();
    serde_json::json!({
        "brand": "NekoHub",
        "version": env!("CARGO_PKG_VERSION"),
        "dataDir": data_dir,
        "legacyDirPresent": legacy_dir_exists,
        "tokenPresent": token_present,
        "relayConfigured": relay_configured,
        "lockActive": lock_active,
        "pid": pid,
        "port": port,
        "localHealthOk": health_ok,
        "logFile": log_file,
        "logBytes": log_bytes,
        "harnesses": {
            "antigravity": discover_agy_binary(agy_bin),
            "claudeCode": discover_harness_binary(ProviderKind::ClaudeCode, None),
            "codex": discover_harness_binary(ProviderKind::Codex, None),
            "openCode": discover_harness_binary(ProviderKind::OpenCode, None),
            "nekoCore": discover_harness_binary(ProviderKind::NekoCore, None),
        },
        "vault": {
            "appRoot": vault.as_ref().map(|v| &v.app_root),
            "cliRoot": vault.as_ref().map(|v| &v.cli_root),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn fresh_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("nekohub-lifecycle-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn instance_lock_prevents_duplicate_holder_and_releases_on_drop() {
        let dir = fresh_dir("lock");
        let guard = InstanceLock::acquire(&dir).expect("first lock succeeds");
        assert!(dir.join("nekohub.pid").is_file());

        let second = InstanceLock::acquire(&dir);
        assert!(second.is_err(), "second concurrent lock must fail");

        drop(guard);
        assert!(!dir.join("nekohub.pid").exists());

        let third = InstanceLock::acquire(&dir);
        assert!(third.is_ok(), "lock must be re-acquirable after drop");
        drop(third);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rotating_log_writer_rotates_cleanly_at_bound() {
        let dir = fresh_dir("log");
        let log_path = dir.join("nekohub.log");
        let writer = RotatingLogMakeWriter::open(log_path.clone(), 1024).unwrap();

        {
            let mut w = writer.make_writer();
            let chunk = vec![b'a'; 700];
            w.write_all(&chunk).unwrap();
            w.write_all(&chunk).unwrap();
            w.flush().unwrap();
        }

        let backup = PathBuf::from(format!("{}.1", log_path.display()));
        assert!(backup.is_file(), "rotated backup .1 file must exist");
        assert_eq!(fs::metadata(&backup).unwrap().len(), 700);
        assert_eq!(fs::metadata(&log_path).unwrap().len(), 700);
        let _ = fs::remove_dir_all(&dir);
    }
}
