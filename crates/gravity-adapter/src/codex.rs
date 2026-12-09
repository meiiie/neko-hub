use std::collections::HashMap;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use async_trait::async_trait;
use chrono::Utc;
use gravity_protocol::{
    ApprovalOption, ApprovalRequest, AvailableModelInfo, ConfigChoice, ConfigOption,
    PromptImageAttachment, ProviderKind, SessionSummary, TokenUsage, ToolCallInfo,
};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Child;
use tokio::sync::{Mutex, mpsc, oneshot};
use tracing::{debug, info, warn};
use uuid::Uuid;

use crate::{AdapterError, AdapterEvent, AgentAdapter, SessionHandleInfo, spawn_cli_command};

const RPC_TIMEOUT: Duration = Duration::from_secs(20);

type PendingRpcMap = Arc<Mutex<HashMap<u64, oneshot::Sender<Result<Value, AdapterError>>>>>;

struct CodexSessionState {
    cwd: PathBuf,
    thread_id: Option<String>,
    app_server_attached: bool,
    model: String,
    effort: String,
    mode: String,
    extra_env: HashMap<String, String>,
}

struct ActiveCodexTurn {
    turn_id: Option<String>,
    usage: Option<TokenUsage>,
    tool_outputs: HashMap<String, String>,
    tool_titles: HashMap<String, (String, Option<String>)>,
    done_tx: Option<oneshot::Sender<Result<String, String>>>,
}

struct PendingCodexApproval {
    write_tx: mpsc::Sender<String>,
    rpc_id: Value,
}

struct CodexAppServer {
    _child: Child,
    write_tx: mpsc::Sender<String>,
    next_id: AtomicU64,
    pending_rpc: PendingRpcMap,
    session_by_thread: Arc<Mutex<HashMap<String, String>>>,
    active_turns: Arc<Mutex<HashMap<String, ActiveCodexTurn>>>,
}

impl CodexAppServer {
    async fn spawn(
        binary_path: &Path,
        extra_env: &HashMap<String, String>,
        event_tx: mpsc::Sender<AdapterEvent>,
        pending_approvals: Arc<Mutex<HashMap<String, PendingCodexApproval>>>,
    ) -> Result<Arc<Self>, AdapterError> {
        let mut cmd = spawn_cli_command(binary_path);
        if !extra_env.is_empty() {
            cmd.envs(extra_env);
        }
        cmd.arg("app-server")
            .arg("--stdio")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd.spawn().map_err(|err| {
            AdapterError::SpawnFailed(format!(
                "failed to spawn codex app-server ({}): {err}",
                binary_path.display()
            ))
        })?;

        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| AdapterError::SpawnFailed("missing codex app-server stdin".into()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| AdapterError::SpawnFailed("missing codex app-server stdout".into()))?;
        let stderr = child.stderr.take();

        let (write_tx, mut write_rx) = mpsc::channel::<String>(256);
        let pending_rpc: PendingRpcMap = Arc::new(Mutex::new(HashMap::new()));
        let session_by_thread: Arc<Mutex<HashMap<String, String>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let active_turns: Arc<Mutex<HashMap<String, ActiveCodexTurn>>> =
            Arc::new(Mutex::new(HashMap::new()));

        tokio::spawn(async move {
            while let Some(line) = write_rx.recv().await {
                if stdin.write_all(line.as_bytes()).await.is_err()
                    || stdin.write_all(b"\n").await.is_err()
                    || stdin.flush().await.is_err()
                {
                    break;
                }
            }
        });

        tokio::spawn(async move {
            if let Some(se) = stderr {
                let mut reader = BufReader::new(se).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        debug!(target: "codex_app_server_stderr", "{trimmed}");
                    }
                }
            }
        });

        spawn_codex_stdout_dispatcher(
            stdout,
            Arc::clone(&pending_rpc),
            Arc::clone(&session_by_thread),
            Arc::clone(&active_turns),
            pending_approvals,
            event_tx,
            write_tx.clone(),
        );

        let server = Arc::new(Self {
            _child: child,
            write_tx,
            next_id: AtomicU64::new(1),
            pending_rpc,
            session_by_thread,
            active_turns,
        });

        let init_res = server
            .call_rpc(
                "initialize",
                json!({
                    "clientInfo": {
                        "name": "nekohub",
                        "version": env!("CARGO_PKG_VERSION")
                    },
                    "capabilities": {
                        "experimentalApi": true
                    }
                }),
                Duration::from_secs(10),
            )
            .await?;
        let user_agent = init_res
            .get("userAgent")
            .and_then(Value::as_str)
            .unwrap_or("codex");
        info!("codex app-server initialized ({user_agent})");

        server.send_notification("initialized", json!({})).await?;
        Ok(server)
    }

    fn is_alive(&self) -> bool {
        !self.write_tx.is_closed()
    }

    async fn call_rpc(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, AdapterError> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        self.pending_rpc.lock().await.insert(id, tx);

        let req = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params
        });
        if self.write_tx.send(req.to_string()).await.is_err() {
            self.pending_rpc.lock().await.remove(&id);
            return Err(AdapterError::Disconnected);
        }

        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(res)) => res,
            Ok(Err(_)) => Err(AdapterError::Disconnected),
            Err(_) => {
                self.pending_rpc.lock().await.remove(&id);
                Err(AdapterError::Timeout(method.to_string()))
            }
        }
    }

    async fn send_notification(&self, method: &str, params: Value) -> Result<(), AdapterError> {
        let payload = json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params
        });
        self.write_tx
            .send(payload.to_string())
            .await
            .map_err(|_| AdapterError::Disconnected)
    }
}

/// Real Codex CLI adapter powered by persistent `codex app-server --stdio` JSON-RPC 2.0
/// (live `model/list`, sub-second streaming, 2-way interactive command/file approvals,
/// graceful `turn/interrupt`, multimodal `localImage`), with seamless fallback to
/// `codex exec --json` for older CLI versions.
pub struct CodexAdapter {
    binary_path: PathBuf,
    event_tx: mpsc::Sender<AdapterEvent>,
    sessions: Mutex<HashMap<String, CodexSessionState>>,
    app_servers: Mutex<HashMap<String, Arc<CodexAppServer>>>,
    pending_approvals: Arc<Mutex<HashMap<String, PendingCodexApproval>>>,
    cancel_handles: Arc<Mutex<HashMap<String, oneshot::Sender<()>>>>,
    cached_version: Mutex<Option<String>>,
    cached_models: Mutex<Option<Vec<AvailableModelInfo>>>,
}

impl CodexAdapter {
    pub fn new(binary_path: PathBuf, event_tx: mpsc::Sender<AdapterEvent>) -> Self {
        Self {
            binary_path,
            event_tx,
            sessions: Mutex::new(HashMap::new()),
            app_servers: Mutex::new(HashMap::new()),
            pending_approvals: Arc::new(Mutex::new(HashMap::new())),
            cancel_handles: Arc::new(Mutex::new(HashMap::new())),
            cached_version: Mutex::new(None),
            cached_models: Mutex::new(None),
        }
    }

