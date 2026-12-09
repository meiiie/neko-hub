use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::Json;
use axum::extract::{Multipart, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use chrono::Utc;
use idevice::IdeviceService;
use idevice::amfi::AmfiClient;
use idevice::installation_proxy::InstallationProxyClient;
use idevice::lockdown::LockdownClient;
use idevice::provider::IdeviceProvider;
use idevice::usbmuxd::{Connection as UsbmuxdConnKind, UsbmuxdAddr, UsbmuxdConnection};
use isideload::anisette::remote_v3::RemoteV3AnisetteProvider;
use isideload::auth::apple_account::{
    AppleAccount, TrustedNumber, TwoFactorCallbackParams, TwoFactorCallbackResponse,
};
use isideload::dev::developer_session::DeveloperSession;
use isideload::sideload::builder::{
    ExtensionsBehavior, ExtensionsBehaviorSelection, MaxCertsBehavior,
};
use isideload::sideload::{SideloaderBuilder, TeamSelection};
use isideload::util::callbacks::{ExtensionsBehaviorCallbackBox, MaxCertsCallbackBox};
use isideload::util::keyring_storage::KeyringStorage;
use isideload::util::storage::SideloadingStorage;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use tokio::sync::{Mutex, RwLock, oneshot};
use tracing::{info, warn};

use crate::AppState;

const MIN_IPA_BYTES: usize = 300 * 1024;
const MAX_IPA_BYTES: usize = 120 * 1024 * 1024;
const DEFAULT_IOS_RELEASE_REPO: &str = "meiiie/neko-hub";
const PUBLIC_IPA_ASSET_NAME: &str = "NekoHub-unsigned.ipa";
const GRAVITYHUB_BUNDLE_PREFIX: &str = "local.gravityhub.remote";
const APPLE_ACCOUNT_KEYRING_SERVICE: &str = "gravityhub-apple-account";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedAppleAccount {
    pub email: String,
    #[serde(default)]
    pub display_name: Option<String>,
    pub saved_at: String,
    #[serde(default)]
    pub last_signed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectedIosDevice {
    pub udid: String,
    pub name: String,
    pub ios_version: Option<String>,
    pub product_type: Option<String>,
    pub connection_type: String,
    pub paired: bool,
    pub developer_mode: Option<bool>,
    pub installed_version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalIpaInfo {
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub sha256_short: String,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TwoFactorPromptView {
    pub sms: bool,
    pub unknown: bool,
    pub last_error: Option<String>,
    pub selected_number_id: Option<u32>,
    pub numbers: Vec<TrustedNumber>,
}

impl From<TwoFactorCallbackParams> for TwoFactorPromptView {
    fn from(p: TwoFactorCallbackParams) -> Self {
        let friendly_last_error = p
            .last_error
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .map(|raw| classify_ios_error(raw, false).summary);
        Self {
            sms: p.sms,
            unknown: p.unknown,
            last_error: friendly_last_error,
            selected_number_id: p.selected_number_id,
            numbers: p.numbers,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallStepView {
    pub id: String,
    pub label: String,
    pub status: String,
    pub detail: Option<String>,
}

fn default_install_steps() -> Vec<InstallStepView> {
    vec![
        InstallStepView {
            id: "device".to_string(),
            label: "Kiểm tra iPhone & kết nối USB".to_string(),
            status: "todo".to_string(),
            detail: None,
        },
        InstallStepView {
            id: "devmode".to_string(),
            label: "Chế độ nhà phát triển (Developer Mode)".to_string(),
            status: "todo".to_string(),
            detail: None,
        },
        InstallStepView {
            id: "account".to_string(),
            label: "Đăng nhập Apple ID & xác thực 2FA".to_string(),
            status: "todo".to_string(),
            detail: None,
        },
        InstallStepView {
            id: "sign".to_string(),
            label: "Tạo chứng chỉ & ký NekoHub.ipa".to_string(),
            status: "todo".to_string(),
            detail: None,
        },
        InstallStepView {
            id: "install".to_string(),
            label: "Cài đặt qua USB & xác minh trên máy".to_string(),
            status: "todo".to_string(),
            detail: None,
        },
    ]
}

fn login_only_steps() -> Vec<InstallStepView> {
    vec![InstallStepView {
        id: "account".to_string(),
        label: "Đăng nhập Apple ID & xác thực 2FA".to_string(),
        status: "running".to_string(),
        detail: Some("Đang kết nối Apple...".to_string()),
    }]
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IosInstallJobSnapshot {
    pub kind: String,
    pub phase: String,
    pub progress_pct: u8,
    pub message: String,
    pub device_udid: Option<String>,
    pub device_name: Option<String>,
    pub installed_version: Option<String>,
    pub devmode_needs_manual_toggle: bool,
    pub steps: Vec<InstallStepView>,
    pub two_factor: Option<TwoFactorPromptView>,
    pub error_code: Option<String>,
    pub error: Option<String>,
    pub error_hint: Option<String>,
    pub error_detail: Option<String>,
    pub updated_at: String,
}

impl Default for IosInstallJobSnapshot {
    fn default() -> Self {
        Self {
            kind: "install".to_string(),
            phase: "idle".to_string(),
            progress_pct: 0,
            message: String::new(),
            device_udid: None,
            device_name: None,
            installed_version: None,
            devmode_needs_manual_toggle: false,
            steps: default_install_steps(),
            two_factor: None,
            error_code: None,
            error: None,
            error_hint: None,
            error_detail: None,
            updated_at: Utc::now().to_rfc3339(),
        }
    }
}

#[derive(Clone)]
pub struct IosInstallerState {
    data_dir: PathBuf,
    job: Arc<RwLock<IosInstallJobSnapshot>>,
    saved_account: Arc<RwLock<Option<SavedAppleAccount>>>,
    pending_2fa: Arc<Mutex<Option<oneshot::Sender<TwoFactorCallbackResponse>>>>,
    active_lock: Arc<Mutex<bool>>,
}

impl IosInstallerState {
    pub fn new(data_dir: PathBuf) -> Self {
        let initial_account =
            load_saved_account_meta(&data_dir.join("ios").join("apple-account.json"));
        Self {
            data_dir,
            job: Arc::new(RwLock::new(IosInstallJobSnapshot::default())),
            saved_account: Arc::new(RwLock::new(initial_account)),
            pending_2fa: Arc::new(Mutex::new(None)),
            active_lock: Arc::new(Mutex::new(false)),
        }
    }

    pub fn ipa_storage_path(&self) -> PathBuf {
        self.data_dir.join("ios").join("GravityHub.ipa")
    }

    pub fn account_meta_path(&self) -> PathBuf {
        self.data_dir.join("ios").join("apple-account.json")
    }

    pub async fn saved_account(&self) -> Option<SavedAppleAccount> {
        self.saved_account.read().await.clone()
    }

    pub async fn save_account_credentials(
        &self,
        email: &str,
        display_name: Option<String>,
        password: &str,
    ) -> Result<SavedAppleAccount, String> {
        let normalized = normalize_apple_email(email);
        if normalized.is_empty() {
            return Err("Email Apple ID không hợp lệ.".to_string());
        }

        let prev_email = self
            .saved_account
            .read()
            .await
            .as_ref()
            .map(|a| normalize_apple_email(&a.email));
        let prev_last_signed = self
            .saved_account
            .read()
            .await
            .as_ref()
            .filter(|a| normalize_apple_email(&a.email) == normalized)
            .and_then(|a| a.last_signed_at.clone());

        let keyring = KeyringStorage::new(APPLE_ACCOUNT_KEYRING_SERVICE.to_string());
        keyring
            .store(&normalized, password)
            .map_err(|e| format!("Không lưu được mật khẩu vào trình quản lý khóa hệ thống: {e}"))?;

        if let Some(old_email) = prev_email
            && old_email != normalized
        {
            let _ = keyring.delete(&old_email);
        }

        let meta = SavedAppleAccount {
            email: email.trim().to_string(),
            display_name: display_name
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            saved_at: Utc::now().to_rfc3339(),
            last_signed_at: prev_last_signed,
        };
        write_saved_account_meta(&self.account_meta_path(), &meta)?;
        *self.saved_account.write().await = Some(meta.clone());
        Ok(meta)
    }

    pub fn retrieve_saved_password(&self, email: &str) -> Result<Option<String>, String> {
        let normalized = normalize_apple_email(email);
        if normalized.is_empty() {
            return Ok(None);
        }
        let keyring = KeyringStorage::new(APPLE_ACCOUNT_KEYRING_SERVICE.to_string());
        keyring
            .retrieve(&normalized)
            .map_err(|e| format!("Không đọc được mật khẩu đã lưu từ hệ thống: {e}"))
    }

    pub async fn record_successful_sign(&self, email: &str) {
        let normalized = normalize_apple_email(email);
        let updated = {
            let mut g = self.saved_account.write().await;
            if let Some(acc) = g.as_mut()
                && normalize_apple_email(&acc.email) == normalized
            {
                acc.last_signed_at = Some(Utc::now().to_rfc3339());
                Some(acc.clone())
            } else {
                None
            }
        };
        if let Some(meta) = updated {
            let _ = write_saved_account_meta(&self.account_meta_path(), &meta);
        }
    }

    pub async fn clear_saved_account(&self) -> Result<(), String> {
        let prev = self.saved_account.write().await.take();
        if let Some(acc) = prev {
            let keyring = KeyringStorage::new(APPLE_ACCOUNT_KEYRING_SERVICE.to_string());
            let _ = keyring.delete(&normalize_apple_email(&acc.email));
        }
        let path = self.account_meta_path();
        if path.exists() {
            std::fs::remove_file(&path)
                .map_err(|e| format!("Không xóa được thông tin tài khoản đã lưu: {e}"))?;
        }
        Ok(())
    }

    pub async fn snapshot(&self) -> IosInstallJobSnapshot {
        self.job.read().await.clone()
    }

    async fn update_step(&self, step_id: &str, status: &str, detail: Option<String>) {
        let mut g = self.job.write().await;
        if let Some(step) = g.steps.iter_mut().find(|s| s.id == step_id) {
            step.status = status.to_string();
            step.detail = detail;
        }
        g.updated_at = Utc::now().to_rfc3339();
    }

    async fn set_job(
        &self,
        phase: &str,
        progress_pct: u8,
        message: impl Into<String>,
        two_factor: Option<TwoFactorPromptView>,
        error: Option<FriendlyIosError>,
    ) {
        let mut g = self.job.write().await;
        g.phase = phase.to_string();
        g.progress_pct = progress_pct;
        g.message = message.into();
        g.two_factor = two_factor;
        if let Some(err) = error {
            g.error_code = Some(err.code.to_string());
            g.error = Some(err.summary);
            g.error_hint = err.hint;
            g.error_detail = if err.technical.is_empty() {
                None
            } else {
                Some(err.technical)
            };
        } else {
            g.error_code = None;
            g.error = None;
            g.error_hint = None;
            g.error_detail = None;
        }
        g.updated_at = Utc::now().to_rfc3339();
    }

    pub fn find_local_ipa(&self) -> Option<LocalIpaInfo> {
        let mut candidates = vec![self.ipa_storage_path()];
        if let Ok(cwd) = std::env::current_dir() {
            candidates.push(
                cwd.join(".local")
                    .join("ios-release")
                    .join("GravityHub.ipa"),
            );
        }
        if let Some(dl) = dirs::download_dir() {
            candidates.push(dl.join("GravityHub.ipa"));
        }

        for path in candidates {
            if let Ok(meta) = std::fs::metadata(&path)
                && meta.is_file()
                && meta.len() > 1024
            {
                let sha256_short = compute_sha256_prefix(&path).unwrap_or_default();
                let updated_at = meta.modified().ok().map(|t| {
                    let dt: chrono::DateTime<Utc> = t.into();
                    dt.to_rfc3339()
                });
                let file_name = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("GravityHub.ipa")
                    .to_string();
                return Some(LocalIpaInfo {
                    path: path.to_string_lossy().to_string(),
                    file_name,
                    size_bytes: meta.len(),
                    sha256_short,
                    updated_at,
                });
            }
        }
        None
    }
}

fn compute_sha256_prefix(path: &Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let digest = hex::encode(hasher.finalize());
    Some(digest.chars().take(12).collect())
}

async fn query_developer_mode(provider: &impl IdeviceProvider) -> Option<bool> {
    let Ok(Ok(mut amfi)) =
        tokio::time::timeout(Duration::from_secs(2), AmfiClient::connect(provider)).await
    else {
        return None;
    };
    tokio::time::timeout(Duration::from_secs(2), amfi.get_developer_mode_status())
        .await
        .ok()
        .and_then(Result::ok)
}

async fn query_installed_gravityhub_version(provider: &impl IdeviceProvider) -> Option<String> {
    let Ok(Ok(mut proxy)) = tokio::time::timeout(
        Duration::from_secs(2),
        InstallationProxyClient::connect(provider),
    )
    .await
    else {
        return None;
    };
    let Ok(Ok(apps)) =
        tokio::time::timeout(Duration::from_secs(3), proxy.get_apps(Some("User"), None)).await
    else {
        return None;
    };
    for (bundle_id, info) in apps {
        if bundle_id == GRAVITYHUB_BUNDLE_PREFIX
            || bundle_id.starts_with(&format!("{GRAVITYHUB_BUNDLE_PREFIX}."))
        {
            let ver = info
                .as_dictionary()
                .and_then(|d| d.get("CFBundleShortVersionString"))
                .and_then(|v| v.as_string())
                .unwrap_or("0.1.0");
            return Some(ver.to_string());
        }
    }
    None
}

async fn probe_connected_devices() -> (bool, Vec<ConnectedIosDevice>) {
    let conn_res = tokio::time::timeout(Duration::from_secs(2), UsbmuxdConnection::default()).await;
    let Ok(Ok(mut usbmuxd)) = conn_res else {
        return (false, Vec::new());
    };
    let devs_res = tokio::time::timeout(Duration::from_secs(2), usbmuxd.get_devices()).await;
    let Ok(Ok(devs)) = devs_res else {
        return (true, Vec::new());
    };

    let Ok(addr) = UsbmuxdAddr::from_env_var() else {
        return (true, Vec::new());
    };

    let mut out = Vec::with_capacity(devs.len());
    for dev in devs {
        let conn_type = match dev.connection_type {
            UsbmuxdConnKind::Usb => "usb",
            UsbmuxdConnKind::Network(_) => "wifi",
            UsbmuxdConnKind::Unknown(_) => "other",
        }
        .to_string();

        let provider = dev.to_provider(addr.clone(), "gravityhub-probe");
        let mut name = format!("iOS ({})", &dev.udid[..dev.udid.len().min(8)]);
        let mut ios_version = None;
        let mut product_type = None;
        let mut paired = false;

        if let Ok(Ok(mut lockdown)) =
            tokio::time::timeout(Duration::from_secs(2), LockdownClient::connect(&provider)).await
        {
            if let Ok(Ok(pairing)) =
                tokio::time::timeout(Duration::from_secs(2), provider.get_pairing_file()).await
                && tokio::time::timeout(Duration::from_secs(2), lockdown.start_session(&pairing))
                    .await
                    .is_ok_and(|r| r.is_ok())
            {
                paired = true;
            }
            if let Ok(Ok(val)) = tokio::time::timeout(
                Duration::from_secs(1),
                lockdown.get_value(Some("DeviceName"), None),
            )
            .await
                && let Some(s) = val.as_string()
                && !s.trim().is_empty()
            {
                name = s.to_string();
            }
            if let Ok(Ok(val)) = tokio::time::timeout(
                Duration::from_secs(1),
                lockdown.get_value(Some("ProductVersion"), None),
            )
            .await
                && let Some(s) = val.as_string()
            {
                ios_version = Some(s.to_string());
            }
            if let Ok(Ok(val)) = tokio::time::timeout(
                Duration::from_secs(1),
                lockdown.get_value(Some("ProductType"), None),
            )
            .await
                && let Some(s) = val.as_string()
            {
                product_type = Some(s.to_string());
            }
        }

        let (developer_mode, installed_version) = if paired {
            tokio::join!(
                query_developer_mode(&provider),
                query_installed_gravityhub_version(&provider)
            )
        } else {
            (None, None)
        };

        // Deduplicate USB + Wi-Fi entries for the same UDID, preferring USB
        if let Some(existing) = out
            .iter_mut()
            .find(|d: &&mut ConnectedIosDevice| d.udid == dev.udid)
        {
            if conn_type == "usb" {
                existing.connection_type = conn_type;
                existing.paired = existing.paired || paired;
                if existing.ios_version.is_none() {
                    existing.ios_version = ios_version;
                }
                if existing.developer_mode.is_none() {
                    existing.developer_mode = developer_mode;
                }
                if existing.installed_version.is_none() {
                    existing.installed_version = installed_version;
                }
            }
        } else {
            out.push(ConnectedIosDevice {
                udid: dev.udid,
                name,
                ios_version,
                product_type,
                connection_type: conn_type,
                paired,
                developer_mode,
                installed_version,
            });
        }
    }

    (true, out)
}

fn normalize_apple_email(email: &str) -> String {
    email.trim().to_ascii_lowercase()
}

fn load_saved_account_meta(path: &Path) -> Option<SavedAppleAccount> {
    let raw = std::fs::read_to_string(path).ok()?;
    let meta: SavedAppleAccount = serde_json::from_str(&raw).ok()?;
    if meta.email.trim().is_empty() {
        return None;
    }
    Some(meta)
}

fn write_saved_account_meta(path: &Path, meta: &SavedAppleAccount) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Không tạo được thư mục cấu hình iOS: {e}"))?;
    }
    let json = serde_json::to_string_pretty(meta)
        .map_err(|e| format!("Không tuần tự hóa được thông tin tài khoản: {e}"))?;
    std::fs::write(path, json).map_err(|e| format!("Không lưu được thông tin tài khoản iOS: {e}"))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FriendlyIosError {
    pub code: &'static str,
    pub summary: String,
    pub hint: Option<String>,
    pub step_detail: String,
    pub technical: String,
}

fn looks_like_source_location(line: &str) -> bool {
    let lower = line.to_ascii_lowercase();
    lower.contains(".cargo\\registry")
        || lower.contains(".cargo/registry")
        || lower.contains("\\src\\")
        || lower.contains("/src/")
        || (lower.contains(".rs:") && !lower.contains("http"))
}

pub(crate) fn sanitize_technical_error(raw: &str) -> String {
    let mut parts: Vec<String> = Vec::new();
    for raw_line in raw.lines() {
        for segment in raw_line.split(['|', '╰', '├', '│', '└']) {
            let trimmed = segment
                .trim()
                .trim_start_matches(['•', '─', '┌', ' '])
                .trim();
            if trimmed.is_empty() || looks_like_source_location(trimmed) {
                continue;
            }
            if parts.last().is_some_and(|prev| prev == trimmed) {
                continue;
            }
            parts.push(trimmed.to_string());
        }
    }
    let joined = parts.join(" · ");
    let mut out = if joined.is_empty() {
        "Internal error".to_string()
    } else {
        joined
    };
    if out.chars().count() > 320 {
        out = out.chars().take(317).collect::<String>() + "...";
    }
    out
}

pub(crate) fn classify_ios_error(raw: &str, used_saved_account: bool) -> FriendlyIosError {
    let lower = raw.to_ascii_lowercase();
    let technical = sanitize_technical_error(raw);

    if lower.contains("saved_password_missing") {
        return FriendlyIosError {
            code: "saved_password_missing",
            summary: "Không tìm thấy mật khẩu đã lưu trong trình quản lý khóa máy tính."
                .to_string(),
            hint: Some("Hãy nhập lại mật khẩu Apple ID để lưu lại an toàn.".to_string()),
            step_detail: "Thiếu mật khẩu đã lưu".to_string(),
            technical,
        };
    }

    if lower.contains("-22406")
        || lower.contains("-20101")
        || lower.contains("enter the correct password")
        || lower.contains("invalid apple id")
        || lower.contains("wrong password")
        || lower.contains("incorrect password")
        || lower.contains("apple id or password was incorrect")
        || lower.contains("password is incorrect")
    {
        if used_saved_account {
            return FriendlyIosError {
                code: "saved_password_invalid",
                summary: "Mật khẩu Apple ID đã lưu không còn đúng.".to_string(),
                hint: Some(
                    "Có thể bạn vừa đổi mật khẩu Apple ID. Hãy nhập mật khẩu mới để cập nhật lại."
                        .to_string(),
                ),
                step_detail: "Cần cập nhật mật khẩu".to_string(),
                technical,
            };
        }
        return FriendlyIosError {
            code: "wrong_password",
            summary: "Email hoặc mật khẩu Apple ID chưa đúng.".to_string(),
            hint: Some(
                "Kiểm tra lại phím Caps Lock, gõ lại mật khẩu chính xác rồi thử lại.".to_string(),
            ),
            step_detail: "Sai mật khẩu".to_string(),
            technical,
        };
    }

    if lower.contains("-22421")
        || lower.contains("-20209")
        || lower.contains("account has been locked")
        || lower.contains("locked for security")
        || lower.contains("account is disabled")
        || lower.contains("iforgot")
        || lower.contains("additional authentication required")
    {
        return FriendlyIosError {
            code: "account_locked",
            summary: "Apple đang tạm khóa hoặc yêu cầu xác minh bảo mật tài khoản này.".to_string(),
            hint: Some(
                "Mở iforgot.apple.com hoặc đăng nhập trên iPhone để mở khóa tài khoản, sau đó thử lại."
                    .to_string(),
            ),
            step_detail: "Tài khoản cần mở khóa".to_string(),
            technical,
        };
    }

    if lower.contains("-22411")
        || lower.contains("too many")
        || lower.contains("rate limit")
        || lower.contains("429")
        || lower.contains("try again later")
        || lower.contains("cooldown")
    {
        return FriendlyIosError {
            code: "rate_limited",
            summary: "Apple tạm giới hạn do thử đăng nhập hoặc gửi mã quá nhiều lần.".to_string(),
            hint: Some("Đợi vài phút rồi thử lại để tránh bị khóa tạm thời.".to_string()),
            step_detail: "Thử quá nhiều lần".to_string(),
            technical,
        };
    }

    if lower.contains("aborted")
        || lower.contains("cancelled")
        || lower.contains("canceled")
        || lower.contains("no 2fa code")
        || lower.contains("no 2fa method")
    {
        return FriendlyIosError {
            code: "cancelled",
            summary: "Đã hủy tiến trình đăng nhập / cài đặt.".to_string(),
            hint: None,
            step_detail: "Đã hủy".to_string(),
            technical,
        };
    }

    if lower.contains("-21669")
        || lower.contains("verification code")
        || lower.contains("security code")
        || lower.contains("2fa")
        || lower.contains("two-factor")
    {
        return FriendlyIosError {
            code: "two_factor_invalid",
            summary: "Mã xác thực 2 lớp chưa đúng hoặc đã hết hạn.".to_string(),
            hint: Some("Bấm Gửi lại mã và nhập mã 6 số mới nhất hiện trên iPhone.".to_string()),
            step_detail: "Lỗi mã 2FA".to_string(),
            technical,
        };
    }

    if lower.contains("7461")
        || lower.contains("license agreement")
        || lower.contains("developer agreement")
        || lower.contains("accept the terms")
    {
        return FriendlyIosError {
            code: "apple_terms_required",
            summary: "Apple yêu cầu chấp nhận điều khoản nhà phát triển cho tài khoản này."
                .to_string(),
            hint: Some(
                "Mở developer.apple.com/account, đăng nhập và bấm đồng ý điều khoản rồi thử lại."
                    .to_string(),
            ),
            step_detail: "Cần đồng ý điều khoản".to_string(),
            technical,
        };
    }

    if lower.contains("36607")
        || lower.contains("maximum number of apps")
        || lower.contains("3 apps")
        || lower.contains("free development profiles")
    {
        return FriendlyIosError {
            code: "max_apps_limit",
            summary: "Apple ID miễn phí chỉ cho phép cài tối đa 3 ứng dụng tự ký cùng lúc."
                .to_string(),
            hint: Some("Gỡ bớt 1 ứng dụng sideload khác trên iPhone rồi bấm thử lại.".to_string()),
            step_detail: "Đạt giới hạn 3 app".to_string(),
            technical,
        };
    }

    if lower.contains("7418")
        || lower.contains("maximum number of app id")
        || lower.contains("10 app id")
    {
        return FriendlyIosError {
            code: "max_app_ids_limit",
            summary: "Apple ID miễn phí đã dùng hết hạn mức 10 App ID trong 7 ngày.".to_string(),
            hint: Some("Đợi qua chu kỳ 7 ngày hoặc đổi sang một Apple ID khác.".to_string()),
            step_detail: "Hết hạn mức App ID".to_string(),
            technical,
        };
    }

    if lower.contains("7460") || lower.contains("maximum number of certificates") {
        return FriendlyIosError {
            code: "max_certs_limit",
            summary: "Tài khoản Apple đã đạt tối đa số chứng chỉ ký đồng thời.".to_string(),
            hint: Some(
                "Thử lại để tự động thu hồi chứng chỉ cũ, hoặc chuyển sang Apple ID khác."
                    .to_string(),
            ),
            step_detail: "Đầy chứng chỉ ký".to_string(),
            technical,
        };
    }

    if lower.contains("developer mode") {
        return FriendlyIosError {
            code: "developer_mode_off",
            summary: "iPhone chưa bật Chế độ nhà phát triển (Developer Mode).".to_string(),
            hint: Some(
                "Trên iPhone: Cài đặt → Quyền riêng tư & Bảo mật → Chế độ nhà phát triển → Bật."
                    .to_string(),
            ),
            step_detail: "Chưa bật Dev Mode".to_string(),
            technical,
        };
    }

    if lower.contains("pairing")
        || lower.contains("trust")
        || lower.contains("lockdown")
        || lower.contains("passcode")
        || lower.contains("passwordprotected")
        || lower.contains("invalidhostid")
    {
        return FriendlyIosError {
            code: "device_untrusted",
            summary: "iPhone đang khóa màn hình hoặc chưa tin cậy máy tính này.".to_string(),
            hint: Some(
                "Mở khóa iPhone, chọn 'Tin cậy máy tính này' khi được hỏi rồi thử lại.".to_string(),
            ),
            step_detail: "Chưa tin cậy máy tính".to_string(),
            technical,
        };
    }

    if lower.contains("usbmux")
        || lower.contains("no device")
        || lower.contains("rút cáp")
        || lower.contains("disconnected")
    {
        return FriendlyIosError {
            code: "device_disconnected",
            summary: "Không kết nối được tới iPhone qua cáp USB.".to_string(),
            hint: Some(
                "Kiểm tra lại cáp USB, mở khóa iPhone và đảm bảo Apple Devices đang chạy trên Windows."
                    .to_string(),
            ),
            step_detail: "Mất kết nối USB".to_string(),
            technical,
        };
    }

    if lower.contains("anisette")
        || lower.contains("timed out")
        || lower.contains("timeout")
        || lower.contains("reqwest")
        || lower.contains("connection refused")
        || lower.contains("connection reset")
        || lower.contains("dns")
    {
        return FriendlyIosError {
            code: "network_error",
            summary: "Không kết nối được tới máy chủ xác thực Apple.".to_string(),
            hint: Some(
                "Kiểm tra kết nối Internet (hoặc tạm tắt VPN/proxy) rồi thử lại.".to_string(),
            ),
            step_detail: "Lỗi kết nối mạng".to_string(),
            technical,
        };
    }

    FriendlyIosError {
        code: "unknown",
        summary: "Không thể hoàn tất quá trình xác thực hoặc cài đặt.".to_string(),
        hint: Some(
            "Thử lại lần nữa hoặc mở mục Chi tiết kỹ thuật bên dưới để kiểm tra nguyên nhân."
                .to_string(),
        ),
        step_detail: "Thất bại".to_string(),
        technical,
    }
}

pub(crate) async fn api_ios_status(State(state): State<AppState>) -> impl IntoResponse {
    let (usbmuxd_available, devices) = probe_connected_devices().await;
    let ipa = state.ios_installer.find_local_ipa();
    let job = state.ios_installer.snapshot().await;
    let saved_account = state.ios_installer.saved_account().await;
    Json(json!({
        "usbmuxdAvailable": usbmuxd_available,
        "devices": devices,
        "ipa": ipa,
        "job": job,
        "savedAccount": saved_account,
    }))
}

pub(crate) async fn api_ios_account_logout(State(state): State<AppState>) -> Response {
    match state.ios_installer.clear_saved_account().await {
        Ok(()) => Json(json!({ "ok": true, "savedAccount": null })).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err })),
        )
            .into_response(),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AccountLoginBody {
    apple_id: String,
    password: String,
}

pub(crate) async fn api_ios_account_login(
    State(state): State<AppState>,
    Json(body): Json<AccountLoginBody>,
) -> Response {
    let apple_id = body.apple_id.trim().to_string();
    let password = body.password;
    if apple_id.is_empty() || password.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Vui lòng nhập đầy đủ email Apple ID và mật khẩu." })),
        )
            .into_response();
    }

    let installer = state.ios_installer.clone();
    {
        let mut active = installer.active_lock.lock().await;
        if *active {
            return (
                StatusCode::CONFLICT,
                Json(
                    json!({ "error": "Đang có một tiến trình Apple ID / cài đặt iOS đang chạy." }),
                ),
            )
                .into_response();
        }
        *active = true;
    }

    {
        let mut g = installer.job.write().await;
        *g = IosInstallJobSnapshot {
            kind: "login".to_string(),
            phase: "authenticating".to_string(),
            progress_pct: 20,
            message: "Đang đăng nhập Apple ID...".to_string(),
            device_udid: None,
            device_name: None,
            installed_version: None,
            devmode_needs_manual_toggle: false,
            steps: login_only_steps(),
            two_factor: None,
            error_code: None,
            error: None,
            error_hint: None,
            error_detail: None,
            updated_at: Utc::now().to_rfc3339(),
        };
    }

    tokio::spawn(async move {
        let res = run_apple_login_and_save(installer.clone(), apple_id, password).await;
        match res {
            Ok(saved) => {
                installer
                    .set_job(
                        "done",
                        100,
                        format!(
                            "Đã đăng nhập và lưu tài khoản {} an toàn trên máy này.",
                            saved.email
                        ),
                        None,
                        None,
                    )
                    .await;
            }
            Err(err_text) => {
                warn!("Apple ID login-only failed: {err_text}");
                let friendly = classify_ios_error(&err_text, false);
                {
                    let mut g = installer.job.write().await;
                    for step in &mut g.steps {
                        if step.status == "running" || step.status == "waiting" {
                            step.status = "error".to_string();
                            step.detail = Some(friendly.step_detail.clone());
                        }
                    }
                }
                installer
                    .set_job(
                        "error",
                        0,
                        "Đăng nhập Apple ID chưa thành công",
                        None,
                        Some(friendly),
                    )
                    .await;
            }
        }
        *installer.pending_2fa.lock().await = None;
        *installer.active_lock.lock().await = false;
    });

    (
        StatusCode::ACCEPTED,
        Json(json!({ "ok": true, "job": state.ios_installer.snapshot().await })),
    )
        .into_response()
}

async fn authenticate_apple_account(
    installer: &IosInstallerState,
    apple_id: &str,
    password: &str,
) -> Result<AppleAccount, String> {
    let anisette = RemoteV3AnisetteProvider::default()
        .map_err(|e| format!("anisette init failed: {e}"))?
        .set_serial_number("2".to_string());

    let inst_for_2fa = installer.clone();
    let two_factor_cb = move |params: TwoFactorCallbackParams| {
        let inst = inst_for_2fa.clone();
        async move {
            let (tx, rx) = oneshot::channel::<TwoFactorCallbackResponse>();
            *inst.pending_2fa.lock().await = Some(tx);
            let msg = if params.sms {
                "Apple đã gửi mã xác thực 6 số qua SMS."
            } else {
                "Apple đã gửi mã xác thực 6 số tới iPhone/iPad tin cậy của bạn."
            };
            inst.update_step("account", "waiting", Some("Chờ nhập mã 2FA".into()))
                .await;
            inst.set_job("waiting_2fa", 24, msg, Some(params.into()), None)
                .await;

            match rx.await {
                Ok(choice) => {
                    inst.update_step("account", "running", Some("Đang xác minh mã 2FA...".into()))
                        .await;
                    inst.set_job(
                        "authenticating",
                        30,
                        "Đang xác minh mã 2FA với Apple...",
                        None,
                        None,
                    )
                    .await;
                    Ok(choice)
                }
                Err(_) => Ok(TwoFactorCallbackResponse::Abort),
            }
        }
    };

    AppleAccount::builder(apple_id)
        .anisette_provider(anisette)
        .login(password, two_factor_cb)
        .await
        .map_err(|e| format!("{e}"))
}

fn extract_apple_display_name(account: &AppleAccount) -> Option<String> {
    let (first, last) = account.get_name().ok()?;
    let full = format!("{} {}", first.trim(), last.trim())
        .trim()
        .to_string();
    if full.is_empty() { None } else { Some(full) }
}

async fn run_apple_login_and_save(
    installer: IosInstallerState,
    apple_id: String,
    password: String,
) -> Result<SavedAppleAccount, String> {
    installer
        .update_step(
            "account",
            "running",
            Some("Đang xác thực với Apple...".into()),
        )
        .await;
    let account = authenticate_apple_account(&installer, &apple_id, &password).await?;
    let display_name = extract_apple_display_name(&account);
    let saved = installer
        .save_account_credentials(&apple_id, display_name, &password)
        .await?;
    drop(password);
    installer
        .update_step("account", "done", Some(saved.email.clone()))
        .await;
    Ok(saved)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RevealDevModeBody {
    udid: String,
}

/// Poki-inspired helper: invokes Apple's `amfi` lockdown service to reveal the hidden
/// Developer Mode switch in iOS Settings -> Privacy & Security (and turns it on directly
/// if the device has no passcode).
pub(crate) async fn api_ios_reveal_devmode(Json(body): Json<RevealDevModeBody>) -> Response {
    let udid = body.udid.trim();
    let Ok(mut usbmuxd) = UsbmuxdConnection::default().await else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "Không kết nối được dịch vụ Apple USB (usbmuxd)." })),
        )
            .into_response();
    };
    let Ok(devs) = usbmuxd.get_devices().await else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "Không đọc được danh sách thiết bị USB." })),
        )
            .into_response();
    };
    let Some(target) = devs.into_iter().find(|d| d.udid == udid) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Không tìm thấy iPhone/iPad đang cắm cáp." })),
        )
            .into_response();
    };
    let Ok(addr) = UsbmuxdAddr::from_env_var() else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let provider = target.to_provider(addr, "gravityhub-devmode");

    if query_developer_mode(&provider).await == Some(true) {
        return Json(json!({
            "ok": true,
            "enabled": true,
            "message": "Chế độ nhà phát triển trên iPhone đã được bật sẵn."
        }))
        .into_response();
    }

    // amfid handles 1 command per connection, so open fresh connections just like Poki Setup.
    if let Ok(mut amfi) = AmfiClient::connect(&provider).await {
        let _ = amfi.reveal_developer_mode_option_in_ui().await;
    }

    let message = match AmfiClient::connect(&provider).await {
        Ok(mut amfi) => match amfi.enable_developer_mode().await {
            Ok(()) => {
                "iPhone đang khởi động lại để bật Chế độ nhà phát triển. Khi máy lên lại, bấm Bật và nhập mật khẩu máy."
            }
            Err(err) => {
                let s = err.to_string().to_ascii_lowercase();
                if s.contains("passcode") || s.contains("locked") {
                    "Đã hiện mục Chế độ nhà phát triển trên iPhone! Hãy mở Cài đặt → Quyền riêng tư & Bảo mật → Chế độ nhà phát triển, gạt bật rồi khởi động lại máy."
                } else {
                    "Đã gửi lệnh hiện mục Chế độ nhà phát triển. Hãy kiểm tra Cài đặt → Quyền riêng tư & Bảo mật trên iPhone."
                }
            }
        },
        Err(_) => "Hãy mở khóa iPhone, bấm Tin cậy máy tính này rồi thử lại.",
    };

    Json(json!({
        "ok": true,
        "enabled": false,
        "message": message,
    }))
    .into_response()
}

