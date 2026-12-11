pub mod acp_client;
mod acp_codec;
pub mod claude_code;
pub mod codex;

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use gravity_protocol::{
    AccountTierInfo, ApprovalRequest, AvailableModelInfo, ConfigOption, PromptImageAttachment,
    ProviderKind, SessionSummary, SlashCommandInfo, TokenUsage, ToolCallInfo,
};
use thiserror::Error;
use tokio::process::Command;

pub use acp_client::AntigravityAcpAdapter;
pub use claude_code::ClaudeCodeAdapter;
pub use codex::CodexAdapter;

#[derive(Debug, Error)]
pub enum AdapterError {
    #[error("failed to start agent binary: {0}")]
    SpawnFailed(String),
    #[error("agent process disconnected")]
    Disconnected,
    #[error("RPC timeout calling {0}")]
    Timeout(String),
    #[error("ACP RPC error ({code}): {message}")]
    Rpc { code: i64, message: String },
    #[error("protocol error: {0}")]
    Protocol(String),
    #[error("invalid input: {0}")]
    InvalidInput(String),
}

#[derive(Debug, Clone)]
pub struct SessionHandleInfo {
    pub session_id: String,
    pub config_options: Vec<ConfigOption>,
    pub available_models: Vec<AvailableModelInfo>,
    pub account_tier: Option<AccountTierInfo>,
}

#[derive(Debug, Clone)]
pub enum AdapterEvent {
    AssistantDelta {
        session_id: String,
        text: String,
        is_thought: bool,
    },
    ToolCallUpdated {
        session_id: String,
        tool: ToolCallInfo,
    },
    UsageUpdated {
        session_id: String,
        used: u64,
        limit: u64,
    },
    TitleUpdated {
        session_id: String,
        title: String,
    },
    SlashCommandsUpdated {
        session_id: String,
        commands: Vec<SlashCommandInfo>,
    },
    ConfigOptionsUpdated {
        session_id: String,
        options: Vec<ConfigOption>,
    },
    ApprovalRequested(ApprovalRequest),
}

/// Extensible provider abstraction. Antigravity (`agy acp`) implements this today;
/// future providers (Codex `app-server`, Claude Code SDK) implement the exact same trait.
#[async_trait]
pub trait AgentAdapter: Send + Sync {
    fn provider(&self) -> ProviderKind;
    async fn version(&self) -> Option<String>;
    async fn fetch_available_models(&self) -> Result<Vec<AvailableModelInfo>, AdapterError>;
    async fn list_sessions(&self) -> Result<Vec<SessionSummary>, AdapterError>;
    async fn create_session(&self, cwd: &Path) -> Result<SessionHandleInfo, AdapterError>;
    async fn configure_session_env(
        &self,
        _session_id: &str,
        _env: HashMap<String, String>,
    ) -> Result<(), AdapterError> {
        Ok(())
    }
    async fn resume_session(
        &self,
        session_id: &str,
        cwd: &Path,
    ) -> Result<SessionHandleInfo, AdapterError>;
    async fn send_prompt(
        &self,
        session_id: &str,
        text: &str,
        images: &[PromptImageAttachment],
    ) -> Result<(String, Option<TokenUsage>), AdapterError>;
    async fn cancel_turn(&self, session_id: &str) -> Result<(), AdapterError>;
    async fn set_config_option(
        &self,
        session_id: &str,
        config_id: &str,
        value: &str,
    ) -> Result<Vec<ConfigOption>, AdapterError>;
    async fn respond_approval(
        &self,
        request_id: &str,
        option_id: Option<&str>,
        cancelled: bool,
    ) -> Result<(), AdapterError>;

    /// Gracefully terminates any cached long-lived child process (e.g. `agy acp`) so the next
    /// request spawns a fresh engine reading updated OS Keyring credentials.
    async fn reset_process(&self) {}
}