    pub fn default_models() -> Vec<AvailableModelInfo> {
        vec![
            AvailableModelInfo {
                model_id: "default".into(),
                name: "Mặc định Codex".into(),
            },
            AvailableModelInfo {
                model_id: "gpt-5.4".into(),
                name: "GPT-5.4".into(),
            },
            AvailableModelInfo {
                model_id: "gpt-5.3-codex".into(),
                name: "GPT-5.3 Codex".into(),
            },
            AvailableModelInfo {
                model_id: "o3".into(),
                name: "o3".into(),
            },
        ]
    }

    async fn current_models(&self) -> Vec<AvailableModelInfo> {
        self.cached_models
            .lock()
            .await
            .clone()
            .unwrap_or_else(Self::default_models)
    }

    fn build_config_options(
        models: &[AvailableModelInfo],
        model: &str,
        effort: &str,
        mode: &str,
    ) -> Vec<ConfigOption> {
        vec![
            ConfigOption {
                id: "model".into(),
                name: "Model".into(),
                category: "model".into(),
                current_value: model.to_string(),
                options: models
                    .iter()
                    .map(|m| ConfigChoice {
                        value: m.model_id.clone(),
                        name: m.name.clone(),
                        description: None,
                    })
                    .collect(),
            },
            ConfigOption {
                id: "thought_level".into(),
                name: "Reasoning Effort".into(),
                category: "thought_level".into(),
                current_value: effort.to_string(),
                options: vec![
                    ConfigChoice {
                        value: "low".into(),
                        name: "Low".into(),
                        description: None,
                    },
                    ConfigChoice {
                        value: "medium".into(),
                        name: "Medium".into(),
                        description: None,
                    },
                    ConfigChoice {
                        value: "high".into(),
                        name: "High".into(),
                        description: None,
                    },
                    ConfigChoice {
                        value: "xhigh".into(),
                        name: "Extra High".into(),
                        description: None,
                    },
                ],
            },
            ConfigOption {
                id: "mode".into(),
                name: "Mode".into(),
                category: "mode".into(),
                current_value: mode.to_string(),
                options: vec![
                    ConfigChoice {
                        value: "turbo".into(),
                        name: "Turbo".into(),
                        description: Some("Bypass approvals and sandbox".into()),
                    },
                    ConfigChoice {
                        value: "auto".into(),
                        name: "Full Auto".into(),
                        description: Some("Workspace-write sandbox with 2-way approvals".into()),
                    },
                    ConfigChoice {
                        value: "plan".into(),
                        name: "Read-only".into(),
                        description: Some("Read-only sandbox (ask before untrusted)".into()),
                    },
                ],
            },
        ]
    }

    async fn get_or_spawn_app_server(
        &self,
        extra_env: &HashMap<String, String>,
    ) -> Result<Arc<CodexAppServer>, AdapterError> {
        let key = extra_env.get("CODEX_HOME").cloned().unwrap_or_default();
        let mut map = self.app_servers.lock().await;
        if let Some(existing) = map.get(&key)
            && existing.is_alive()
        {
            return Ok(Arc::clone(existing));
        }
        let server = CodexAppServer::spawn(
            &self.binary_path,
            extra_env,
            self.event_tx.clone(),
            Arc::clone(&self.pending_approvals),
        )
        .await?;
        map.insert(key, Arc::clone(&server));
        Ok(server)
    }