pub(crate) async fn api_ios_upload_ipa(
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Response {
    if let Ok(Some(field)) = multipart.next_field().await {
        let Ok(bytes) = field.bytes().await else {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "Không đọc được file .ipa tải lên." })),
            )
                .into_response();
        };
        if bytes.len() < 4 || &bytes[0..4] != b"PK\x03\x04" {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "File tải lên không phải định dạng .ipa hợp lệ." })),
            )
                .into_response();
        }
        if bytes.len() > MAX_IPA_BYTES {
            return (
                StatusCode::PAYLOAD_TOO_LARGE,
                Json(json!({ "error": "File .ipa vượt quá giới hạn 120 MB." })),
            )
                .into_response();
        }
        let target = state.ios_installer.ipa_storage_path();
        if let Some(parent) = target.parent()
            && let Err(err) = tokio::fs::create_dir_all(parent).await
        {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": format!("Không tạo được thư mục lưu .ipa: {err}") })),
            )
                .into_response();
        }
        if let Err(err) = tokio::fs::write(&target, &bytes).await {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": format!("Không lưu được file .ipa: {err}") })),
            )
                .into_response();
        }
        info!("stored uploaded GravityHub.ipa ({} bytes)", bytes.len());
        return Json(json!({
            "ok": true,
            "ipa": state.ios_installer.find_local_ipa(),
        }))
        .into_response();
    }

    (
        StatusCode::BAD_REQUEST,
        Json(json!({ "error": "Thiếu file .ipa trong yêu cầu tải lên." })),
    )
        .into_response()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FetchGithubIpaBody {
    #[serde(default)]
    repo: Option<String>,
}

