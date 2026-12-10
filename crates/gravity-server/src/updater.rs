//! In-app self-updater checking GitHub Releases (`meiiie/neko-hub`) with
//! cached non-blocking queries, strict semver comparison, bounded downloads,
//! and SHA-256 verification against `SHA256SUMS.txt`.

#[cfg(windows)]
use std::fs;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use axum::Json;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use serde_json::json;
#[cfg(windows)]
use sha2::{Digest, Sha256};

/// Canonical release version kept in lockstep across `gravity-server`, `gravity-desktop`,
/// and `gravity-setup` (enforced by `deterministic_gates`).
pub const CURRENT_RELEASE_VERSION: &str = "2.23.0";

const GITHUB_LATEST_RELEASE_API: &str =
    "https://api.github.com/repos/meiiie/neko-hub/releases/latest";
const DEFAULT_RELEASE_PAGE: &str = "https://github.com/meiiie/neko-hub/releases/latest";
const DEFAULT_INSTALLER_URL: &str =
    "https://github.com/meiiie/neko-hub/releases/latest/download/NekoHubSetup.exe";
const DEFAULT_CHECKSUMS_URL: &str =
    "https://github.com/meiiie/neko-hub/releases/latest/download/SHA256SUMS.txt";
const CACHE_TTL: Duration = Duration::from_mins(30);
/// `TigerStyle` explicit upper bound on downloaded `NekoHubSetup.exe` installer (32 MiB).
#[cfg(windows)]
const MAX_INSTALLER_BYTES: usize = 32 * 1024 * 1024;
#[cfg(windows)]
const MIN_INSTALLER_BYTES: usize = 100 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResponse {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub installer_url: String,
    pub sha256_sums_url: String,
    pub supported: bool,
}

#[derive(Debug, Deserialize)]
struct GhReleasePayload {
    tag_name: String,
    html_url: Option<String>,
    #[serde(default)]
    assets: Vec<GhReleaseAsset>,
}

#[derive(Debug, Deserialize)]
struct GhReleaseAsset {
    name: String,
    browser_download_url: String,
}

struct CachedUpdate {
    fetched_at: Instant,
    info: UpdateCheckResponse,
}

static UPDATE_CACHE: OnceLock<Mutex<Option<CachedUpdate>>> = OnceLock::new();

fn parse_semver_tuple(raw: &str) -> Option<(u64, u64, u64)> {
    let clean = raw.trim().trim_start_matches(['v', 'V']);
    let core = clean.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

/// Returns `true` iff `latest` is strictly newer than `current` in `(major, minor, patch)`.
pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver_tuple(current), parse_semver_tuple(latest)) {
        (Some(cur), Some(lat)) => lat > cur,
        _ => false,
    }
}

/// Extracts the expected lowercase 64-hex SHA-256 hash for `asset_name` from a `sha256sum` manifest.
pub fn parse_sha256_entry(manifest: &str, asset_name: &str) -> Option<String> {
    for line in manifest.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let hash = parts.next()?;
        let name_raw = parts.next()?;
        let name = name_raw.trim_start_matches('*');
        if name.eq_ignore_ascii_case(asset_name)
            && hash.len() == 64
            && hash.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

#[cfg(windows)]
fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    hex::encode(digest)
}

fn fallback_response() -> UpdateCheckResponse {
    UpdateCheckResponse {
        current_version: CURRENT_RELEASE_VERSION.to_string(),
        latest_version: CURRENT_RELEASE_VERSION.to_string(),
        update_available: false,
        release_url: DEFAULT_RELEASE_PAGE.to_string(),
        installer_url: DEFAULT_INSTALLER_URL.to_string(),
        sha256_sums_url: DEFAULT_CHECKSUMS_URL.to_string(),
        supported: cfg!(windows),
    }
}

async fn fetch_latest_update_info() -> UpdateCheckResponse {
    let cache = UPDATE_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock()
        && let Some(ref entry) = *guard
        && entry.fetched_at.elapsed() < CACHE_TTL
    {
        return entry.info.clone();
    }

    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .user_agent(format!("NekoHub/{CURRENT_RELEASE_VERSION}"))
        .build()
    else {
        return fallback_response();
    };

    let Ok(resp) = client.get(GITHUB_LATEST_RELEASE_API).send().await else {
        return fallback_response();
    };
    if !resp.status().is_success() {
        return fallback_response();
    }
    let Ok(payload) = resp.json::<GhReleasePayload>().await else {
        return fallback_response();
    };

    let latest_version = payload
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();
    let installer_url = payload
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("NekoHubSetup.exe"))
        .map_or_else(
            || DEFAULT_INSTALLER_URL.to_string(),
            |a| a.browser_download_url.clone(),
        );
    let sha256_sums_url = payload
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("SHA256SUMS.txt"))
        .map_or_else(
            || DEFAULT_CHECKSUMS_URL.to_string(),
            |a| a.browser_download_url.clone(),
        );

    let info = UpdateCheckResponse {
        current_version: CURRENT_RELEASE_VERSION.to_string(),
        update_available: is_newer_version(CURRENT_RELEASE_VERSION, &latest_version),
        latest_version,
        release_url: payload
            .html_url
            .unwrap_or_else(|| DEFAULT_RELEASE_PAGE.to_string()),
        installer_url,
        sha256_sums_url,
        supported: cfg!(windows),
    };

    if let Ok(mut guard) = cache.lock() {
        *guard = Some(CachedUpdate {
            fetched_at: Instant::now(),
            info: info.clone(),
        });
    }
    info
}