    #[allow(clippy::too_many_arguments)]
    async fn send_prompt_app_server(
        &self,
        session_id: &str,
        cwd: &Path,
        existing_thread_id: Option<String>,
        app_server_attached: bool,
        model: &str,
        effort: &str,
        mode: &str,
        extra_env: &HashMap<String, String>,
        text: &str,
        image_paths: &[PathBuf],
    ) -> Result<(String, Option<TokenUsage>), AdapterError> {
        let server = self.get_or_spawn_app_server(extra_env).await?;
        let (approval_policy, sandbox_mode, sandbox_policy) = map_codex_mode(mode);
        let model_param = if model.trim().is_empty() || model.trim() == "default" {
            Value::Null
        } else {
            Value::String(model.trim().to_string())
        };
        let cwd_str = cwd.to_string_lossy().to_string();

        let thread_id = if let Some(tid) = existing_thread_id {
            if app_server_attached {
                tid
            } else {
                let res = server
                    .call_rpc(
                        "thread/resume",
                        json!({
                            "threadId": tid,
                            "cwd": cwd_str,
                            "model": model_param,
                            "approvalPolicy": approval_policy,
                            "sandbox": sandbox_mode,
                            "excludeTurns": true
                        }),
                        RPC_TIMEOUT,
                    )
                    .await?;
                let resumed_tid = res
                    .pointer("/thread/id")
                    .and_then(Value::as_str)
                    .unwrap_or(&tid)
                    .to_string();
                if let Some(s) = self.sessions.lock().await.get_mut(session_id) {
                    s.thread_id = Some(resumed_tid.clone());
                    s.app_server_attached = true;
                }
                resumed_tid
            }
        } else {
            let res = server
                .call_rpc(
                    "thread/start",
                    json!({
                        "cwd": cwd_str,
                        "model": model_param,
                        "approvalPolicy": approval_policy,
                        "sandbox": sandbox_mode
                    }),
                    RPC_TIMEOUT,
                )
                .await?;
            let new_tid = res
                .pointer("/thread/id")
                .and_then(Value::as_str)
                .ok_or_else(|| {
                    AdapterError::Protocol("codex thread/start returned no thread.id".into())
                })?
                .to_string();
            if let Some(s) = self.sessions.lock().await.get_mut(session_id) {
                s.thread_id = Some(new_tid.clone());
                s.app_server_attached = true;
            }
            new_tid
        };

        server
            .session_by_thread
            .lock()
            .await
            .insert(thread_id.clone(), session_id.to_string());

        let (done_tx, mut done_rx) = oneshot::channel::<Result<String, String>>();
        server.active_turns.lock().await.insert(
            thread_id.clone(),
            ActiveCodexTurn {
                turn_id: None,
                usage: None,
                tool_outputs: HashMap::new(),
                tool_titles: HashMap::new(),
                done_tx: Some(done_tx),
            },
        );

        let mut input_items = vec![json!({
            "type": "text",
            "text": text
        })];
        for p in image_paths {
            input_items.push(json!({
                "type": "localImage",
                "path": p.to_string_lossy().to_string()
            }));
        }

        let effort_param = if effort.trim().is_empty() {
            Value::Null
        } else {
            Value::String(effort.trim().to_string())
        };

        let turn_res = server
            .call_rpc(
                "turn/start",
                json!({
                    "threadId": thread_id,
                    "input": input_items,
                    "cwd": cwd_str,
                    "model": model_param,
                    "effort": effort_param,
                    "approvalPolicy": approval_policy,
                    "sandboxPolicy": sandbox_policy
                }),
                RPC_TIMEOUT,
            )
            .await;

        let turn_id = match turn_res {
            Ok(val) => val
                .pointer("/turn/id")
                .and_then(Value::as_str)
                .map(ToString::to_string),
            Err(err) => {
                server.active_turns.lock().await.remove(&thread_id);
                return Err(err);
            }
        };

        if let Some(ref turn_id_val) = turn_id
            && let Some(active) = server.active_turns.lock().await.get_mut(&thread_id)
        {
            active.turn_id = Some(turn_id_val.clone());
        }

        let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
        self.cancel_handles
            .lock()
            .await
            .insert(session_id.to_string(), cancel_tx);

        let outcome = tokio::select! {
            res = &mut done_rx => {
                match res {
                    Ok(Ok(stop_reason)) => Ok(stop_reason),
                    Ok(Err(err_msg)) => Err(AdapterError::Protocol(err_msg)),
                    Err(_) => Err(AdapterError::Disconnected),
                }
            }
            _ = &mut cancel_rx => {
                let interrupt_turn_id = {
                    server
                        .active_turns
                        .lock()
                        .await
                        .get(&thread_id)
                        .and_then(|t| t.turn_id.clone())
                        .or(turn_id)
                };
                if let Some(tid_turn) = interrupt_turn_id {
                    let _ = server
                        .call_rpc(
                            "turn/interrupt",
                            json!({
                                "threadId": thread_id,
                                "turnId": tid_turn
                            }),
                            Duration::from_secs(5),
                        )
                        .await;
                }
                let _ = tokio::time::timeout(Duration::from_secs(2), &mut done_rx).await;
                Ok("cancelled".to_string())
            }
        };

        self.cancel_handles.lock().await.remove(session_id);
        let final_usage = server
            .active_turns
            .lock()
            .await
            .remove(&thread_id)
            .and_then(|t| t.usage);

        match outcome {
            Ok(reason) => Ok((reason, final_usage)),
            Err(err) => Err(err),
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn send_prompt_exec_fallback(
        &self,
        session_id: &str,
        cwd: &Path,
        thread_id: Option<String>,
        model: &str,
        effort: &str,
        mode: &str,
        extra_env: &HashMap<String, String>,
        text: &str,
        image_paths: &[PathBuf],
    ) -> Result<(String, Option<TokenUsage>), AdapterError> {
        let mut cmd = spawn_cli_command(&self.binary_path);
        if !extra_env.is_empty() {
            cmd.envs(extra_env);
        }
        cmd.arg("exec");
        if let Some(ref tid) = thread_id {
            cmd.arg("resume").arg("--json").arg("--skip-git-repo-check");
            if !model.trim().is_empty() && model.trim() != "default" {
                cmd.arg("-m").arg(model);
            }
            if !effort.trim().is_empty() {
                cmd.arg("-c")
                    .arg(format!("model_reasoning_effort=\"{effort}\""));
            }
            if mode == "turbo" || mode == "auto" {
                cmd.arg("--dangerously-bypass-approvals-and-sandbox");
            }
            for p in image_paths {
                cmd.arg("-i").arg(p);
            }
            cmd.arg(tid).arg("-");
        } else {
            cmd.arg("-C")
                .arg(cwd)
                .arg("--json")
                .arg("--skip-git-repo-check");
            if !model.trim().is_empty() && model.trim() != "default" {
                cmd.arg("-m").arg(model);
            }
            if !effort.trim().is_empty() {
                cmd.arg("-c")
                    .arg(format!("model_reasoning_effort=\"{effort}\""));
            }
            match mode {
                "turbo" => {
                    cmd.arg("--dangerously-bypass-approvals-and-sandbox");
                }
                "plan" => {
                    cmd.arg("-s").arg("read-only");
                }
                _ => {
                    cmd.arg("--approve-for-me");
                }
            }
            for p in image_paths {
                cmd.arg("-i").arg(p);
            }
            cmd.arg("-");
        }

        cmd.current_dir(cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd.spawn().map_err(|err| {
            AdapterError::SpawnFailed(format!(
                "failed to spawn Codex ({}): {err}",
                self.binary_path.display()
            ))
        })?;

        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(text.as_bytes()).await;
            let _ = stdin.shutdown().await;
        }

        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| AdapterError::SpawnFailed("missing codex stdout".into()))?;
        let stderr = child.stderr.take();

        let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
        self.cancel_handles
            .lock()
            .await
            .insert(session_id.to_string(), cancel_tx);

        let stderr_task = tokio::spawn(async move {
            let mut err_buf = String::new();
            if let Some(se) = stderr {
                let mut reader = BufReader::new(se).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    if !line.trim().is_empty() {
                        debug!(target: "codex_stderr", "{line}");
                        if err_buf.len() < 4096 {
                            err_buf.push_str(&line);
                            err_buf.push('\n');
                        }
                    }
                }
            }
            err_buf
        });

        let mut lines = BufReader::new(stdout).lines();
        let mut discovered_thread_id: Option<String> = None;
        let mut final_usage: Option<TokenUsage> = None;
        let mut emitted_any = false;
        let mut cancelled = false;
        let mut error_msg: Option<String> = None;
        let mut sent_text_by_item: HashMap<String, usize> = HashMap::new();

        loop {
            tokio::select! {
                _ = &mut cancel_rx => {
                    cancelled = true;
                    let _ = child.kill().await;
                    break;
                }
                next = lines.next_line() => {
                    let Ok(Some(line)) = next else { break };
                    let trimmed = line.trim();
                    if trimmed.is_empty() || !trimmed.starts_with('{') {
                        continue;
                    }
                    let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                        continue;
                    };
                    let ev_type = val.get("type").and_then(Value::as_str).unwrap_or("");
                    match ev_type {
                        "thread.started" => {
                            if let Some(tid) = val.get("thread_id").and_then(Value::as_str) {
                                discovered_thread_id = Some(tid.to_string());
                            }
                        }
                        "item.started" | "item.updated" | "item.completed" => {
                            if let Some(item) = val.get("item") {
                                handle_codex_exec_item(
                                    session_id,
                                    ev_type,
                                    item,
                                    &self.event_tx,
                                    &mut sent_text_by_item,
                                    &mut emitted_any,
                                )
                                .await;
                            }
                        }
                        "turn.completed" => {
                            if let Some(u) = val.get("usage") {
                                final_usage = Some(TokenUsage {
                                    input_tokens: u.get("input_tokens").and_then(Value::as_u64).unwrap_or(0),
                                    output_tokens: u.get("output_tokens").and_then(Value::as_u64).unwrap_or(0),
                                    cached_read_tokens: u
                                        .get("cached_input_tokens")
                                        .and_then(Value::as_u64)
                                        .unwrap_or(0),
                                    thought_tokens: 0,
                                });
                            }
                        }
                        "error" | "turn.failed" => {
                            if let Some(msg) = val
                                .get("message")
                                .or_else(|| val.pointer("/error/message"))
                                .and_then(Value::as_str)
                            {
                                error_msg = Some(msg.to_string());
                            }
                        }
                        _ => {}
                    }
                }
            }
        }