fn validate_ipa_bytes(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() < MIN_IPA_BYTES {
        return Err(format!(
            "Tệp .ipa tải về quá nhỏ ({} bytes), không hợp lệ.",
            bytes.len()
        ));
    }
    if bytes.len() > MAX_IPA_BYTES {
        return Err(format!(
            "Tệp .ipa vượt quá giới hạn dung lượng ({} MB).",
            MAX_IPA_BYTES / (1024 * 1024)
        ));
    }
    if !bytes.starts_with(b"PK\x03\x04") {
        return Err("Tệp tải về không đúng định dạng gói .ipa (ZIP).".to_string());
    }
    Ok(())
}

async fn try_download_ipa_url(client: &reqwest::Client, url: &str) -> Result<Vec<u8>, String> {
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Lỗi mạng khi tải NekoHub.ipa: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {} từ {url}", resp.status()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Không đọc được dữ liệu NekoHub.ipa: {e}"))?;
    validate_ipa_bytes(&bytes)?;
    Ok(bytes.to_vec())
}

async fn download_public_ipa(target: &Path, repo_opt: Option<&str>) -> Result<String, String> {
    let repo = repo_opt
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_IOS_RELEASE_REPO);
    if let Some(parent) = target.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Không tạo được thư mục lưu .ipa: {e}"))?;
    }

    let client = reqwest::Client::builder()
        .user_agent("NekoHub-Installer/2.2")
        .timeout(Duration::from_mins(2))
        .build()
        .map_err(|e| format!("Không khởi tạo được HTTP client: {e}"))?;

    let latest_url =
        format!("https://github.com/{repo}/releases/latest/download/{PUBLIC_IPA_ASSET_NAME}");
    let mut last_err = String::new();
    let mut downloaded: Option<(Vec<u8>, String)> = None;

    match try_download_ipa_url(&client, &latest_url).await {
        Ok(bytes) => {
            downloaded = Some((bytes, format!("{repo} (latest)")));
        }
        Err(err) => {
            last_err = err;
        }
    }

    if downloaded.is_none() {
        let api_url = format!("https://api.github.com/repos/{repo}/releases?per_page=10");
        if let Ok(resp) = client
            .get(&api_url)
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
            && resp.status().is_success()
            && let Ok(releases) = resp.json::<Vec<serde_json::Value>>().await
        {
            'outer: for rel in releases {
                let tag = rel
                    .get("tag_name")
                    .and_then(serde_json::Value::as_str)
                    .unwrap_or("release")
                    .to_string();
                let Some(assets) = rel.get("assets").and_then(serde_json::Value::as_array) else {
                    continue;
                };
                for asset in assets {
                    let name = asset
                        .get("name")
                        .and_then(serde_json::Value::as_str)
                        .unwrap_or("");
                    if !name.to_ascii_lowercase().ends_with(".ipa") {
                        continue;
                    }
                    if let Some(dl_url) = asset
                        .get("browser_download_url")
                        .and_then(serde_json::Value::as_str)
                    {
                        match try_download_ipa_url(&client, dl_url).await {
                            Ok(bytes) => {
                                downloaded = Some((bytes, format!("{repo}@{tag}")));
                                break 'outer;
                            }
                            Err(err) => {
                                last_err = err;
                            }
                        }
                    }
                }
            }
        }
    }

    let Some((bytes, source)) = downloaded else {
        return Err(if last_err.is_empty() {
            format!("Chưa tìm thấy bản phát hành {PUBLIC_IPA_ASSET_NAME} trên GitHub ({repo}).")
        } else {
            format!("Không tải được {PUBLIC_IPA_ASSET_NAME} từ GitHub Releases ({last_err}).")
        });
    };

    let tmp_path = target.with_extension(format!("ipa.tmp-{}", Utc::now().timestamp_millis()));
    tokio::fs::write(&tmp_path, &bytes)
        .await
        .map_err(|e| format!("Không ghi được tệp tạm .ipa: {e}"))?;
    if tokio::fs::rename(&tmp_path, target).await.is_err() {
        let _ = tokio::fs::remove_file(target).await;
        tokio::fs::rename(&tmp_path, target)
            .await
            .map_err(|e| format!("Không lưu được NekoHub.ipa: {e}"))?;
    }
    info!(
        "Downloaded public iOS IPA from {source} ({} bytes) -> {}",
        bytes.len(),
        target.display()
    );
    Ok(source)
}

