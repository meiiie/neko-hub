use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use async_trait::async_trait;
use gravity_protocol::{
    AvailableModelInfo, ConfigOption, PromptImageAttachment, ProviderKind, SessionSummary,
    TokenUsage,
};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Child;
use tokio::sync::{Mutex, mpsc, oneshot};
use tracing::{debug, error, info, warn};
use uuid::Uuid;

pub use crate::acp_codec::parse_config_options;
use crate::acp_codec::{
    extract_error_detail, parse_cli_models_tsv, parse_permission_request, parse_prompt_result,
    parse_session_handle_info, parse_session_list, parse_session_update,
};
use crate::{AdapterError, AdapterEvent, AgentAdapter, SessionHandleInfo};

const RPC_TIMEOUT: Duration = Duration::from_secs(30);

type PendingRpcMap = Arc<Mutex<HashMap<u64, oneshot::Sender<Result<Value, AdapterError>>>>>;

struct PendingApproval {
    rpc_id: Value,
    is_question: bool,
    valid_option_ids: Vec<String>,
}

struct AcpProcessState {
    child: Child,
    write_tx: mpsc::Sender<String>,
    pending_rpc: PendingRpcMap,
    pending_approvals: Arc<Mutex<HashMap<String, PendingApproval>>>,
    agent_version: Option<String>,
}

pub struct AntigravityAcpAdapter {
    provider: ProviderKind,
    binary_path: PathBuf,
    default_cwd: PathBuf,
    app_data_dir: Option<String>,
    acp_args: Vec<String>,
    extra_env: HashMap<String, String>,
    next_id: AtomicU64,
    event_tx: mpsc::Sender<AdapterEvent>,
    process: Mutex<Option<AcpProcessState>>,
}

impl AntigravityAcpAdapter {
    pub fn new(
        binary_path: PathBuf,
        default_cwd: PathBuf,
        event_tx: mpsc::Sender<AdapterEvent>,
    ) -> Self {
        Self {
            provider: ProviderKind::Antigravity,
            binary_path,
            default_cwd,
            app_data_dir: None,
            acp_args: vec!["acp".to_string()],
            extra_env: HashMap::new(),
            next_id: AtomicU64::new(1),
            event_tx,
            process: Mutex::new(None),
        }
    }

    pub fn for_provider(
        provider: ProviderKind,
        binary_path: PathBuf,
        default_cwd: PathBuf,
        event_tx: mpsc::Sender<AdapterEvent>,
    ) -> Self {
        Self {
            provider,
            binary_path,
            default_cwd,
            app_data_dir: None,
            acp_args: vec!["acp".to_string()],
            extra_env: HashMap::new(),
            next_id: AtomicU64::new(1),
            event_tx,
            process: Mutex::new(None),
        }
    }

    #[must_use]
    pub fn with_app_data_dir(mut self, dir: impl Into<String>) -> Self {
        let trimmed = dir.into().trim().to_string();
        self.app_data_dir = (!trimmed.is_empty()).then_some(trimmed);
        self
    }

    #[must_use]
    pub fn with_env(mut self, env: HashMap<String, String>) -> Self {
        self.extra_env.extend(env);
        self
    }

    pub fn binary_path(&self) -> &Path {
        &self.binary_path
    }

    async fn ensure_running(
        &self,
    ) -> Result<(mpsc::Sender<String>, PendingRpcMap, Option<String>), AdapterError> {
        let mut guard = self.process.lock().await;
        if let Some(ref state) = *guard
            && !state.write_tx.is_closed()
        {
            return Ok((
                state.write_tx.clone(),
                Arc::clone(&state.pending_rpc),
                state.agent_version.clone(),
            ));
        }

        info!(
            "spawning multiplexed {:?} acp engine (app_data_dir={:?}): {}",
            self.provider,
            self.app_data_dir,
            self.binary_path.display()
        );

        let mut cmd = crate::spawn_cli_command(&self.binary_path);
        for arg in &self.acp_args {
            cmd.arg(arg);
        }
        if let Some(ref dir) = self.app_data_dir {
            cmd.arg("--app-data-dir").arg(dir);
        }
        cmd.current_dir(&self.default_cwd)
            .env("AGY_CLI_DISABLE_AUTO_UPDATE", "true")
            .envs(&self.extra_env)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd.spawn().map_err(|err| {
            AdapterError::SpawnFailed(format!(
                "failed to spawn {}: {err}",
                self.binary_path.display()
            ))
        })?;

        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| AdapterError::SpawnFailed("missing child stdin".into()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| AdapterError::SpawnFailed("missing child stdout".into()))?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| AdapterError::SpawnFailed("missing child stderr".into()))?;