        self.cancel_handles.lock().await.remove(session_id);
        let status = child.wait().await.ok();
        let stderr_text = stderr_task.await.unwrap_or_default();

        if let Some(tid) = discovered_thread_id
            && let Some(s) = self.sessions.lock().await.get_mut(session_id)
        {
            s.thread_id = Some(tid);
        }

        if cancelled {
            return Ok(("cancelled".to_string(), final_usage));
        }
        if let Some(msg) = error_msg {
            return Err(AdapterError::Protocol(msg));
        }
        if let Some(st) = status
            && !st.success()
            && !emitted_any
        {
            let msg = if stderr_text.trim().is_empty() {
                format!("Codex exited with status {}", st.code().unwrap_or(-1))
            } else {
                stderr_text.trim().to_string()
            };
            return Err(AdapterError::Protocol(msg));
        }
        Ok(("end_turn".to_string(), final_usage))
    }
}

#[async_trait]
impl AgentAdapter for CodexAdapter {
    fn provider(&self) -> ProviderKind {
        ProviderKind::Codex
    }

    async fn version(&self) -> Option<String> {
        if let Some(v) = self.cached_version.lock().await.clone() {
            return Some(v);
        }
        let mut cmd = spawn_cli_command(&self.binary_path);
        cmd.arg("--version")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        let out = tokio::time::timeout(Duration::from_secs(6), cmd.output())
            .await
            .ok()?
            .ok()?;
        let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let ver = raw.split_whitespace().last().map(ToString::to_string);
        *self.cached_version.lock().await = ver.clone();
        ver
    }

    async fn fetch_available_models(&self) -> Result<Vec<AvailableModelInfo>, AdapterError> {
        if let Some(cached) = self.cached_models.lock().await.clone() {
            return Ok(cached);
        }
        let empty_env = HashMap::new();
        if let Ok(server) = self.get_or_spawn_app_server(&empty_env).await
            && let Ok(res) = server
                .call_rpc("model/list", json!({ "limit": 40 }), Duration::from_secs(8))
                .await
        {
            let parsed = parse_codex_model_list(&res);
            if parsed.len() > 1 {
                *self.cached_models.lock().await = Some(parsed.clone());
                return Ok(parsed);
            }
        }
        Ok(Self::default_models())
    }

    async fn list_sessions(&self) -> Result<Vec<SessionSummary>, AdapterError> {
        Ok(Vec::new())
    }

    async fn create_session(&self, cwd: &Path) -> Result<SessionHandleInfo, AdapterError> {
        let session_id = Uuid::new_v4().to_string();
        let model = "default".to_string();
        let effort = "high".to_string();
        let mode = "turbo".to_string();
        self.sessions.lock().await.insert(
            session_id.clone(),
            CodexSessionState {
                cwd: cwd.to_path_buf(),
                thread_id: None,
                app_server_attached: false,
                model: model.clone(),
                effort: effort.clone(),
                mode: mode.clone(),
                extra_env: HashMap::new(),
            },
        );
        let models = self.current_models().await;
        Ok(SessionHandleInfo {
            session_id,
            config_options: Self::build_config_options(&models, &model, &effort, &mode),
            available_models: models,
            account_tier: None,
        })
    }

    async fn configure_session_env(
        &self,
        session_id: &str,
        env: HashMap<String, String>,
    ) -> Result<(), AdapterError> {
        if let Some(state) = self.sessions.lock().await.get_mut(session_id) {
            state.extra_env.extend(env);
        }
        Ok(())
    }

    async fn resume_session(
        &self,
        session_id: &str,
        cwd: &Path,
    ) -> Result<SessionHandleInfo, AdapterError> {
        let (model, effort, mode) = {
            let mut map = self.sessions.lock().await;
            let state = map
                .entry(session_id.to_string())
                .or_insert_with(|| CodexSessionState {
                    cwd: cwd.to_path_buf(),
                    thread_id: Some(session_id.to_string()),
                    app_server_attached: false,
                    model: "default".to_string(),
                    effort: "high".to_string(),
                    mode: "auto".to_string(),
                    extra_env: HashMap::new(),
                });
            state.cwd = cwd.to_path_buf();
            (
                state.model.clone(),
                state.effort.clone(),
                state.mode.clone(),
            )
        };
        let models = self.current_models().await;
        Ok(SessionHandleInfo {
            session_id: session_id.to_string(),
            config_options: Self::build_config_options(&models, &model, &effort, &mode),
            available_models: models,
            account_tier: None,
        })
    }

    async fn send_prompt(
        &self,
        session_id: &str,
        text: &str,
        images: &[PromptImageAttachment],
    ) -> Result<(String, Option<TokenUsage>), AdapterError> {
        let (cwd, thread_id, app_server_attached, model, effort, mode, extra_env) = {
            let map = self.sessions.lock().await;
            let s = map.get(session_id).ok_or_else(|| {
                AdapterError::InvalidInput(format!("Codex session not found: {session_id}"))
            })?;
            (
                s.cwd.clone(),
                s.thread_id.clone(),
                s.app_server_attached,
                s.model.clone(),
                s.effort.clone(),
                s.mode.clone(),
                s.extra_env.clone(),
            )
        };

        // Stage attached images into a scoped temp dir for `localImage` / `codex exec -i`
        let mut _temp_dir = None;
        let mut image_paths = Vec::new();
        if !images.is_empty()
            && let Ok(td) = tempfile::tempdir()
        {
            for (idx, img) in images.iter().enumerate() {
                if let Some(bytes) = decode_base64_simple(&img.data_base64) {
                    let ext = if img.mime_type.contains("png") {
                        "png"
                    } else if img.mime_type.contains("webp") {
                        "webp"
                    } else {
                        "jpg"
                    };
                    let p = td.path().join(format!("img_{idx}.{ext}"));
                    if std::fs::write(&p, bytes).is_ok() {
                        image_paths.push(p);
                    }
                }
            }
            _temp_dir = Some(td);
        }

        match self
            .send_prompt_app_server(
                session_id,
                &cwd,
                thread_id.clone(),
                app_server_attached,
                &model,
                &effort,
                &mode,
                &extra_env,
                text,
                &image_paths,
            )
            .await
        {
            Ok(res) => Ok(res),
            Err(AdapterError::SpawnFailed(reason)) => {
                warn!("codex app-server unavailable ({reason}); falling back to codex exec");
                self.send_prompt_exec_fallback(
                    session_id,
                    &cwd,
                    thread_id,
                    &model,
                    &effort,
                    &mode,
                    &extra_env,
                    text,
                    &image_paths,
                )
                .await
            }
            Err(err) => Err(err),
        }
    }

