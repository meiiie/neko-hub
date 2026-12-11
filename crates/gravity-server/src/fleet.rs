use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::Json;
use axum::body::Body;
use axum::extract::{Path, Request, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use futures_util::future::join_all;
use gravity_core::HubRuntime;
use gravity_protocol::{
    FleetNodeProjects, FleetProjectsResponse, FleetStatusResponse, HubHealthResponse,
    PeerNodeConfig, PeerNodeStatus, ProjectGroup, UsageSummaryResponse,
};
use isideload::util::keyring_storage::KeyringStorage;
use isideload::util::storage::SideloadingStorage;
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use tracing::info;
use url::Url;
use uuid::Uuid;

use crate::AppState;

const PEER_KEYRING_SERVICE: &str = "gravityhub-peer";
#[cfg(target_os = "windows")]
const AGY_KEYRING_TARGET: &str = "gemini:antigravity";
const AGY_KEYRING_SERVICE: &str = "gemini";
const AGY_KEYRING_KEY: &str = "antigravity";
const VAULT_KEYRING_SERVICE: &str = "gravityhub-account-vault";

fn peer_keyring() -> KeyringStorage {
    KeyringStorage::new(PEER_KEYRING_SERVICE.to_string())
}

pub(crate) fn retrieve_peer_token(node_id: &str) -> Option<String> {
    peer_keyring().retrieve(node_id).ok().flatten()
}

fn vault_keyring() -> KeyringStorage {
    KeyringStorage::new(VAULT_KEYRING_SERVICE.to_string())
}

fn agy_keyring_entry() -> Result<keyring::Entry, keyring::Error> {
    #[cfg(target_os = "windows")]
    {
        keyring::Entry::new_with_target(AGY_KEYRING_TARGET, AGY_KEYRING_SERVICE, AGY_KEYRING_KEY)
    }
    #[cfg(not(target_os = "windows"))]
    {
        keyring::Entry::new(AGY_KEYRING_SERVICE, AGY_KEYRING_KEY)
    }
}

fn read_agy_oauth_secret() -> Result<Option<String>, String> {
    let entry = agy_keyring_entry().map_err(|e| e.to_string())?;
    match entry.get_secret() {
        Ok(bytes) if !bytes.is_empty() => Ok(Some(hex::encode(bytes))),
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

fn write_agy_oauth_secret(hex_payload: &str) -> Result<(), String> {
    let bytes =
        hex::decode(hex_payload).map_err(|e| format!("Dữ liệu bản sao không hợp lệ: {e}"))?;
    let entry = agy_keyring_entry().map_err(|e| e.to_string())?;
    entry.set_secret(&bytes).map_err(|e| e.to_string())
}

static LAST_HANDLED_AGY_FINGERPRINT: Mutex<Option<String>> = Mutex::new(None);

fn hash_agy_secret(secret: &str) -> Option<String> {
    if secret.is_empty() {
        return None;
    }
    Some(hex::encode(Sha256::digest(secret.as_bytes())))
}

fn record_handled_agy_fingerprint(fp: Option<String>) {
    if let Ok(mut guard) = LAST_HANDLED_AGY_FINGERPRINT.lock() {
        *guard = fp;
    }
}

fn read_agy_oauth_fingerprint_checked() -> Result<Option<String>, String> {
    let secret = read_agy_oauth_secret()?;
    Ok(secret.as_deref().and_then(hash_agy_secret))
}

/// Computes a non-reversible SHA-256 fingerprint of the active OS Keyring `gemini:antigravity`
/// secret so account switches in Antigravity Real are detected without ever storing or logging tokens.
#[must_use]
pub fn read_agy_oauth_fingerprint() -> Option<String> {
    read_agy_oauth_fingerprint_checked().ok().flatten()
}

/// Background watcher polling the OS Keyring `gemini:antigravity` SHA-256 fingerprint every 4s.
/// Whenever the user switches Google accounts in Antigravity Real, automatically recycles the
/// long-lived `agy acp` child process, clears stale caches, and broadcasts `AccountChanged`
/// to every connected phone & desktop client (zero manual restart required).
pub fn spawn_antigravity_account_watcher(runtime: Arc<HubRuntime>) {
    tokio::spawn(async move {
        if let Ok(Ok(initial_fp)) =
            tokio::task::spawn_blocking(read_agy_oauth_fingerprint_checked).await
        {
            record_handled_agy_fingerprint(initial_fp);
        }
        let mut ticker = tokio::time::interval(Duration::from_secs(4));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        // Consume the immediate first tick so we wait 4s before the first comparison.
        ticker.tick().await;

        loop {
            ticker.tick().await;
            let Ok(Ok(next_fp)) =
                tokio::task::spawn_blocking(read_agy_oauth_fingerprint_checked).await
            else {
                // Ignore transient OS Keyring read errors rather than treating them as a sign-out.
                continue;
            };
            let changed = LAST_HANDLED_AGY_FINGERPRINT
                .lock()
                .ok()
                .is_some_and(|mut guard| {
                    if *guard == next_fp {
                        false
                    } else {
                        guard.clone_from(&next_fp);
                        true
                    }
                });
            if changed {
                let fp_prefix = next_fp
                    .as_deref()
                    .map_or("signed_out", |s| &s[..s.len().min(10)]);
                info!(
                    fingerprint = fp_prefix,
                    "detected Antigravity OS Keyring account switch — syncing runtime without restart"
                );
                runtime
                    .handle_antigravity_account_changed("os_keyring_changed")
                    .await;
            }
        }
    });
}

fn parse_pair_url(raw: &str) -> Result<(String, Option<String>, String), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Đường dẫn node không được để trống.".to_string());
    }
    let candidate = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("http://{trimmed}")
    };
    let parsed =
        Url::parse(&candidate).map_err(|_| "Định dạng URL node không hợp lệ.".to_string())?;
    let scheme = parsed.scheme();
    if scheme != "http" && scheme != "https" {
        return Err("Chỉ hỗ trợ giao thức http:// hoặc https://.".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "Thiếu tên máy chủ trong URL.".to_string())?;
    let origin = match parsed.port() {
        Some(p) => format!("{scheme}://{host}:{p}"),
        None => format!("{scheme}://{host}"),
    };
    let mut token = None;
    if let Some(frag) = parsed.fragment() {
        for part in frag.split('&') {
            if let Some(val) = part.strip_prefix("token=")
                && !val.trim().is_empty()
            {
                token = Some(val.trim().to_string());
            }
        }
    }
    if token.is_none() {
        for (k, v) in parsed.query_pairs() {
            if k == "token" && !v.trim().is_empty() {
                token = Some(v.trim().to_string());
            }
        }
    }
    Ok((origin, token, host.to_string()))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AddPeerNodeBody {
    #[serde(default)]
    pair_url: Option<String>,
    #[serde(default)]
    origin: Option<String>,
    #[serde(default)]
    token: Option<String>,
    #[serde(default)]
    label: Option<String>,
    #[serde(default)]
    machine_group: Option<String>,
    #[serde(default)]
    account_email: Option<String>,
    #[serde(default)]
    accent_hex: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SnapshotAccountBody {
    label: String,
    #[serde(default)]
    email: Option<String>,
}

async fn poll_peer_status(client: &reqwest::Client, peer: PeerNodeConfig) -> PeerNodeStatus {
    let token = peer_keyring().retrieve(&peer.id).ok().flatten();
    let started = Instant::now();
    let health_url = format!("{}/api/health", peer.origin.trim_end_matches('/'));
    let mut req = client.get(&health_url);
    if let Some(ref tok) = token {
        req = req.bearer_auth(tok);
    }

    match req.send().await {
        Ok(resp) if resp.status().is_success() => {
            let latency_ms = started.elapsed().as_millis() as u64;
            match resp.json::<HubHealthResponse>().await {
                Ok(health) => {
                    let usage_url = format!("{}/api/usage", peer.origin.trim_end_matches('/'));
                    let mut ureq = client.get(&usage_url);
                    if let Some(ref tok) = token {
                        ureq = ureq.bearer_auth(tok);
                    }
                    let usage = match ureq.send().await {
                        Ok(ur) if ur.status().is_success() => {
                            ur.json::<UsageSummaryResponse>().await.ok()
                        }
                        _ => None,
                    };
                    let primary_pool = usage.as_ref().and_then(|u| u.pools.first());
                    PeerNodeStatus {
                        id: peer.id,
                        is_self: false,
                        label: peer.label,
                        origin: peer.origin,
                        machine_group: peer.machine_group,
                        account_email: peer.account_email.or(health.account_email),
                        tier_name: health.account_tier.map(|t| t.name),
                        accent_hex: peer.accent_hex,
                        online: true,
                        latency_ms: Some(latency_ms),
                        active_sessions: health.active_sessions,
                        total_sessions: health.total_sessions,
                        providers: health.providers,
                        calls_5h: primary_pool.map(|p| p.calls_5h),
                        quota_5h_pct: primary_pool.and_then(|p| p.quota_pct_5h),
                        quota_7d_pct: primary_pool.and_then(|p| p.quota_pct_7d),
                        error: None,
                    }
                }
                Err(err) => offline_peer_status(peer, format!("JSON không hợp lệ: {err}")),
            }
        }
        Ok(resp) => offline_peer_status(peer, format!("HTTP {}", resp.status().as_u16())),
        Err(err) => offline_peer_status(peer, err.to_string()),
    }
}

fn offline_peer_status(peer: PeerNodeConfig, err: String) -> PeerNodeStatus {
    PeerNodeStatus {
        id: peer.id,
        is_self: false,
        label: peer.label,
        origin: peer.origin,
        machine_group: peer.machine_group,
        account_email: peer.account_email,
        tier_name: None,
        accent_hex: peer.accent_hex,
        online: false,
        latency_ms: None,
        active_sessions: 0,
        total_sessions: 0,
        providers: Vec::new(),
        calls_5h: None,
        quota_5h_pct: None,
        quota_7d_pct: None,
        error: Some(err),
    }
}

pub(crate) async fn api_fleet_status(State(state): State<AppState>) -> Response {
    let self_health = state.runtime.health().await;
    let self_usage = state.runtime.usage_summary(false).await;
    let primary_pool = self_usage.pools.first();
    let self_origin = state
        .network
        .public_origin
        .clone()
        .or_else(|| state.network.lan_origin.clone())
        .unwrap_or_else(|| format!("http://{}", state.network.bind_addr));
    let self_label = self_health
        .node_label
        .clone()
        .unwrap_or_else(|| self_health.hostname.clone());

    let self_node = PeerNodeStatus {
        id: "self".to_string(),
        is_self: true,
        label: self_label,
        origin: self_origin,
        machine_group: Some(self_health.hostname.clone()),
        account_email: self_health.account_email.clone(),
        tier_name: self_health.account_tier.as_ref().map(|t| t.name.clone()),
        accent_hex: Some("#34d399".to_string()),
        online: true,
        latency_ms: Some(0),
        active_sessions: self_health.active_sessions,
        total_sessions: self_health.total_sessions,
        providers: self_health.providers.clone(),
        calls_5h: primary_pool.map(|p| p.calls_5h),
        quota_5h_pct: primary_pool.and_then(|p| p.quota_pct_5h),
        quota_7d_pct: primary_pool.and_then(|p| p.quota_pct_7d),
        error: None,
    };

    let peers_cfg = state.runtime.list_peer_nodes().await.unwrap_or_default();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());
    let peers = join_all(peers_cfg.into_iter().map(|p| poll_peer_status(&client, p))).await;

    Json(FleetStatusResponse { self_node, peers }).into_response()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteProjectsPayload {
    #[serde(default)]
    projects: Vec<ProjectGroup>,
}

async fn poll_peer_projects(client: &reqwest::Client, peer: PeerNodeConfig) -> FleetNodeProjects {
    let token = peer_keyring().retrieve(&peer.id).ok().flatten();
    let base = peer.origin.trim_end_matches('/');
    let started = Instant::now();

    let mut health_req = client.get(format!("{base}/api/health"));
    let mut proj_req = client.get(format!("{base}/api/projects"));
    if let Some(ref tok) = token {
        health_req = health_req.bearer_auth(tok);
        proj_req = proj_req.bearer_auth(tok);
    }

    let (health_reply, proj_reply) = tokio::join!(health_req.send(), proj_req.send());
    let latency_ms = started.elapsed().as_millis() as u64;

    let health = match health_reply {
        Ok(r) if r.status().is_success() => r.json::<HubHealthResponse>().await.ok(),
        Ok(r) => {
            return FleetNodeProjects {
                node_id: peer.id,
                label: peer.label,
                is_self: false,
                online: false,
                origin: peer.origin,
                hostname: None,
                latency_ms: None,
                error: Some(format!("HTTP {}", r.status().as_u16())),
                projects: Vec::new(),
                providers: Vec::new(),
                default_config_options: Vec::new(),
                available_models: Vec::new(),
            };
        }
        Err(err) => {
            return FleetNodeProjects {
                node_id: peer.id,
                label: peer.label,
                is_self: false,
                online: false,
                origin: peer.origin,
                hostname: None,
                latency_ms: None,
                error: Some(err.to_string()),
                projects: Vec::new(),
                providers: Vec::new(),
                default_config_options: Vec::new(),
                available_models: Vec::new(),
            };
        }
    };

    let projects = match proj_reply {
        Ok(r) if r.status().is_success() => r
            .json::<RemoteProjectsPayload>()
            .await
            .map(|p| p.projects)
            .unwrap_or_default(),
        _ => Vec::new(),
    };

    match health {
        Some(h) => FleetNodeProjects {
            node_id: peer.id,
            label: peer.label,
            is_self: false,
            online: true,
            origin: peer.origin,
            hostname: Some(h.hostname),
            latency_ms: Some(latency_ms),
            error: None,
            projects,
            providers: h.providers,
            default_config_options: h.default_config_options,
            available_models: h.available_models,
        },
        None => FleetNodeProjects {
            node_id: peer.id,
            label: peer.label,
            is_self: false,
            online: false,
            origin: peer.origin,
            hostname: None,
            latency_ms: None,
            error: Some("Phản hồi /api/health không hợp lệ.".to_string()),
            projects: Vec::new(),
            providers: Vec::new(),
            default_config_options: Vec::new(),
            available_models: Vec::new(),
        },
    }
}

/// Aggregates projects, sessions, and available harnesses across `self` and all registered peer laptops
/// in parallel so the UI renders a unified Multi-Device sidebar & device switcher in a single call.
pub(crate) async fn api_fleet_projects(State(state): State<AppState>) -> Response {
    let (self_health, self_projects, peers_cfg) = tokio::join!(
        state.runtime.health(),
        state.runtime.list_projects(),
        state.runtime.list_peer_nodes(),
    );
    let self_origin = state
        .network
        .public_origin
        .clone()
        .or_else(|| state.network.lan_origin.clone())
        .unwrap_or_else(|| format!("http://{}", state.network.bind_addr));
    let self_label = self_health
        .node_label
        .clone()
        .unwrap_or_else(|| self_health.hostname.clone());

    let self_node = FleetNodeProjects {
        node_id: "self".to_string(),
        label: self_label,
        is_self: true,
        online: true,
        origin: self_origin,
        hostname: Some(self_health.hostname),
        latency_ms: Some(0),
        error: None,
        projects: self_projects,
        providers: self_health.providers,
        default_config_options: self_health.default_config_options,
        available_models: self_health.available_models,
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(3500))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());
    let peer_nodes = join_all(
        peers_cfg
            .unwrap_or_default()
            .into_iter()
            .map(|p| poll_peer_projects(&client, p)),
    )
    .await;

    let mut nodes = Vec::with_capacity(1 + peer_nodes.len());
    nodes.push(self_node);
    nodes.extend(peer_nodes);

    Json(FleetProjectsResponse { nodes }).into_response()
}

/// 1-click connection test for a Pair URL or peer origin+token before saving.
pub(crate) async fn api_fleet_test_peer(Json(body): Json<AddPeerNodeBody>) -> Response {
    let raw_target = body
        .pair_url
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .or(body.origin.as_deref());
    let Some(raw_target) = raw_target else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Cần nhập Pair URL hoặc địa chỉ máy chủ peer." })),
        )
            .into_response();
    };
    let (origin, parsed_token, host_label) = match parse_pair_url(raw_target) {
        Ok(v) => v,
        Err(msg) => {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response();
        }
    };
    let final_token = body
        .token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .or(parsed_token);

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());
    let started = Instant::now();
    let mut req = client.get(format!("{}/api/health", origin.trim_end_matches('/')));
    if let Some(ref tok) = final_token {
        req = req.bearer_auth(tok);
    }

    match req.send().await {
        Ok(resp) if resp.status().is_success() => {
            let latency_ms = started.elapsed().as_millis() as u64;
            match resp.json::<HubHealthResponse>().await {
                Ok(health) => Json(json!({
                    "ok": true,
                    "origin": origin,
                    "hostname": health.hostname,
                    "label": health.node_label.unwrap_or(host_label),
                    "latencyMs": latency_ms,
                    "activeSessions": health.active_sessions,
                    "totalSessions": health.total_sessions,
                    "providers": health.providers,
                }))
                .into_response(),
                Err(err) => (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({ "error": format!("Máy chủ phản hồi không phải NekoHub: {err}") })),
                )
                    .into_response(),
            }
        }
        Ok(resp) if resp.status() == reqwest::StatusCode::UNAUTHORIZED => (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Sai hoặc thiếu auth token (#token=...) của máy kia." })),
        )
            .into_response(),
        Ok(resp) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": format!("Peer trả về HTTP {}", resp.status().as_u16()) })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": format!("Không kết nối được tới {origin}: {err}") })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_fleet_add_peer(
    State(state): State<AppState>,
    Json(body): Json<AddPeerNodeBody>,
) -> Response {
    let raw_target = body
        .pair_url
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .or(body.origin.as_deref());
    let Some(raw_target) = raw_target else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Cần nhập Pair URL hoặc địa chỉ máy chủ peer." })),
        )
            .into_response();
    };

    let (origin, parsed_token, host_label) = match parse_pair_url(raw_target) {
        Ok(v) => v,
        Err(msg) => {
            return (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response();
        }
    };
    let final_token = body
        .token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .or(parsed_token);
    let label = body
        .label
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&host_label);
    let new_id = format!("node_{}", &Uuid::new_v4().simple().to_string()[..10]);

    let saved = match state
        .runtime
        .upsert_peer_node(
            &new_id,
            label,
            &origin,
            body.machine_group.as_deref(),
            body.account_email.as_deref(),
            body.accent_hex.as_deref(),
        )
        .await
    {
        Ok(p) => p,
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": err.to_string() })),
            )
                .into_response();
        }
    };

    if let Some(tok) = final_token {
        let _ = peer_keyring().store(&saved.id, &tok);
    }

    Json(json!({ "ok": true, "peer": saved })).into_response()
}

