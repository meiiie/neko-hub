use std::path::PathBuf;

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use chrono::Utc;
use gravity_core::worktree;
use gravity_protocol::{
    ApprovalGate, BusMessage, ButlerAutonomyLevel, ButlerConfig, ButlerPing, ButlerRecipe,
    ButlerStatusResponse, CreateSessionRequest, ProviderKind, WorktreeMode,
};
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

use crate::AppState;

// ── Chặng A: Per-Harness Provider Accounts ──────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ListAccountsQuery {
    #[serde(default)]
    provider: Option<ProviderKind>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CreateProviderAccountBody {
    provider: ProviderKind,
    label: String,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    profile_dir: Option<String>,
    #[serde(default)]
    profile_name: Option<String>,
    #[serde(default)]
    activate: bool,
}

fn sanitize_dir_slug(raw: &str) -> String {
    let mut out = String::new();
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else if (ch == '-' || ch == '_' || ch == ' ') && !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
        if out.len() >= 28 {
            break;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "nick".to_string()
    } else {
        trimmed
    }
}

fn provider_slug(p: ProviderKind) -> &'static str {
    match p {
        ProviderKind::Antigravity => "antigravity",
        ProviderKind::ClaudeCode => "claude_code",
        ProviderKind::Codex => "codex",
        ProviderKind::OpenCode => "open_code",
        ProviderKind::NekoCore => "neko_core",
    }
}

fn build_login_command_hint(
    provider: ProviderKind,
    profile_dir: Option<&str>,
    profile_name: Option<&str>,
) -> String {
    match provider {
        ProviderKind::ClaudeCode => {
            let dir = profile_dir.unwrap_or("~/.claude");
            format!("$env:CLAUDE_CONFIG_DIR='{dir}'; claude auth login")
        }
        ProviderKind::Codex => {
            let dir = profile_dir.unwrap_or("~/.codex");
            format!("$env:CODEX_HOME='{dir}'; codex login")
        }
        ProviderKind::OpenCode => {
            let dir = profile_dir.unwrap_or("~/.nekohub/accounts/open_code/nick");
            format!(
                "$env:XDG_DATA_HOME='{dir}\\data'; $env:XDG_CONFIG_HOME='{dir}\\config'; opencode providers login"
            )
        }
        ProviderKind::NekoCore => {
            let prof = profile_name.unwrap_or("zai");
            format!("neko login --profile {prof}")
        }
        ProviderKind::Antigravity => {
            "agy auth login  # hoặc dùng Keyring Vault / add-account-slot.ps1".to_string()
        }
    }
}

