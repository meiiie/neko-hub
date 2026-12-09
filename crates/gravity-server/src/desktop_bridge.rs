use std::future::Future;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use gravity_core::{DesktopBridge, DesktopBridgeError, DesktopBridgeStatus};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use subtle::ConstantTimeEq;
use tracing::{info, warn};
use uuid::Uuid;

use crate::{AppState, cdp_injector};

pub const SIDECAR_ID: &str = "nekohub-bridge";
pub const HOOK_GROUP_ID: &str = "nekohub-sync";
const BRIDGE_STATE_FILE: &str = "sidecar-bridge.json";

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeEndpointFile {
    pub port: u16,
    pub token: String,
    pub pid: u32,
    pub has_agent_api: bool,
    pub has_conversation_service: bool,
    pub started_at: String,
}

impl BridgeEndpointFile {
    pub fn file_path(data_root: &Path) -> PathBuf {
        data_root.join(BRIDGE_STATE_FILE)
    }

    pub fn load(data_root: &Path) -> Option<Self> {
        let raw = std::fs::read_to_string(Self::file_path(data_root)).ok()?;
        let parsed: Self = serde_json::from_str(&raw).ok()?;
        if parsed.port == 0 || parsed.token.trim().is_empty() {
            return None;
        }
        Some(parsed)
    }

    pub fn save_atomic(&self, data_root: &Path) -> std::io::Result<PathBuf> {
        std::fs::create_dir_all(data_root)?;
        let path = Self::file_path(data_root);
        let tmp = data_root.join(format!("{BRIDGE_STATE_FILE}.tmp"));
        let body = serde_json::to_string_pretty(self)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
        std::fs::write(&tmp, format!("{body}\n"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
        }
        std::fs::rename(&tmp, &path)?;
        Ok(path)
    }
}

#[derive(Clone)]
pub struct HttpDesktopBridge {
    data_root: PathBuf,
    nekohub_bin: PathBuf,
    client: reqwest::Client,
}

impl HttpDesktopBridge {
    #[must_use]
    pub fn new(data_root: PathBuf, nekohub_bin: PathBuf) -> Self {
        let client = reqwest::Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            data_root,
            nekohub_bin,
            client,
        }
    }

    pub fn data_root(&self) -> &Path {
        &self.data_root
    }

    pub fn nekohub_bin(&self) -> &Path {
        &self.nekohub_bin
    }

    async fn probe_live(&self) -> Option<BridgeHealthPayload> {
        let ep = BridgeEndpointFile::load(&self.data_root)?;
        let url = format!("http://127.0.0.1:{}/health", ep.port);
        let resp = self
            .client
            .get(url)
            .timeout(Duration::from_millis(350))
            .bearer_auth(&ep.token)
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        resp.json::<BridgeHealthPayload>().await.ok()
    }

    pub async fn status(&self) -> DesktopBridgeStatus {
        let paths = gemini_config_paths();
        let installed = paths.as_ref().is_some_and(|p| p.sidecar_manifest.is_file());
        let enabled = paths
            .as_ref()
            .is_some_and(|p| is_sidecar_enabled_in_config(&p.config_json));
        let hooks_installed = paths
            .as_ref()
            .is_some_and(|p| is_hook_installed(&p.hooks_json));
        let sidecar_path = paths
            .as_ref()
            .map(|p| p.sidecar_manifest.to_string_lossy().to_string());
        let shortcut_path =
            cdp_injector::existing_cdp_shortcut_path().map(|p| p.to_string_lossy().to_string());
        let cdp_target = cdp_injector::probe_cdp_target(&self.client).await;
        let cdp_ready = cdp_target.is_some();
        let cdp_port = cdp_target.as_ref().map(|t| t.port);
        let cdp_target_title = cdp_target.map(|t| t.title);

        if let Some(health) = self.probe_live().await {
            return DesktopBridgeStatus {
                installed,
                enabled,
                running: health.ok,
                has_agent_api: health.has_agent_api,
                has_conversation_service: health.has_conversation_service,
                hooks_installed,
                cdp_ready,
                cdp_port,
                cdp_target_title,
                shortcut_path,
                pid: Some(health.pid),
                port: Some(health.port),
                started_at: Some(health.started_at),
                sidecar_path,
                last_error: None,
            };
        }

        DesktopBridgeStatus {
            installed,
            enabled,
            running: false,
            has_agent_api: false,
            has_conversation_service: false,
            hooks_installed,
            cdp_ready,
            cdp_port,
            cdp_target_title,
            shortcut_path,
            pid: None,
            port: None,
            started_at: None,
            sidecar_path,
            last_error: None,
        }
    }
}