pub async fn api_update_check() -> impl IntoResponse {
    let info = fetch_latest_update_info().await;
    Json(info)
}

pub async fn api_update_apply() -> impl IntoResponse {
    #[cfg(not(windows))]
    {
        (
            StatusCode::BAD_REQUEST,
            Json(
                json!({ "error": "Tự cập nhật tự động hiện hỗ trợ Windows. Trên macOS/Linux hãy chạy lại install.sh." }),
            ),
        )
    }

    #[cfg(windows)]
    {
        let info = fetch_latest_update_info().await;
        let client = match reqwest::Client::builder()
            .timeout(Duration::from_secs(45))
            .user_agent(format!("NekoHub/{CURRENT_RELEASE_VERSION}"))
            .build()
        {
            Ok(c) => c,
            Err(e) => {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({ "error": format!("Không khởi tạo được HTTP client: {e}") })),
                );
            }
        };

        let resp = match client.get(&info.installer_url).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(
                        json!({ "error": format!("Tải NekoHubSetup.exe thất bại (HTTP {})", r.status()) }),
                    ),
                );
            }
            Err(e) => {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({ "error": format!("Lỗi mạng khi tải bản cập nhật: {e}") })),
                );
            }
        };

        let bytes = match resp.bytes().await {
            Ok(b) if b.len() >= MIN_INSTALLER_BYTES && b.len() <= MAX_INSTALLER_BYTES => b,
            Ok(b) => {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(
                        json!({ "error": format!("Kích thước tệp cập nhật bất thường ({} bytes).", b.len()) }),
                    ),
                );
            }
            Err(e) => {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({ "error": format!("Lỗi đọc dữ liệu cập nhật: {e}") })),
                );
            }
        };

        // Verify SHA-256 against SHA256SUMS.txt whenever published on the release.
        let actual_sha = sha256_hex(&bytes);
        let mut sha_verified = false;
        if let Ok(sums_resp) = client.get(&info.sha256_sums_url).send().await
            && sums_resp.status().is_success()
            && let Ok(sums_text) = sums_resp.text().await
            && let Some(expected) = parse_sha256_entry(&sums_text, "NekoHubSetup.exe")
        {
            if expected != actual_sha {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(
                        json!({ "error": "Mã kiểm tra SHA-256 của bản cập nhật không khớp. Đã hủy để đảm bảo an toàn." }),
                    ),
                );
            }
            sha_verified = true;
        }

        let tmp_dir =
            gravity_protocol::resolve_hub_root(None, dirs::home_dir().as_deref()).join("tmp");
        if let Err(e) = fs::create_dir_all(&tmp_dir) {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": format!("Không tạo được thư mục tạm cập nhật: {e}") })),
            );
        }
        let setup_path = tmp_dir.join("NekoHubSetup-update.exe");
        if let Err(e) = fs::write(&setup_path, &bytes) {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": format!("Không lưu được trình cập nhật: {e}") })),
            );
        }

        if let Err(e) = std::process::Command::new(&setup_path)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
        {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": format!("Không khởi chạy được trình cập nhật: {e}") })),
            );
        }

        (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "version": info.latest_version,
                "sha256": actual_sha,
                "shaVerified": sha_verified,
            })),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_versions_accurately() {
        assert!(is_newer_version("2.22.0", "2.23.0"));
        assert!(is_newer_version("v2.22.1", "v2.22.2"));
        assert!(is_newer_version("2.22.9", "3.0.0"));
        assert!(!is_newer_version("2.23.0", "2.23.0"));
        assert!(!is_newer_version("2.23.0", "2.22.9"));
        assert!(!is_newer_version("2.23.0", "invalid"));
    }

    #[test]
    fn parses_sha256sum_manifest_entries_case_insensitively() {
        let manifest = "\
0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef  nekohub-windows-x86_64.exe
ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789 *NekoHubSetup.exe
";
        assert_eq!(
            parse_sha256_entry(manifest, "NekoHubSetup.exe").as_deref(),
            Some("abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789")
        );
        assert_eq!(parse_sha256_entry(manifest, "missing.exe"), None);
    }
}