pub(crate) async fn api_list_provider_accounts(
    State(state): State<AppState>,
    Query(q): Query<ListAccountsQuery>,
) -> Response {
    match state.runtime.list_provider_accounts(q.provider).await {
        Ok(accounts) => {
            let neko_profiles = vec![
                "zai",
                "chatgpt",
                "claude",
                "grok",
                "grok-build",
                "deepseek",
                "kimi",
                "gemini",
                "opencode",
                "openrouter",
                "nvidia",
                "ollama",
            ];
            Json(json!({
                "accounts": accounts,
                "nekoProfiles": neko_profiles,
            }))
            .into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_create_provider_account(
    State(state): State<AppState>,
    Json(body): Json<CreateProviderAccountBody>,
) -> Response {
    let label = body.label.trim();
    if label.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Cần đặt tên gợi nhớ cho nick." })),
        )
            .into_response();
    }

    let id = format!(
        "pacc_{}_{}",
        provider_slug(body.provider),
        &Uuid::new_v4().simple().to_string()[..8]
    );
    let slug = sanitize_dir_slug(label);

    let resolved_dir = match body.provider {
        ProviderKind::ClaudeCode | ProviderKind::Codex | ProviderKind::OpenCode => {
            let explicit = body
                .profile_dir
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string);
            let dir = explicit.unwrap_or_else(|| {
                let base = gravity_protocol::resolve_hub_root(None, dirs::home_dir().as_deref())
                    .join("accounts")
                    .join(provider_slug(body.provider))
                    .join(format!("{slug}-{}", &id[id.len().saturating_sub(4)..]));
                base.to_string_lossy().to_string()
            });
            let _ = std::fs::create_dir_all(&dir);
            Some(dir)
        }
        _ => body
            .profile_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string),
    };

    let resolved_profile_name = if body.provider == ProviderKind::NekoCore {
        body.profile_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .or_else(|| Some(slug.clone()))
    } else {
        body.profile_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
    };

    match state
        .runtime
        .upsert_provider_account(
            &id,
            body.provider,
            label,
            body.email.as_deref(),
            resolved_dir.as_deref(),
            resolved_profile_name.as_deref(),
            body.activate,
        )
        .await
    {
        Ok(acc) => {
            let login_cmd = build_login_command_hint(
                acc.provider,
                acc.profile_dir.as_deref(),
                acc.profile_name.as_deref(),
            );
            Json(json!({
                "ok": true,
                "account": acc,
                "loginCommand": login_cmd,
            }))
            .into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_activate_provider_account(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    match state.runtime.set_active_provider_account(&id).await {
        Ok(true) => Json(json!({ "ok": true })).into_response(),
        Ok(false) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Không tìm thấy nick này." })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_delete_provider_account(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    if let Ok(Some(acc)) = state.runtime.get_provider_account(&id).await
        && acc.is_default
    {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Không thể xóa cấu hình mặc định của harness." })),
        )
            .into_response();
    }
    match state.runtime.delete_provider_account(&id).await {
        Ok(true) => Json(json!({ "ok": true })).into_response(),
        Ok(false) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Không tìm thấy nick này." })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

// ── Chặng B: Cross-Harness Session Bus ──────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BusSpawnBody {
    cwd: String,
    #[serde(default)]
    target_node_id: Option<String>,
    #[serde(default)]
    provider: Option<ProviderKind>,
    #[serde(default)]
    account_id: Option<String>,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    thought_level: Option<String>,
    #[serde(default)]
    mode: Option<String>,
    #[serde(default)]
    worktree_mode: Option<WorktreeMode>,
    #[serde(default)]
    parent_session_id: Option<String>,
    #[serde(default)]
    role_label: Option<String>,
    prompt: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BusSendBody {
    #[serde(default)]
    from_session_id: Option<String>,
    to_session_id: String,
    text: String,
    #[serde(default)]
    kind: Option<String>,
}

pub(crate) async fn api_bus_sessions(State(state): State<AppState>) -> Response {
    let sessions = state.runtime.list_all_session_summaries().await;
    Json(json!({ "sessions": sessions })).into_response()
}

pub(crate) async fn api_bus_messages(State(state): State<AppState>) -> Response {
    let messages = state
        .runtime
        .list_bus_messages(40)
        .await
        .unwrap_or_default();
    Json(json!({ "messages": messages })).into_response()
}

pub(crate) async fn api_bus_summary(
    State(state): State<AppState>,
    Path(session_id): Path<String>,
) -> Response {
    match state.runtime.session_summary_handoff(&session_id).await {
        Some(payload) => Json(payload).into_response(),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Không tìm thấy phiên cần đọc tóm tắt." })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_bus_spawn(
    State(state): State<AppState>,
    Json(body): Json<BusSpawnBody>,
) -> Response {
    // If targeting a remote peer laptop, forward the worker spawn request transparently.
    if let Some(ref target_node) = body.target_node_id
        && !target_node.trim().is_empty()
        && target_node != "self"
    {
        let Ok(Some(peer)) = state.runtime.get_peer_node(target_node).await else {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "error": "Không tìm thấy máy peer đích trong sổ đăng ký Fleet." })),
            )
                .into_response();
        };
        let token = crate::fleet::retrieve_peer_token(&peer.id);
        let url = format!("{}/api/bus/spawn", peer.origin.trim_end_matches('/'));
        let payload = json!({
            "cwd": body.cwd,
            "provider": body.provider,
            "accountId": body.account_id,
            "model": body.model,
            "thoughtLevel": body.thought_level,
            "mode": body.mode,
            "worktreeMode": body.worktree_mode,
            "roleLabel": body.role_label,
            "prompt": body.prompt,
        });
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        let mut req = client.post(&url).json(&payload);
        if let Some(tok) = token {
            req = req.bearer_auth(tok);
        }
        return match req.send().await {
            Ok(resp) => {
                let status =
                    StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
                let val: serde_json::Value = resp
                    .json()
                    .await
                    .unwrap_or_else(|_| json!({ "error": "Phản hồi từ peer không hợp lệ." }));
                (status, Json(val)).into_response()
            }
            Err(err) => (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": format!("Không nối được tới máy {}: {err}", peer.label) })),
            )
                .into_response(),
        };
    }

    let butler_cfg = state.runtime.get_butler_config().await;
    let active_workers = state.runtime.active_worker_count().await;
    if active_workers >= butler_cfg.max_parallel_workers.max(1) {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({
                "error": format!(
                    "Đã đạt giới hạn {} worker chạy song song (max_parallel_workers). Chờ 1 worker xong hoặc nâng giới hạn trong Quản gia.",
                    butler_cfg.max_parallel_workers
                )
            })),
        )
            .into_response();
    }

    let effective_wt = body.worktree_mode.unwrap_or(butler_cfg.worktree_policy);
    let req = CreateSessionRequest {
        cwd: body.cwd,
        provider: body.provider,
        account_id: body.account_id,
        worktree_mode: Some(effective_wt),
        parent_session_id: body.parent_session_id.or(butler_cfg.butler_session_id),
        role_label: body.role_label.or_else(|| Some("Worker".to_string())),
        is_butler: false,
        initial_prompt: Some(body.prompt),
        model: body.model,
        thought_level: body.thought_level,
        mode: body.mode,
        images: Vec::new(),
    };

    match state.runtime.create_session(req).await {
        Ok(session) => Json(json!({ "ok": true, "session": session })).into_response(),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_bus_send(
    State(state): State<AppState>,
    Json(body): Json<BusSendBody>,
) -> Response {
    let text = body.text.trim();
    if text.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Nội dung tin nhắn không được để trống." })),
        )
            .into_response();
    }

    let Some(target) = state.runtime.get_session_summary(&body.to_session_id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Không tìm thấy phiên đích." })),
        )
            .into_response();
    };

    let from_id = body
        .from_session_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("butler")
        .to_string();
    let from_summary = state.runtime.get_session_summary(&from_id).await;
    let from_label = from_summary.as_ref().map_or_else(
        || "Quản gia".to_string(),
        |s| s.role_label.clone().unwrap_or_else(|| s.title.clone()),
    );
    let from_provider = from_summary
        .as_ref()
        .map_or(ProviderKind::Antigravity, |s| s.provider);

    // Anti-cycle / max_cross_hops guardrail
    let butler_cfg = state.runtime.get_butler_config().await;
    let recent_hops = state
        .runtime
        .count_recent_hops_between(&from_id, &target.id)
        .await;
    if recent_hops >= butler_cfg.max_cross_hops.max(1) {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({
                "error": format!(
                    "Đã chặn vòng lặp trao đổi giữa {} và {} (vượt ngưỡng {} lượt/10 phút).",
                    from_label, target.title, butler_cfg.max_cross_hops
                )
            })),
        )
            .into_response();
    }

    let msg = BusMessage {
        id: format!("bus_{}", &Uuid::new_v4().simple().to_string()[..10]),
        from_session_id: from_id,
        from_label: from_label.clone(),
        from_provider,
        to_session_id: target.id.clone(),
        to_label: target
            .role_label
            .clone()
            .unwrap_or_else(|| target.title.clone()),
        to_provider: target.provider,
        kind: body.kind.unwrap_or_else(|| "message".to_string()),
        text: text.to_string(),
        hop_count: recent_hops + 1,
        status: "delivered".to_string(),
        created_at: Utc::now().to_rfc3339(),
        reply_text: None,
        answered_at: None,
    };

    let _ = state.runtime.record_bus_message(&msg).await;

    let formatted = format!(
        "[Tin nhắn liên phiên từ {} ({}) · session_id={}]\n{}",
        from_label,
        from_provider.display_name(),
        msg.from_session_id,
        text
    );
    match state
        .runtime
        .send_prompt(&target.id, formatted, Vec::new())
        .await
    {
        Ok(()) => Json(json!({ "ok": true, "message": msg })).into_response(),
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": format!("Không gửi được sang phiên đích: {err}") })),
        )
            .into_response(),
    }
}