impl DesktopBridge for HttpDesktopBridge {
    fn is_available(&self) -> Pin<Box<dyn Future<Output = bool> + Send + '_>> {
        Box::pin(async move {
            self.probe_live()
                .await
                .is_some_and(|h| h.ok && (h.has_agent_api || h.has_conversation_service))
        })
    }

    fn is_cdp_available(&self) -> Pin<Box<dyn Future<Output = bool> + Send + '_>> {
        Box::pin(async move { cdp_injector::probe_cdp_target(&self.client).await.is_some() })
    }

    fn send_message<'a>(
        &'a self,
        conversation_id: &'a str,
        session_title: Option<&'a str>,
        prompt: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<(), DesktopBridgeError>> + Send + 'a>> {
        Box::pin(async move {
            // Primary live 2-way path: Opt-in Localhost CDP (`--remote-debugging-port=9222`)
            // injects a genuine `USER_EXPLICIT` turn into Antigravity Desktop RAM + SQLite DB.
            match cdp_injector::inject_prompt_via_cdp(
                &self.client,
                conversation_id,
                session_title,
                prompt,
            )
            .await
            {
                Ok(_) => return Ok(()),
                Err(cdp_err) => {
                    let sidecar_opt_in = std::env::var("NEKOHUB_SIDECAR_FOLLOWUP")
                        .ok()
                        .is_some_and(|v| matches!(v.trim(), "1" | "true" | "TRUE" | "yes"));
                    if !sidecar_opt_in {
                        return Err(DesktopBridgeError::Unavailable(format!(
                            "cdp fallback ({cdp_err})"
                        )));
                    }
                }
            }

            let ep = BridgeEndpointFile::load(&self.data_root)
                .ok_or_else(|| DesktopBridgeError::Unavailable("sidecar not running".into()))?;
            let url = format!("http://127.0.0.1:{}/send-message", ep.port);
            let resp = self
                .client
                .post(url)
                .timeout(Duration::from_secs(15))
                .bearer_auth(&ep.token)
                .json(&json!({
                    "conversationId": conversation_id,
                    "prompt": prompt,
                }))
                .send()
                .await
                .map_err(|e| DesktopBridgeError::Unavailable(e.to_string()))?;

            if resp.status().is_success() {
                Ok(())
            } else {
                let code = resp.status().as_u16();
                let body = resp.text().await.unwrap_or_default();
                Err(DesktopBridgeError::Failed(format!("HTTP {code}: {body}")))
            }
        })
    }

    fn create_conversation<'a>(
        &'a self,
        prompt: &'a str,
        project_id: Option<&'a str>,
    ) -> Pin<Box<dyn Future<Output = Result<Option<String>, DesktopBridgeError>> + Send + 'a>> {
        Box::pin(async move {
            let ep = BridgeEndpointFile::load(&self.data_root)
                .ok_or_else(|| DesktopBridgeError::Unavailable("sidecar not running".into()))?;
            let url = format!("http://127.0.0.1:{}/new-conversation", ep.port);
            let resp = self
                .client
                .post(url)
                .timeout(Duration::from_secs(15))
                .bearer_auth(&ep.token)
                .json(&json!({
                    "prompt": prompt,
                    "projectId": project_id,
                }))
                .send()
                .await
                .map_err(|e| DesktopBridgeError::Unavailable(e.to_string()))?;

            if !resp.status().is_success() {
                let code = resp.status().as_u16();
                let body = resp.text().await.unwrap_or_default();
                return Err(DesktopBridgeError::Failed(format!("HTTP {code}: {body}")));
            }
            let parsed = resp
                .json::<NewConversationReply>()
                .await
                .map_err(|e| DesktopBridgeError::Failed(e.to_string()))?;
            Ok(parsed.conversation_id)
        })
    }

    fn cancel_turn<'a>(
        &'a self,
        conversation_id: &'a str,
        session_title: Option<&'a str>,
    ) -> Pin<Box<dyn Future<Output = Result<String, DesktopBridgeError>> + Send + 'a>> {
        Box::pin(async move {
            cdp_injector::cancel_turn_via_cdp(&self.client, conversation_id, session_title)
                .await
                .map_err(DesktopBridgeError::Failed)
        })
    }
}

