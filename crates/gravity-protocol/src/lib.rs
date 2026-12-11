pub mod hub_paths;
pub mod path;

pub use hub_paths::{
    HUB_DIR_NAME, LEGACY_HUB_DIR_NAME, MigrationOutcome, canonical_cli_project_dir,
    legacy_cli_project_dir, migrate_legacy_hub_dir, resolve_hub_root,
};
pub use path::{NormalizedWorkspace, normalize_workspace_path};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ProviderKind {
    #[default]
    Antigravity,
    ClaudeCode,
    Codex,
    OpenCode,
    NekoCore,
}

impl ProviderKind {
    pub fn display_name(self) -> &'static str {
        match self {
            Self::Antigravity => "Antigravity",
            Self::ClaudeCode => "Claude Code",
            Self::Codex => "Codex",
            Self::OpenCode => "OpenCode",
            Self::NekoCore => "Neko Core",
        }
    }

    pub fn short_badge(self) -> &'static str {
        match self {
            Self::Antigravity => "AGY",
            Self::ClaudeCode => "CC",
            Self::Codex => "CX",
            Self::OpenCode => "OC",
            Self::NekoCore => "NK",
        }
    }

    pub fn default_origin(self) -> SessionOrigin {
        match self {
            Self::Antigravity => SessionOrigin::AntigravityAcp,
            Self::ClaudeCode => SessionOrigin::ClaudeCode,
            Self::Codex => SessionOrigin::Codex,
            Self::OpenCode => SessionOrigin::OpenCode,
            Self::NekoCore => SessionOrigin::NekoCore,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionOrigin {
    AntigravityApp,
    AntigravityCli,
    AntigravityAcp,
    ClaudeCode,
    Codex,
    OpenCode,
    NekoCore,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RunStatus {
    Idle,
    Running,
    NeedsApproval,
    Cancelling,
    Error,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BackgroundTaskKind {
    Timer,
    Command,
    Daemon,
    Subagent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundTaskInfo {
    pub id: String,
    pub kind: BackgroundTaskKind,
    pub label: String,
    pub started_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_secs: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timer_condition: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    pub id: String,
    pub provider: ProviderKind,
    pub origin: SessionOrigin,
    pub title: String,
    pub preview: String,
    pub project_path: Option<String>,
    pub project_key: String,
    pub project_name: String,
    pub status: RunStatus,
    pub step_count: u64,
    pub updated_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thought_level: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_used: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_limit: Option<u64>,
    pub resumable: bool,
    pub is_live_attached: bool,
    #[serde(default)]
    pub has_background_tasks: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub background_tasks: Vec<BackgroundTaskInfo>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worktree_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worktree_branch: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_session_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role_label: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_butler: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectGroup {
    pub key: String,
    pub name: String,
    pub path: Option<String>,
    pub active_count: usize,
    pub session_count: usize,
    pub sessions: Vec<SessionSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenUsage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cached_read_tokens: u64,
    #[serde(default)]
    pub thought_tokens: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffStats {
    pub added: u32,
    pub removed: u32,
    pub is_new_file: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolCallInfo {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub diff_stats: Option<DiffStats>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TimelineItemKind {
    UserMessage {
        text: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        images: Vec<String>,
    },
    AssistantMessage {
        text: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        model: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        usage: Option<TokenUsage>,
    },
    Thinking {
        text: String,
    },
    ToolCall {
        tool: ToolCallInfo,
    },
    ToolOutput {
        #[serde(skip_serializing_if = "Option::is_none")]
        tool_call_id: Option<String>,
        text: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        exit_code: Option<i64>,
    },
    Notice {
        level: NoticeLevel,
        text: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NoticeLevel {
    Info,
    Warning,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineItem {
    pub id: String,
    pub step_index: u64,
    pub timestamp: String,
    pub payload: TimelineItemKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigChoice {
    pub value: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigOption {
    pub id: String,
    pub name: String,
    pub category: String,
    pub current_value: String,
    pub options: Vec<ConfigChoice>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlashCommandInfo {
    pub name: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalOption {
    pub option_id: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalRequest {
    pub request_id: String,
    pub session_id: String,
    pub tool_call_id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    pub is_question: bool,
    pub options: Vec<ApprovalOption>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QueuedMessage {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub image_count: usize,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDetail {
    pub summary: SessionSummary,
    pub items: Vec<TimelineItem>,
    pub config_options: Vec<ConfigOption>,
    pub slash_commands: Vec<SlashCommandInfo>,
    pub pending_approvals: Vec<ApprovalRequest>,
    #[serde(default)]
    pub queued_messages: Vec<QueuedMessage>,
    pub latest_seq: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubEvent {
    pub seq: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    pub timestamp: String,
    pub payload: HubEventPayload,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum HubEventPayload {
    SessionsUpdated {
        projects: Vec<ProjectGroup>,
    },
    AccountChanged {
        reason: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        tier_name: Option<String>,
    },
    SessionStatusChanged {
        status: RunStatus,
        #[serde(skip_serializing_if = "Option::is_none")]
        title: Option<String>,
    },
    AssistantDelta {
        text: String,
        is_thought: bool,
    },
    TimelineAppended {
        item: TimelineItem,
    },
    ToolCallUpdated {
        tool: ToolCallInfo,
    },
    UsageUpdated {
        used: u64,
        limit: u64,
    },
    ConfigOptionsUpdated {
        options: Vec<ConfigOption>,
    },
    SlashCommandsUpdated {
        commands: Vec<SlashCommandInfo>,
    },
    QueueUpdated {
        queued_messages: Vec<QueuedMessage>,
    },
    ApprovalRequested {
        approval: ApprovalRequest,
    },
    ApprovalResolved {
        request_id: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        selected_option_id: Option<String>,
        cancelled: bool,
    },
    TurnFinished {
        stop_reason: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        usage: Option<TokenUsage>,
    },
    Error {
        message: String,
    },
    Pong {
        server_time: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientWsMessage {
    Subscribe {
        session_id: String,
        #[serde(default)]
        after_seq: u64,
    },
    Unsubscribe {
        session_id: String,
    },
    SendPrompt {
        session_id: String,
        text: String,
        #[serde(default)]
        images: Vec<PromptImageAttachment>,
    },
    CancelTurn {
        session_id: String,
    },
    SetConfigOption {
        session_id: String,
        config_id: String,
        value: String,
    },
    RespondApproval {
        request_id: String,
        #[serde(default)]
        option_id: Option<String>,
        #[serde(default)]
        cancelled: bool,
    },
    Ping,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptImageAttachment {
    pub mime_type: String,
    pub data_base64: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WorktreeMode {
    #[default]
    Auto,
    Isolated,
    Shared,
    ReadOnly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ButlerAutonomyLevel {
    #[default]
    Supervised,
    AutoMergeLocal,
    Sandbox,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSessionRequest {
    pub cwd: String,
    #[serde(default)]
    pub provider: Option<ProviderKind>,
    #[serde(default)]
    pub account_id: Option<String>,
    #[serde(default)]
    pub worktree_mode: Option<WorktreeMode>,
    #[serde(default)]
    pub parent_session_id: Option<String>,
    #[serde(default)]
    pub role_label: Option<String>,
    #[serde(default)]
    pub is_butler: bool,
    #[serde(default)]
    pub initial_prompt: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub thought_level: Option<String>,
    #[serde(default)]
    pub mode: Option<String>,
    #[serde(default)]
    pub images: Vec<PromptImageAttachment>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AvailableModelInfo {
    pub model_id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountTierInfo {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub upgrade_uri: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatusInfo {
    pub provider: ProviderKind,
    pub name: String,
    pub badge: String,
    pub available: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binary_path: Option<String>,
    #[serde(default)]
    pub supports_images: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_model: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub models: Vec<AvailableModelInfo>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerNodeConfig {
    pub id: String,
    pub label: String,
    pub origin: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub machine_group: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent_hex: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerNodeStatus {
    pub id: String,
    pub is_self: bool,
    pub label: String,
    pub origin: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub machine_group: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tier_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent_hex: Option<String>,
    pub online: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latency_ms: Option<u64>,
    pub active_sessions: usize,
    pub total_sessions: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub providers: Vec<ProviderStatusInfo>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub calls_5h: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quota_5h_pct: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quota_7d_pct: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FleetStatusResponse {
    pub self_node: PeerNodeStatus,
    pub peers: Vec<PeerNodeStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FleetNodeProjects {
    pub node_id: String,
    pub label: String,
    pub is_self: bool,
    pub online: bool,
    pub origin: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hostname: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latency_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default)]
    pub projects: Vec<ProjectGroup>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub providers: Vec<ProviderStatusInfo>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub default_config_options: Vec<ConfigOption>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub available_models: Vec<AvailableModelInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FleetProjectsResponse {
    pub nodes: Vec<FleetNodeProjects>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedAntigravityAccount {
    pub id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tier_name: Option<String>,
    pub active: bool,
    pub saved_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderAccount {
    pub id: String,
    pub provider: ProviderKind,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_dir: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_name: Option<String>,
    pub active: bool,
    pub is_default: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BusMessage {
    pub id: String,
    pub from_session_id: String,
    pub from_label: String,
    pub from_provider: ProviderKind,
    pub to_session_id: String,
    pub to_label: String,
    pub to_provider: ProviderKind,
    pub kind: String,
    pub text: String,
    pub hop_count: u32,
    pub status: String,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reply_text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answered_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GateDiffSummary {
    pub files_changed: usize,
    pub insertions: usize,
    pub deletions: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalGate {
    pub id: String,
    pub session_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worker_session_id: Option<String>,
    pub title: String,
    pub summary: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worktree_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_repo_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub diff_summary: Option<GateDiffSummary>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checks_summary: Option<String>,
    pub status: String,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolution_note: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ButlerPing {
    pub id: String,
    /// `"worker_done" | "needs_approval" | "worker_error" | "recipe_run" | "briefing"`
    pub kind: String,
    /// `"urgent" | "normal" | "info"`
    pub priority: String,
    pub title: String,
    pub body: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gate_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub suggested_prompt: Option<String>,
    #[serde(default)]
    pub dismissed: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ButlerRecipe {
    pub id: String,
    pub title: String,
    pub instruction: String,
    pub interval_mins: u32,
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_node_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_run_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_run_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_status: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ButlerConfig {
    pub enabled: bool,
    pub provider: ProviderKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thought_level: Option<String>,
    pub autonomy_level: ButlerAutonomyLevel,
    pub worktree_policy: WorktreeMode,
    pub max_cross_hops: u32,
    pub max_parallel_workers: u32,
    pub instructions_md: String,
    #[serde(default)]
    pub memory_md: String,
    #[serde(default = "default_true")]
    pub proactive_pings: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub butler_session_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_cwd: Option<String>,
}

impl Default for ButlerConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            provider: ProviderKind::Antigravity,
            account_id: None,
            model: None,
            thought_level: Some("high".to_string()),
            autonomy_level: ButlerAutonomyLevel::Supervised,
            worktree_policy: WorktreeMode::Isolated,
            max_cross_hops: 6,
            max_parallel_workers: 3,
            instructions_md: "Vai trò Quản gia (Chief-of-Staff):\n- Điều phối các worker trên Antigravity, Claude Code, Codex, OpenCode, Neko Core (và các laptop trong Fleet).\n- Giao tiếp ngắn gọn kiểu tin nhắn: đi thẳng vào kết quả, rủi ro, và đề xuất 1-2 hành động kế tiếp.\n- Khi có từ 2 worker cùng sửa code trên Git repo, bắt buộc tách git worktree độc lập.\n- Luôn chạy kiểm thử trên nhánh tích hợp và gửi cổng duyệt (Gate) kèm tóm tắt diff + kết quả test trước khi merge vào nhánh chính.".to_string(),
            memory_md: "- Ưu tiên giao diện tối giản, ít chữ thừa, dễ thao tác 1 chạm trên iPhone.\n- Không bao giờ tự ý git push nếu chủ nhân chưa yêu cầu.\n- Ưu tiên phân công đúng sở trường: UI/UX -> Claude Code, Backend/Test/Review -> Codex, đa phương thức -> Antigravity.".to_string(),
            proactive_pings: true,
            butler_session_id: None,
            default_cwd: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ButlerStatusResponse {
    pub config: ButlerConfig,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub butler_session: Option<SessionSummary>,
    #[serde(default)]
    pub recent_butler_sessions: Vec<SessionSummary>,
    pub workers: Vec<SessionSummary>,
    pub pending_gates: Vec<ApprovalGate>,
    pub recent_gates: Vec<ApprovalGate>,
    pub recent_messages: Vec<BusMessage>,
    #[serde(default)]
    pub pings: Vec<ButlerPing>,
    #[serde(default)]
    pub recipes: Vec<ButlerRecipe>,
    #[serde(default)]
    pub unread_pings_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubHealthResponse {
    pub status: String,
    pub version: String,
    pub hostname: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_email: Option<String>,
    pub agy_available: bool,
    pub agy_version: Option<String>,
    pub active_sessions: usize,
    pub total_sessions: usize,
    pub uptime_secs: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user_display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cli_project_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_tier: Option<AccountTierInfo>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub available_models: Vec<AvailableModelInfo>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub default_config_options: Vec<ConfigOption>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub providers: Vec<ProviderStatusInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFileEntry {
    pub path: String,
    pub relative_path: String,
    pub name: String,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceGitInfo {
    pub is_git: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    pub checkout_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomizationSkill {
    pub name: String,
    pub description: String,
    pub source: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomizationPlugin {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomizationHook {
    pub group: String,
    pub event: String,
    pub command: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub matcher: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomizationMcpServer {
    pub name: String,
    pub tool_count: usize,
    pub tools: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomizationsResponse {
    pub skills: Vec<CustomizationSkill>,
    pub plugins: Vec<CustomizationPlugin>,
    pub hooks: Vec<CustomizationHook>,
    pub mcp_servers: Vec<CustomizationMcpServer>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub global_rules_preview: Option<String>,
    pub global_rules_lines: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsagePoolSummary {
    pub pool_id: String,
    pub label: String,
    pub calls_5h: u64,
    pub input_tokens_5h: u64,
    pub cached_tokens_5h: u64,
    pub output_tokens_5h: u64,
    pub calls_7d: u64,
    pub input_tokens_7d: u64,
    pub cached_tokens_7d: u64,
    pub output_tokens_7d: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quota_pct_5h: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reset_at_5h: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quota_pct_7d: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reset_at_7d: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelUsageBucket {
    pub model_key: String,
    pub display_name: String,
    pub pool_id: String,
    pub calls_5h: u64,
    pub input_tokens_5h: u64,
    pub cached_tokens_5h: u64,
    pub output_tokens_5h: u64,
    pub calls_7d: u64,
    pub input_tokens_7d: u64,
    pub cached_tokens_7d: u64,
    pub output_tokens_7d: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cached_quota_pct: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quota_reset_at: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageSummaryResponse {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan_tier: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub available_credits: Option<u64>,
    pub cloud_quota_available: bool,
    pub total_calls_5h: u64,
    pub total_input_5h: u64,
    pub total_cached_5h: u64,
    pub total_output_5h: u64,
    pub total_calls_7d: u64,
    pub total_input_7d: u64,
    pub total_cached_7d: u64,
    pub total_output_7d: u64,
    pub pools: Vec<UsagePoolSummary>,
    pub models: Vec<ModelUsageBucket>,
    pub computed_at: String,
}

fn default_locale() -> String {
    "vi".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubSettings {
    pub default_mode: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_thought_level: Option<String>,
    pub theme: String,
    pub font_scale: String,
    #[serde(default = "default_locale")]
    pub locale: String,
    pub enter_to_send: bool,
    pub auto_expand_active: bool,
    pub show_thoughts_by_default: bool,
    pub sound_notifications: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_alias: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub greeting_name: Option<String>,
    #[serde(default = "default_true")]
    pub notify_on_approval: bool,
    #[serde(default = "default_true")]
    pub notify_on_turn_done: bool,
    #[serde(default = "default_true")]
    pub notify_on_error: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ntfy_topic_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub telegram_bot_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub telegram_chat_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub webhook_url: Option<String>,
}

impl Default for HubSettings {
    fn default() -> Self {
        Self {
            default_mode: "turbo".to_string(),
            default_model: None,
            default_thought_level: None,
            theme: "dark".to_string(),
            font_scale: "default".to_string(),
            locale: default_locale(),
            enter_to_send: true,
            auto_expand_active: true,
            show_thoughts_by_default: false,
            sound_notifications: false,
            device_alias: None,
            greeting_name: None,
            notify_on_approval: true,
            notify_on_turn_done: true,
            notify_on_error: true,
            ntfy_topic_url: None,
            telegram_bot_token: None,
            telegram_chat_id: None,
            webhook_url: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedPrompt {
    pub id: String,
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub use_count: u64,
    pub created_at: String,
    pub updated_at: String,
}

#[cfg(test)]
mod settings_tests {
    use super::HubSettings;

    #[test]
    fn legacy_settings_without_locale_defaults_to_vietnamese() {
        let legacy = r#"{"defaultMode":"turbo","theme":"dark","fontScale":"default","enterToSend":true,"autoExpandActive":true,"showThoughtsByDefault":false,"soundNotifications":false}"#;
        let parsed: HubSettings = serde_json::from_str(legacy).expect("valid legacy JSON");
        assert_eq!(parsed.locale, "vi");
    }
}