// ── Chặng B & C: Human Decision / Merge Gates ───────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CreateGateBody {
    session_id: String,
    #[serde(default)]
    worker_session_id: Option<String>,
    title: String,
    summary: String,
    #[serde(default)]
    worktree_path: Option<String>,
    #[serde(default)]
    branch_name: Option<String>,
    #[serde(default)]
    base_repo_path: Option<String>,
    #[serde(default)]
    checks_summary: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ResolveGateBody {
    #[serde(default)]
    note: Option<String>,
    #[serde(default)]
    discard_worktree: bool,
}

pub(crate) async fn api_list_gates(State(state): State<AppState>) -> Response {
    let gates = state
        .runtime
        .list_approval_gates(40)
        .await
        .unwrap_or_default();
    Json(json!({ "gates": gates })).into_response()
}

pub(crate) async fn api_create_gate(
    State(state): State<AppState>,
    Json(body): Json<CreateGateBody>,
) -> Response {
    if body.title.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Tiêu đề cổng duyệt không được để trống." })),
        )
            .into_response();
    }

    // Auto-fill worktree metadata from worker session if omitted
    let worker_summary = match body.worker_session_id.as_deref() {
        Some(wid) => state.runtime.get_session_summary(wid).await,
        None => state.runtime.get_session_summary(&body.session_id).await,
    };

    let worktree_path = body.worktree_path.or_else(|| {
        worker_summary
            .as_ref()
            .and_then(|w| w.worktree_path.clone())
    });
    let branch_name = body.branch_name.or_else(|| {
        worker_summary
            .as_ref()
            .and_then(|w| w.worktree_branch.clone())
    });
    let base_repo_path = body
        .base_repo_path
        .or_else(|| worker_summary.as_ref().and_then(|w| w.project_path.clone()));

    let diff_summary = match (&worktree_path, &base_repo_path) {
        (Some(wt), Some(base)) => {
            let wt_p = PathBuf::from(wt);
            let base_p = PathBuf::from(base);
            if wt_p.is_dir() && base_p.is_dir() {
                tokio::task::spawn_blocking(move || worktree::inspect_worktree_diff(&wt_p, &base_p))
                    .await
                    .ok()
            } else {
                None
            }
        }
        _ => None,
    };

    let gate = ApprovalGate {
        id: format!("gate_{}", &Uuid::new_v4().simple().to_string()[..10]),
        session_id: body.session_id,
        worker_session_id: body.worker_session_id,
        title: body.title.trim().to_string(),
        summary: body.summary.trim().to_string(),
        worktree_path,
        branch_name,
        base_repo_path,
        diff_summary,
        checks_summary: body.checks_summary,
        status: "pending".to_string(),
        created_at: Utc::now().to_rfc3339(),
        resolved_at: None,
        resolution_note: None,
    };

    match state.runtime.upsert_approval_gate(&gate).await {
        Ok(()) => Json(json!({ "ok": true, "gate": gate })).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_approve_gate(
    State(state): State<AppState>,
    Path(id): Path<String>,
    body: Option<Json<ResolveGateBody>>,
) -> Response {
    let Ok(Some(mut gate)) = state.runtime.get_approval_gate(&id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Không tìm thấy cổng duyệt." })),
        )
            .into_response();
    };

    if gate.status != "pending" {
        return Json(json!({
            "ok": true,
            "gate": gate,
            "alreadyResolved": true,
            "message": format!("Cổng duyệt đã được xử lý trước đó ({}).", gate.status)
        }))
        .into_response();
    }

    let mut message = "Đã phê duyệt cổng.".to_string();
    if let (Some(base), Some(wt), Some(branch)) = (
        gate.base_repo_path.as_deref(),
        gate.worktree_path.as_deref(),
        gate.branch_name.as_deref(),
    ) {
        let base_p = PathBuf::from(base);
        let wt_p = PathBuf::from(wt);
        let br = branch.to_string();
        let title = gate.title.clone();
        match tokio::task::spawn_blocking(move || {
            worktree::merge_and_cleanup_worktree(&base_p, &wt_p, &br, &title)
        })
        .await
        {
            Ok(Ok(msg)) => {
                gate.status = "merged".to_string();
                message = msg;
            }
            Ok(Err(err)) => {
                return (StatusCode::CONFLICT, Json(json!({ "error": err }))).into_response();
            }
            Err(err) => {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({ "error": format!("Lỗi tác vụ merge: {err}") })),
                )
                    .into_response();
            }
        }
    } else {
        gate.status = "approved".to_string();
    }

    gate.resolved_at = Some(Utc::now().to_rfc3339());
    gate.resolution_note = body
        .and_then(|b| b.0.note)
        .filter(|s| !s.trim().is_empty())
        .or_else(|| Some(message.clone()));

    let _ = state.runtime.upsert_approval_gate(&gate).await;
    Json(json!({ "ok": true, "gate": gate, "message": message })).into_response()
}