struct GeminiConfigPaths {
    sidecar_dir: PathBuf,
    sidecar_manifest: PathBuf,
    config_json: PathBuf,
    hooks_json: PathBuf,
}

fn gemini_config_paths() -> Option<GeminiConfigPaths> {
    let home = dirs::home_dir()?;
    let config_root = home.join(".gemini").join("config");
    let sidecar_dir = config_root.join("sidecars").join(SIDECAR_ID);
    Some(GeminiConfigPaths {
        sidecar_manifest: sidecar_dir.join("sidecar.json"),
        sidecar_dir,
        config_json: config_root.join("config.json"),
        hooks_json: config_root.join("hooks.json"),
    })
}

fn is_sidecar_enabled_in_config(config_json_path: &Path) -> bool {
    let Ok(raw) = std::fs::read_to_string(config_json_path) else {
        return false;
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return false;
    };
    val.get("sidecars")
        .and_then(|s| s.get(SIDECAR_ID))
        .and_then(|entry| entry.get("enabled"))
        .and_then(Value::as_bool)
        .unwrap_or(false)
}

fn is_hook_installed(hooks_json_path: &Path) -> bool {
    let Ok(raw) = std::fs::read_to_string(hooks_json_path) else {
        return false;
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return false;
    };
    val.get(HOOK_GROUP_ID).is_some()
}

fn normalize_command_path(path: &Path) -> String {
    let raw = path.to_string_lossy().to_string();
    #[cfg(target_os = "windows")]
    {
        raw.replace('\\', "/")
    }
    #[cfg(not(target_os = "windows"))]
    {
        raw
    }
}

fn merge_sidecar_into_config(existing: Option<&str>, enable: bool) -> Result<String, String> {
    let mut root: Value = match existing {
        Some(text) if !text.trim().is_empty() => {
            serde_json::from_str(text).map_err(|e| format!("invalid config.json: {e}"))?
        }
        _ => Value::Object(Map::new()),
    };
    let obj = root
        .as_object_mut()
        .ok_or_else(|| "config.json root must be a JSON object".to_string())?;

    if enable {
        let sidecars = obj
            .entry("sidecars".to_string())
            .or_insert_with(|| Value::Object(Map::new()));
        if !sidecars.is_object() {
            *sidecars = Value::Object(Map::new());
        }
        if let Some(map) = sidecars.as_object_mut() {
            let entry = map
                .entry(SIDECAR_ID.to_string())
                .or_insert_with(|| Value::Object(Map::new()));
            if let Some(entry_obj) = entry.as_object_mut() {
                entry_obj.insert("enabled".to_string(), Value::Bool(true));
            } else {
                *entry = json!({ "enabled": true });
            }
        }
    } else if let Some(sidecars) = obj.get_mut("sidecars").and_then(Value::as_object_mut) {
        sidecars.remove(SIDECAR_ID);
    }

    serde_json::to_string_pretty(&root)
        .map(|s| format!("{s}\n"))
        .map_err(|e| format!("serialize config.json failed: {e}"))
}

fn merge_hooks_into_json(existing: Option<&str>, hook_cmd: Option<&str>) -> Result<String, String> {
    let mut root: Value = match existing {
        Some(text) if !text.trim().is_empty() => {
            serde_json::from_str(text).map_err(|e| format!("invalid hooks.json: {e}"))?
        }
        _ => Value::Object(Map::new()),
    };
    let obj = root
        .as_object_mut()
        .ok_or_else(|| "hooks.json root must be a JSON object".to_string())?;

    if let Some(cmd) = hook_cmd {
        let handler = json!({
            "type": "command",
            "command": cmd,
            "timeout": 5
        });
        obj.insert(
            HOOK_GROUP_ID.to_string(),
            json!({
                "PostInvocation": [handler.clone()],
                "Stop": [handler.clone()],
                "PostToolUse": [
                    {
                        "matcher": "*",
                        "hooks": [handler]
                    }
                ]
            }),
        );
    } else {
        obj.remove(HOOK_GROUP_ID);
    }

    serde_json::to_string_pretty(&root)
        .map(|s| format!("{s}\n"))
        .map_err(|e| format!("serialize hooks.json failed: {e}"))
}