pub(crate) async fn api_fleet_delete_peer(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    let _ = peer_keyring().delete(&id);
    match state.runtime.delete_peer_node(&id).await {
        Ok(true) => Json(json!({ "ok": true })).into_response(),
        Ok(false) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Không tìm thấy peer node." })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

/// Authenticated HTTP reverse proxy forwarding `/api/nodes/{node_id}/{*rest}` to a registered peer node.
pub(crate) async fn api_node_proxy(
    State(state): State<AppState>,
    Path((node_id, rest)): Path<(String, String)>,
    req: Request,
) -> Response {
    let Ok(Some(peer)) = state.runtime.get_peer_node(&node_id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Peer node không tồn tại trong sổ đăng ký." })),
        )
            .into_response();
    };
    let token = peer_keyring().retrieve(&peer.id).ok().flatten();
    let method = req.method().clone();
    let query = req
        .uri()
        .query()
        .map(|q| format!("?{q}"))
        .unwrap_or_default();
    let target_url = format!(
        "{}/api/{}{}",
        peer.origin.trim_end_matches('/'),
        rest.trim_start_matches('/'),
        query
    );

    let content_type = req
        .headers()
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(ToString::to_string);
    let if_none_match = req
        .headers()
        .get(axum::http::header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        .map(ToString::to_string);
    let Ok(body_bytes) = axum::body::to_bytes(req.into_body(), 16 * 1024 * 1024).await else {
        return (
            StatusCode::PAYLOAD_TOO_LARGE,
            Json(json!({ "error": "Payload vượt quá 16 MB." })),
        )
            .into_response();
    };

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());
    let req_method =
        reqwest::Method::from_bytes(method.as_str().as_bytes()).unwrap_or(reqwest::Method::GET);
    let mut builder = client.request(req_method, &target_url);
    if let Some(tok) = token {
        builder = builder.bearer_auth(tok);
    }
    if let Some(ct) = content_type {
        builder = builder.header("content-type", ct);
    }
    if let Some(inm) = if_none_match {
        builder = builder.header("if-none-match", inm);
    }
    if !body_bytes.is_empty() {
        builder = builder.body(body_bytes);
    }

    match builder.send().await {
        Ok(upstream) => {
            let status =
                StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
            let mut out_headers = HeaderMap::new();
            if let Some(ct) = upstream.headers().get("content-type")
                && let Ok(val) = HeaderValue::from_bytes(ct.as_bytes())
            {
                out_headers.insert(HeaderName::from_static("content-type"), val);
            }
            if let Some(etag) = upstream.headers().get("etag")
                && let Ok(val) = HeaderValue::from_bytes(etag.as_bytes())
            {
                out_headers.insert(HeaderName::from_static("etag"), val);
            }
            let bytes = upstream.bytes().await.unwrap_or_default();
            (status, out_headers, Body::from(bytes)).into_response()
        }
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": format!("Không nối được tới peer {}: {err}", peer.label) })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_list_accounts(State(state): State<AppState>) -> Response {
    let accounts = state
        .runtime
        .list_saved_accounts()
        .await
        .unwrap_or_default();
    let has_active_keyring = read_agy_oauth_secret()
        .ok()
        .flatten()
        .is_some_and(|s| !s.is_empty());
    Json(json!({
        "accounts": accounts,
        "keyringPresent": has_active_keyring
    }))
    .into_response()
}

pub(crate) async fn api_snapshot_account(
    State(state): State<AppState>,
    Json(body): Json<SnapshotAccountBody>,
) -> Response {
    let label = body.label.trim();
    if label.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Cần đặt tên gợi nhớ cho tài khoản." })),
        )
            .into_response();
    }
    let secret = match read_agy_oauth_secret() {
        Ok(Some(s)) if !s.is_empty() => s,
        Ok(_) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({
                    "error": "Chưa tìm thấy phiên đăng nhập Antigravity trong trình quản lý khóa OS (gemini:antigravity)."
                })),
            )
                .into_response();
        }
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": format!("Không đọc được OS Keyring: {err}") })),
            )
                .into_response();
        }
    };

    let id = format!("acc_{}", &Uuid::new_v4().simple().to_string()[..10]);
    if let Err(err) = vault_keyring().store(&id, &secret) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": format!("Không lưu được bản sao vào Keyring: {err}") })),
        )
            .into_response();
    }

    let health = state.runtime.health().await;
    let tier_name = health.account_tier.map(|t| t.name);
    match state
        .runtime
        .upsert_saved_account(
            &id,
            label,
            body.email.as_deref(),
            tier_name.as_deref(),
            true,
        )
        .await
    {
        Ok(acc) => Json(json!({ "ok": true, "account": acc })).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_activate_account(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    let secret = match vault_keyring().retrieve(&id) {
        Ok(Some(s)) if !s.is_empty() => s,
        Ok(_) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Không tìm thấy bản sao token cho tài khoản này trong Keyring." })),
            )
                .into_response();
        }
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": format!("Lỗi đọc Keyring Vault: {err}") })),
            )
                .into_response();
        }
    };

    if let Err(err) = write_agy_oauth_secret(&secret) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": format!("Không ghi được slot gemini:antigravity: {err}") })),
        )
            .into_response();
    }
    record_handled_agy_fingerprint(hash_agy_secret(&secret));
    let _ = state.runtime.set_active_saved_account(&id).await;
    state
        .runtime
        .handle_antigravity_account_changed("account_vault_switch")
        .await;
    Json(json!({
        "ok": true,
        "message": "Đã chuyển tài khoản Antigravity và tự động nạp lại phiên mới (không cần khởi động lại máy chủ)."
    }))
    .into_response()
}

pub(crate) async fn api_delete_account(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    let _ = vault_keyring().delete(&id);
    match state.runtime.delete_saved_account(&id).await {
        Ok(true) => Json(json!({ "ok": true })).into_response(),
        Ok(false) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Không tìm thấy tài khoản đã lưu." })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}