pub(crate) async fn api_reject_gate(
    State(state): State<AppState>,
    Path(id): Path<String>,
    body: Option<Json<ResolveGateBody>>,
) -> Response {
    let Ok(Some(mut gate)) = state.runtime.get_approval_gate(&id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Không tìm thấy cổng duyệt." })),
        )
            .into_response();
    };

    if gate.status != "pending" {
        return Json(json!({
            "ok": true,
            "gate": gate,
            "alreadyResolved": true,
            "message": format!("Cổng duyệt đã được xử lý trước đó ({}).", gate.status)
        }))
        .into_response();
    }

    let opts = body.map_or(
        ResolveGateBody {
            note: None,
            discard_worktree: false,
        },
        |b| b.0,
    );

    if opts.discard_worktree
        && let (Some(base), Some(wt), Some(branch)) = (
            gate.base_repo_path.as_deref(),
            gate.worktree_path.as_deref(),
            gate.branch_name.as_deref(),
        )
    {
        let base_p = PathBuf::from(base);
        let wt_p = PathBuf::from(wt);
        let br = branch.to_string();
        let _ =
            tokio::task::spawn_blocking(move || worktree::discard_worktree(&base_p, &wt_p, &br))
                .await;
    }

    if let Some(ref feedback) = opts.note
        && !feedback.trim().is_empty()
        && let Some(ref target_id) = gate.worker_session_id
    {
        let _ = state
            .runtime
            .send_or_queue_prompt(
                target_id,
                format!(
                    "[Phản hồi từ người dùng qua Cổng duyệt '{}']\n{}",
                    gate.title,
                    feedback.trim()
                ),
                Vec::new(),
            )
            .await;
    }

    gate.status = if opts.discard_worktree {
        "discarded".to_string()
    } else {
        "rejected".to_string()
    };
    gate.resolved_at = Some(Utc::now().to_rfc3339());
    gate.resolution_note = opts.note;

    let _ = state.runtime.upsert_approval_gate(&gate).await;
    Json(json!({ "ok": true, "gate": gate })).into_response()
}