fn write_file_atomic(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("mkdir failed: {e}"))?;
    }
    let tmp = path.with_extension("json.nekohub.tmp");
    std::fs::write(&tmp, content).map_err(|e| format!("write tmp failed: {e}"))?;
    std::fs::rename(&tmp, path).map_err(|e| format!("rename failed: {e}"))?;
    Ok(())
}

/// Installs the official Antigravity Sidecar (`~/.gemini/config/sidecars/nekohub-bridge/sidecar.json`),
/// enables it in `~/.gemini/config/config.json`, and registers low-latency sync hooks in `hooks.json`.
pub fn install_desktop_bridge(nekohub_bin: &Path) -> Result<PathBuf, String> {
    let paths = gemini_config_paths().ok_or_else(|| "Cannot resolve home directory".to_string())?;
    let bin_str = normalize_command_path(nekohub_bin);

    std::fs::create_dir_all(&paths.sidecar_dir)
        .map_err(|e| format!("failed to create sidecar dir: {e}"))?;

    let sidecar_manifest = json!({
        "display_name": "NekoHub Desktop Bridge",
        "description": "Official 2-way sync bridge letting NekoHub send prompts directly into Antigravity Desktop conversations via agentapi.",
        "command": bin_str,
        "args": ["sidecar-bridge"],
        "restart_policy": "always"
    });
    let manifest_text = serde_json::to_string_pretty(&sidecar_manifest)
        .map(|s| format!("{s}\n"))
        .map_err(|e| format!("serialize sidecar.json failed: {e}"))?;
    write_file_atomic(&paths.sidecar_manifest, &manifest_text)?;

    let existing_cfg = std::fs::read_to_string(&paths.config_json).ok();
    let updated_cfg = merge_sidecar_into_config(existing_cfg.as_deref(), true)?;
    write_file_atomic(&paths.config_json, &updated_cfg)?;

    let hook_cmd = format!("\"{bin_str}\" hook-nudge");
    let existing_hooks = std::fs::read_to_string(&paths.hooks_json).ok();
    let updated_hooks = merge_hooks_into_json(existing_hooks.as_deref(), Some(&hook_cmd))?;
    write_file_atomic(&paths.hooks_json, &updated_hooks)?;

    info!(
        manifest = %paths.sidecar_manifest.display(),
        "installed official Antigravity Desktop sidecar bridge & sync hooks"
    );
    Ok(paths.sidecar_manifest)
}

pub fn uninstall_desktop_bridge(data_root: &Path) -> Result<(), String> {
    let paths = gemini_config_paths().ok_or_else(|| "Cannot resolve home directory".to_string())?;
    if paths.sidecar_dir.exists() {
        let _ = std::fs::remove_dir_all(&paths.sidecar_dir);
    }
    if let Ok(existing_cfg) = std::fs::read_to_string(&paths.config_json)
        && let Ok(updated_cfg) = merge_sidecar_into_config(Some(&existing_cfg), false)
    {
        write_file_atomic(&paths.config_json, &updated_cfg)?;
    }
    if let Ok(existing_hooks) = std::fs::read_to_string(&paths.hooks_json)
        && let Ok(updated_hooks) = merge_hooks_into_json(Some(&existing_hooks), None)
    {
        write_file_atomic(&paths.hooks_json, &updated_hooks)?;
    }
    let _ = std::fs::remove_file(BridgeEndpointFile::file_path(data_root));
    info!("uninstalled Antigravity Desktop sidecar bridge & sync hooks");
    Ok(())
}

// ---------------------------------------------------------------------------
// Sidecar Bridge Server (`nekohub sidecar-bridge`, launched by Antigravity App)
// ---------------------------------------------------------------------------