    async fn cancel_turn(&self, session_id: &str) -> Result<(), AdapterError> {
        if let Some(tx) = self.cancel_handles.lock().await.remove(session_id) {
            let _ = tx.send(());
        }
        Ok(())
    }

    async fn set_config_option(
        &self,
        session_id: &str,
        config_id: &str,
        value: &str,
    ) -> Result<Vec<ConfigOption>, AdapterError> {
        let (model, effort, mode) = {
            let mut map = self.sessions.lock().await;
            let s = map.get_mut(session_id).ok_or_else(|| {
                AdapterError::InvalidInput(format!("Codex session not found: {session_id}"))
            })?;
            match config_id {
                "model" => s.model = value.to_string(),
                "thought_level" => s.effort = value.to_string(),
                "mode" => s.mode = value.to_string(),
                _ => {}
            }
            (s.model.clone(), s.effort.clone(), s.mode.clone())
        };
        let models = self.current_models().await;
        Ok(Self::build_config_options(&models, &model, &effort, &mode))
    }

    async fn respond_approval(
        &self,
        request_id: &str,
        option_id: Option<&str>,
        cancelled: bool,
    ) -> Result<(), AdapterError> {
        let Some(pending) = self.pending_approvals.lock().await.remove(request_id) else {
            return Ok(());
        };
        let decision = map_approval_decision(option_id, cancelled);
        let response = json!({
            "jsonrpc": "2.0",
            "id": pending.rpc_id,
            "result": {
                "decision": decision
            }
        });
        pending
            .write_tx
            .send(response.to_string())
            .await
            .map_err(|_| AdapterError::Disconnected)
    }
}

fn map_codex_mode(mode: &str) -> (&'static str, &'static str, Value) {
    match mode {
        "turbo" => (
            "never",
            "danger-full-access",
            json!({ "type": "dangerFullAccess" }),
        ),
        "plan" => (
            "untrusted",
            "read-only",
            json!({ "type": "readOnly", "networkAccess": false }),
        ),
        _ => (
            "on-request",
            "workspace-write",
            json!({ "type": "workspaceWrite", "networkAccess": true }),
        ),
    }
}

fn map_approval_decision(option_id: Option<&str>, cancelled: bool) -> &'static str {
    if cancelled {
        return "cancel";
    }
    match option_id.unwrap_or("decline") {
        "accept" | "allow" | "allow_once" => "accept",
        "acceptForSession" | "allow_always" => "acceptForSession",
        "cancel" => "cancel",
        _ => "decline",
    }
}

fn parse_codex_model_list(val: &Value) -> Vec<AvailableModelInfo> {
    let mut out = vec![AvailableModelInfo {
        model_id: "default".into(),
        name: "Mặc định Codex".into(),
    }];
    let Some(arr) = val.get("data").and_then(Value::as_array) else {
        return out;
    };
    for m in arr {
        if m.get("hidden").and_then(Value::as_bool).unwrap_or(false) {
            continue;
        }
        let Some(id) = m
            .get("id")
            .or_else(|| m.get("model"))
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
        else {
            continue;
        };
        let display = m
            .get("displayName")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(id);
        let is_default = m.get("isDefault").and_then(Value::as_bool).unwrap_or(false);
        let name = if is_default {
            format!("{display} (Mặc định)")
        } else {
            display.to_string()
        };
        out.push(AvailableModelInfo {
            model_id: id.to_string(),
            name,
        });
    }
    out
}

fn spawn_codex_stdout_dispatcher(
    stdout: tokio::process::ChildStdout,
    pending_rpc: PendingRpcMap,
    session_by_thread: Arc<Mutex<HashMap<String, String>>>,
    active_turns: Arc<Mutex<HashMap<String, ActiveCodexTurn>>>,
    pending_approvals: Arc<Mutex<HashMap<String, PendingCodexApproval>>>,
    event_tx: mpsc::Sender<AdapterEvent>,
    write_tx: mpsc::Sender<String>,
) {
    tokio::spawn(async move {
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let trimmed = line.trim();
            if trimmed.is_empty() || !trimmed.starts_with('{') {
                continue;
            }
            let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                continue;
            };

            let has_method = val.get("method").and_then(Value::as_str).is_some();
            let has_id = val.get("id").is_some();

            // 1. Response to client RPC request
            if has_id && !has_method {
                if let Some(id) = val.get("id").and_then(Value::as_u64)
                    && let Some(tx) = pending_rpc.lock().await.remove(&id)
                {
                    if let Some(err) = val.get("error") {
                        let code = err.get("code").and_then(Value::as_i64).unwrap_or(-1);
                        let message = err
                            .get("message")
                            .and_then(Value::as_str)
                            .unwrap_or("unknown codex RPC error")
                            .to_string();
                        let _ = tx.send(Err(AdapterError::Rpc { code, message }));
                    } else {
                        let _ = tx.send(Ok(val.get("result").cloned().unwrap_or(Value::Null)));
                    }
                }
                continue;
            }

            // 2. Server-initiated request (e.g. 2-way interactive approval)
            if has_id && has_method {
                handle_codex_server_request(
                    &val,
                    &session_by_thread,
                    &pending_approvals,
                    &event_tx,
                    &write_tx,
                )
                .await;
                continue;
            }

            // 3. Server notification (deltas, tool calls, token usage, turn completed)
            if has_method {
                handle_codex_notification(&val, &session_by_thread, &active_turns, &event_tx).await;
            }
        }

        // Process exited: unblock any waiting RPCs or turns
        let mut rpc_map = pending_rpc.lock().await;
        for (_, tx) in rpc_map.drain() {
            let _ = tx.send(Err(AdapterError::Disconnected));
        }
        drop(rpc_map);

        let mut turns = active_turns.lock().await;
        for (_, mut turn) in turns.drain() {
            if let Some(tx) = turn.done_tx.take() {
                let _ = tx.send(Err("codex app-server disconnected".into()));
            }
        }
    });
}