// ── Chặng C: Butler ("Quản gia") API ────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ButlerMessageBody {
    text: String,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    reset_session: bool,
    #[serde(default)]
    images: Vec<gravity_protocol::PromptImageAttachment>,
}

pub(crate) async fn api_get_butler(State(state): State<AppState>) -> Response {
    let config = state.runtime.get_butler_config().await;
    let all_sessions = state.runtime.list_all_session_summaries().await;
    let butler_session = config
        .butler_session_id
        .as_deref()
        .and_then(|id| all_sessions.iter().find(|s| s.id == id).cloned());
    let mut recent_butler_sessions: Vec<_> = all_sessions
        .iter()
        .filter(|s| s.is_butler)
        .cloned()
        .collect();
    recent_butler_sessions.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    recent_butler_sessions.truncate(15);
    let workers: Vec<_> = all_sessions
        .into_iter()
        .filter(|s| s.parent_session_id.is_some() || s.worktree_branch.is_some())
        .take(24)
        .collect();
    let all_gates = state
        .runtime
        .list_approval_gates(30)
        .await
        .unwrap_or_default();
    let pending_gates: Vec<_> = all_gates
        .iter()
        .filter(|g| g.status == "pending")
        .cloned()
        .collect();
    let recent_gates: Vec<_> = all_gates
        .into_iter()
        .filter(|g| g.status != "pending")
        .take(12)
        .collect();
    let recent_messages = state
        .runtime
        .list_bus_messages(25)
        .await
        .unwrap_or_default();
    let pings = state
        .runtime
        .list_butler_pings(false, 20)
        .await
        .unwrap_or_default();
    let recipes = state
        .runtime
        .list_butler_recipes()
        .await
        .unwrap_or_default();
    let unread_pings_count = pings.len();

    Json(ButlerStatusResponse {
        config,
        butler_session,
        recent_butler_sessions,
        workers,
        pending_gates,
        recent_gates,
        recent_messages,
        pings,
        recipes,
        unread_pings_count,
    })
    .into_response()
}