pub(crate) async fn api_ios_fetch_github_ipa(
    State(state): State<AppState>,
    Json(body): Json<FetchGithubIpaBody>,
) -> Response {
    let target = state.ios_installer.ipa_storage_path();
    let Some(parent) = target.parent() else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    if let Err(err) = tokio::fs::create_dir_all(parent).await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response();
    }

    // Primary path: public HTTPS download from GitHub Releases (zero `gh` CLI or GitHub login required).
    let public_err = match download_public_ipa(&target, body.repo.as_deref()).await {
        Ok(source) => {
            return Json(json!({
                "ok": true,
                "source": source,
                "ipa": state.ios_installer.find_local_ipa(),
            }))
            .into_response();
        }
        Err(err) => {
            warn!("Public GitHub Release IPA download failed, trying gh CLI fallback: {err}");
            err
        }
    };

    // Developer fallback: pull latest Actions artifact via `gh` CLI when testing unreleased iOS builds.
    let tmp_dir = parent.join(format!("dl-{}", Utc::now().timestamp_millis()));
    let _ = tokio::fs::create_dir_all(&tmp_dir).await;

    let mut list_cmd = tokio::process::Command::new("gh");
    list_cmd.args([
        "run",
        "list",
        "--workflow",
        "ios-ipa.yml",
        "--status",
        "success",
        "--limit",
        "1",
        "--json",
        "databaseId",
    ]);
    if let Some(ref repo) = body.repo
        && !repo.trim().is_empty()
    {
        list_cmd.args(["--repo", repo.trim()]);
    }

    let list_out = match list_cmd.output().await {
        Ok(o) if o.status.success() => o.stdout,
        _ => {
            let _ = tokio::fs::remove_dir_all(&tmp_dir).await;
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": public_err })),
            )
                .into_response();
        }
    };

    let runs: Vec<serde_json::Value> = serde_json::from_slice(&list_out).unwrap_or_default();
    let Some(run_id) = runs
        .first()
        .and_then(|r| r.get("databaseId"))
        .and_then(serde_json::Value::as_u64)
    else {
        let _ = tokio::fs::remove_dir_all(&tmp_dir).await;
        return (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": public_err })),
        )
            .into_response();
    };

    let mut dl_cmd = tokio::process::Command::new("gh");
    dl_cmd.args([
        "run",
        "download",
        &run_id.to_string(),
        "-n",
        "GravityHub-iOS-unsigned",
        "-D",
    ]);
    dl_cmd.arg(&tmp_dir);
    if let Some(ref repo) = body.repo
        && !repo.trim().is_empty()
    {
        dl_cmd.args(["--repo", repo.trim()]);
    }

    let dl_ok = dl_cmd.output().await;
    let downloaded_ipa = tmp_dir.join("GravityHub.ipa");
    if dl_ok.is_ok_and(|o| o.status.success()) && downloaded_ipa.is_file() {
        let _ = tokio::fs::copy(&downloaded_ipa, &target).await;
        let _ = tokio::fs::remove_dir_all(&tmp_dir).await;
        return Json(json!({
            "ok": true,
            "runId": run_id,
            "ipa": state.ios_installer.find_local_ipa(),
        }))
        .into_response();
    }

    let _ = tokio::fs::remove_dir_all(&tmp_dir).await;
    (
        StatusCode::BAD_GATEWAY,
        Json(json!({ "error": public_err })),
    )
        .into_response()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StartInstallBody {
    udid: String,
    #[serde(default)]
    apple_id: Option<String>,
    #[serde(default)]
    password: Option<String>,
    #[serde(default)]
    use_saved_account: bool,
    #[serde(default = "default_true")]
    remember_account: bool,
    #[serde(default)]
    ipa_path: Option<String>,
}

