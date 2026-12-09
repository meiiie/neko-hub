use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use chrono::Utc;
use gravity_protocol::{
    ApprovalOption, ApprovalRequest, AvailableModelInfo, ConfigChoice, ConfigOption,
    PromptImageAttachment, ProviderKind, SessionSummary, TokenUsage, ToolCallInfo,
};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::sync::{Mutex, mpsc, oneshot};
use tracing::{debug, warn};
use uuid::Uuid;

use crate::{AdapterError, AdapterEvent, AgentAdapter, SessionHandleInfo, spawn_cli_command};

const MAX_TOOL_OUTPUT_CHARS: usize = 8_000;

struct ClaudeSessionState {
    cwd: PathBuf,
    started_once: bool,
    model: String,
    effort: String,
    mode: String,
    extra_env: HashMap<String, String>,
}

struct PendingClaudeApproval {
    sdk_request_id: String,
    original_input: Value,
    write_tx: mpsc::Sender<String>,
}

struct ActiveClaudeTurn {
    cancel_tx: oneshot::Sender<()>,
    write_tx: mpsc::Sender<String>,
}

/// Real Claude Code CLI adapter using the bidirectional `stream-json` SDK protocol:
/// - `--input-format stream-json --output-format stream-json --verbose --include-partial-messages`
/// - Full multimodal base64 image attachments
/// - True 2-way interactive tool approvals (`--permission-prompt-tool stdio` + `control_request` / `control_response`)
/// - Complete `tool_result` output + status completion
/// - Graceful `control_request` (`interrupt`) cancellation before process termination
pub struct ClaudeCodeAdapter {
    binary_path: PathBuf,
    event_tx: mpsc::Sender<AdapterEvent>,
    sessions: Mutex<HashMap<String, ClaudeSessionState>>,
    active_turns: Arc<Mutex<HashMap<String, ActiveClaudeTurn>>>,
    pending_approvals: Arc<Mutex<HashMap<String, PendingClaudeApproval>>>,
    cached_version: Mutex<Option<String>>,
}

impl ClaudeCodeAdapter {
    pub fn new(binary_path: PathBuf, event_tx: mpsc::Sender<AdapterEvent>) -> Self {
        Self {
            binary_path,
            event_tx,
            sessions: Mutex::new(HashMap::new()),
            active_turns: Arc::new(Mutex::new(HashMap::new())),
            pending_approvals: Arc::new(Mutex::new(HashMap::new())),
            cached_version: Mutex::new(None),
        }
    }

    pub fn default_models() -> Vec<AvailableModelInfo> {
        vec![
            AvailableModelInfo {
                model_id: "claude-opus-4-6".into(),
                name: "Claude Opus 4.6".into(),
            },
            AvailableModelInfo {
                model_id: "claude-sonnet-4-6".into(),
                name: "Claude Sonnet 4.6".into(),
            },
            AvailableModelInfo {
                model_id: "claude-haiku-4-5".into(),
                name: "Claude Haiku 4.5".into(),
            },
        ]
    }

    fn build_config_options(model: &str, effort: &str, mode: &str) -> Vec<ConfigOption> {
        vec![
            ConfigOption {
                id: "model".into(),
                name: "Model".into(),
                category: "model".into(),
                current_value: model.to_string(),
                options: Self::default_models()
                    .into_iter()
                    .map(|m| ConfigChoice {
                        value: m.model_id,
                        name: m.name,
                        description: None,
                    })
                    .collect(),
            },
            ConfigOption {
                id: "thought_level".into(),
                name: "Thinking Effort".into(),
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
                        value: "max".into(),
                        name: "Max".into(),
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
                        description: Some("Bypass permission prompts".into()),
                    },
                    ConfigChoice {
                        value: "accept-edits".into(),
                        name: "Accept Edits".into(),
                        description: Some("Auto-approve file edits; ask for bash".into()),
                    },
                    ConfigChoice {
                        value: "plan".into(),
                        name: "Plan".into(),
                        description: Some("Read-only planning mode".into()),
                    },
                    ConfigChoice {
                        value: "default".into(),
                        name: "Ask".into(),
                        description: Some("Approve sensitive tools on iPhone / Web".into()),
                    },
                ],
            },
        ]
    }
}