pub(crate) async fn api_update_butler(
    State(state): State<AppState>,
    Json(mut cfg): Json<ButlerConfig>,
) -> Response {
    cfg.max_cross_hops = cfg.max_cross_hops.clamp(1, 30);
    cfg.max_parallel_workers = cfg.max_parallel_workers.clamp(1, 12);
    // If provider or account changed, clear old butler_session_id so next message starts fresh on the new engine
    let prev = state.runtime.get_butler_config().await;
    let resuming_specific_thread =
        cfg.butler_session_id.is_some() && cfg.butler_session_id != prev.butler_session_id;
    if !resuming_specific_thread
        && (prev.provider != cfg.provider || prev.account_id != cfg.account_id)
    {
        cfg.butler_session_id = None;
    }
    if prev.provider == cfg.provider
        && prev.model != cfg.model
        && let (Some(sid), Some(model)) = (cfg.butler_session_id.as_deref(), cfg.model.as_deref())
        && !model.trim().is_empty()
    {
        let _ = state.runtime.set_config_option(sid, "model", model).await;
    }
    match state.runtime.save_butler_config(&cfg).await {
        Ok(()) => Json(json!({ "ok": true, "config": cfg })).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

async fn build_live_butler_snapshot(state: &AppState) -> String {
    let health = state.runtime.health().await;
    let sessions = state.runtime.list_all_session_summaries().await;
    let peers = state.runtime.list_peer_nodes().await.unwrap_or_default();
    let gates = state
        .runtime
        .list_approval_gates(10)
        .await
        .unwrap_or_default();

    let avail_harnesses: Vec<String> = health
        .providers
        .iter()
        .filter(|p| p.available)
        .map(|p| format!("{} ({})", p.name, p.badge))
        .collect();
    let active_list: Vec<String> = sessions
        .iter()
        .filter(|s| {
            !s.is_butler
                && matches!(
                    s.status,
                    gravity_protocol::RunStatus::Running
                        | gravity_protocol::RunStatus::NeedsApproval
                )
        })
        .take(6)
        .map(|s| {
            format!(
                "{} [{} · {:?}]",
                s.title.chars().take(40).collect::<String>(),
                s.provider.short_badge(),
                s.status
            )
        })
        .collect();
    let pending_gates = gates.iter().filter(|g| g.status == "pending").count();
    let peer_desc = if peers.is_empty() {
        format!("Chỉ 1 máy: {}", health.hostname)
    } else {
        let names: Vec<String> = peers
            .iter()
            .map(|p| format!("{} [node_id={}]", p.label, p.id))
            .collect();
        format!("Máy này ({}) + Peer: {}", health.hostname, names.join(", "))
    };
    let active_str = if active_list.is_empty() {
        "Không có phiên nào đang chạy".to_string()
    } else {
        active_list.join("; ")
    };

    format!(
        "[LIVE FLEET SNAPSHOT]\n\
         - Máy tính: {peer_desc}\n\
         - Harness sẵn sàng: {}\n\
         - Tổng phiên: {} | Đang chạy: {active_str} | Cổng chờ duyệt: {pending_gates}\n\
         [/LIVE FLEET SNAPSHOT]",
        avail_harnesses.join(", "),
        sessions.iter().filter(|s| !s.is_butler).count()
    )
}

pub(crate) async fn api_butler_message(
    State(state): State<AppState>,
    Json(body): Json<ButlerMessageBody>,
) -> Response {
    let text = body.text.trim();
    if text.is_empty() && body.images.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Yêu cầu gửi Quản gia không được để trống." })),
        )
            .into_response();
    }
    let display_text = if text.is_empty() {
        "Xem ảnh đính kèm và hỗ trợ tôi.".to_string()
    } else {
        text.to_string()
    };
    let images = body.images;

    let mut cfg = state.runtime.get_butler_config().await;
    let existing_session = if body.reset_session {
        None
    } else {
        match cfg.butler_session_id.as_deref() {
            Some(id) => state.runtime.get_session_summary(id).await,
            None => None,
        }
    };

    let live_snapshot = build_live_butler_snapshot(&state).await;

    if let Some(existing) = existing_session {
        let adapter_prompt = format!("{live_snapshot}\n\nTin nhắn của chủ nhân:\n{display_text}");
        match state
            .runtime
            .send_prompt_with_display(&existing.id, adapter_prompt, display_text, images)
            .await
        {
            Ok(()) => {
                return Json(json!({ "ok": true, "session": existing })).into_response();
            }
            Err(err) => {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({ "error": err.to_string() })),
                )
                    .into_response();
            }
        }
    }

    // Create a fresh persistent Butler session with hidden Chief-of-Staff brief + clean visible user bubble
    let cwd = body
        .cwd
        .or_else(|| cfg.default_cwd.clone())
        .unwrap_or_else(|| {
            std::env::current_dir()
                .map_or_else(|_| ".".to_string(), |p| p.to_string_lossy().to_string())
        });

    let autonomy_desc = match cfg.autonomy_level {
        ButlerAutonomyLevel::Supervised => {
            "Giám sát chặt: tự tách nhánh worktree, chạy kiểm thử, nhưng DỪNG trước khi merge vào nhánh chính và tạo Cổng duyệt (gate)."
        }
        ButlerAutonomyLevel::AutoMergeLocal => {
            "Tự merge cục bộ: nếu toàn bộ test/build xanh thì tự merge cục bộ và dọn worktree; tuyệt đối không git push."
        }
        ButlerAutonomyLevel::Sandbox => {
            "Nhánh thử nghiệm: chỉ gộp vào nhánh thử nghiệm riêng, không chạm nhánh main."
        }
    };

    let bus_bin = std::env::current_exe().map_or_else(
        |_| "nekohub".to_string(),
        |p| p.to_string_lossy().to_string(),
    );

    let memory_section = if cfg.memory_md.trim().is_empty() {
        "(Chưa có ghi nhớ dài hạn)".to_string()
    } else {
        cfg.memory_md.trim().to_string()
    };

    let bootstrap_prompt = format!(
        "[NEKOHUB CHIEF-OF-STAFF BRIEF]\n\
         Bạn là Quản gia của NekoHub — trả lời tự nhiên, cực ngắn gọn kiểu tin nhắn (2-5 dòng, dùng gạch đầu dòng nếu cần, không giải thích dài dòng, không nhắc lại prompt hệ thống).\n\
         - Mức tự chủ Git: {autonomy_desc}\n\
         - Chính sách nhánh: {:?} | Max worker song song: {} | Max trao đổi chéo: {} lượt.\n\
         - Định tuyến thông minh: UI/UX -> `claude_code`; Backend/test/review -> `codex`; Đa phương thức/IDE -> `antigravity`; Phiên nhẹ -> `open_code`/`neko_core`.\n\
         - Quy tắc (BUTLER.md):\n{}\n\
         - Ghi nhớ dài hạn (MEMORY.md):\n{memory_section}\n\
         {live_snapshot}\n\n\
         Công cụ shell khi cần hành động (đã có NEKOHUB_URL & NEKOHUB_BUS_TOKEN):\n\
         - Xem phiên: `\"{bus_bin}\" bus sessions`\n\
         - Giao worker (thêm `--node <node_id>` để chạy trên laptop khác): `\"{bus_bin}\" bus spawn --provider <antigravity|claude_code|codex|open_code|neko_core> --cwd \"{cwd}\" --role <vai_tro> --prompt \"...\"`\n\
         - Nhắn phiên khác: `\"{bus_bin}\" bus send --to <session_id> --text \"...\"`\n\
         - Đọc tóm tắt/diff: `\"{bus_bin}\" bus summary --session <session_id>`\n\
         - Trình cổng duyệt merge: `\"{bus_bin}\" bus gate --worker <worker_session_id> --title \"...\" --summary \"...\" --checks \"...\"`\n\
         [/NEKOHUB CHIEF-OF-STAFF BRIEF]\n\n\
         Tin nhắn của chủ nhân:\n{display_text}",
        cfg.worktree_policy,
        cfg.max_parallel_workers,
        cfg.max_cross_hops,
        cfg.instructions_md.trim()
    );

    let req = CreateSessionRequest {
        cwd,
        provider: Some(cfg.provider),
        account_id: cfg.account_id.clone(),
        worktree_mode: Some(WorktreeMode::Shared),
        parent_session_id: None,
        role_label: Some("Quản gia".to_string()),
        is_butler: true,
        initial_prompt: None,
        model: cfg.model.clone(),
        thought_level: cfg.thought_level.clone(),
        mode: Some("turbo".to_string()),
        images: Vec::new(),
    };

    match state.runtime.create_session(req).await {
        Ok(session) => {
            cfg.butler_session_id = Some(session.id.clone());
            let _ = state.runtime.save_butler_config(&cfg).await;
            if let Err(err) = state
                .runtime
                .send_prompt_with_display(&session.id, bootstrap_prompt, display_text, images)
                .await
            {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({ "error": err.to_string() })),
                )
                    .into_response();
            }
            Json(json!({ "ok": true, "session": session })).into_response()
        }
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