pub(crate) async fn api_ios_install_start(
    State(state): State<AppState>,
    Json(body): Json<StartInstallBody>,
) -> Response {
    let udid = body.udid.trim().to_string();
    if udid.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Vui lòng cắm và chọn thiết bị iPhone cần cài đặt." })),
        )
            .into_response();
    }

    let (apple_id, password, used_saved_account, remember_account) = if body.use_saved_account {
        let Some(saved) = state.ios_installer.saved_account().await else {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({
                    "errorCode": "saved_password_missing",
                    "error": "Chưa có tài khoản Apple ID nào được lưu trên máy này."
                })),
            )
                .into_response();
        };
        match state.ios_installer.retrieve_saved_password(&saved.email) {
            Ok(Some(pw)) if !pw.is_empty() => (saved.email, pw, true, true),
            Ok(_) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({
                        "errorCode": "saved_password_missing",
                        "error": "Không tìm thấy mật khẩu đã lưu trong trình quản lý khóa. Hãy nhập lại mật khẩu Apple ID."
                    })),
                )
                    .into_response();
            }
            Err(err) => {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({ "error": err })),
                )
                    .into_response();
            }
        }
    } else {
        let email = body.apple_id.unwrap_or_default().trim().to_string();
        let pw = body.password.unwrap_or_default();
        if email.is_empty() || pw.is_empty() {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "Vui lòng nhập đầy đủ email Apple ID và mật khẩu." })),
            )
                .into_response();
        }
        (email, pw, false, body.remember_account)
    };

    let ipa_path = body
        .ipa_path
        .map(PathBuf::from)
        .filter(|p| p.is_file())
        .or_else(|| {
            state
                .ios_installer
                .find_local_ipa()
                .map(|i| PathBuf::from(i.path))
        });

    let installer = state.ios_installer.clone();
    {
        let mut active = installer.active_lock.lock().await;
        if *active {
            return (
                StatusCode::CONFLICT,
                Json(json!({ "error": "Đang có một tiến trình cài đặt iOS chạy." })),
            )
                .into_response();
        }
        *active = true;
    }

    {
        let mut g = installer.job.write().await;
        *g = IosInstallJobSnapshot {
            kind: "install".to_string(),
            phase: "authenticating".to_string(),
            progress_pct: 6,
            message: if ipa_path.is_some() {
                "Đang kiểm tra kết nối USB tới iPhone...".to_string()
            } else {
                "Đang chuẩn bị tải NekoHub.ipa mới nhất...".to_string()
            },
            device_udid: Some(udid.clone()),
            device_name: None,
            installed_version: None,
            devmode_needs_manual_toggle: false,
            steps: default_install_steps(),
            two_factor: None,
            error_code: None,
            error: None,
            error_hint: None,
            error_detail: None,
            updated_at: Utc::now().to_rfc3339(),
        };
    }

    tokio::spawn(async move {
        let res = run_ios_install_job(
            installer.clone(),
            udid,
            apple_id,
            password,
            remember_account,
            ipa_path,
        )
        .await;
        match res {
            Ok((device_name, installed_version)) => {
                {
                    let mut g = installer.job.write().await;
                    g.device_name = Some(device_name);
                    g.installed_version = installed_version;
                }
                installer
                    .set_job(
                        "done",
                        100,
                        "Đã cài NekoHub lên iPhone thành công!",
                        None,
                        None,
                    )
                    .await;
            }
            Err(err_text) => {
                warn!("iOS install failed: {err_text}");
                let friendly = classify_ios_error(&err_text, used_saved_account);
                {
                    let mut g = installer.job.write().await;
                    for step in &mut g.steps {
                        if step.status == "running" || step.status == "waiting" {
                            step.status = "error".to_string();
                            step.detail = Some(friendly.step_detail.clone());
                        }
                    }
                }
                installer
                    .set_job("error", 0, "Cài đặt chưa hoàn tất", None, Some(friendly))
                    .await;
            }
        }
        *installer.pending_2fa.lock().await = None;
        *installer.active_lock.lock().await = false;
    });

    (
        StatusCode::ACCEPTED,
        Json(json!({ "ok": true, "job": state.ios_installer.snapshot().await })),
    )
        .into_response()
}