        let (write_tx, mut write_rx) = mpsc::channel::<String>(256);
        let pending_rpc: PendingRpcMap = Arc::new(Mutex::new(HashMap::new()));
        let pending_approvals: Arc<Mutex<HashMap<String, PendingApproval>>> =
            Arc::new(Mutex::new(HashMap::new()));

        tokio::spawn(async move {
            while let Some(line) = write_rx.recv().await {
                if let Err(err) = stdin.write_all(line.as_bytes()).await {
                    error!("acp stdin write failed: {err}");
                    break;
                }
                if let Err(err) = stdin.write_all(b"\n").await {
                    error!("acp stdin newline failed: {err}");
                    break;
                }
                if let Err(err) = stdin.flush().await {
                    error!("acp stdin flush failed: {err}");
                    break;
                }
            }
        });

        tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let trimmed = line.trim();
                if !trimmed.is_empty() {
                    debug!(target: "agy_acp_stderr", "{trimmed}");
                }
            }
        });

        spawn_stdout_dispatcher(
            stdout,
            Arc::clone(&pending_rpc),
            Arc::clone(&pending_approvals),
            self.event_tx.clone(),
            write_tx.clone(),
        );

        let init_id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let init_res = send_rpc_on(
            &write_tx,
            &pending_rpc,
            init_id,
            "initialize",
            json!({
                "protocolVersion": 1,
                "clientCapabilities": { "elicitation": { "form": {} } },
                "clientInfo": {
                    "name": "nekohub",
                    "version": env!("CARGO_PKG_VERSION")
                }
            }),
            RPC_TIMEOUT,
        )
        .await?;

        let agent_version = init_res
            .pointer("/agentInfo/version")
            .and_then(Value::as_str)
            .map(ToString::to_string);
        info!("agy acp initialized (version={:?})", agent_version);

        *guard = Some(AcpProcessState {
            child,
            write_tx: write_tx.clone(),
            pending_rpc: Arc::clone(&pending_rpc),
            pending_approvals,
            agent_version: agent_version.clone(),
        });

        Ok((write_tx, pending_rpc, agent_version))
    }

    async fn call_rpc(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, AdapterError> {
        let (write_tx, pending_rpc, _) = self.ensure_running().await?;
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        match send_rpc_on(&write_tx, &pending_rpc, id, method, params.clone(), timeout).await {
            Ok(val) => Ok(val),
            Err(err) if is_auth_error(&err) => {
                warn!(
                    method,
                    error = %err,
                    "ACP auth error detected — recycling stale agy acp process and retrying once with fresh OS Keyring"
                );
                self.reset_process_inner().await;
                let (fresh_tx, fresh_pending, _) = self.ensure_running().await?;
                let retry_id = self.next_id.fetch_add(1, Ordering::Relaxed);
                send_rpc_on(&fresh_tx, &fresh_pending, retry_id, method, params, timeout).await
            }
            Err(err) => Err(err),
        }
    }

    async fn reset_process_inner(&self) {
        let prev = {
            let mut guard = self.process.lock().await;
            guard.take()
        };
        if let Some(mut state) = prev {
            info!(
                provider = ?self.provider,
                app_data_dir = ?self.app_data_dir,
                "recycling long-lived ACP child process to pick up updated credentials"
            );
            let _ = state.child.start_kill();
            drop(state);
        }
    }

    async fn send_notification(&self, method: &str, params: Value) -> Result<(), AdapterError> {
        let (write_tx, _, _) = self.ensure_running().await?;
        let payload = json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params
        });
        write_tx
            .send(payload.to_string())
            .await
            .map_err(|_| AdapterError::Disconnected)
    }
}

#[async_trait]
impl AgentAdapter for AntigravityAcpAdapter {
    fn provider(&self) -> ProviderKind {
        self.provider
    }

    async fn version(&self) -> Option<String> {
        self.ensure_running().await.ok().and_then(|(_, _, v)| v)
    }

    async fn fetch_available_models(&self) -> Result<Vec<AvailableModelInfo>, AdapterError> {
        if self.provider != ProviderKind::Antigravity && self.provider != ProviderKind::OpenCode {
            return Ok(Vec::new());
        }
        let mut cmd = crate::spawn_cli_command(&self.binary_path);
        cmd.arg("models")
            .current_dir(&self.default_cwd)
            .env("AGY_CLI_DISABLE_AUTO_UPDATE", "true")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);

        let output = tokio::time::timeout(Duration::from_secs(15), cmd.output())
            .await
            .map_err(|_| AdapterError::Timeout(format!("{:?} models", self.provider)))?
            .map_err(|err| {
                AdapterError::SpawnFailed(format!("{:?} models failed: {err}", self.provider))
            })?;