// ── Poke-Style Proactive Pings, Recipes & Quick Memory APIs (v48) ────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AppendMemoryBody {
    note: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UpsertRecipeBody {
    title: String,
    instruction: String,
    #[serde(default = "default_recipe_interval")]
    interval_mins: u32,
    #[serde(default)]
    enabled: bool,
    #[serde(default)]
    target_node_id: Option<String>,
}

fn default_recipe_interval() -> u32 {
    30
}

pub(crate) async fn api_dismiss_butler_ping(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    match state.runtime.dismiss_butler_ping(&id).await {
        Ok(ok) => Json(json!({ "ok": ok })).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_dismiss_all_butler_pings(State(state): State<AppState>) -> Response {
    match state.runtime.dismiss_all_butler_pings().await {
        Ok(count) => Json(json!({ "ok": true, "dismissed": count })).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_append_butler_memory(
    State(state): State<AppState>,
    Json(body): Json<AppendMemoryBody>,
) -> Response {
    let note = body.note.trim();
    if note.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Nội dung ghi nhớ không được để trống." })),
        )
            .into_response();
    }
    let mut cfg = state.runtime.get_butler_config().await;
    let bullet = if note.starts_with('-') || note.starts_with('*') {
        note.to_string()
    } else {
        format!("- {note}")
    };
    if cfg.memory_md.trim().is_empty() {
        cfg.memory_md = bullet;
    } else {
        cfg.memory_md = format!("{}\n{bullet}", cfg.memory_md.trim_end());
    }
    match state.runtime.save_butler_config(&cfg).await {
        Ok(()) => Json(json!({ "ok": true, "config": cfg })).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_list_butler_recipes(State(state): State<AppState>) -> Response {
    match state.runtime.list_butler_recipes().await {
        Ok(recipes) => Json(json!({ "recipes": recipes })).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_create_butler_recipe(
    State(state): State<AppState>,
    Json(body): Json<UpsertRecipeBody>,
) -> Response {
    let title = body.title.trim();
    let instruction = body.instruction.trim();
    if title.is_empty() || instruction.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Cần nhập tên lịch và nội dung hướng dẫn." })),
        )
            .into_response();
    }
    let now = Utc::now();
    let interval = body.interval_mins.clamp(5, 1440);
    let recipe = ButlerRecipe {
        id: format!("rec_{}", &Uuid::new_v4().simple().to_string()[..10]),
        title: title.to_string(),
        instruction: instruction.to_string(),
        interval_mins: interval,
        enabled: body.enabled,
        target_node_id: body
            .target_node_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty() && s != "self"),
        last_run_at: None,
        next_run_at: body
            .enabled
            .then(|| (now + chrono::Duration::minutes(i64::from(interval))).to_rfc3339()),
        last_status: None,
        created_at: now.to_rfc3339(),
    };
    match state.runtime.upsert_butler_recipe(&recipe).await {
        Ok(()) => Json(json!({ "ok": true, "recipe": recipe })).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_update_butler_recipe(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<UpsertRecipeBody>,
) -> Response {
    let Ok(Some(mut existing)) = state.runtime.get_butler_recipe(&id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Không tìm thấy kịch bản tự động." })),
        )
            .into_response();
    };
    let interval = body.interval_mins.clamp(5, 1440);
    if !body.title.trim().is_empty() {
        existing.title = body.title.trim().to_string();
    }
    if !body.instruction.trim().is_empty() {
        existing.instruction = body.instruction.trim().to_string();
    }
    existing.interval_mins = interval;
    existing.enabled = body.enabled;
    existing.target_node_id = body
        .target_node_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && s != "self");
    existing.next_run_at = if existing.enabled {
        Some((Utc::now() + chrono::Duration::minutes(i64::from(interval))).to_rfc3339())
    } else {
        None
    };
    match state.runtime.upsert_butler_recipe(&existing).await {
        Ok(()) => Json(json!({ "ok": true, "recipe": existing })).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_delete_butler_recipe(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    match state.runtime.delete_butler_recipe(&id).await {
        Ok(true) => Json(json!({ "ok": true })).into_response(),
        Ok(false) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Không tìm thấy kịch bản tự động." })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": err.to_string() })),
        )
            .into_response(),
    }
}

pub(crate) async fn api_run_butler_recipe_now(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Response {
    let Ok(Some(mut recipe)) = state.runtime.get_butler_recipe(&id).await else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "Không tìm thấy kịch bản tự động." })),
        )
            .into_response();
    };
    let now = Utc::now();
    recipe.last_run_at = Some(now.to_rfc3339());
    if recipe.enabled {
        recipe.next_run_at = Some(
            (now + chrono::Duration::minutes(i64::from(recipe.interval_mins.max(5)))).to_rfc3339(),
        );
    }
    recipe.last_status = Some("ran_manual".to_string());
    let _ = state.runtime.upsert_butler_recipe(&recipe).await;

    let prompt = format!(
        "[Chạy kịch bản · {}]\n{}\n(Tóm tắt ngắn gọn kiểu bản tin nhanh và đề xuất hành động nếu cần.)",
        recipe.title, recipe.instruction
    );

    let ping = ButlerPing {
        id: format!("ping_run_{}", now.timestamp_millis()),
        kind: "recipe_run".to_string(),
        priority: "info".to_string(),
        title: format!("Đã chạy: {}", recipe.title),
        body: recipe.instruction.chars().take(140).collect(),
        session_id: state.runtime.get_butler_config().await.butler_session_id,
        gate_id: None,
        suggested_prompt: Some(recipe.instruction.clone()),
        dismissed: false,
        created_at: now.to_rfc3339(),
    };
    let _ = state.runtime.insert_butler_ping(&ping).await;

    // Dispatch into Butler message pipeline (reuses existing thread or boots cleanly)
    api_butler_message(
        State(state),
        Json(ButlerMessageBody {
            text: prompt,
            cwd: None,
            reset_session: false,
            images: Vec::new(),
        }),
    )
    .await
}