async fn run_ios_install_job(
    installer: IosInstallerState,
    udid: String,
    apple_id: String,
    password: String,
    remember_account: bool,
    ipa_path: Option<PathBuf>,
) -> Result<(String, Option<String>), String> {
    // Step 1: Verify target USB device is connected & paired
    installer
        .update_step("device", "running", Some("Đang kiểm tra cáp USB...".into()))
        .await;
    let mut usbmuxd = UsbmuxdConnection::default()
        .await
        .map_err(|e| format!("usbmuxd error: {e}"))?;
    let devs = usbmuxd
        .get_devices()
        .await
        .map_err(|e| format!("usbmuxd list devices failed: {e}"))?;
    let target_dev = devs
        .into_iter()
        .find(|d| d.udid == udid)
        .ok_or_else(|| "no device: Thiết bị iPhone đã bị rút cáp hoặc ngắt kết nối.".to_string())?;
    let addr = UsbmuxdAddr::from_env_var().map_err(|e| e.to_string())?;
    let provider = target_dev.to_provider(addr, "gravityhub-installer");

    let mut device_name = format!("iPhone ({})", &udid[..udid.len().min(8)]);
    if let Ok(mut lockdown) = LockdownClient::connect(&provider).await {
        if let Ok(pairing) = provider.get_pairing_file().await {
            let _ = lockdown.start_session(&pairing).await;
        }
        if let Ok(val) = lockdown.get_value(Some("DeviceName"), None).await
            && let Some(s) = val.as_string()
            && !s.trim().is_empty()
        {
            device_name = s.to_string();
        }
    }
    installer
        .update_step("device", "done", Some(device_name.clone()))
        .await;

    // Step 1b: Auto-download latest public NekoHub-unsigned.ipa if not yet cached locally.
    let ipa_path = if let Some(p) = ipa_path {
        p
    } else {
        installer
            .set_job(
                "authenticating",
                10,
                "Đang tự động tải gói NekoHub.ipa mới nhất...",
                None,
                None,
            )
            .await;
        installer
            .update_step(
                "sign",
                "running",
                Some("Đang tải NekoHub.ipa từ GitHub Releases...".into()),
            )
            .await;
        let target = installer.ipa_storage_path();
        download_public_ipa(&target, None).await?;
        installer
            .update_step("sign", "todo", Some("Đã tải NekoHub.ipa mới nhất".into()))
            .await;
        target
    };

    // Step 2: Poki-style Developer Mode check & automatic reveal in iOS Settings
    installer
        .update_step(
            "devmode",
            "running",
            Some("Kiểm tra Chế độ nhà phát triển...".into()),
        )
        .await;
    match query_developer_mode(&provider).await {
        Some(true) => {
            installer
                .update_step("devmode", "done", Some("Đã bật".into()))
                .await;
        }
        Some(false) => {
            if let Ok(mut amfi) = AmfiClient::connect(&provider).await {
                let _ = amfi.reveal_developer_mode_option_in_ui().await;
            }
            installer.job.write().await.devmode_needs_manual_toggle = true;
            installer
                .update_step("devmode", "done", Some("Đã mở mục bật trên iPhone".into()))
                .await;
        }
        None => {
            installer
                .update_step("devmode", "done", Some("Bỏ qua kiểm tra".into()))
                .await;
        }
    }

    // Step 3: Authenticate Apple ID with interactive 2FA bridge
    installer
        .update_step(
            "account",
            "running",
            Some("Đang đăng nhập Apple ID...".into()),
        )
        .await;
    installer
        .set_job(
            "authenticating",
            16,
            "Đang đăng nhập Apple ID...",
            None,
            None,
        )
        .await;

    let mut account = authenticate_apple_account(&installer, &apple_id, &password).await?;
    if remember_account {
        let display_name = extract_apple_display_name(&account);
        if let Err(err) = installer
            .save_account_credentials(&apple_id, display_name, &password)
            .await
        {
            warn!("Could not persist Apple account in OS keyring: {err}");
        }
    }
    drop(password);
    installer
        .update_step("account", "done", Some(apple_id.clone()))
        .await;

    // Step 4: Provision certificate & sign IPA
    installer
        .update_step(
            "sign",
            "running",
            Some("Đang lấy chứng chỉ & ký gói...".into()),
        )
        .await;
    installer
        .set_job(
            "provisioning",
            40,
            "Đang tạo phiên Apple Developer & chứng chỉ ký...",
            None,
            None,
        )
        .await;

    let dev_session = DeveloperSession::from_account(&mut account)
        .await
        .map_err(|e| format!("{e}"))?;

    let mut sideloader =
        SideloaderBuilder::<MaxCertsCallbackBox, ExtensionsBehaviorCallbackBox>::new(
            dev_session,
            apple_id.clone(),
        )
        .team_selection(TeamSelection::First)
        .max_certs_behavior(MaxCertsBehavior::Revoke)
        .extensions_behavior(ExtensionsBehaviorSelection::Fixed(
            ExtensionsBehavior::RegisterAll,
        ))
        .storage(Box::new(KeyringStorage::new("gravityhub".to_string())))
        .machine_name("NekoHub".to_string())
        .build();

    installer
        .set_job(
            "signing",
            48,
            "Đang ký gói NekoHub iOS và đẩy qua cáp USB...",
            None,
            None,
        )
        .await;

    let inst_progress = installer.clone();
    let progress_cb = move |p: f32| {
        let inst = inst_progress.clone();
        async move {
            let pct = (48.0 + p.clamp(0.0, 1.0) * 48.0).round() as u8;
            if p < 0.45 {
                inst.update_step("sign", "running", Some(format!("Đang ký ({pct}%)")))
                    .await;
                inst.set_job(
                    "signing",
                    pct,
                    format!("Đang ký gói ứng dụng... ({pct}%)"),
                    None,
                    None,
                )
                .await;
            } else {
                inst.update_step("sign", "done", Some("Đã ký xong".into()))
                    .await;
                inst.update_step(
                    "install",
                    "running",
                    Some(format!("Đang đẩy qua USB ({pct}%)")),
                )
                .await;
                inst.set_job(
                    "installing",
                    pct,
                    format!("Đang cài NekoHub qua USB lên iPhone... ({pct}%)"),
                    None,
                    None,
                )
                .await;
            }
        }
    };

    sideloader
        .install_app(&provider, ipa_path, true, Some(progress_cb), None)
        .await
        .map_err(|e| format!("{e}"))?;

    installer.record_successful_sign(&apple_id).await;

    // Step 5: Read back installed version directly from the iPhone (Poki verification rule!)
    let installed_version = query_installed_gravityhub_version(&provider).await;
    installer
        .update_step("sign", "done", Some("Đã ký xong".into()))
        .await;
    installer
        .update_step(
            "install",
            "done",
            Some(installed_version.as_deref().map_or_else(
                || "Đã cài lên iPhone".into(),
                |v| format!("Đã xác minh v{v}"),
            )),
        )
        .await;

    Ok((device_name, installed_version))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SubmitTwoFactorBody {
    action: String,
    #[serde(default)]
    code: Option<String>,
    #[serde(default)]
    number_id: Option<u32>,
}

pub(crate) async fn api_ios_install_2fa(
    State(state): State<AppState>,
    Json(body): Json<SubmitTwoFactorBody>,
) -> Response {
    let response = match body.action.as_str() {
        "submit" => {
            let code = body.code.unwrap_or_default().trim().to_string();
            if code.is_empty() {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": "Vui lòng nhập mã xác thực 6 số." })),
                )
                    .into_response();
            }
            TwoFactorCallbackResponse::SubmitCode(code)
        }
        "resend" => TwoFactorCallbackResponse::ResendCode,
        "send_devices" => TwoFactorCallbackResponse::SendToDevices,
        "send_sms" => {
            let Some(id) = body.number_id else {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(json!({ "error": "Thiếu số điện thoại nhận SMS." })),
                )
                    .into_response();
            };
            TwoFactorCallbackResponse::SendSms(id)
        }
        "abort" => TwoFactorCallbackResponse::Abort,
        _ => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "Hành động 2FA không hợp lệ." })),
            )
                .into_response();
        }
    };

    let sender = state.ios_installer.pending_2fa.lock().await.take();
    let Some(tx) = sender else {
        return (
            StatusCode::CONFLICT,
            Json(json!({ "error": "Hiện không có phiên chờ mã 2FA nào." })),
        )
            .into_response();
    };
    let _ = tx.send(response);
    Json(json!({ "ok": true })).into_response()
}

