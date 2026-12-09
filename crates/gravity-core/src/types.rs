use std::collections::{HashMap, VecDeque};
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Instant;

use gravity_adapter::{AdapterError, AdapterEvent, AgentAdapter};
use gravity_protocol::{
    ConfigOption, PromptImageAttachment, ProviderKind, ProviderStatusInfo, QueuedMessage,
    SessionDetail, SlashCommandInfo, TimelineItem,
};
use gravity_vault::BackgroundTaskTracker;
use thiserror::Error;
use tokio::sync::mpsc;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("adapter unavailable: {0}")]
    AdapterUnavailable(String),
    #[error("adapter error: {0}")]
    Adapter(#[from] AdapterError),
    #[error("session not found: {0}")]
    SessionNotFound(String),
    #[error("invalid workspace path: {0}")]
    InvalidPath(String),
    #[error("database error: {0}")]
    Database(#[from] rusqlite::Error),
}

pub enum SessionDetailFetch {
    NotModified {
        etag: String,
    },
    Modified {
        detail: Box<SessionDetail>,
        etag: String,
    },
}

pub enum SendPromptOutcome {
    Sent,
    Queued(Vec<QueuedMessage>),
}

#[derive(Clone)]
pub(crate) struct QueuedPromptEntry {
    pub(crate) id: String,
    pub(crate) adapter_text: String,
    pub(crate) display_text: String,
    pub(crate) images: Vec<PromptImageAttachment>,
    pub(crate) created_at: String,
}

impl QueuedPromptEntry {
    pub(crate) fn to_public(&self) -> QueuedMessage {
        QueuedMessage {
            id: self.id.clone(),
            text: self.display_text.clone(),
            image_count: self.images.len(),
            created_at: self.created_at.clone(),
        }
    }
}

#[derive(Default)]
pub(crate) struct LiveSessionState {
    pub(crate) attached_in_acp: bool,
    pub(crate) in_flight_acp_turn: bool,
    pub(crate) desktop_dispatch_at: Option<Instant>,
    pub(crate) custom_mode: Option<String>,
    pub(crate) user_set_model: bool,
    pub(crate) user_set_thought_level: bool,
    pub(crate) config_options: Vec<ConfigOption>,
    pub(crate) slash_commands: Vec<SlashCommandInfo>,
    pub(crate) disk_cache_loaded: bool,
    pub(crate) cached_disk_items: Vec<TimelineItem>,
    pub(crate) cached_model: Option<String>,
    pub(crate) live_items: Vec<TimelineItem>,
    pub(crate) stream_text_buf: String,
    pub(crate) stream_thought_buf: String,
    pub(crate) transcript_offset: u64,
    pub(crate) next_step_index: u64,
    pub(crate) bg_tracker: BackgroundTaskTracker,
    pub(crate) queued_messages: VecDeque<QueuedPromptEntry>,
}

#[derive(Clone, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopBridgeStatus {
    pub installed: bool,
    pub enabled: bool,
    pub running: bool,
    pub has_agent_api: bool,
    pub has_conversation_service: bool,
    pub hooks_installed: bool,
    pub cdp_ready: bool,
    pub cdp_port: Option<u16>,
    pub cdp_target_title: Option<String>,
    pub shortcut_path: Option<String>,
    pub pid: Option<u32>,
    pub port: Option<u16>,
    pub started_at: Option<String>,
    pub sidecar_path: Option<String>,
    pub last_error: Option<String>,
}

#[derive(Debug, Error)]
pub enum DesktopBridgeError {
    #[error("desktop bridge unavailable: {0}")]
    Unavailable(String),
    #[error("desktop bridge failed: {0}")]
    Failed(String),
}

/// Official Antigravity Desktop Sidecar + Opt-in Localhost CDP bridge abstraction.
/// Keeps `gravity-core` free of HTTP/WS client dependencies while enabling live 2-way Desktop sync.
pub trait DesktopBridge: Send + Sync {
    fn is_available(&self) -> Pin<Box<dyn Future<Output = bool> + Send + '_>>;

    fn is_cdp_available(&self) -> Pin<Box<dyn Future<Output = bool> + Send + '_>>;

    fn send_message<'a>(
        &'a self,
        conversation_id: &'a str,
        session_title: Option<&'a str>,
        prompt: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<(), DesktopBridgeError>> + Send + 'a>>;

    fn create_conversation<'a>(
        &'a self,
        prompt: &'a str,
        project_id: Option<&'a str>,
    ) -> Pin<Box<dyn Future<Output = Result<Option<String>, DesktopBridgeError>> + Send + 'a>>;

    fn cancel_turn<'a>(
        &'a self,
        conversation_id: &'a str,
        session_title: Option<&'a str>,
    ) -> Pin<Box<dyn Future<Output = Result<String, DesktopBridgeError>> + Send + 'a>>;
}

#[derive(Default)]
pub struct ExtraRuntimeConfig {
    pub cli_adapter: Option<Arc<dyn AgentAdapter>>,
    pub extra_adapters: HashMap<ProviderKind, Arc<dyn AgentAdapter>>,
    pub harness_binaries: HashMap<ProviderKind, PathBuf>,
    pub default_cwd: Option<PathBuf>,
    pub adapter_event_tx: Option<mpsc::Sender<AdapterEvent>>,
    pub provider_infos: Vec<ProviderStatusInfo>,
    pub node_label: Option<String>,
    pub account_email: Option<String>,
    pub bus_env: HashMap<String, String>,
    pub desktop_bridge: Option<Arc<dyn DesktopBridge>>,
}