#[derive(Clone)]
struct SidecarServerState {
    token: String,
    port: u16,
    pid: u32,
    started_at: String,
    agentapi_bin: Option<PathBuf>,
    ls_address: Option<String>,
    csrf_token: Option<String>,
    http: reqwest::Client,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BridgeHealthPayload {
    ok: bool,
    pid: u32,
    port: u16,
    has_agent_api: bool,
    has_conversation_service: bool,
    started_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SendMessageBody {
    conversation_id: String,
    prompt: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewConversationBody {
    prompt: String,
    #[serde(default)]
    project_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewConversationReply {
    ok: bool,
    conversation_id: Option<String>,
}

fn check_bearer(headers: &HeaderMap, expected: &str) -> bool {
    let Some(raw) = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
    else {
        return false;
    };
    let Some(tok) = raw
        .strip_prefix("Bearer ")
        .or_else(|| raw.strip_prefix("bearer "))
    else {
        return false;
    };
    let a = tok.trim().as_bytes();
    let b = expected.as_bytes();
    a.len() == b.len() && bool::from(a.ct_eq(b))
}

fn detect_agentapi_binary() -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    #[cfg(target_os = "windows")]
    let candidates = ["agentapi.exe", "agentapi.cmd", "agentapi.bat", "agentapi"];
    #[cfg(not(target_os = "windows"))]
    let candidates = ["agentapi"];

    for dir in std::env::split_paths(&path_var) {
        for name in candidates {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn build_sidecar_command(bin: &Path, args: &[&str]) -> tokio::process::Command {
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let ext = bin
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        if ext == "cmd" || ext == "bat" {
            let mut c = tokio::process::Command::new("cmd.exe");
            c.arg("/C").arg(bin);
            c
        } else {
            tokio::process::Command::new(bin)
        }
    };
    #[cfg(not(target_os = "windows"))]
    let mut cmd = tokio::process::Command::new(bin);

    for arg in args {
        cmd.arg(arg);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

async fn run_agentapi_with_fallback(
    bin: &Path,
    primary_args: &[&str],
    fallback_args: &[&str],
) -> Result<String, String> {
    let out = build_sidecar_command(bin, primary_args)
        .output()
        .await
        .map_err(|e| format!("failed to spawn agentapi: {e}"))?;
    if out.status.success() {
        return Ok(String::from_utf8_lossy(&out.stdout).trim().to_string());
    }
    let stderr1 = String::from_utf8_lossy(&out.stderr).trim().to_string();
    let stdout1 = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let combined = format!("{stderr1} {stdout1}").to_ascii_lowercase();
    if combined.contains("flag") || combined.contains("unknown") || combined.contains("usage") {
        let out2 = build_sidecar_command(bin, fallback_args)
            .output()
            .await
            .map_err(|e| format!("failed to spawn agentapi fallback: {e}"))?;
        if out2.status.success() {
            return Ok(String::from_utf8_lossy(&out2.stdout).trim().to_string());
        }
        let stderr2 = String::from_utf8_lossy(&out2.stderr).trim().to_string();
        return Err(if stderr2.is_empty() { stderr1 } else { stderr2 });
    }
    Err(if stderr1.is_empty() { stdout1 } else { stderr1 })
}

fn extract_uuid_from_text(text: &str) -> Option<String> {
    for raw in text.split(|c: char| !(c.is_ascii_alphanumeric() || c == '-')) {
        if raw.len() == 36 && Uuid::parse_str(raw).is_ok() {
            return Some(raw.to_string());
        }
    }
    None
}

async fn sidecar_health(
    State(st): State<Arc<SidecarServerState>>,
    headers: HeaderMap,
) -> impl IntoResponse {
    if !check_bearer(&headers, &st.token) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "unauthorized" })),
        )
            .into_response();
    }
    Json(BridgeHealthPayload {
        ok: true,
        pid: st.pid,
        port: st.port,
        has_agent_api: st.agentapi_bin.is_some(),
        has_conversation_service: st.ls_address.is_some() && st.csrf_token.is_some(),
        started_at: st.started_at.clone(),
    })
    .into_response()
}

async fn sidecar_send_message(
    State(st): State<Arc<SidecarServerState>>,
    headers: HeaderMap,
    Json(body): Json<SendMessageBody>,
) -> impl IntoResponse {
    if !check_bearer(&headers, &st.token) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "unauthorized" })),
        )
            .into_response();
    }
    let cid = body.conversation_id.trim();
    let prompt = body.prompt.trim();
    if cid.is_empty() || prompt.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "conversationId and prompt are required" })),
        )
            .into_response();
    }
    let Some(ref bin) = st.agentapi_bin else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "agentapi binary not found on sidecar PATH" })),
        )
            .into_response();
    };
    // `agentapi send-message <conversation_id> <prompt>` joins all args after `<conversation_id>`
    // verbatim into the message content (do NOT pass `--` or it becomes part of the prompt text).
    match build_sidecar_command(bin, &["send-message", cid, prompt])
        .output()
        .await
    {
        Ok(out) if out.status.success() => {
            let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
            Json(json!({ "ok": true, "stdout": stdout })).into_response()
        }
        Ok(out) => {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let err = if stderr.is_empty() { stdout } else { stderr };
            warn!(conversation_id = cid, "agentapi send-message failed: {err}");
            (StatusCode::BAD_GATEWAY, Json(json!({ "error": err }))).into_response()
        }
        Err(err) => {
            warn!(conversation_id = cid, "failed to spawn agentapi: {err}");
            (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": format!("failed to spawn agentapi: {err}") })),
            )
                .into_response()
        }
    }
}