pub(crate) async fn api_ios_install_reset(State(state): State<AppState>) -> impl IntoResponse {
    if let Some(tx) = state.ios_installer.pending_2fa.lock().await.take() {
        let _ = tx.send(TwoFactorCallbackResponse::Abort);
    }
    let is_running = *state.ios_installer.active_lock.lock().await;
    if !is_running {
        *state.ios_installer.job.write().await = IosInstallJobSnapshot::default();
    }
    Json(json!({ "ok": true, "job": state.ios_installer.snapshot().await }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_real_grandslam_22406_and_strips_rust_paths() {
        let raw = "• Failed to log in to Apple ID | C:\\Users\\Admin\\.cargo\\registry\\src\\index.crates.io-1949cf8c6b5b557f\\isideload-0.5.2\\src\\auth\\apple_account.rs:206 | • GrandSlam error during proof login request | C:\\Users\\Admin\\.cargo\\registry\\src\\index.crates.io-1949cf8c6b5b557f\\isideload-0.5.2\\src\\auth\\apple_account.rs:860 | Auth error -22406: Enter the correct password for this Apple Account. ╰ C:\\Users\\Admin\\.cargo\\registry\\src\\index.crates.io-1949cf8c6b5b557f\\isideload-0.5.2\\src\\auth\\grandslam.rs:282";
        let err = classify_ios_error(raw, false);
        assert_eq!(err.code, "wrong_password");
        assert_eq!(err.step_detail, "Sai mật khẩu");
        assert!(err.hint.is_some());
        assert!(!err.summary.contains(".cargo"));
        assert!(!err.technical.contains(".cargo"));
        assert!(!err.technical.contains(".rs:"));
        assert!(err.technical.contains("-22406"));

        let saved_err = classify_ios_error(raw, true);
        assert_eq!(saved_err.code, "saved_password_invalid");
        assert_eq!(saved_err.step_detail, "Cần cập nhật mật khẩu");
    }

    #[test]
    fn distinguishes_sideload_limits_and_scrubs_unknown_traces() {
        assert_eq!(
            classify_ios_error(
                "Error 36607: Maximum number of apps for free development profiles",
                false
            )
            .code,
            "max_apps_limit"
        );
        assert_eq!(
            classify_ios_error(
                "Apple Developer error 7460: Maximum number of certificates generated",
                false
            )
            .code,
            "max_certs_limit"
        );
        assert_eq!(
            classify_ios_error("Error 7418: maximum number of App IDs reached", false).code,
            "max_app_ids_limit"
        );
        assert_eq!(
            classify_ios_error("usbmuxd error: connection refused", false).code,
            "device_disconnected"
        );
        assert_eq!(
            classify_ios_error("anisette init failed: request timed out", false).code,
            "network_error"
        );
        assert_eq!(
            classify_ios_error("No 2FA code provided, aborting", false).code,
            "cancelled"
        );

        let unknown = classify_ios_error(
            "• Strange internal failure\nC:\\Users\\Admin\\.cargo\\registry\\src\\foo\\bar.rs:99\n╰ Some root cause",
            false,
        );
        assert_eq!(unknown.code, "unknown");
        assert!(!unknown.summary.contains(".rs:"));
        assert!(!unknown.technical.contains(".cargo"));
        assert!(unknown.technical.contains("Some root cause"));
    }

    #[test]
    fn persists_and_reloads_saved_account_metadata_without_secrets() {
        let dir = std::env::temp_dir().join(format!(
            "gravityhub-ios-meta-test-{}",
            Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let meta_path = dir.join("ios").join("apple-account.json");
        let meta = SavedAppleAccount {
            email: "Hung@iCloud.com".to_string(),
            display_name: Some("Hùng Nguyễn".to_string()),
            saved_at: Utc::now().to_rfc3339(),
            last_signed_at: None,
        };
        write_saved_account_meta(&meta_path, &meta).expect("write meta");
        let loaded = load_saved_account_meta(&meta_path).expect("reload meta");
        assert_eq!(loaded, meta);
        let raw = std::fs::read_to_string(&meta_path).expect("read json");
        assert!(!raw.to_ascii_lowercase().contains("password"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn validates_public_ipa_zip_magic_and_size() {
        assert!(validate_ipa_bytes(b"<html>404 Not Found</html>").is_err());
        let too_small = [b'P', b'K', 0x03, 0x04, 0x00];
        assert!(validate_ipa_bytes(&too_small).is_err());
        let mut fake_html = vec![b'<'; MIN_IPA_BYTES + 16];
        assert!(validate_ipa_bytes(&fake_html).is_err());
        fake_html[..4].copy_from_slice(b"PK\x03\x04");
        assert!(validate_ipa_bytes(&fake_html).is_ok());
    }
}