#[async_trait]
impl AgentAdapter for ClaudeCodeAdapter {
    fn provider(&self) -> ProviderKind {
        ProviderKind::ClaudeCode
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
        let ver = raw.split_whitespace().next().map(ToString::to_string);
        *self.cached_version.lock().await = ver.clone();
        ver
    }

    async fn fetch_available_models(&self) -> Result<Vec<AvailableModelInfo>, AdapterError> {
        Ok(Self::default_models())
    }

    async fn list_sessions(&self) -> Result<Vec<SessionSummary>, AdapterError> {
        Ok(Vec::new())
    }

    async fn create_session(&self, cwd: &Path) -> Result<SessionHandleInfo, AdapterError> {
        let session_id = Uuid::new_v4().to_string();
        let model = "claude-sonnet-4-6".to_string();
        let effort = "high".to_string();
        let mode = "turbo".to_string();
        self.sessions.lock().await.insert(
            session_id.clone(),
            ClaudeSessionState {
                cwd: cwd.to_path_buf(),
                started_once: false,
                model: model.clone(),
                effort: effort.clone(),
                mode: mode.clone(),
                extra_env: HashMap::new(),
            },
        );
        Ok(SessionHandleInfo {
            session_id,
            config_options: Self::build_config_options(&model, &effort, &mode),
            available_models: Self::default_models(),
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
        let mut map = self.sessions.lock().await;
        let state = map
            .entry(session_id.to_string())
            .or_insert_with(|| ClaudeSessionState {
                cwd: cwd.to_path_buf(),
                started_once: true,
                model: "claude-sonnet-4-6".to_string(),
                effort: "high".to_string(),
                mode: "turbo".to_string(),
                extra_env: HashMap::new(),
            });
        state.cwd = cwd.to_path_buf();
        Ok(SessionHandleInfo {
            session_id: session_id.to_string(),
            config_options: Self::build_config_options(&state.model, &state.effort, &state.mode),
            available_models: Self::default_models(),
            account_tier: None,
        })
    }

    async fn send_prompt(
        &self,
        session_id: &str,
        text: &str,
        images: &[PromptImageAttachment],
    ) -> Result<(String, Option<TokenUsage>), AdapterError> {
        let (cwd, started_once, model, effort, mode, extra_env) = {
            let map = self.sessions.lock().await;
            let s = map.get(session_id).ok_or_else(|| {
                AdapterError::InvalidInput(format!("Claude Code session not found: {session_id}"))
            })?;
            (
                s.cwd.clone(),
                s.started_once,
                s.model.clone(),
                s.effort.clone(),
                s.mode.clone(),
                s.extra_env.clone(),
            )
        };

        let mut cmd = spawn_cli_command(&self.binary_path);
        if !extra_env.is_empty() {
            cmd.envs(&extra_env);
        }
        cmd.arg("-p")
            .arg("--input-format")
            .arg("stream-json")
            .arg("--output-format")
            .arg("stream-json")
            .arg("--verbose")
            .arg("--include-partial-messages");

        if started_once {
            cmd.arg("--resume").arg(session_id);
        } else {
            cmd.arg("--session-id").arg(session_id);
        }
        if !model.trim().is_empty() {
            cmd.arg("--model").arg(&model);
        }
        if !effort.trim().is_empty() {
            cmd.arg("--effort").arg(&effort);
        }
        match mode.as_str() {
            "turbo" | "auto" => {
                cmd.arg("--dangerously-skip-permissions");
            }
            "accept-edits" => {
                cmd.arg("--permission-mode")
                    .arg("acceptEdits")
                    .arg("--permission-prompt-tool")
                    .arg("stdio");
            }
            "plan" => {
                cmd.arg("--permission-mode")
                    .arg("plan")
                    .arg("--permission-prompt-tool")
                    .arg("stdio");
            }
            _ => {
                cmd.arg("--permission-prompt-tool").arg("stdio");
            }
        }

        cmd.current_dir(&cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd.spawn().map_err(|err| {
            AdapterError::SpawnFailed(format!(
                "failed to spawn Claude Code ({}): {err}",
                self.binary_path.display()
            ))
        })?;

        let mut child_stdin = child
            .stdin
            .take()
            .ok_or_else(|| AdapterError::SpawnFailed("missing claude stdin".into()))?;
        let (write_tx, mut write_rx) = mpsc::channel::<String>(64);
        let writer_task = tokio::spawn(async move {
            while let Some(line) = write_rx.recv().await {
                if child_stdin.write_all(line.as_bytes()).await.is_err() {
                    break;
                }
                if child_stdin.write_all(b"\n").await.is_err() {
                    break;
                }
                let _ = child_stdin.flush().await;
            }
            let _ = child_stdin.shutdown().await;
        });

        let user_msg = build_claude_user_stream_message(text, images);
        let _ = write_tx.send(user_msg.to_string()).await;

        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| AdapterError::SpawnFailed("missing claude stdout".into()))?;
        let stderr = child.stderr.take();

        let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
        self.active_turns.lock().await.insert(
            session_id.to_string(),
            ActiveClaudeTurn {
                cancel_tx,
                write_tx: write_tx.clone(),
            },
        );

        let stderr_task = tokio::spawn(async move {
            let mut err_buf = String::new();
            if let Some(se) = stderr {
                let mut reader = BufReader::new(se).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    if !line.trim().is_empty() {
                        debug!(target: "claude_code_stderr", "{line}");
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
        let mut emitted_any_text = false;
        let mut final_usage: Option<TokenUsage> = None;
        let mut cancelled = false;
        let mut error_result: Option<String> = None;
        let mut tool_names_by_id: HashMap<String, String> = HashMap::new();
        let mut saw_result = false;

        loop {
            tokio::select! {
                _ = &mut cancel_rx => {
                    cancelled = true;
                    // Graceful SDK interrupt first so Claude saves session state cleanly.
                    let interrupt = json!({
                        "type": "control_request",
                        "request_id": Uuid::new_v4().to_string(),
                        "request": { "subtype": "interrupt" }
                    });
                    let _ = write_tx.send(interrupt.to_string()).await;
                    tokio::time::sleep(Duration::from_millis(350)).await;
                    let _ = child.kill().await;
                    break;
                }
                next = lines.next_line() => {
                    let Ok(Some(line)) = next else {
                        break;
                    };
                    let trimmed = line.trim();
                    if trimmed.is_empty() || !trimmed.starts_with('{') {
                        continue;
                    }
                    let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                        continue;
                    };
                    if val.get("type").and_then(Value::as_str) == Some("control_request") {
                        handle_claude_control_request(
                            session_id,
                            &val,
                            &write_tx,
                            &self.pending_approvals,
                            &self.event_tx,
                        )
                        .await;
                        continue;
                    }
                    let is_result = parse_claude_stream_event(
                        session_id,
                        &val,
                        &self.event_tx,
                        &mut tool_names_by_id,
                        &mut emitted_any_text,
                        &mut final_usage,
                        &mut error_result,
                    )
                    .await;
                    if is_result {
                        saw_result = true;
                        break;
                    }
                }
            }
        }

        // Drop stdin writer so `claude -p --input-format stream-json` exits cleanly after `result`.
        drop(write_tx);
        self.active_turns.lock().await.remove(session_id);
        let _ = writer_task.await;

        let status = if saw_result {
            if let Ok(res) = tokio::time::timeout(Duration::from_secs(3), child.wait()).await {
                res.ok()
            } else {
                let _ = child.kill().await;
                child.wait().await.ok()
            }
        } else {
            child.wait().await.ok()
        };
        let stderr_text = stderr_task.await.unwrap_or_default();

        if cancelled {
            return Ok(("cancelled".to_string(), final_usage));
        }
        if let Some(err_msg) = error_result {
            return Err(AdapterError::Protocol(err_msg));
        }
        if let Some(st) = status
            && !st.success()
            && !emitted_any_text
        {
            let msg = if stderr_text.trim().is_empty() {
                format!("Claude Code exited with status {}", st.code().unwrap_or(-1))
            } else {
                stderr_text.trim().to_string()
            };
            return Err(AdapterError::Protocol(msg));
        }

        if let Some(s) = self.sessions.lock().await.get_mut(session_id) {
            s.started_once = true;
        }
        Ok(("end_turn".to_string(), final_usage))
    }

    async fn cancel_turn(&self, session_id: &str) -> Result<(), AdapterError> {
        if let Some(turn) = self.active_turns.lock().await.remove(session_id) {
            let interrupt = json!({
                "type": "control_request",
                "request_id": Uuid::new_v4().to_string(),
                "request": { "subtype": "interrupt" }
            });
            let _ = turn.write_tx.try_send(interrupt.to_string());
            let _ = turn.cancel_tx.send(());
        }
        Ok(())
    }

    async fn set_config_option(
        &self,
        session_id: &str,
        config_id: &str,
        value: &str,
    ) -> Result<Vec<ConfigOption>, AdapterError> {
        let mut map = self.sessions.lock().await;
        let s = map.get_mut(session_id).ok_or_else(|| {
            AdapterError::InvalidInput(format!("Claude Code session not found: {session_id}"))
        })?;
        match config_id {
            "model" => s.model = value.to_string(),
            "thought_level" => s.effort = value.to_string(),
            "mode" => s.mode = value.to_string(),
            _ => {}
        }
        Ok(Self::build_config_options(&s.model, &s.effort, &s.mode))
    }

    async fn respond_approval(
        &self,
        request_id: &str,
        option_id: Option<&str>,
        cancelled: bool,
    ) -> Result<(), AdapterError> {
        let pending = self.pending_approvals.lock().await.remove(request_id);
        let Some(pending) = pending else {
            return Err(AdapterError::InvalidInput(format!(
                "unknown or expired Claude approval request: {request_id}"
            )));
        };

        let allow =
            !cancelled && matches!(option_id, Some("allow" | "allow_once" | "allow_always"));
        let response_body = if allow {
            json!({
                "behavior": "allow",
                "updatedInput": pending.original_input
            })
        } else {
            json!({
                "behavior": "deny",
                "message": "User declined tool execution in NekoHub"
            })
        };

        let control_response = json!({
            "type": "control_response",
            "response": {
                "subtype": "success",
                "request_id": pending.sdk_request_id,
                "response": response_body
            }
        });
        pending
            .write_tx
            .send(control_response.to_string())
            .await
            .map_err(|_| AdapterError::Disconnected)
    }
}

fn build_claude_user_stream_message(text: &str, images: &[PromptImageAttachment]) -> Value {
    if images.is_empty() {
        return json!({
            "type": "user",
            "message": {
                "role": "user",
                "content": text
            }
        });
    }

    let mut blocks = Vec::with_capacity(images.len() + 1);
    for img in images {
        let mime = if img.mime_type.trim().is_empty() {
            "image/png"
        } else {
            img.mime_type.trim()
        };
        blocks.push(json!({
            "type": "image",
            "source": {
                "type": "base64",
                "media_type": mime,
                "data": img.data_base64
            }
        }));
    }
    if !text.trim().is_empty() {
        blocks.push(json!({
            "type": "text",
            "text": text
        }));
    }
    json!({
        "type": "user",
        "message": {
            "role": "user",
            "content": blocks
        }
    })
}

async fn handle_claude_control_request(
    session_id: &str,
    val: &Value,
    write_tx: &mpsc::Sender<String>,
    pending_approvals: &Arc<Mutex<HashMap<String, PendingClaudeApproval>>>,
    event_tx: &mpsc::Sender<AdapterEvent>,
) {
    let sdk_request_id = val
        .get("request_id")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let Some(req) = val.get("request") else {
        return;
    };
    let subtype = req.get("subtype").and_then(Value::as_str).unwrap_or("");
    if subtype != "can_use_tool" || sdk_request_id.is_empty() {
        warn!(subtype, "unhandled Claude control_request subtype");
        return;
    }

    let tool_name = req
        .get("tool_name")
        .and_then(Value::as_str)
        .unwrap_or("tool")
        .to_string();
    let input = req.get("input").cloned().unwrap_or_else(|| json!({}));
    let command = input
        .get("command")
        .or_else(|| input.get("file_path"))
        .or_else(|| input.get("path"))
        .and_then(Value::as_str)
        .map(ToString::to_string);

    let hub_request_id = Uuid::new_v4().to_string();
    pending_approvals.lock().await.insert(
        hub_request_id.clone(),
        PendingClaudeApproval {
            sdk_request_id,
            original_input: input,
            write_tx: write_tx.clone(),
        },
    );

    let approval = ApprovalRequest {
        request_id: hub_request_id,
        session_id: session_id.to_string(),
        tool_call_id: tool_name.clone(),
        title: format!("Claude Code yêu cầu chạy `{tool_name}`"),
        command,
        is_question: false,
        options: vec![
            ApprovalOption {
                option_id: "allow".into(),
                label: "Cho phép".into(),
                kind: Some("allow_once".into()),
                warning: None,
            },
            ApprovalOption {
                option_id: "deny".into(),
                label: "Từ chối".into(),
                kind: Some("reject_once".into()),
                warning: None,
            },
        ],
        created_at: Utc::now().to_rfc3339(),
    };
    let _ = event_tx
        .send(AdapterEvent::ApprovalRequested(approval))
        .await;
}

fn extract_tool_result_text(content: Option<&Value>) -> String {
    let Some(v) = content else {
        return String::new();
    };
    if let Some(s) = v.as_str() {
        return clip_chars(s.trim(), MAX_TOOL_OUTPUT_CHARS);
    }
    if let Some(arr) = v.as_array() {
        let mut parts = Vec::new();
        for block in arr {
            if let Some(t) = block.get("text").and_then(Value::as_str) {
                parts.push(t.trim());
            }
        }
        return clip_chars(&parts.join("\n"), MAX_TOOL_OUTPUT_CHARS);
    }
    clip_chars(&v.to_string(), MAX_TOOL_OUTPUT_CHARS)
}

fn clip_chars(text: &str, max_chars: usize) -> String {
    let mut chars = text.chars();
    let out: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{out}…")
    } else {
        out
    }
}

async fn parse_claude_stream_event(
    session_id: &str,
    val: &Value,
    event_tx: &mpsc::Sender<AdapterEvent>,
    tool_names_by_id: &mut HashMap<String, String>,
    emitted_any_text: &mut bool,
    final_usage: &mut Option<TokenUsage>,
    error_result: &mut Option<String>,
) -> bool {
    let event_type = val.get("type").and_then(Value::as_str).unwrap_or("");
    match event_type {
        "stream_event" => {
            let Some(ev) = val.get("event") else {
                return false;
            };
            if ev.get("type").and_then(Value::as_str) == Some("content_block_delta")
                && let Some(delta) = ev.get("delta")
            {
                let d_type = delta.get("type").and_then(Value::as_str).unwrap_or("");
                if d_type == "text_delta"
                    && let Some(t) = delta.get("text").and_then(Value::as_str)
                    && !t.is_empty()
                {
                    *emitted_any_text = true;
                    let _ = event_tx
                        .send(AdapterEvent::AssistantDelta {
                            session_id: session_id.to_string(),
                            text: t.to_string(),
                            is_thought: false,
                        })
                        .await;
                } else if d_type == "thinking_delta"
                    && let Some(t) = delta.get("thinking").and_then(Value::as_str)
                    && !t.is_empty()
                {
                    let _ = event_tx
                        .send(AdapterEvent::AssistantDelta {
                            session_id: session_id.to_string(),
                            text: t.to_string(),
                            is_thought: true,
                        })
                        .await;
                }
            }
            false
        }
        "assistant" => {
            if let Some(blocks) = val.pointer("/message/content").and_then(Value::as_array) {
                for b in blocks {
                    let b_type = b.get("type").and_then(Value::as_str).unwrap_or("");
                    if b_type == "tool_use" {
                        let id = b
                            .get("id")
                            .and_then(Value::as_str)
                            .unwrap_or("tool")
                            .to_string();
                        let name = b
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or("tool")
                            .to_string();
                        tool_names_by_id.insert(id.clone(), name.clone());
                        let input = b.get("input").cloned();
                        let _ = event_tx
                            .send(AdapterEvent::ToolCallUpdated {
                                session_id: session_id.to_string(),
                                tool: ToolCallInfo {
                                    id,
                                    name: name.clone(),
                                    title: Some(name),
                                    kind: Some("tool".into()),
                                    status: Some("running".into()),
                                    input,
                                    output: None,
                                    diff_stats: None,
                                },
                            })
                            .await;
                    }
                }
            }
            false
        }
        "user" => {
            // Capture real `tool_result` blocks so every Claude tool call transitions cleanly
            // from `running` -> `completed` / `error` with its actual output text.
            if let Some(blocks) = val.pointer("/message/content").and_then(Value::as_array) {
                for b in blocks {
                    if b.get("type").and_then(Value::as_str) == Some("tool_result")
                        && let Some(tool_id) = b.get("tool_use_id").and_then(Value::as_str)
                    {
                        let is_err = b.get("is_error").and_then(Value::as_bool).unwrap_or(false);
                        let out_text = extract_tool_result_text(b.get("content"));
                        let name = tool_names_by_id
                            .get(tool_id)
                            .cloned()
                            .unwrap_or_else(|| "tool".to_string());
                        let _ = event_tx
                            .send(AdapterEvent::ToolCallUpdated {
                                session_id: session_id.to_string(),
                                tool: ToolCallInfo {
                                    id: tool_id.to_string(),
                                    name: name.clone(),
                                    title: Some(name),
                                    kind: Some("tool".into()),
                                    status: Some(if is_err { "error" } else { "completed" }.into()),
                                    input: None,
                                    output: (!out_text.is_empty())
                                        .then_some(Value::String(out_text)),
                                    diff_stats: None,
                                },
                            })
                            .await;
                    }
                }
            }
            false
        }
        "result" => {
            if val.get("is_error").and_then(Value::as_bool) == Some(true)
                && let Some(msg) = val.get("result").and_then(Value::as_str)
            {
                *error_result = Some(msg.to_string());
            } else if !*emitted_any_text
                && let Some(res_text) = val.get("result").and_then(Value::as_str)
                && !res_text.trim().is_empty()
            {
                *emitted_any_text = true;
                let _ = event_tx
                    .send(AdapterEvent::AssistantDelta {
                        session_id: session_id.to_string(),
                        text: res_text.to_string(),
                        is_thought: false,
                    })
                    .await;
            }
            if let Some(u) = val.get("usage") {
                *final_usage = Some(TokenUsage {
                    input_tokens: u.get("input_tokens").and_then(Value::as_u64).unwrap_or(0),
                    output_tokens: u.get("output_tokens").and_then(Value::as_u64).unwrap_or(0),
                    cached_read_tokens: u
                        .get("cache_read_input_tokens")
                        .and_then(Value::as_u64)
                        .unwrap_or(0),
                    thought_tokens: 0,
                });
            }
            true
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_multimodal_stream_json_user_message_with_images() {
        let img = PromptImageAttachment {
            mime_type: "image/png".into(),
            data_base64: "AAAA".into(),
        };
        let msg = build_claude_user_stream_message("Describe this UI", &[img]);
        assert_eq!(msg["type"], "user");
        let content = msg["message"]["content"].as_array().unwrap();
        assert_eq!(content.len(), 2);
        assert_eq!(content[0]["type"], "image");
        assert_eq!(content[0]["source"]["media_type"], "image/png");
        assert_eq!(content[0]["source"]["data"], "AAAA");
        assert_eq!(content[1]["type"], "text");
        assert_eq!(content[1]["text"], "Describe this UI");
    }

    #[tokio::test]
    async fn parses_tool_use_and_tool_result_completion_events() {
        let (tx, mut rx) = mpsc::channel(16);
        let mut names = HashMap::new();
        let mut emitted = false;
        let mut usage = None;
        let mut err = None;

        let tool_use = json!({
            "type": "assistant",
            "message": {
                "content": [{
                    "type": "tool_use",
                    "id": "toolu_1",
                    "name": "Bash",
                    "input": { "command": "cargo test" }
                }]
            }
        });
        assert!(
            !parse_claude_stream_event(
                "s1",
                &tool_use,
                &tx,
                &mut names,
                &mut emitted,
                &mut usage,
                &mut err
            )
            .await
        );
        let tool_res = json!({
            "type": "user",
            "message": {
                "content": [{
                    "type": "tool_result",
                    "tool_use_id": "toolu_1",
                    "content": "test result: ok. 12 passed",
                    "is_error": false
                }]
            }
        });
        assert!(
            !parse_claude_stream_event(
                "s1",
                &tool_res,
                &tx,
                &mut names,
                &mut emitted,
                &mut usage,
                &mut err
            )
            .await
        );

        let ev1 = rx.recv().await.unwrap();
        let ev2 = rx.recv().await.unwrap();
        match ev1 {
            AdapterEvent::ToolCallUpdated { tool, .. } => {
                assert_eq!(tool.id, "toolu_1");
                assert_eq!(tool.status.as_deref(), Some("running"));
            }
            other => panic!("expected ToolCallUpdated running, got {other:?}"),
        }
        match ev2 {
            AdapterEvent::ToolCallUpdated { tool, .. } => {
                assert_eq!(tool.id, "toolu_1");
                assert_eq!(tool.name, "Bash");
                assert_eq!(tool.status.as_deref(), Some("completed"));
                assert_eq!(
                    tool.output.as_ref().and_then(Value::as_str),
                    Some("test result: ok. 12 passed")
                );
            }
            other => panic!("expected ToolCallUpdated completed, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn emits_approval_and_writes_control_response_on_can_use_tool() {
        let (event_tx, mut event_rx) = mpsc::channel(16);
        let (write_tx, mut write_rx) = mpsc::channel(16);
        let adapter = ClaudeCodeAdapter::new(PathBuf::from("claude"), event_tx.clone());

        let ctrl = json!({
            "type": "control_request",
            "request_id": "sdk_req_42",
            "request": {
                "subtype": "can_use_tool",
                "tool_name": "Bash",
                "input": { "command": "rm -rf target" }
            }
        });
        handle_claude_control_request(
            "s1",
            &ctrl,
            &write_tx,
            &adapter.pending_approvals,
            &event_tx,
        )
        .await;

        let req = match event_rx.recv().await.unwrap() {
            AdapterEvent::ApprovalRequested(r) => r,
            other => panic!("expected ApprovalRequested, got {other:?}"),
        };
        assert_eq!(req.command.as_deref(), Some("rm -rf target"));

        adapter
            .respond_approval(&req.request_id, Some("allow"), false)
            .await
            .unwrap();
        let sent_line = write_rx.recv().await.unwrap();
        let sent: Value = serde_json::from_str(&sent_line).unwrap();
        assert_eq!(sent["type"], "control_response");
        assert_eq!(sent["response"]["request_id"], "sdk_req_42");
        assert_eq!(sent["response"]["response"]["behavior"], "allow");
    }
}