async fn sidecar_new_conversation(
    State(st): State<Arc<SidecarServerState>>,
    headers: HeaderMap,
    Json(body): Json<NewConversationBody>,
) -> impl IntoResponse {
    if !check_bearer(&headers, &st.token) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "unauthorized" })),
        )
            .into_response();
    }
    let prompt = body.prompt.trim();
    if prompt.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "prompt is required" })),
        )
            .into_response();
    }

    // Prefer official `ConversationService/CreateConversation` when available because it accepts
    // explicit `projectId` and returns the exact `conversation.id` in JSON.
    if let (Some(addr), Some(csrf)) = (&st.ls_address, &st.csrf_token) {
        let mut req_body = json!({
            "prompt": [{ "text": prompt }]
        });
        if let Some(pid) = body.project_id.as_deref().filter(|s| !s.trim().is_empty())
            && let Some(obj) = req_body.as_object_mut()
        {
            obj.insert("projectId".to_string(), Value::String(pid.to_string()));
        }
        let url = format!("http://{addr}/product.v1.ConversationService/CreateConversation");
        if let Ok(resp) = st
            .http
            .post(url)
            .header("Content-Type", "application/json")
            .header("Connect-Protocol-Version", "1")
            .header("x-antigravity-csrf-token", csrf)
            .json(&req_body)
            .send()
            .await
            && resp.status().is_success()
            && let Ok(val) = resp.json::<Value>().await
        {
            let cid = val
                .get("conversation")
                .and_then(|c| c.get("id"))
                .and_then(Value::as_str)
                .map(ToString::to_string);
            return Json(NewConversationReply {
                ok: true,
                conversation_id: cid,
            })
            .into_response();
        }
    }

    let Some(ref bin) = st.agentapi_bin else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "neither ConversationService nor agentapi is available" })),
        )
            .into_response();
    };
    match run_agentapi_with_fallback(
        bin,
        &["new-conversation", "--", prompt],
        &["new-conversation", prompt],
    )
    .await
    {
        Ok(stdout) => Json(NewConversationReply {
            ok: true,
            conversation_id: extract_uuid_from_text(&stdout),
        })
        .into_response(),
        Err(err) => {
            warn!("agentapi new-conversation failed: {err}");
            (StatusCode::BAD_GATEWAY, Json(json!({ "error": err }))).into_response()
        }
    }
}

fn build_sidecar_router(state: Arc<SidecarServerState>) -> Router {
    Router::new()
        .route("/health", get(sidecar_health))
        .route("/send-message", post(sidecar_send_message))
        .route("/new-conversation", post(sidecar_new_conversation))
        .with_state(state)
}