        let stdout = String::from_utf8_lossy(&output.stdout);
        if self.provider == ProviderKind::OpenCode {
            let models: Vec<AvailableModelInfo> = stdout
                .lines()
                .map(str::trim)
                .filter(|line| !line.is_empty() && line.contains('/') && !line.starts_with("INFO"))
                .take(40)
                .map(|id| AvailableModelInfo {
                    model_id: id.to_string(),
                    name: id.to_string(),
                })
                .collect();
            return Ok(models);
        }
        Ok(parse_cli_models_tsv(&stdout))
    }

    async fn list_sessions(&self) -> Result<Vec<SessionSummary>, AdapterError> {
        let res = self
            .call_rpc("session/list", json!({}), RPC_TIMEOUT)
            .await?;
        Ok(parse_session_list(&res))
    }

    async fn create_session(&self, cwd: &Path) -> Result<SessionHandleInfo, AdapterError> {
        let res = self
            .call_rpc(
                "session/new",
                json!({ "cwd": cwd.to_string_lossy(), "mcpServers": [] }),
                RPC_TIMEOUT,
            )
            .await?;
        parse_session_handle_info(&res)
    }

    async fn resume_session(
        &self,
        session_id: &str,
        cwd: &Path,
    ) -> Result<SessionHandleInfo, AdapterError> {
        let res = self
            .call_rpc(
                "session/resume",
                json!({
                    "sessionId": session_id,
                    "cwd": cwd.to_string_lossy(),
                    "mcpServers": []
                }),
                RPC_TIMEOUT,
            )
            .await?;
        parse_session_handle_info(&res)
    }

    async fn send_prompt(
        &self,
        session_id: &str,
        text: &str,
        images: &[PromptImageAttachment],
    ) -> Result<(String, Option<TokenUsage>), AdapterError> {
        let mut blocks = Vec::with_capacity(1 + images.len());
        if !text.trim().is_empty() {
            blocks.push(json!({ "type": "text", "text": text }));
        }
        for img in images {
            blocks.push(json!({
                "type": "image",
                "mimeType": img.mime_type,
                "data": img.data_base64
            }));
        }
        if blocks.is_empty() {
            return Err(AdapterError::InvalidInput("empty prompt".into()));
        }

        let res = self
            .call_rpc(
                "session/prompt",
                json!({ "sessionId": session_id, "prompt": blocks }),
                Duration::from_hours(1),
            )
            .await?;

        Ok(parse_prompt_result(&res))
    }

    async fn cancel_turn(&self, session_id: &str) -> Result<(), AdapterError> {
        self.send_notification("session/cancel", json!({ "sessionId": session_id }))
            .await
    }

    async fn set_config_option(
        &self,
        session_id: &str,
        config_id: &str,
        value: &str,
    ) -> Result<Vec<ConfigOption>, AdapterError> {
        let res = self
            .call_rpc(
                "session/set_config_option",
                json!({
                    "sessionId": session_id,
                    "configId": config_id,
                    "value": value
                }),
                RPC_TIMEOUT,
            )
            .await?;
        Ok(parse_config_options(&res))
    }

    async fn respond_approval(
        &self,
        request_id: &str,
        option_id: Option<&str>,
        cancelled: bool,
    ) -> Result<(), AdapterError> {
        let (write_tx, pending) = {
            let guard = self.process.lock().await;
            let state = guard.as_ref().ok_or(AdapterError::Disconnected)?;
            let pending = state.pending_approvals.lock().await.remove(request_id);
            (state.write_tx.clone(), pending)
        };

        let Some(pending) = pending else {
            return Err(AdapterError::InvalidInput(format!(
                "unknown or already-resolved approval request: {request_id}"
            )));
        };

        let outcome = if cancelled || option_id.is_none() {
            json!({ "outcome": "cancelled" })
        } else {
            let chosen = option_id.unwrap_or_default();
            if pending.is_question
                && !pending.valid_option_ids.is_empty()
                && !pending.valid_option_ids.iter().any(|v| v == chosen)
            {
                return Err(AdapterError::InvalidInput(
                    "invalid question optionId".into(),
                ));
            }
            json!({ "outcome": "selected", "optionId": chosen })
        };

        let response = json!({
            "jsonrpc": "2.0",
            "id": pending.rpc_id,
            "result": { "outcome": outcome }
        });
        write_tx
            .send(response.to_string())
            .await
            .map_err(|_| AdapterError::Disconnected)
    }

    async fn reset_process(&self) {
        self.reset_process_inner().await;
    }
}

pub(crate) fn is_auth_error(err: &AdapterError) -> bool {
    match err {
        AdapterError::Rpc { message, .. } => {
            let lower = message.to_ascii_lowercase();
            lower.contains("authentication required")
                || lower.contains("unauthenticated")
                || lower.contains("invalid_grant")
                || lower.contains("token expired")
                || lower.contains("login required")
        }
        _ => false,
    }
}