/// Discovers the installed Antigravity CLI (`agy`) binary across explicit override,
/// `PATH`, and standard Google installer directories.
pub fn discover_agy_binary(explicit: Option<&Path>) -> Option<PathBuf> {
    if let Some(path) = explicit
        && path.is_file()
    {
        return Some(path.to_path_buf());
    }

    if let Ok(env_bin) = std::env::var("GRAVITY_HUB_AGY_BIN") {
        let p = PathBuf::from(env_bin.trim());
        if p.is_file() {
            return Some(p);
        }
    }

    let exe_name = if cfg!(windows) { "agy.exe" } else { "agy" };

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(exe_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    if cfg!(windows)
        && let Ok(local_app_data) = std::env::var("LOCALAPPDATA")
    {
        let candidate = PathBuf::from(local_app_data)
            .join("agy")
            .join("bin")
            .join("agy.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    if let Some(home) = dirs::home_dir() {
        let candidate = home.join(".local").join("bin").join(exe_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    None
}

/// Builds a `tokio::process::Command` that transparently executes `.cmd`/`.bat` npm shims on Windows.
pub(crate) fn spawn_cli_command(binary_path: &Path) -> Command {
    #[cfg(windows)]
    {
        if let Some(ext) = binary_path.extension().and_then(|e| e.to_str())
            && (ext.eq_ignore_ascii_case("cmd") || ext.eq_ignore_ascii_case("bat"))
        {
            let mut cmd = Command::new("cmd.exe");
            cmd.arg("/C").arg(binary_path);
            return cmd;
        }
    }
    Command::new(binary_path)
}

/// Discovers any installed harness CLI (`agy`, `claude`, `codex`, `opencode`, `neko`) on PATH
/// or standard per-user install locations on Windows/macOS/Linux.
pub fn discover_harness_binary(provider: ProviderKind, explicit: Option<&Path>) -> Option<PathBuf> {
    if provider == ProviderKind::Antigravity {
        return discover_agy_binary(explicit);
    }
    if let Some(path) = explicit
        && path.is_file()
    {
        return Some(path.to_path_buf());
    }

    let (env_var, names, extra_paths): (&str, &[&str], Vec<PathBuf>) = match provider {
        ProviderKind::Antigravity => unreachable!(),
        ProviderKind::ClaudeCode => (
            "GRAVITY_HUB_CLAUDE_BIN",
            if cfg!(windows) {
                &["claude.exe", "claude.cmd", "claude"]
            } else {
                &["claude"]
            },
            dirs::home_dir()
                .map(|h| {
                    vec![
                        h.join(".local").join("bin").join("claude.exe"),
                        h.join(".local").join("bin").join("claude"),
                    ]
                })
                .unwrap_or_default(),
        ),
        ProviderKind::Codex => (
            "GRAVITY_HUB_CODEX_BIN",
            if cfg!(windows) {
                &["codex.exe", "codex.cmd", "codex"]
            } else {
                &["codex"]
            },
            std::env::var("APPDATA")
                .ok()
                .map(|a| vec![PathBuf::from(a).join("npm").join("codex.cmd")])
                .unwrap_or_default(),
        ),
        ProviderKind::OpenCode => (
            "GRAVITY_HUB_OPENCODE_BIN",
            if cfg!(windows) {
                &["opencode.exe", "opencode.cmd", "opencode"]
            } else {
                &["opencode"]
            },
            std::env::var("APPDATA")
                .ok()
                .map(|a| vec![PathBuf::from(a).join("npm").join("opencode.cmd")])
                .unwrap_or_default(),
        ),
        ProviderKind::NekoCore => (
            "GRAVITY_HUB_NEKO_BIN",
            if cfg!(windows) {
                &["neko.exe", "neko.cmd", "neko"]
            } else {
                &["neko"]
            },
            std::env::var("LOCALAPPDATA")
                .ok()
                .map(|l| {
                    vec![
                        PathBuf::from(l)
                            .join("Programs")
                            .join("neko")
                            .join("neko.exe"),
                    ]
                })
                .unwrap_or_default(),
        ),
    };

    if let Ok(env_bin) = std::env::var(env_var) {
        let p = PathBuf::from(env_bin.trim());
        if p.is_file() {
            return Some(p);
        }
    }

    for p in extra_paths {
        if p.is_file() {
            return Some(p);
        }
    }

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use acp_client::parse_config_options;
    use serde_json::json;

    #[test]
    fn parses_acp_config_options_cleanly() {
        let sample = json!({
            "configOptions": [
                {
                    "id": "model",
                    "name": "Model",
                    "category": "model",
                    "currentValue": "gemini-4-neon",
                    "options": [
                        { "value": "gemini-4-neon", "name": "Gemini 4 Neon" },
                        { "value": "claude-opus-4-6-thinking", "name": "Claude Opus 4.6" }
                    ]
                },
                {
                    "id": "mode",
                    "name": "Mode",
                    "category": "mode",
                    "currentValue": "default",
                    "options": [
                        { "value": "default", "name": "Default", "description": "Ask before edits" }
                    ]
                }
            ]
        });
        let parsed = parse_config_options(&sample);
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].id, "model");
        assert_eq!(parsed[0].options.len(), 2);
        assert_eq!(
            parsed[1].options[0].description.as_deref(),
            Some("Ask before edits")
        );
    }
}