/// Runs the official Antigravity Sidecar local loopback bridge (`nekohub sidecar-bridge`).
pub async fn run_sidecar_bridge(data_root: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let pid = std::process::id();
    let started_at = Utc::now().to_rfc3339();

    let agentapi_bin = detect_agentapi_binary();
    let ls_address = std::env::var("ANTIGRAVITY_LS_ADDRESS")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let csrf_token = std::env::var("ANTIGRAVITY_CSRF_TOKEN")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let has_agent_api = agentapi_bin.is_some();
    let has_conversation_service = ls_address.is_some() && csrf_token.is_some();

    let ep = BridgeEndpointFile {
        port,
        token: token.clone(),
        pid,
        has_agent_api,
        has_conversation_service,
        started_at: started_at.clone(),
    };
    ep.save_atomic(data_root)?;

    info!(
        port,
        pid,
        has_agent_api,
        has_conversation_service,
        "NekoHub official Antigravity sidecar bridge ready"
    );

    let http = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(15))
        .build()?;
    let state = Arc::new(SidecarServerState {
        token,
        port,
        pid,
        started_at,
        agentapi_bin,
        ls_address,
        csrf_token,
        http,
    });
    let app = build_sidecar_router(state);

    let shutdown = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    let result = axum::serve(listener, app)
        .with_graceful_shutdown(shutdown)
        .await;

    let _ = std::fs::remove_file(BridgeEndpointFile::file_path(data_root));
    result?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Low-Latency Hook Nudge (`nekohub hook-nudge`, called by Antigravity Hooks)
// ---------------------------------------------------------------------------

/// Reads hook JSON from stdin (best-effort) and nudges local `nekohub.exe` so Desktop turns
/// stream to iPhone in <30ms. Always returns `Ok(())` and prints nothing to stdout.
pub async fn run_hook_nudge(data_root: &Path) {
    let mut raw = String::new();
    let mut stdin = std::io::stdin().take(65_536);
    let _ = stdin.read_to_string(&mut raw);

    let conversation_id = serde_json::from_str::<Value>(&raw).ok().and_then(|v| {
        v.get("conversationId")
            .and_then(Value::as_str)
            .map(ToString::to_string)
    });

    let token = std::env::var("NEKOHUB_TOKEN")
        .or_else(|_| std::env::var("GRAVITY_HUB_TOKEN"))
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            std::fs::read_to_string(data_root.join("auth.token"))
                .ok()
                .map(|s| s.trim().to_string())
        });
    let Some(tok) = token.filter(|s| !s.is_empty()) else {
        return;
    };

    let base_url = std::env::var("NEKOHUB_URL")
        .or_else(|_| std::env::var("GRAVITY_HUB_URL"))
        .unwrap_or_else(|_| "http://127.0.0.1:7420".to_string());
    let url = format!(
        "{}/api/desktop-bridge/nudge",
        base_url.trim_end_matches('/')
    );

    let Ok(client) = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_millis(600))
        .build()
    else {
        return;
    };
    let _ = client
        .post(url)
        .bearer_auth(tok)
        .json(&json!({ "conversationId": conversation_id }))
        .send()
        .await;
}

// ---------------------------------------------------------------------------
// Main Server API Handlers (`/api/desktop-bridge/*`)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NudgeBody {
    conversation_id: Option<String>,
}

pub(crate) async fn api_desktop_bridge_status(State(state): State<AppState>) -> impl IntoResponse {
    Json(state.desktop_bridge.status().await)
}