fn spawn_stdout_dispatcher(
    stdout: tokio::process::ChildStdout,
    rpc_map: PendingRpcMap,
    approvals: Arc<Mutex<HashMap<String, PendingApproval>>>,
    event_tx: mpsc::Sender<AdapterEvent>,
    write_tx: mpsc::Sender<String>,
) {
    tokio::spawn(async move {
        let mut lines = BufReader::with_capacity(64 * 1024, stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let Ok(msg) = serde_json::from_str::<Value>(trimmed) else {
                warn!("ignoring non-JSON line from agy acp");
                continue;
            };

            if msg.get("method").is_none()
                && let Some(id_val) = msg.get("id").and_then(Value::as_u64)
            {
                if let Some(tx) = rpc_map.lock().await.remove(&id_val) {
                    if let Some(err) = msg.get("error") {
                        let code = err.get("code").and_then(Value::as_i64).unwrap_or(-32000);
                        let message = err
                            .get("message")
                            .and_then(Value::as_str)
                            .unwrap_or("ACP error")
                            .to_string();
                        let full = match extract_error_detail(err) {
                            Some(d) if d != message => format!("{message}: {d}"),
                            _ => message,
                        };
                        let _ = tx.send(Err(AdapterError::Rpc {
                            code,
                            message: full,
                        }));
                    } else {
                        let _ = tx.send(Ok(msg.get("result").cloned().unwrap_or(Value::Null)));
                    }
                }
                continue;
            }

            if let (Some(req_id), Some(method)) = (
                msg.get("id").cloned(),
                msg.get("method").and_then(Value::as_str),
            ) {
                let params = msg.get("params").cloned().unwrap_or(Value::Null);
                handle_server_request(req_id, method, &params, &approvals, &event_tx, &write_tx)
                    .await;
                continue;
            }

            if msg.get("method").and_then(Value::as_str) == Some("session/update")
                && let Some(params) = msg.get("params")
                && let Some(ev) = parse_session_update(params)
            {
                let _ = event_tx.send(ev).await;
            }
        }

        let mut remaining = rpc_map.lock().await;
        for (_, tx) in remaining.drain() {
            let _ = tx.send(Err(AdapterError::Disconnected));
        }
        warn!("agy acp stdout closed");
    });
}

async fn handle_server_request(
    rpc_id: Value,
    method: &str,
    params: &Value,
    approvals: &Arc<Mutex<HashMap<String, PendingApproval>>>,
    event_tx: &mpsc::Sender<AdapterEvent>,
    write_tx: &mpsc::Sender<String>,
) {
    if method == "session/request_permission" {
        let request_id = Uuid::new_v4().to_string();
        let parsed = parse_permission_request(params, request_id.clone());
        approvals.lock().await.insert(
            request_id,
            PendingApproval {
                rpc_id,
                is_question: parsed.is_question,
                valid_option_ids: parsed.valid_option_ids,
            },
        );
        let _ = event_tx
            .send(AdapterEvent::ApprovalRequested(parsed.approval))
            .await;
        return;
    }

    let reply = json!({
        "jsonrpc": "2.0",
        "id": rpc_id,
        "error": { "code": -32601, "message": format!("Unsupported client method: {method}") }
    });
    let _ = write_tx.send(reply.to_string()).await;
}

async fn send_rpc_on(
    write_tx: &mpsc::Sender<String>,
    pending_rpc: &PendingRpcMap,
    id: u64,
    method: &str,
    params: Value,
    timeout: Duration,
) -> Result<Value, AdapterError> {
    let (tx, rx) = oneshot::channel();
    {
        pending_rpc.lock().await.insert(id, tx);
    }

    let request = json!({
        "jsonrpc": "2.0",
        "id": id,
        "method": method,
        "params": params
    });

    if write_tx.send(request.to_string()).await.is_err() {
        pending_rpc.lock().await.remove(&id);
        return Err(AdapterError::Disconnected);
    }

    match tokio::time::timeout(timeout, rx).await {
        Ok(Ok(res)) => res,
        Ok(Err(_)) => Err(AdapterError::Disconnected),
        Err(_) => {
            pending_rpc.lock().await.remove(&id);
            Err(AdapterError::Timeout(method.to_string()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_acp_authentication_errors_accurately() {
        assert!(is_auth_error(&AdapterError::Rpc {
            code: -32000,
            message: "Authentication required".to_string(),
        }));
        assert!(is_auth_error(&AdapterError::Rpc {
            code: -32000,
            message: "UNAUTHENTICATED: OAuth token expired".to_string(),
        }));
        assert!(!is_auth_error(&AdapterError::Rpc {
            code: -32602,
            message: "Invalid params".to_string(),
        }));
        assert!(!is_auth_error(&AdapterError::Disconnected));
    }
}