async fn handle_codex_server_request(
    val: &Value,
    session_by_thread: &Arc<Mutex<HashMap<String, String>>>,
    pending_approvals: &Arc<Mutex<HashMap<String, PendingCodexApproval>>>,
    event_tx: &mpsc::Sender<AdapterEvent>,
    write_tx: &mpsc::Sender<String>,
) {
    let method = val.get("method").and_then(Value::as_str).unwrap_or("");
    let rpc_id = val.get("id").cloned().unwrap_or(Value::Null);
    let params = val.get("params").unwrap_or(&Value::Null);
    let thread_id = params.get("threadId").and_then(Value::as_str).unwrap_or("");
    let session_id = session_by_thread
        .lock()
        .await
        .get(thread_id)
        .cloned()
        .unwrap_or_else(|| thread_id.to_string());

    let Some(req) = build_codex_approval_request(method, params, &session_id) else {
        let unsupported = json!({
            "jsonrpc": "2.0",
            "id": rpc_id,
            "error": {
                "code": -32601,
                "message": format!("unsupported server request: {method}")
            }
        });
        let _ = write_tx.send(unsupported.to_string()).await;
        return;
    };

    pending_approvals.lock().await.insert(
        req.request_id.clone(),
        PendingCodexApproval {
            write_tx: write_tx.clone(),
            rpc_id,
        },
    );
    let _ = event_tx.send(AdapterEvent::ApprovalRequested(req)).await;
}

fn build_codex_approval_request(
    method: &str,
    params: &Value,
    session_id: &str,
) -> Option<ApprovalRequest> {
    let item_id = params
        .get("itemId")
        .and_then(Value::as_str)
        .unwrap_or("item")
        .to_string();
    match method {
        "item/commandExecution/requestApproval" => {
            let cmd = params
                .get("command")
                .and_then(Value::as_str)
                .unwrap_or("(command)");
            let cwd = params.get("cwd").and_then(Value::as_str);
            let reason = params.get("reason").and_then(Value::as_str);
            let mut summary_cmd = cmd.to_string();
            if let Some(dir) = cwd {
                let _ = write!(summary_cmd, "\n# cwd: {dir}");
            }
            if let Some(r) = reason {
                let _ = write!(summary_cmd, "\n# {r}");
            }
            Some(ApprovalRequest {
                request_id: format!("codex-{}", Uuid::new_v4()),
                session_id: session_id.to_string(),
                tool_call_id: item_id,
                title: "Codex yêu cầu chạy lệnh".into(),
                command: Some(summary_cmd),
                is_question: false,
                options: codex_approval_options(),
                created_at: Utc::now().to_rfc3339(),
            })
        }
        "item/fileChange/requestApproval" => {
            let grant_root = params.get("grantRoot").and_then(Value::as_str);
            let reason = params.get("reason").and_then(Value::as_str);
            let mut detail = String::from("Chỉnh sửa tệp trong workspace");
            if let Some(root) = grant_root {
                let _ = write!(detail, " ({root})");
            }
            if let Some(r) = reason {
                let _ = write!(detail, " — {r}");
            }
            Some(ApprovalRequest {
                request_id: format!("codex-{}", Uuid::new_v4()),
                session_id: session_id.to_string(),
                tool_call_id: item_id,
                title: "Codex yêu cầu sửa tệp".into(),
                command: Some(detail),
                is_question: false,
                options: codex_approval_options(),
                created_at: Utc::now().to_rfc3339(),
            })
        }
        _ => None,
    }
}

fn codex_approval_options() -> Vec<ApprovalOption> {
    vec![
        ApprovalOption {
            option_id: "accept".into(),
            label: "Cho phép 1 lần".into(),
            kind: Some("allow_once".into()),
            warning: None,
        },
        ApprovalOption {
            option_id: "acceptForSession".into(),
            label: "Luôn cho phép phiên này".into(),
            kind: Some("allow_always".into()),
            warning: None,
        },
        ApprovalOption {
            option_id: "decline".into(),
            label: "Từ chối".into(),
            kind: Some("reject_once".into()),
            warning: None,
        },
    ]
}

async fn handle_codex_notification(
    val: &Value,
    session_by_thread: &Arc<Mutex<HashMap<String, String>>>,
    active_turns: &Arc<Mutex<HashMap<String, ActiveCodexTurn>>>,
    event_tx: &mpsc::Sender<AdapterEvent>,
) {
    let method = val.get("method").and_then(Value::as_str).unwrap_or("");
    let params = val.get("params").unwrap_or(&Value::Null);
    let thread_id = params.get("threadId").and_then(Value::as_str).unwrap_or("");
    let session_id = {
        let map = session_by_thread.lock().await;
        map.get(thread_id).cloned()
    }
    .unwrap_or_else(|| thread_id.to_string());

    match method {
        "item/agentMessage/delta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str)
                && !delta.is_empty()
            {
                let _ = event_tx
                    .send(AdapterEvent::AssistantDelta {
                        session_id,
                        text: delta.to_string(),
                        is_thought: false,
                    })
                    .await;
            }
        }
        "item/reasoning/summaryTextDelta" | "item/reasoning/textDelta" => {
            if let Some(delta) = params.get("delta").and_then(Value::as_str)
                && !delta.is_empty()
            {
                let _ = event_tx
                    .send(AdapterEvent::AssistantDelta {
                        session_id,
                        text: delta.to_string(),
                        is_thought: true,
                    })
                    .await;
            }
        }
        "item/started" | "item/completed" => {
            if let Some(item) = params.get("item")
                && let Some(tool) = map_codex_v2_tool_item(method, item)
            {
                if let Some(active) = active_turns.lock().await.get_mut(thread_id) {
                    active
                        .tool_titles
                        .insert(tool.id.clone(), (tool.name.clone(), tool.title.clone()));
                }
                let _ = event_tx
                    .send(AdapterEvent::ToolCallUpdated { session_id, tool })
                    .await;
            }
        }
        "item/commandExecution/outputDelta" | "item/fileChange/outputDelta" => {
            if let Some(item_id) = params.get("itemId").and_then(Value::as_str)
                && let Some(delta) = params.get("delta").and_then(Value::as_str)
                && !delta.is_empty()
            {
                let (accumulated, tool_name, title) = {
                    let mut turns = active_turns.lock().await;
                    if let Some(active) = turns.get_mut(thread_id) {
                        let buf = active.tool_outputs.entry(item_id.to_string()).or_default();
                        if buf.len() < 16_384 {
                            buf.push_str(delta);
                        }
                        let (name, t) =
                            active.tool_titles.get(item_id).cloned().unwrap_or_else(|| {
                                let default_name = if method.contains("fileChange") {
                                    "edit_file"
                                } else {
                                    "run_command"
                                };
                                (default_name.into(), None)
                            });
                        (buf.clone(), name, t)
                    } else {
                        (
                            delta.to_string(),
                            if method.contains("fileChange") {
                                "edit_file".into()
                            } else {
                                "run_command".into()
                            },
                            None,
                        )
                    }
                };
                let kind = if tool_name == "edit_file" {
                    "edit"
                } else {
                    "command"
                };
                let _ = event_tx
                    .send(AdapterEvent::ToolCallUpdated {
                        session_id,
                        tool: ToolCallInfo {
                            id: item_id.to_string(),
                            name: tool_name,
                            title,
                            kind: Some(kind.into()),
                            status: Some("running".into()),
                            input: None,
                            output: Some(Value::String(accumulated)),
                            diff_stats: None,
                        },
                    })
                    .await;
            }
        }
        "thread/tokenUsage/updated" => {
            if let Some((usage, total_tokens, ctx_limit)) = parse_codex_token_usage(params) {
                if let Some(active) = active_turns.lock().await.get_mut(thread_id) {
                    active.usage = Some(usage);
                }
                if let Some(limit) = ctx_limit
                    && limit > 0
                {
                    let _ = event_tx
                        .send(AdapterEvent::UsageUpdated {
                            session_id,
                            used: total_tokens,
                            limit,
                        })
                        .await;
                }
            }
        }
        "turn/completed" => {
            let status = params
                .pointer("/turn/status")
                .and_then(Value::as_str)
                .unwrap_or("completed");
            let err_msg = params
                .pointer("/turn/error/message")
                .and_then(Value::as_str)
                .map(ToString::to_string);
            if let Some(active) = active_turns.lock().await.get_mut(thread_id)
                && let Some(tx) = active.done_tx.take()
            {
                if status == "failed" {
                    let _ = tx.send(Err(
                        err_msg.unwrap_or_else(|| "Codex turn failed".to_string())
                    ));
                } else if status == "interrupted" {
                    let _ = tx.send(Ok("cancelled".to_string()));
                } else {
                    let _ = tx.send(Ok("end_turn".to_string()));
                }
            }
        }
        "error" => {
            let will_retry = params
                .get("willRetry")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            if !will_retry {
                let msg = params
                    .pointer("/error/message")
                    .or_else(|| params.get("message"))
                    .and_then(Value::as_str)
                    .unwrap_or("Codex error")
                    .to_string();
                if let Some(active) = active_turns.lock().await.get_mut(thread_id)
                    && let Some(tx) = active.done_tx.take()
                {
                    let _ = tx.send(Err(msg));
                }
            }
        }
        _ => {}
    }
}