pub(crate) async fn api_desktop_bridge_install(State(state): State<AppState>) -> impl IntoResponse {
    let bin = state.desktop_bridge.nekohub_bin().to_path_buf();
    match tokio::task::spawn_blocking(move || install_desktop_bridge(&bin)).await {
        Ok(Ok(_)) => {
            let status = state.desktop_bridge.status().await;
            Json(json!({ "ok": true, "status": status })).into_response()
        }
        Ok(Err(err)) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": err })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_desktop_bridge_uninstall(
    State(state): State<AppState>,
) -> impl IntoResponse {
    let root = state.desktop_bridge.data_root().to_path_buf();
    match tokio::task::spawn_blocking(move || uninstall_desktop_bridge(&root)).await {
        Ok(Ok(())) => {
            let status = state.desktop_bridge.status().await;
            Json(json!({ "ok": true, "status": status })).into_response()
        }
        Ok(Err(err)) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": err })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_desktop_bridge_nudge(
    State(state): State<AppState>,
    body: Option<Json<NudgeBody>>,
) -> impl IntoResponse {
    let cid = body.and_then(|Json(b)| b.conversation_id);
    let rt = Arc::clone(&state.runtime);
    tokio::spawn(async move {
        rt.nudge_desktop_sync(cid.as_deref()).await;
    });
    Json(json!({ "ok": true }))
}

pub(crate) async fn api_desktop_bridge_create_cdp_shortcut(
    State(state): State<AppState>,
) -> impl IntoResponse {
    let bin = state.desktop_bridge.nekohub_bin().to_path_buf();
    match tokio::task::spawn_blocking(move || cdp_injector::create_antigravity_cdp_shortcut(&bin))
        .await
    {
        Ok(Ok(path)) => {
            let status = state.desktop_bridge.status().await;
            Json(json!({
                "ok": true,
                "shortcutPath": path.to_string_lossy().to_string(),
                "status": status,
            }))
            .into_response()
        }
        Ok(Err(err)) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": err })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": err.to_string() })),
        )
            .into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use tower::ServiceExt;

    #[test]
    fn merges_and_removes_sidecar_preserving_existing_config() {
        let existing = r#"{
            "plugins": { "cloudflare": { "enabled": true } },
            "sidecars": {
                "swarm/swarm_board": { "projectId": "abc", "schemaVersion": 1 }
            },
            "userSettings": { "theme": "dark" }
        }"#;
        let enabled = merge_sidecar_into_config(Some(existing), true).unwrap();
        let parsed: Value = serde_json::from_str(&enabled).unwrap();
        assert_eq!(
            parsed["plugins"]["cloudflare"]["enabled"],
            Value::Bool(true)
        );
        assert_eq!(
            parsed["sidecars"]["swarm/swarm_board"]["projectId"],
            Value::String("abc".into())
        );
        assert_eq!(parsed["sidecars"][SIDECAR_ID]["enabled"], Value::Bool(true));
        assert_eq!(
            parsed["userSettings"]["theme"],
            Value::String("dark".into())
        );

        let disabled = merge_sidecar_into_config(Some(&enabled), false).unwrap();
        let parsed2: Value = serde_json::from_str(&disabled).unwrap();
        assert!(parsed2["sidecars"].get(SIDECAR_ID).is_none());
        assert_eq!(
            parsed2["sidecars"]["swarm/swarm_board"]["projectId"],
            Value::String("abc".into())
        );
    }

    #[test]
    fn merges_and_removes_hooks_preserving_existing_groups() {
        let existing = r#"{
            "orca-status": {
                "Stop": [{ "type": "command", "command": "orca-stop.cmd", "timeout": 10 }]
            }
        }"#;
        let added =
            merge_hooks_into_json(Some(existing), Some("\"C:/bin/nekohub.exe\" hook-nudge"))
                .unwrap();
        let v: Value = serde_json::from_str(&added).unwrap();
        assert!(v.get("orca-status").is_some());
        assert!(v.get(HOOK_GROUP_ID).is_some());
        assert_eq!(
            v[HOOK_GROUP_ID]["Stop"][0]["command"],
            Value::String("\"C:/bin/nekohub.exe\" hook-nudge".into())
        );

        let removed = merge_hooks_into_json(Some(&added), None).unwrap();
        let v2: Value = serde_json::from_str(&removed).unwrap();
        assert!(v2.get("orca-status").is_some());
        assert!(v2.get(HOOK_GROUP_ID).is_none());
    }

    #[test]
    fn extracts_uuid_from_agentapi_stdout() {
        let id =
            extract_uuid_from_text("Created conversation 617d3fea-d95e-4abd-834d-6a2e0319850f\n");
        assert_eq!(id.as_deref(), Some("617d3fea-d95e-4abd-834d-6a2e0319850f"));
        assert_eq!(extract_uuid_from_text("no id here"), None);
    }

    #[tokio::test]
    async fn sidecar_health_enforces_bearer_auth() {
        let state = Arc::new(SidecarServerState {
            token: "secret-bridge-token".into(),
            port: 55123,
            pid: 42,
            started_at: "2026-12-04T00:00:00Z".into(),
            agentapi_bin: None,
            ls_address: Some("127.0.0.1:9999".into()),
            csrf_token: Some("csrf".into()),
            http: reqwest::Client::new(),
        });
        let app = build_sidecar_router(state);

        let unauth = app
            .clone()
            .oneshot(Request::get("/health").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);

        let authed = app
            .oneshot(
                Request::get("/health")
                    .header("Authorization", "Bearer secret-bridge-token")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(authed.status(), StatusCode::OK);
    }
}