fn map_codex_v2_tool_item(method: &str, item: &Value) -> Option<ToolCallInfo> {
    let item_id = item
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("item")
        .to_string();
    let item_type = item.get("type").and_then(Value::as_str).unwrap_or("");
    let raw_status = item.get("status").and_then(Value::as_str);
    let status = if method == "item/completed" {
        match raw_status {
            Some("failed" | "declined") => "failed",
            _ => "completed",
        }
    } else {
        "running"
    };

    match item_type {
        "commandExecution" | "command_execution" => {
            let cmd = item
                .get("command")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let output = item
                .get("aggregatedOutput")
                .or_else(|| item.get("aggregated_output"))
                .and_then(Value::as_str);
            Some(ToolCallInfo {
                id: item_id,
                name: "run_command".into(),
                title: Some(cmd.clone()),
                kind: Some("command".into()),
                status: Some(status.into()),
                input: Some(json!({ "CommandLine": cmd })),
                output: output.map(|o| Value::String(o.to_string())),
                diff_stats: None,
            })
        }
        "fileChange" | "file_change" => {
            let changes = item.get("changes").cloned();
            let first_path = changes
                .as_ref()
                .and_then(Value::as_array)
                .and_then(|arr| arr.first())
                .and_then(|c| c.get("path"))
                .and_then(Value::as_str)
                .map(|p| format!("File change: {p}"));
            Some(ToolCallInfo {
                id: item_id,
                name: "edit_file".into(),
                title: first_path.or_else(|| Some("File change".into())),
                kind: Some("edit".into()),
                status: Some(status.into()),
                input: changes,
                output: None,
                diff_stats: None,
            })
        }
        "mcpToolCall" | "mcp_tool_call" => {
            let tool_name = item
                .get("tool")
                .and_then(Value::as_str)
                .unwrap_or("mcp_tool")
                .to_string();
            let server = item.get("server").and_then(Value::as_str);
            let title = server.map_or_else(|| tool_name.clone(), |s| format!("{s}/{tool_name}"));
            Some(ToolCallInfo {
                id: item_id,
                name: tool_name,
                title: Some(title),
                kind: Some("mcp".into()),
                status: Some(status.into()),
                input: item.get("arguments").cloned(),
                output: item.get("result").or_else(|| item.get("error")).cloned(),
                diff_stats: None,
            })
        }
        "webSearch" | "web_search" => {
            let query = item
                .get("query")
                .and_then(Value::as_str)
                .unwrap_or("Web search");
            Some(ToolCallInfo {
                id: item_id,
                name: "web_search".into(),
                title: Some(query.to_string()),
                kind: Some("search".into()),
                status: Some(status.into()),
                input: Some(json!({ "query": query })),
                output: None,
                diff_stats: None,
            })
        }
        _ => None,
    }
}

fn parse_codex_token_usage(params: &Value) -> Option<(TokenUsage, u64, Option<u64>)> {
    let total = params.pointer("/tokenUsage/total")?;
    let input_tokens = total
        .get("inputTokens")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let output_tokens = total
        .get("outputTokens")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let cached_read_tokens = total
        .get("cachedInputTokens")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let thought_tokens = total
        .get("reasoningOutputTokens")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let total_tokens = total
        .get("totalTokens")
        .and_then(Value::as_u64)
        .unwrap_or(input_tokens + output_tokens);
    let ctx_limit = params
        .pointer("/tokenUsage/modelContextWindow")
        .and_then(Value::as_u64);
    Some((
        TokenUsage {
            input_tokens,
            output_tokens,
            cached_read_tokens,
            thought_tokens,
        },
        total_tokens,
        ctx_limit,
    ))
}

async fn handle_codex_exec_item(
    session_id: &str,
    ev_type: &str,
    item: &Value,
    event_tx: &mpsc::Sender<AdapterEvent>,
    sent_text_by_item: &mut HashMap<String, usize>,
    emitted_any: &mut bool,
) {
    let item_id = item
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("item")
        .to_string();
    let item_type = item.get("type").and_then(Value::as_str).unwrap_or("");
    match item_type {
        "agent_message" | "reasoning" => {
            let Some(full_text) = item.get("text").and_then(Value::as_str) else {
                return;
            };
            let prev_len = *sent_text_by_item.get(&item_id).unwrap_or(&0);
            if full_text.len() > prev_len {
                let delta = &full_text[prev_len..];
                sent_text_by_item.insert(item_id, full_text.len());
                *emitted_any = true;
                let _ = event_tx
                    .send(AdapterEvent::AssistantDelta {
                        session_id: session_id.to_string(),
                        text: delta.to_string(),
                        is_thought: item_type == "reasoning",
                    })
                    .await;
            }
        }
        "command_execution" => {
            let cmd = item
                .get("command")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let output = item.get("aggregated_output").and_then(Value::as_str);
            let status = if ev_type == "item.completed" {
                "completed"
            } else {
                "running"
            };
            let _ = event_tx
                .send(AdapterEvent::ToolCallUpdated {
                    session_id: session_id.to_string(),
                    tool: ToolCallInfo {
                        id: item_id,
                        name: "run_command".into(),
                        title: Some(cmd.clone()),
                        kind: Some("command".into()),
                        status: Some(status.into()),
                        input: Some(json!({ "CommandLine": cmd })),
                        output: output.map(|o| Value::String(o.to_string())),
                        diff_stats: None,
                    },
                })
                .await;
        }
        "file_change" => {
            let status = if ev_type == "item.completed" {
                "completed"
            } else {
                "running"
            };
            let _ = event_tx
                .send(AdapterEvent::ToolCallUpdated {
                    session_id: session_id.to_string(),
                    tool: ToolCallInfo {
                        id: item_id,
                        name: "edit_file".into(),
                        title: Some("File change".into()),
                        kind: Some("edit".into()),
                        status: Some(status.into()),
                        input: item.get("changes").cloned(),
                        output: None,
                        diff_stats: None,
                    },
                })
                .await;
        }
        _ => {}
    }
}

fn decode_base64_simple(input: &str) -> Option<Vec<u8>> {
    const TABLE: [i8; 128] = {
        let mut t = [-1i8; 128];
        let mut i = 0u8;
        while i < 26 {
            t[(b'A' + i) as usize] = i.cast_signed();
            t[(b'a' + i) as usize] = (i + 26).cast_signed();
            i += 1;
        }
        let mut d = 0u8;
        while d < 10 {
            t[(b'0' + d) as usize] = (d + 52).cast_signed();
            d += 1;
        }
        t[b'+' as usize] = 62;
        t[b'/' as usize] = 63;
        t
    };
    let clean: Vec<u8> = input
        .bytes()
        .filter(|&b| !b.is_ascii_whitespace())
        .collect();
    let mut out = Vec::with_capacity(clean.len() * 3 / 4);
    let mut i = 0;
    while i + 3 < clean.len() {
        let c0 = *TABLE.get(clean[i] as usize)?;
        let c1 = *TABLE.get(clean[i + 1] as usize)?;
        if c0 < 0 || c1 < 0 {
            return None;
        }
        out.push(((c0 as u8) << 2) | ((c1 as u8) >> 4));
        if clean[i + 2] != b'=' {
            let c2 = *TABLE.get(clean[i + 2] as usize)?;
            if c2 < 0 {
                return None;
            }
            out.push(((c1 as u8) << 4) | ((c2 as u8) >> 2));
            if clean[i + 3] != b'=' {
                let c3 = *TABLE.get(clean[i + 3] as usize)?;
                if c3 < 0 {
                    return None;
                }
                out.push(((c2 as u8) << 6) | (c3 as u8));
            }
        }
        i += 4;
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_live_codex_model_list_and_skips_hidden() {
        let payload = json!({
            "data": [
                {
                    "id": "gpt-6.1-terra",
                    "model": "gpt-6.1-terra",
                    "displayName": "GPT-6.1 Terra",
                    "hidden": false,
                    "isDefault": true
                },
                {
                    "id": "internal-hidden",
                    "model": "internal-hidden",
                    "displayName": "Hidden",
                    "hidden": true,
                    "isDefault": false
                },
                {
                    "id": "gpt-6-sol",
                    "model": "gpt-6-sol",
                    "displayName": "GPT-6 Sol",
                    "hidden": false,
                    "isDefault": false
                }
            ]
        });
        let models = parse_codex_model_list(&payload);
        assert_eq!(models.len(), 3);
        assert_eq!(models[0].model_id, "default");
        assert_eq!(models[1].model_id, "gpt-6.1-terra");
        assert!(models[1].name.contains("Mặc định"));
        assert_eq!(models[2].model_id, "gpt-6-sol");
    }

    #[test]
    fn builds_command_and_file_change_approvals() {
        let cmd_req = build_codex_approval_request(
            "item/commandExecution/requestApproval",
            &json!({
                "threadId": "thr_1",
                "turnId": "turn_1",
                "itemId": "item_1",
                "command": "rm -rf build",
                "cwd": "E:/repo",
                "reason": "Clean build artifacts"
            }),
            "sess-1",
        )
        .expect("should build command approval");
        assert_eq!(cmd_req.session_id, "sess-1");
        assert_eq!(cmd_req.tool_call_id, "item_1");
        assert!(
            cmd_req
                .command
                .as_deref()
                .unwrap_or("")
                .contains("rm -rf build")
        );
        assert_eq!(cmd_req.options.len(), 3);
        assert_eq!(map_approval_decision(Some("accept"), false), "accept");
        assert_eq!(
            map_approval_decision(Some("acceptForSession"), false),
            "acceptForSession"
        );
        assert_eq!(map_approval_decision(None, true), "cancel");
        assert_eq!(map_approval_decision(Some("decline"), false), "decline");

        let file_req = build_codex_approval_request(
            "item/fileChange/requestApproval",
            &json!({
                "threadId": "thr_1",
                "turnId": "turn_1",
                "itemId": "item_2",
                "grantRoot": "E:/repo/src",
                "reason": "Write outside workspace"
            }),
            "sess-1",
        )
        .expect("should build file change approval");
        assert_eq!(file_req.tool_call_id, "item_2");
        assert!(
            file_req
                .command
                .as_deref()
                .unwrap_or("")
                .contains("E:/repo/src")
        );
    }

    #[test]
    fn parses_v2_token_usage_and_tool_items() {
        let usage_params = json!({
            "threadId": "thr_1",
            "turnId": "turn_1",
            "tokenUsage": {
                "modelContextWindow": 200_000,
                "total": {
                    "inputTokens": 1200,
                    "outputTokens": 450,
                    "cachedInputTokens": 800,
                    "reasoningOutputTokens": 150,
                    "totalTokens": 1650
                }
            }
        });
        let (usage, total, limit) =
            parse_codex_token_usage(&usage_params).expect("valid token usage");
        assert_eq!(usage.input_tokens, 1200);
        assert_eq!(usage.output_tokens, 450);
        assert_eq!(usage.cached_read_tokens, 800);
        assert_eq!(usage.thought_tokens, 150);
        assert_eq!(total, 1650);
        assert_eq!(limit, Some(200_000));

        let tool = map_codex_v2_tool_item(
            "item/completed",
            &json!({
                "id": "cmd_42",
                "type": "commandExecution",
                "command": "cargo test",
                "aggregatedOutput": "ok",
                "status": "completed"
            }),
        )
        .expect("valid tool item");
        assert_eq!(tool.name, "run_command");
        assert_eq!(tool.status.as_deref(), Some("completed"));
        assert_eq!(tool.output, Some(Value::String("ok".into())));
    }
}
