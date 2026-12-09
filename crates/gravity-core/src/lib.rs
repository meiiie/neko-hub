mod acp_loop;
mod config;
mod etag;
pub mod event_bus;
pub mod external_history;
pub mod state_db;
mod sync;
pub mod types;
pub mod worktree;

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use gravity_adapter::{AdapterEvent, AgentAdapter, AntigravityAcpAdapter};
use gravity_protocol::{
    AccountTierInfo, ApprovalGate, ApprovalRequest, AvailableModelInfo, BackgroundTaskKind,
    BusMessage, ButlerConfig, ButlerPing, ButlerRecipe, ConfigOption, CustomizationsResponse,
    HubEventPayload, HubHealthResponse, HubSettings, PeerNodeConfig, ProjectGroup, ProviderAccount,
    ProviderKind, ProviderStatusInfo, QueuedMessage, RunStatus, SavedAntigravityAccount,
    SessionDetail, SessionOrigin, SessionSummary, UsageSummaryResponse, WorkspaceFileEntry,
    WorkspaceGitInfo, normalize_workspace_path,
};
use gravity_vault::{
    BackgroundTaskTracker, RegisteredProject, VaultRoots, VaultWatcherHandle,
    collect_usage_summary, detect_user_display_name, discover_registered_projects,
    ensure_cli_project_dir, inspect_git_info, load_customizations, read_transcript_file,
    search_workspace_files, start_vault_watcher,
};
use tokio::sync::{Mutex, RwLock, broadcast, mpsc};
use tracing::{info, warn};

use crate::config::{
    augment_config_options, build_config_options_from_available_models,
    parse_transcript_model_against, resolve_workspace_dir,
};
use crate::etag::compute_live_session_etag;

pub use event_bus::{EventBus, PublishedEvent};
pub use state_db::StateDb;
pub use types::{
    CoreError, DesktopBridge, DesktopBridgeError, DesktopBridgeStatus, ExtraRuntimeConfig,
    SendPromptOutcome, SessionDetailFetch,
};
pub(crate) use types::{LiveSessionState, QueuedPromptEntry};

const REGISTERED_PROJECTS_TTL: std::time::Duration = std::time::Duration::from_secs(5);
const USAGE_CACHE_TTL: std::time::Duration = std::time::Duration::from_secs(10);

pub struct HubRuntime {
    started_at: Instant,
    pub(crate) vault_roots: Option<VaultRoots>,
    pub(crate) adapter: Option<Arc<dyn AgentAdapter>>,
    pub(crate) cli_adapter: Option<Arc<dyn AgentAdapter>>,
    pub(crate) extra_adapters: HashMap<ProviderKind, Arc<dyn AgentAdapter>>,
    pub(crate) harness_binaries: HashMap<ProviderKind, PathBuf>,
    pub(crate) default_cwd: PathBuf,
    pub(crate) adapter_event_tx: Option<mpsc::Sender<AdapterEvent>>,
    pub(crate) desktop_bridge: Option<Arc<dyn DesktopBridge>>,
    pub(crate) scoped_acp_adapters: RwLock<HashMap<(ProviderKind, String), Arc<dyn AgentAdapter>>>,
    pub(crate) provider_infos: RwLock<Vec<ProviderStatusInfo>>,
    pub(crate) node_label: Option<String>,
    pub(crate) account_email: Option<String>,
    pub(crate) bus_env: HashMap<String, String>,
    pub(crate) state_db: Mutex<StateDb>,
    pub(crate) settings: RwLock<HubSettings>,
    pub(crate) pinned_projects: RwLock<Vec<(String, String, String)>>,
    pub(crate) default_config_options: RwLock<Vec<ConfigOption>>,
    pub(crate) available_models: RwLock<Vec<AvailableModelInfo>>,
    pub(crate) account_tier: RwLock<Option<AccountTierInfo>>,
    registered_cache: Mutex<Option<(Instant, Vec<RegisteredProject>)>>,
    usage_cache: Mutex<Option<(Instant, UsageSummaryResponse)>>,
    pub(crate) sessions: RwLock<HashMap<String, SessionSummary>>,
    pub(crate) live: RwLock<HashMap<String, LiveSessionState>>,
    pub(crate) active_subscribers: RwLock<HashMap<String, usize>>,
    pub(crate) pending_approvals: RwLock<HashMap<String, ApprovalRequest>>,
    pub(crate) event_bus: Arc<EventBus>,
    watcher: Mutex<Option<VaultWatcherHandle>>,
}

impl HubRuntime {
    pub async fn start(
        state_db_path: &Path,
        vault_roots: Option<VaultRoots>,
        adapter: Option<Arc<dyn AgentAdapter>>,
        adapter_rx: Option<mpsc::Receiver<AdapterEvent>>,
    ) -> Result<Arc<Self>, CoreError> {
        Self::start_with_cli_adapter(state_db_path, vault_roots, adapter, None, adapter_rx).await
    }

    pub async fn start_with_cli_adapter(
        state_db_path: &Path,
        vault_roots: Option<VaultRoots>,
        adapter: Option<Arc<dyn AgentAdapter>>,
        cli_adapter: Option<Arc<dyn AgentAdapter>>,
        adapter_rx: Option<mpsc::Receiver<AdapterEvent>>,
    ) -> Result<Arc<Self>, CoreError> {
        Self::start_with_extras(
            state_db_path,
            vault_roots,
            adapter,
            ExtraRuntimeConfig {
                cli_adapter,
                ..ExtraRuntimeConfig::default()
            },
            adapter_rx,
        )
        .await
    }

    pub async fn start_with_extras(
        state_db_path: &Path,
        vault_roots: Option<VaultRoots>,
        adapter: Option<Arc<dyn AgentAdapter>>,
        extras: ExtraRuntimeConfig,
        adapter_rx: Option<mpsc::Receiver<AdapterEvent>>,
    ) -> Result<Arc<Self>, CoreError> {
        let state_db = StateDb::open(state_db_path)?;
        let initial_settings = state_db.get_settings();
        let initial_pinned = state_db.list_pinned_projects().unwrap_or_default();
        let persisted_harness = state_db.list_harness_sessions().unwrap_or_default();
        let persisted_queues = state_db.list_all_queued_prompts().unwrap_or_default();

        let default_cwd = extras
            .default_cwd
            .or_else(dirs::home_dir)
            .unwrap_or_else(|| PathBuf::from("."));

        let runtime = Arc::new(Self {
            started_at: Instant::now(),
            vault_roots: vault_roots.clone(),
            adapter,
            cli_adapter: extras.cli_adapter,
            extra_adapters: extras.extra_adapters,
            harness_binaries: extras.harness_binaries,
            default_cwd,
            adapter_event_tx: extras.adapter_event_tx,
            desktop_bridge: extras.desktop_bridge,
            scoped_acp_adapters: RwLock::new(HashMap::new()),
            provider_infos: RwLock::new(extras.provider_infos),
            node_label: extras
                .node_label
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            account_email: extras
                .account_email
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            bus_env: extras.bus_env,
            state_db: Mutex::new(state_db),
            settings: RwLock::new(initial_settings),
            pinned_projects: RwLock::new(initial_pinned),
            default_config_options: RwLock::new(Vec::new()),
            available_models: RwLock::new(Vec::new()),
            account_tier: RwLock::new(None),
            registered_cache: Mutex::new(None),
            usage_cache: Mutex::new(None),
            sessions: RwLock::new(HashMap::new()),
            live: RwLock::new(HashMap::new()),
            active_subscribers: RwLock::new(HashMap::new()),
            pending_approvals: RwLock::new(HashMap::new()),
            event_bus: Arc::new(EventBus::new()),
            watcher: Mutex::new(None),
        });

        let _ = runtime.refresh_sessions_from_vault().await;

        // Restore persisted multi-harness sessions (Claude Code, Codex, OpenCode, NekoCore)
        if !persisted_harness.is_empty() {
            let mut sessions = runtime.sessions.write().await;
            let mut live = runtime.live.write().await;
            for (mut summary, items) in persisted_harness {
                summary.status = RunStatus::Idle;
                let next_step = items.iter().map(|i| i.step_index).max().unwrap_or(0) + 1;
                let sid = summary.id.clone();
                sessions.entry(sid.clone()).or_insert(summary);
                let st = live.entry(sid).or_default();
                st.live_items = items;
                st.next_step_index = next_step;
                st.disk_cache_loaded = true;
            }
        }

        // Restore any persisted per-session queued follow-up prompts across restarts
        // and schedule auto-drain for sessions already idle once adapters warm up.
        if !persisted_queues.is_empty() {
            let mut restored_sids: Vec<String> = Vec::new();
            {
                let mut live = runtime.live.write().await;
                for (sid, entry) in persisted_queues {
                    if !restored_sids.contains(&sid) {
                        restored_sids.push(sid.clone());
                    }
                    live.entry(sid)
                        .or_default()
                        .queued_messages
                        .push_back(entry);
                }
            }
            if runtime.adapter.is_some()
                || runtime.cli_adapter.is_some()
                || !runtime.extra_adapters.is_empty()
            {
                let rt = Arc::clone(&runtime);
                tokio::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                    for sid in restored_sids {
                        rt.drain_next_queued_prompt(&sid).await;
                    }
                });
            }
        }

        // Seed default per-harness provider accounts & starter Poke recipes on first run
        runtime.ensure_default_provider_accounts().await;
        runtime.ensure_default_butler_recipes().await;

        // Ensure the active Butler thread (including Antigravity Vault threads) stays tagged
        // `is_butler = true` across server restarts so it never leaks into Sidebar Projects.
        let butler_cfg = runtime.state_db.lock().await.get_butler_config();
        if let Some(ref bsid) = butler_cfg.butler_session_id
            && let Some(s) = runtime.sessions.write().await.get_mut(bsid)
        {
            s.is_butler = true;
            if s.role_label.is_none() {
                s.role_label = Some("Quản gia".to_string());
            }
        }

        // Spawn lightweight Poke-style proactive watchdog & recipe scheduler (zero LLM burn when idle)
        {
            let rt = Arc::clone(&runtime);
            tokio::spawn(async move {
                rt.run_butler_proactive_loop().await;
            });
        }

        // Background scan of existing local Claude Code & Codex history transcripts
        {
            let rt = Arc::clone(&runtime);
            tokio::spawn(async move {
                let external = tokio::task::spawn_blocking(|| {
                    external_history::scan_external_harness_history(20)
                })
                .await
                .unwrap_or_default();
                if !external.is_empty() {
                    let mut sessions = rt.sessions.write().await;
                    let mut added = 0usize;
                    for s in external {
                        if !sessions.contains_key(&s.id) {
                            sessions.insert(s.id.clone(), s);
                            added += 1;
                        }
                    }
                    drop(sessions);
                    if added > 0 {
                        let projects = rt.list_projects().await;
                        rt.event_bus
                            .emit(None, HubEventPayload::SessionsUpdated { projects })
                            .await;
                    }
                }
            });
        }

        // Background probe for extra harnesses (real CLI version + dynamic model catalogs
        // such as Codex `app-server model/list` and `opencode models`) without delaying server boot.
        if !runtime.extra_adapters.is_empty() {
            for (kind, adp) in &runtime.extra_adapters {
                let rt = Arc::clone(&runtime);
                let kind = *kind;
                let adp = Arc::clone(adp);
                tokio::spawn(async move {
                    let version = adp.version().await;
                    let models = match tokio::time::timeout(
                        std::time::Duration::from_secs(12),
                        adp.fetch_available_models(),
                    )
                    .await
                    {
                        Ok(Ok(m)) if !m.is_empty() => Some(m),
                        _ => None,
                    };
                    let mut infos = rt.provider_infos.write().await;
                    if let Some(info) = infos.iter_mut().find(|p| p.provider == kind) {
                        if version.is_some() {
                            info.version = version;
                        }
                        if let Some(m) = models {
                            info.default_model = m.first().map(|x| x.model_id.clone());
                            info.models = m;
                        }
                    }
                });
            }
        }

        if let Some(rx) = adapter_rx {
            let rt = Arc::clone(&runtime);
            tokio::spawn(async move {
                rt.run_adapter_event_loop(rx).await;
            });
        }

        if let Some(ref roots) = vault_roots {
            let (watch_tx, watch_rx) = mpsc::channel(256);
            match start_vault_watcher(roots, watch_tx) {
                Ok(handle) => {
                    *runtime.watcher.lock().await = Some(handle);
                    let rt = Arc::clone(&runtime);
                    tokio::spawn(async move {
                        rt.run_vault_watch_loop(watch_rx).await;
                    });
                    info!("vault OS watcher active");
                }
                Err(err) => {
                    warn!("could not start vault OS watcher: {err}");
                }
            }
        }

        if runtime.adapter.is_some() {
            let rt = Arc::clone(&runtime);
            tokio::spawn(async move {
                rt.sync_sessions_from_adapter().await;
                rt.sync_account_catalog_from_adapter().await;
                // Background pre-warm usage summary so first click on Models & Usage is instant
                let _ = rt.usage_summary(false).await;
            });
        } else {
            let rt = Arc::clone(&runtime);
            tokio::spawn(async move {
                let _ = rt.usage_summary(false).await;
            });
        }

        Ok(runtime)
    }

    pub fn subscribe_events(&self) -> broadcast::Receiver<PublishedEvent> {
        self.event_bus.subscribe()
    }

    pub async fn replay_events(&self, session_id: &str, after_seq: u64) -> Vec<PublishedEvent> {
        self.event_bus.replay_since(session_id, after_seq).await
    }

    pub async fn register_subscriber(&self, session_id: &str) {
        let mut subs = self.active_subscribers.write().await;
        *subs.entry(session_id.to_string()).or_insert(0) += 1;
    }

    pub async fn unregister_subscriber(&self, session_id: &str) {
        let mut subs = self.active_subscribers.write().await;
        if let Some(count) = subs.get_mut(session_id) {
            if *count <= 1 {
                subs.remove(session_id);
            } else {
                *count -= 1;
            }
        }
    }

    pub fn resolve_session_media(&self, session_id: &str, filename: &str) -> Option<PathBuf> {
        self.vault_roots
            .as_ref()
            .and_then(|roots| roots.media_path(session_id, filename))
    }

    pub async fn shutdown(&self) {
        self.state_db.lock().await.optimize();
    }

    pub fn resolve_dir_for_exec(&self, cwd: &str) -> Result<PathBuf, CoreError> {
        resolve_workspace_dir(cwd)
    }

    pub(crate) fn adapter_for_provider(
        &self,
        provider: ProviderKind,
    ) -> Result<Arc<dyn AgentAdapter>, CoreError> {
        if provider == ProviderKind::Antigravity {
            return self
                .adapter
                .as_ref()
                .map(Arc::clone)
                .ok_or_else(|| CoreError::AdapterUnavailable("agy CLI not found".into()));
        }
        self.extra_adapters
            .get(&provider)
            .map(Arc::clone)
            .ok_or_else(|| {
                CoreError::AdapterUnavailable(format!(
                    "{} CLI chưa được cài trên máy chủ này",
                    provider.display_name()
                ))
            })
    }

    /// Resolves an isolated per-`(ProviderKind, account_id)` ACP adapter for long-lived
    /// multiplexed ACP harnesses (`OpenCode` and `NekoCore`) when a non-default nick is active.
    /// `ClaudeCode` and `Codex` isolate per-turn via `configure_session_env`, while `Antigravity`
    /// uses OS Keyring / parallel slot processes.
    pub(crate) async fn adapter_for_provider_account(
        &self,
        provider: ProviderKind,
        account: Option<&ProviderAccount>,
    ) -> Result<Arc<dyn AgentAdapter>, CoreError> {
        if matches!(provider, ProviderKind::OpenCode | ProviderKind::NekoCore)
            && let Some(acc) = account
            && !acc.is_default
        {
            let key = (provider, acc.id.clone());
            if let Some(existing) = self.scoped_acp_adapters.read().await.get(&key) {
                return Ok(Arc::clone(existing));
            }
            if let (Some(bin), Some(event_tx)) = (
                self.harness_binaries.get(&provider),
                self.adapter_event_tx.as_ref(),
            ) {
                let mut env = self.bus_env.clone();
                match provider {
                    ProviderKind::OpenCode => {
                        if let Some(ref dir) = acc.profile_dir {
                            let data_d = PathBuf::from(dir).join("data");
                            let cfg_d = PathBuf::from(dir).join("config");
                            let _ = std::fs::create_dir_all(&data_d);
                            let _ = std::fs::create_dir_all(&cfg_d);
                            env.insert(
                                "XDG_DATA_HOME".to_string(),
                                data_d.to_string_lossy().to_string(),
                            );
                            env.insert(
                                "XDG_CONFIG_HOME".to_string(),
                                cfg_d.to_string_lossy().to_string(),
                            );
                        }
                    }
                    ProviderKind::NekoCore => {
                        if let Some(ref prof) = acc.profile_name
                            && !prof.trim().is_empty()
                        {
                            env.insert("NEKO_PROFILE".to_string(), prof.trim().to_string());
                        }
                    }
                    _ => {}
                }
                let scoped: Arc<dyn AgentAdapter> = Arc::new(
                    AntigravityAcpAdapter::for_provider(
                        provider,
                        bin.clone(),
                        self.default_cwd.clone(),
                        event_tx.clone(),
                    )
                    .with_env(env),
                );
                let mut pool = self.scoped_acp_adapters.write().await;
                let entry = pool.entry(key).or_insert_with(|| Arc::clone(&scoped));
                info!(
                    "provisioned scoped {:?} ACP adapter for account '{}' ({})",
                    provider, acc.label, acc.id
                );
                return Ok(Arc::clone(entry));
            }
        }
        self.adapter_for_provider(provider)
    }

    pub async fn scoped_acp_adapter_count(&self) -> usize {
        self.scoped_acp_adapters.read().await.len()
    }

    /// Selects the engine that owns `session_id`: routes non-Antigravity harnesses directly
    /// to their dedicated (or account-scoped ACP) adapter, Desktop (`~/.gemini/antigravity`)
    /// to primary `agy acp`, and legacy CLI-only sessions (`~/.gemini/antigravity-cli`) to lazy `cli_adapter`.
    pub(crate) async fn adapter_for_session(
        &self,
        session_id: &str,
    ) -> Result<Arc<dyn AgentAdapter>, CoreError> {
        let session_meta = self
            .sessions
            .read()
            .await
            .get(session_id)
            .map(|s| (s.provider, s.origin, s.account_id.clone()));
        if let Some((provider, _, ref account_id)) = session_meta
            && provider != ProviderKind::Antigravity
        {
            let account = if let Some(aid) = account_id {
                self.get_provider_account(aid).await.ok().flatten()
            } else {
                None
            };
            return self
                .adapter_for_provider_account(provider, account.as_ref())
                .await;
        }

        let primary = self
            .adapter
            .as_ref()
            .ok_or_else(|| CoreError::AdapterUnavailable("agy CLI not found".into()))?;
        let Some(ref cli) = self.cli_adapter else {
            return Ok(Arc::clone(primary));
        };

        if let Some(ref roots) = self.vault_roots {
            let db_name = format!("{session_id}.db");
            let in_app = roots
                .app_root
                .join("conversations")
                .join(&db_name)
                .is_file();
            if in_app {
                return Ok(Arc::clone(primary));
            }
            let in_cli = roots
                .cli_root
                .join("conversations")
                .join(&db_name)
                .is_file();
            if in_cli {
                return Ok(Arc::clone(cli));
            }
        }

        let is_cli_origin =
            session_meta.is_some_and(|(_, o, _)| o == SessionOrigin::AntigravityCli);
        if is_cli_origin {
            Ok(Arc::clone(cli))
        } else {
            Ok(Arc::clone(primary))
        }
    }

    pub(crate) fn alternate_adapter_for_session(
        &self,
        current: &Arc<dyn AgentAdapter>,
    ) -> Option<Arc<dyn AgentAdapter>> {
        let primary = self.adapter.as_ref()?;
        let cli = self.cli_adapter.as_ref()?;
        if Arc::ptr_eq(current, primary) {
            Some(Arc::clone(cli))
        } else {
            Some(Arc::clone(primary))
        }
    }

    pub async fn health(&self) -> HubHealthResponse {
        let sessions = self.sessions.read().await;
        let active_sessions = sessions
            .values()
            .filter(|s| matches!(s.status, RunStatus::Running | RunStatus::NeedsApproval))
            .count();
        let total_sessions = sessions.len();
        drop(sessions);

        let (agy_available, agy_version) = match &self.adapter {
            Some(a) => (true, a.version().await),
            None => (false, None),
        };

        let settings = self.settings.read().await.clone();
        let hostname = settings
            .device_alias
            .filter(|s| !s.trim().is_empty())
            .or_else(|| std::env::var("COMPUTERNAME").ok())
            .or_else(|| std::env::var("HOSTNAME").ok())
            .unwrap_or_else(|| "gravity-host".to_string())
            .to_ascii_lowercase();
        let user_display_name = settings
            .greeting_name
            .filter(|s| !s.trim().is_empty())
            .or_else(detect_user_display_name);
        let cli_project_path = Some(ensure_cli_project_dir().to_string_lossy().to_string());
        let catalog = self.default_catalog_options(&settings.default_mode).await;
        let available_models = self.available_models.read().await.clone();
        let account_tier = self.account_tier.read().await.clone();

        let mut providers = Vec::with_capacity(5);
        providers.push(ProviderStatusInfo {
            provider: ProviderKind::Antigravity,
            name: ProviderKind::Antigravity.display_name().to_string(),
            badge: ProviderKind::Antigravity.short_badge().to_string(),
            available: agy_available,
            version: agy_version.clone(),
            binary_path: None,
            supports_images: true,
            default_model: available_models.first().map(|m| m.model_id.clone()),
            models: available_models.clone(),
        });
        providers.extend(self.provider_infos.read().await.iter().cloned());

        HubHealthResponse {
            status: "ok".to_string(),
            version: env!("CARGO_PKG_VERSION").to_string(),
            hostname,
            node_label: self.node_label.clone(),
            account_email: self.account_email.clone(),
            agy_available,
            agy_version,
            active_sessions,
            total_sessions,
            uptime_secs: self.started_at.elapsed().as_secs(),
            user_display_name,
            cli_project_path,
            account_tier,
            available_models,
            default_config_options: catalog,
            providers,
        }
    }

    pub async fn list_peer_nodes(&self) -> Result<Vec<PeerNodeConfig>, CoreError> {
        Ok(self.state_db.lock().await.list_peer_nodes()?)
    }

    pub async fn get_peer_node(&self, id: &str) -> Result<Option<PeerNodeConfig>, CoreError> {
        Ok(self.state_db.lock().await.get_peer_node(id)?)
    }

    pub async fn upsert_peer_node(
        &self,
        id: &str,
        label: &str,
        origin: &str,
        machine_group: Option<&str>,
        account_email: Option<&str>,
        accent_hex: Option<&str>,
    ) -> Result<PeerNodeConfig, CoreError> {
        Ok(self.state_db.lock().await.upsert_peer_node(
            id,
            label,
            origin,
            machine_group,
            account_email,
            accent_hex,
        )?)
    }

    pub async fn delete_peer_node(&self, id: &str) -> Result<bool, CoreError> {
        Ok(self.state_db.lock().await.delete_peer_node(id)?)
    }

    pub async fn list_saved_accounts(&self) -> Result<Vec<SavedAntigravityAccount>, CoreError> {
        Ok(self.state_db.lock().await.list_saved_accounts()?)
    }

    pub async fn upsert_saved_account(
        &self,
        id: &str,
        label: &str,
        email: Option<&str>,
        tier_name: Option<&str>,
        mark_active: bool,
    ) -> Result<SavedAntigravityAccount, CoreError> {
        Ok(self.state_db.lock().await.upsert_saved_account(
            id,
            label,
            email,
            tier_name,
            mark_active,
        )?)
    }

    pub async fn set_active_saved_account(&self, id: &str) -> Result<bool, CoreError> {
        Ok(self.state_db.lock().await.set_active_saved_account(id)?)
    }

    pub async fn delete_saved_account(&self, id: &str) -> Result<bool, CoreError> {
        Ok(self.state_db.lock().await.delete_saved_account(id)?)
    }

    pub(crate) async fn default_catalog_options(&self, default_mode: &str) -> Vec<ConfigOption> {
        let cached = self.default_config_options.read().await;
        if !cached.is_empty() {
            return augment_config_options(&cached, Some(default_mode), None, None);
        }
        drop(cached);
        let available = self.available_models.read().await;
        if !available.is_empty() {
            return build_config_options_from_available_models(&available, default_mode);
        }
        Vec::new()
    }

    pub(crate) async fn record_live_catalog(&self, options: &[ConfigOption]) {
        if options
            .iter()
            .any(|o| o.id == "model" && !o.options.is_empty())
        {
            *self.default_config_options.write().await = options.to_vec();
        }
    }

    pub(crate) async fn record_live_session_metadata(
        &self,
        options: &[ConfigOption],
        available: &[AvailableModelInfo],
        tier: Option<&AccountTierInfo>,
    ) {
        self.record_live_catalog(options).await;
        if !available.is_empty() {
            *self.available_models.write().await = available.to_vec();
        }
        if let Some(t) = tier {
            let mut guard = self.account_tier.write().await;
            let changed = guard
                .as_ref()
                .is_none_or(|old| old.id != t.id || old.name != t.name);
            *guard = Some(t.clone());
            drop(guard);
            if changed {
                *self.usage_cache.lock().await = None;
            }
        }
    }

    pub async fn get_settings(&self) -> HubSettings {
        self.settings.read().await.clone()
    }

    pub async fn update_settings(&self, settings: HubSettings) -> Result<HubSettings, CoreError> {
        self.state_db.lock().await.save_settings(&settings)?;
        *self.settings.write().await = settings.clone();
        Ok(settings)
    }

    pub async fn list_saved_prompts(
        &self,
    ) -> Result<Vec<gravity_protocol::SavedPrompt>, CoreError> {
        Ok(self.state_db.lock().await.list_saved_prompts()?)
    }

    pub async fn create_saved_prompt(
        &self,
        title: Option<String>,
        content: String,
        pinned: bool,
    ) -> Result<gravity_protocol::SavedPrompt, CoreError> {
        if content.trim().is_empty() {
            return Err(CoreError::InvalidPath(
                "Prompt content cannot be empty".to_string(),
            ));
        }
        Ok(self
            .state_db
            .lock()
            .await
            .create_saved_prompt(title.as_deref(), &content, pinned)?)
    }

    pub async fn update_saved_prompt(
        &self,
        id: &str,
        title: Option<String>,
        content: Option<String>,
        pinned: Option<bool>,
    ) -> Result<Option<gravity_protocol::SavedPrompt>, CoreError> {
        Ok(self.state_db.lock().await.update_saved_prompt(
            id,
            title.as_deref(),
            content.as_deref(),
            pinned,
        )?)
    }

    pub async fn use_saved_prompt(
        &self,
        id: &str,
    ) -> Result<Option<gravity_protocol::SavedPrompt>, CoreError> {
        Ok(self.state_db.lock().await.increment_prompt_use(id)?)
    }

    pub async fn delete_saved_prompt(&self, id: &str) -> Result<bool, CoreError> {
        Ok(self.state_db.lock().await.delete_saved_prompt(id)?)
    }

    pub async fn customizations(&self) -> CustomizationsResponse {
        let roots = self.vault_roots.clone();
        tokio::task::spawn_blocking(move || load_customizations(roots.as_ref()))
            .await
            .unwrap_or_default()
    }

    pub async fn usage_summary(&self, force_refresh: bool) -> UsageSummaryResponse {
        if !force_refresh {
            let guard = self.usage_cache.lock().await;
            if let Some((ts, ref cached)) = *guard
                && ts.elapsed() < USAGE_CACHE_TTL
            {
                return cached.clone();
            }
        }
        let roots = self.vault_roots.clone();
        let live_tier = self.account_tier.read().await.clone();
        let fresh = tokio::task::spawn_blocking(move || {
            collect_usage_summary(roots.as_ref(), live_tier.as_ref())
        })
        .await
        .unwrap_or_default();
        *self.usage_cache.lock().await = Some((Instant::now(), fresh.clone()));
        fresh
    }

    pub async fn workspace_files(
        &self,
        raw_cwd: &str,
        query: &str,
    ) -> Result<Vec<WorkspaceFileEntry>, CoreError> {
        let cwd = resolve_workspace_dir(raw_cwd)?;
        let q = query.to_string();
        tokio::task::spawn_blocking(move || search_workspace_files(&cwd, &q, 24))
            .await
            .map_err(|e| CoreError::InvalidPath(e.to_string()))
    }

    pub async fn workspace_git(&self, raw_cwd: &str) -> Result<WorkspaceGitInfo, CoreError> {
        let cwd = resolve_workspace_dir(raw_cwd)?;
        tokio::task::spawn_blocking(move || inspect_git_info(&cwd))
            .await
            .map_err(|e| CoreError::InvalidPath(e.to_string()))
    }

    pub async fn unpin_project(&self, project_key: &str) -> Result<(), CoreError> {
        self.state_db.lock().await.unpin_project(project_key)?;
        self.pinned_projects
            .write()
            .await
            .retain(|(k, _, _)| k != project_key);
        let projects = self.list_projects().await;
        self.event_bus
            .emit(None, HubEventPayload::SessionsUpdated { projects })
            .await;
        Ok(())
    }

    async fn cached_registered_projects(&self) -> Vec<RegisteredProject> {
        {
            let guard = self.registered_cache.lock().await;
            if let Some((ts, ref cached)) = *guard
                && ts.elapsed() < REGISTERED_PROJECTS_TTL
            {
                return cached.clone();
            }
        }
        let fresh = tokio::task::spawn_blocking(discover_registered_projects)
            .await
            .unwrap_or_default();
        *self.registered_cache.lock().await = Some((Instant::now(), fresh.clone()));
        fresh
    }

    pub async fn list_projects(&self) -> Vec<ProjectGroup> {
        let sessions = self.sessions.read().await;
        let pinned = self.pinned_projects.read().await.clone();
        let registered = self.cached_registered_projects().await;

        let mut grouped: BTreeMap<String, ProjectGroup> = BTreeMap::new();

        for reg in registered {
            grouped
                .entry(reg.group_key.clone())
                .or_insert_with(|| ProjectGroup {
                    key: reg.group_key,
                    name: reg.name,
                    path: reg.path,
                    active_count: 0,
                    session_count: 0,
                    sessions: Vec::new(),
                });
        }

        for (key, display_path, name) in pinned {
            grouped.entry(key.clone()).or_insert_with(|| ProjectGroup {
                key,
                name,
                path: Some(display_path),
                active_count: 0,
                session_count: 0,
                sessions: Vec::new(),
            });
        }

        for s in sessions.values() {
            // Butler's dedicated Chief-of-Staff thread lives in the top "Quản gia" tab,
            // never cluttering the user's project conversation tree.
            if s.is_butler {
                continue;
            }
            let entry = grouped
                .entry(s.project_key.clone())
                .or_insert_with(|| ProjectGroup {
                    key: s.project_key.clone(),
                    name: s.project_name.clone(),
                    path: s.project_path.clone(),
                    active_count: 0,
                    session_count: 0,
                    sessions: Vec::new(),
                });
            if matches!(s.status, RunStatus::Running | RunStatus::NeedsApproval) {
                entry.active_count += 1;
            }
            entry.sessions.push(s.clone());
        }

        let mut list: Vec<ProjectGroup> = grouped
            .into_values()
            .map(|mut g| {
                g.sessions.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
                g.session_count = g.sessions.len();
                g
            })
            .collect();

        list.sort_by(|a, b| {
            let a_app_ts = a
                .sessions
                .iter()
                .find(|s| s.origin != SessionOrigin::AntigravityCli)
                .map_or("", |s| s.updated_at.as_str());
            let b_app_ts = b
                .sessions
                .iter()
                .find(|s| s.origin != SessionOrigin::AntigravityCli)
                .map_or("", |s| s.updated_at.as_str());
            let a_any_ts = a.sessions.first().map_or("", |s| s.updated_at.as_str());
            let b_any_ts = b.sessions.first().map_or("", |s| s.updated_at.as_str());
            let a_has_app = !a_app_ts.is_empty();
            let b_has_app = !b_app_ts.is_empty();
            b_has_app
                .cmp(&a_has_app)
                .then_with(|| b.active_count.cmp(&a.active_count))
                .then_with(|| b_app_ts.cmp(a_app_ts))
                .then_with(|| b_any_ts.cmp(a_any_ts))
                .then_with(|| a.name.cmp(&b.name))
        });

        list
    }

    pub async fn pin_project(&self, raw_path: &str) -> Result<ProjectGroup, CoreError> {
        let norm = normalize_workspace_path(raw_path)
            .ok_or_else(|| CoreError::InvalidPath(raw_path.to_string()))?;
        let p = Path::new(&norm.display_path);
        if !p.is_dir() {
            return Err(CoreError::InvalidPath(format!(
                "directory does not exist: {}",
                norm.display_path
            )));
        }
        self.state_db.lock().await.pin_project(
            &norm.group_key,
            &norm.display_path,
            &norm.project_name,
        )?;
        self.record_pinned_in_memory(&norm.group_key, &norm.display_path, &norm.project_name)
            .await;
        let projects = self.list_projects().await;
        self.event_bus
            .emit(
                None,
                HubEventPayload::SessionsUpdated {
                    projects: projects.clone(),
                },
            )
            .await;
        projects
            .into_iter()
            .find(|g| g.key == norm.group_key)
            .ok_or_else(|| CoreError::InvalidPath(norm.display_path))
    }

    pub(crate) async fn record_pinned_in_memory(&self, key: &str, display_path: &str, name: &str) {
        let mut pinned = self.pinned_projects.write().await;
        pinned.retain(|(k, _, _)| k != key);
        pinned.push((key.to_string(), display_path.to_string(), name.to_string()));
    }

    /// Refreshes disk cache only when the file grew and returns the live weak `ETag`
    /// under shared read locks without cloning `Vec<TimelineItem>`.
    pub async fn peek_session_etag(&self, session_id: &str) -> Result<String, CoreError> {
        let mut summary = self
            .sessions
            .read()
            .await
            .get(session_id)
            .cloned()
            .ok_or_else(|| CoreError::SessionNotFound(session_id.to_string()))?;
        self.hydrate_disk_cache_if_grown(session_id).await;
        let default_mode = self.settings.read().await.default_mode.clone();
        let approvals_guard = self.pending_approvals.read().await;
        let matching_approvals: Vec<&ApprovalRequest> = approvals_guard
            .values()
            .filter(|a| a.session_id == session_id)
            .collect();
        let live_guard = self.live.read().await;
        self.apply_live_background_state(&mut summary, live_guard.get(session_id));
        Ok(compute_live_session_etag(
            &summary,
            live_guard.get(session_id),
            &matching_approvals,
            &default_mode,
        ))
    }

    pub(crate) fn apply_live_background_state(
        &self,
        summary: &mut SessionSummary,
        state: Option<&LiveSessionState>,
    ) {
        let mut merged_tasks: Vec<gravity_protocol::BackgroundTaskInfo> = summary
            .background_tasks
            .iter()
            .filter(|t| t.kind == BackgroundTaskKind::Subagent)
            .cloned()
            .collect();
        let Some(st) = state else {
            return;
        };
        let tasks_dir = self
            .vault_roots
            .as_ref()
            .and_then(|roots| roots.tasks_dir(&summary.id));
        let live_tasks = st.bg_tracker.snapshot_live(
            chrono::Utc::now(),
            summary.has_background_tasks,
            tasks_dir.as_deref(),
        );
        for task in live_tasks {
            if !merged_tasks.iter().any(|existing| existing.id == task.id) {
                merged_tasks.push(task);
            }
        }
        let has_active_timer = merged_tasks
            .iter()
            .any(|t| t.kind == BackgroundTaskKind::Timer);
        if !merged_tasks.is_empty() {
            summary.has_background_tasks = true;
        }
        summary.background_tasks = merged_tasks;
        // When the turn has already emitted its final assistant reply and is only waiting on
        // a scheduled timer (e.g. `Waiting for 5m timer, 2 tasks running`), reflect Idle +
        // background tasks instead of showing a false spinning `Running` state.
        if !st.in_flight_acp_turn
            && summary.status == RunStatus::Running
            && st.bg_tracker.last_record_ended_turn
            && has_active_timer
        {
            summary.status = RunStatus::Idle;
        }
    }

    pub(crate) async fn hydrate_disk_cache_if_grown(&self, session_id: &str) {
        let provider = self
            .sessions
            .read()
            .await
            .get(session_id)
            .map_or(ProviderKind::Antigravity, |s| s.provider);

        if provider != ProviderKind::Antigravity {
            let (already_loaded, cached_fp) = {
                let live_map = self.live.read().await;
                live_map
                    .get(session_id)
                    .map_or((false, 0), |e| (e.disk_cache_loaded, e.transcript_offset))
            };
            let sid = session_id.to_string();
            let current_fp = tokio::task::spawn_blocking(move || {
                external_history::external_session_fingerprint(provider, &sid)
            })
            .await
            .ok()
            .flatten();
            let Some(fp) = current_fp else {
                return;
            };
            if already_loaded && fp == cached_fp {
                return;
            }
            let sid_load = session_id.to_string();
            if let Ok((items, loaded_fp)) = tokio::task::spawn_blocking(move || {
                external_history::load_external_session_timeline(provider, &sid_load)
            })
            .await
            {
                let mut live_map = self.live.write().await;
                let entry = live_map.entry(session_id.to_string()).or_default();
                if !items.is_empty() || !entry.disk_cache_loaded {
                    entry.cached_disk_items = items;
                    entry.cached_disk_items.iter().for_each(|di| {
                        if let Some(pos) = entry
                            .live_items
                            .iter()
                            .position(|li| sync::timeline_items_represent_same_event(li, di))
                        {
                            entry.live_items.remove(pos);
                        }
                    });
                    entry.next_step_index = entry
                        .cached_disk_items
                        .last()
                        .map_or(0, |i| i.step_index + 1);
                }
                entry.transcript_offset = if loaded_fp > 0 { loaded_fp } else { fp };
                entry.disk_cache_loaded = true;
            }
            return;
        }

        let Some(path) = self
            .vault_roots
            .as_ref()
            .and_then(|roots| roots.transcript_path(session_id))
        else {
            return;
        };
        let (already_loaded, cached_offset) = {
            let live_map = self.live.read().await;
            live_map
                .get(session_id)
                .map_or((false, 0), |e| (e.disk_cache_loaded, e.transcript_offset))
        };
        let file_len = std::fs::metadata(&path).map_or(0, |m| m.len());
        if already_loaded && file_len == cached_offset {
            return;
        }
        let read_offset = if already_loaded && file_len > cached_offset {
            cached_offset
        } else {
            0
        };
        let path_clone = path.clone();
        if let Ok(Ok(chunk)) =
            tokio::task::spawn_blocking(move || read_transcript_file(&path_clone, read_offset))
                .await
        {
            let mut live_map = self.live.write().await;
            let entry = live_map.entry(session_id.to_string()).or_default();
            if read_offset == 0 {
                entry.cached_disk_items = chunk.items;
                entry.bg_tracker = BackgroundTaskTracker::default();
                entry.transcript_offset = chunk.stats.next_offset;
                entry.bg_tracker.apply_delta(&chunk.stats.bg_delta);
            } else {
                let inserted = sync::merge_incremental_disk_chunk(
                    entry,
                    read_offset,
                    chunk.stats.next_offset,
                    chunk.items,
                );
                if !inserted.is_empty() || chunk.stats.next_offset > entry.transcript_offset {
                    entry.bg_tracker.apply_delta(&chunk.stats.bg_delta);
                }
            }
            entry.cached_disk_items.iter().for_each(|di| {
                if let Some(pos) = entry
                    .live_items
                    .iter()
                    .position(|li| sync::timeline_items_represent_same_event(li, di))
                {
                    entry.live_items.remove(pos);
                }
            });
            if !entry.in_flight_acp_turn
                && let Some(latest_ts) = entry
                    .cached_disk_items
                    .iter()
                    .rev()
                    .find(|i| !i.timestamp.is_empty())
                    .map(|i| i.timestamp.clone())
            {
                sync::prune_stale_desktop_optimistic_items(&mut entry.live_items, &latest_ts);
            }
            entry.disk_cache_loaded = true;
            entry.next_step_index = entry
                .cached_disk_items
                .last()
                .map_or(0, |i| i.step_index + 1);
            if chunk.stats.latest_model.is_some() {
                entry.cached_model = chunk.stats.latest_model;
            }
        }
    }

    pub async fn get_session_detail(&self, session_id: &str) -> Result<SessionDetail, CoreError> {
        match self
            .get_session_detail_conditional(session_id, None)
            .await?
        {
            SessionDetailFetch::Modified { detail, .. } => Ok(*detail),
            SessionDetailFetch::NotModified { .. } => unreachable!("None etag always returns full"),
        }
    }

    /// Zero-clone conditional session fetch: refreshes disk cache only when the file grew,
    /// then checks `ETag` under a shared read lock BEFORE cloning `Vec<TimelineItem>`.
    pub async fn get_session_detail_conditional(
        &self,
        session_id: &str,
        if_none_match: Option<&str>,
    ) -> Result<SessionDetailFetch, CoreError> {
        let mut summary = self
            .sessions
            .read()
            .await
            .get(session_id)
            .cloned()
            .ok_or_else(|| CoreError::SessionNotFound(session_id.to_string()))?;

        self.hydrate_disk_cache_if_grown(session_id).await;

        // 2. Zero-clone ETag check under shared read locks (no SQLite lock, no Vec clone!)
        let default_mode = self.settings.read().await.default_mode.clone();
        let approvals_guard = self.pending_approvals.read().await;
        let matching_approvals: Vec<&ApprovalRequest> = approvals_guard
            .values()
            .filter(|a| a.session_id == session_id)
            .collect();

        let live_guard = self.live.read().await;
        let state_ref = live_guard.get(session_id);
        self.apply_live_background_state(&mut summary, state_ref);
        let etag =
            compute_live_session_etag(&summary, state_ref, &matching_approvals, &default_mode);
        if if_none_match.is_some_and(|inm| inm.trim() == etag) {
            return Ok(SessionDetailFetch::NotModified { etag });
        }

        // 3. Modified path: assemble full SessionDetail payload
        let catalog_fallback = self.default_catalog_options(&default_mode).await;
        let (items, config_options, slash_commands, queued_messages) = if let Some(entry) =
            state_ref
        {
            if summary.model.is_none() && entry.cached_model.is_some() {
                summary.model.clone_from(&entry.cached_model);
            }
            let mut items = entry.cached_disk_items.clone();
            if items.is_empty() && !entry.live_items.is_empty() {
                items.clone_from(&entry.live_items);
            } else if !entry.live_items.is_empty() {
                for li in &entry.live_items {
                    if !items
                        .iter()
                        .any(|di| sync::timeline_items_represent_same_event(li, di))
                    {
                        items.push(li.clone());
                    }
                }
            }
            let eff_mode = entry.custom_mode.as_deref().or(Some(default_mode.as_str()));
            let base_opts = if entry.config_options.is_empty() {
                &catalog_fallback
            } else {
                &entry.config_options
            };
            let (parsed_model, parsed_tl) =
                entry.cached_model.as_deref().map_or((None, None), |raw| {
                    parse_transcript_model_against(raw, base_opts)
                });
            let inferred_model = (!entry.user_set_model).then_some(parsed_model).flatten();
            let inferred_tl = (!entry.user_set_thought_level)
                .then_some(parsed_tl)
                .flatten();
            let opts =
                augment_config_options(base_opts, eff_mode, inferred_model.as_deref(), inferred_tl);
            let queued: Vec<QueuedMessage> = entry
                .queued_messages
                .iter()
                .map(QueuedPromptEntry::to_public)
                .collect();
            (items, opts, entry.slash_commands.clone(), queued)
        } else {
            (Vec::new(), catalog_fallback, Vec::new(), Vec::new())
        };
        drop(live_guard);

        let pending_approvals: Vec<ApprovalRequest> =
            matching_approvals.into_iter().cloned().collect();
        drop(approvals_guard);

        Ok(SessionDetailFetch::Modified {
            detail: Box::new(SessionDetail {
                summary,
                items,
                config_options,
                slash_commands,
                pending_approvals,
                queued_messages,
                latest_seq: self.event_bus.latest_seq(),
            }),
            etag,
        })
    }

    // ── Chặng A: Per-Harness Account Management ──────────────────────────────

    async fn ensure_default_provider_accounts(&self) {
        type ProviderAccountSeed<'a> = (
            ProviderKind,
            &'a str,
            &'a str,
            Option<String>,
            Option<&'a str>,
        );
        let mut db = self.state_db.lock().await;
        let existing = db.list_provider_accounts(None).unwrap_or_default();
        let home = dirs::home_dir();
        let seeds: &[ProviderAccountSeed<'_>] = &[
            (
                ProviderKind::Antigravity,
                "acc_agy_default",
                "Mặc định (OS Keyring)",
                None,
                None,
            ),
            (
                ProviderKind::ClaudeCode,
                "acc_cc_default",
                "Mặc định (~/.claude)",
                home.as_ref()
                    .map(|h| h.join(".claude").to_string_lossy().to_string()),
                None,
            ),
            (
                ProviderKind::Codex,
                "acc_cx_default",
                "Mặc định (~/.codex)",
                home.as_ref()
                    .map(|h| h.join(".codex").to_string_lossy().to_string()),
                None,
            ),
            (
                ProviderKind::OpenCode,
                "acc_oc_default",
                "Mặc định (OpenCode)",
                home.as_ref().map(|h| {
                    h.join(".local")
                        .join("share")
                        .join("opencode")
                        .to_string_lossy()
                        .to_string()
                }),
                None,
            ),
            (
                ProviderKind::NekoCore,
                "acc_nk_default",
                "Mặc định (zai)",
                None,
                Some("zai"),
            ),
        ];
        for (prov, id, label, dir, prof) in seeds {
            if !existing.iter().any(|a| a.provider == *prov) {
                let _ = db.upsert_provider_account(
                    id,
                    *prov,
                    label,
                    None,
                    dir.as_deref(),
                    *prof,
                    true,
                    true,
                );
            }
        }
    }

    pub async fn list_provider_accounts(
        &self,
        provider: Option<ProviderKind>,
    ) -> Result<Vec<ProviderAccount>, CoreError> {
        Ok(self
            .state_db
            .lock()
            .await
            .list_provider_accounts(provider)?)
    }

    pub async fn get_provider_account(
        &self,
        id: &str,
    ) -> Result<Option<ProviderAccount>, CoreError> {
        Ok(self.state_db.lock().await.get_provider_account(id)?)
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn upsert_provider_account(
        &self,
        id: &str,
        provider: ProviderKind,
        label: &str,
        email: Option<&str>,
        profile_dir: Option<&str>,
        profile_name: Option<&str>,
        mark_active: bool,
    ) -> Result<ProviderAccount, CoreError> {
        Ok(self.state_db.lock().await.upsert_provider_account(
            id,
            provider,
            label,
            email,
            profile_dir,
            profile_name,
            mark_active,
            false,
        )?)
    }

    pub async fn set_active_provider_account(&self, id: &str) -> Result<bool, CoreError> {
        Ok(self.state_db.lock().await.set_active_provider_account(id)?)
    }

    pub async fn delete_provider_account(&self, id: &str) -> Result<bool, CoreError> {
        Ok(self.state_db.lock().await.delete_provider_account(id)?)
    }

    pub async fn resolve_account_for_session(
        &self,
        provider: ProviderKind,
        explicit_id: Option<&str>,
    ) -> Option<ProviderAccount> {
        let db = self.state_db.lock().await;
        if let Some(id) = explicit_id.map(str::trim).filter(|s| !s.is_empty())
            && let Ok(Some(acc)) = db.get_provider_account(id)
        {
            return Some(acc);
        }
        db.list_provider_accounts(Some(provider))
            .ok()
            .and_then(|list| list.into_iter().find(|a| a.active))
    }

    // ── Chặng B & C: Bus, Gates, and Butler Runtime APIs ─────────────────────

    pub async fn list_all_session_summaries(&self) -> Vec<SessionSummary> {
        let mut out: Vec<SessionSummary> = self.sessions.read().await.values().cloned().collect();
        out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        out
    }

    pub async fn get_session_summary(&self, session_id: &str) -> Option<SessionSummary> {
        self.sessions.read().await.get(session_id).cloned()
    }

    pub async fn session_summary_handoff(&self, session_id: &str) -> Option<serde_json::Value> {
        let summary = self.sessions.read().await.get(session_id)?.clone();
        let live = self.live.read().await;
        let last_assistant = live.get(session_id).and_then(|st| {
            st.live_items
                .iter()
                .rev()
                .chain(st.cached_disk_items.iter().rev())
                .find_map(|item| match &item.payload {
                    gravity_protocol::TimelineItemKind::AssistantMessage { text, .. }
                        if !text.trim().is_empty() =>
                    {
                        Some(text.chars().take(1200).collect::<String>())
                    }
                    _ => None,
                })
        });
        drop(live);
        let diff = match (&summary.worktree_path, &summary.project_path) {
            (Some(wt), Some(base)) => {
                let wt_p = PathBuf::from(wt);
                let base_p = PathBuf::from(base);
                if wt_p.is_dir() && base_p.is_dir() {
                    Some(worktree::inspect_worktree_diff(&wt_p, &base_p))
                } else {
                    None
                }
            }
            _ => None,
        };
        Some(serde_json::json!({
            "session": summary,
            "lastAssistantReply": last_assistant,
            "worktreeDiff": diff,
        }))
    }

    pub async fn record_bus_message(&self, msg: &BusMessage) -> Result<(), CoreError> {
        self.state_db.lock().await.record_bus_message(msg)?;
        Ok(())
    }

    pub async fn list_bus_messages(&self, limit: usize) -> Result<Vec<BusMessage>, CoreError> {
        Ok(self.state_db.lock().await.list_bus_messages(limit)?)
    }

    pub async fn count_recent_hops_between(&self, a: &str, b: &str) -> u32 {
        self.state_db.lock().await.count_recent_hops_between(a, b)
    }

    pub async fn upsert_approval_gate(&self, gate: &ApprovalGate) -> Result<(), CoreError> {
        self.state_db.lock().await.upsert_approval_gate(gate)?;
        Ok(())
    }

    pub async fn get_approval_gate(&self, id: &str) -> Result<Option<ApprovalGate>, CoreError> {
        Ok(self.state_db.lock().await.get_approval_gate(id)?)
    }

    pub async fn list_approval_gates(&self, limit: usize) -> Result<Vec<ApprovalGate>, CoreError> {
        Ok(self.state_db.lock().await.list_approval_gates(limit)?)
    }

    pub async fn get_butler_config(&self) -> ButlerConfig {
        self.state_db.lock().await.get_butler_config()
    }

    pub async fn save_butler_config(&self, cfg: &ButlerConfig) -> Result<(), CoreError> {
        self.state_db.lock().await.save_butler_config(cfg)?;
        // Mirror BUTLER.md and MEMORY.md to ~/.gravity-hub/butler/ so CLI harnesses can inspect them too
        if let Some(home) = dirs::home_dir() {
            let dir = home.join(".gravity-hub").join("butler");
            if std::fs::create_dir_all(&dir).is_ok() {
                let _ = std::fs::write(dir.join("BUTLER.md"), &cfg.instructions_md);
                let _ = std::fs::write(dir.join("MEMORY.md"), &cfg.memory_md);
            }
        }
        Ok(())
    }

    pub async fn list_butler_pings(
        &self,
        include_dismissed: bool,
        limit: usize,
    ) -> Result<Vec<ButlerPing>, CoreError> {
        Ok(self
            .state_db
            .lock()
            .await
            .list_butler_pings(include_dismissed, limit)?)
    }

    pub async fn insert_butler_ping(&self, ping: &ButlerPing) -> Result<(), CoreError> {
        self.state_db.lock().await.insert_butler_ping(ping)?;
        Ok(())
    }

    pub async fn dismiss_butler_ping(&self, id: &str) -> Result<bool, CoreError> {
        Ok(self.state_db.lock().await.dismiss_butler_ping(id)?)
    }

    pub async fn dismiss_all_butler_pings(&self) -> Result<usize, CoreError> {
        Ok(self.state_db.lock().await.dismiss_all_butler_pings()?)
    }

    pub async fn list_butler_recipes(&self) -> Result<Vec<ButlerRecipe>, CoreError> {
        Ok(self.state_db.lock().await.list_butler_recipes()?)
    }

    pub async fn get_butler_recipe(&self, id: &str) -> Result<Option<ButlerRecipe>, CoreError> {
        Ok(self.state_db.lock().await.get_butler_recipe(id)?)
    }

    pub async fn upsert_butler_recipe(&self, recipe: &ButlerRecipe) -> Result<(), CoreError> {
        self.state_db.lock().await.upsert_butler_recipe(recipe)?;
        Ok(())
    }

    pub async fn delete_butler_recipe(&self, id: &str) -> Result<bool, CoreError> {
        Ok(self.state_db.lock().await.delete_butler_recipe(id)?)
    }

    pub async fn ensure_default_butler_recipes(&self) {
        let mut db = self.state_db.lock().await;
        let existing = db.list_butler_recipes().unwrap_or_default();
        if !existing.is_empty() {
            return;
        }
        let now = chrono::Utc::now().to_rfc3339();
        let starters = [
            (
                "rec_progress_digest",
                "Điểm tin tiến độ 5 harness",
                "Kiểm tra toàn bộ phiên đang chạy trên 5 harness, tóm tắt cực gọn việc đã xong và cảnh báo ngay nếu có phiên chờ duyệt hoặc gặp lỗi.",
                30u32,
            ),
            (
                "rec_worktree_audit",
                "Rà soát nhánh Worktree sẵn sàng merge",
                "Kiểm tra các nhánh git worktree do worker tạo, tóm tắt diff chính và nhắc tôi nếu có nhánh đã pass test sẵn sàng duyệt merge.",
                60u32,
            ),
            (
                "rec_fleet_health",
                "Giám sát sức khỏe Đa máy (Fleet)",
                "Kiểm tra tình trạng các laptop trong Fleet và các phiên đang mở; báo ngắn gọn nếu có máy ngắt kết nối hoặc tác vụ chạy quá lâu.",
                45u32,
            ),
        ];
        for (id, title, instruction, interval_mins) in starters {
            let _ = db.upsert_butler_recipe(&ButlerRecipe {
                id: id.to_string(),
                title: title.to_string(),
                instruction: instruction.to_string(),
                interval_mins,
                enabled: false,
                target_node_id: None,
                last_run_at: None,
                next_run_at: None,
                last_status: None,
                created_at: now.clone(),
            });
        }
    }

    /// Poke-inspired background watchdog: detects worker completions, errors, and approval stalls
    /// across all 5 harnesses and creates calm, 1-tap proactive pings without burning LLM tokens.
    /// Also executes user-enabled plain-language Recipes on their configured interval.
    async fn run_butler_proactive_loop(self: Arc<Self>) {
        let mut last_statuses: HashMap<String, RunStatus> = HashMap::new();
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(15));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

        // First tick primes status map without emitting false startup pings
        interval.tick().await;
        {
            let sessions = self.sessions.read().await;
            for (id, s) in sessions.iter() {
                last_statuses.insert(id.clone(), s.status);
            }
        }

        loop {
            interval.tick().await;
            let cfg = self.get_butler_config().await;
            if !cfg.enabled || !cfg.proactive_pings {
                continue;
            }

            // 1. Watch session/worker transitions across all 5 harnesses
            let snapshots: Vec<SessionSummary> =
                self.sessions.read().await.values().cloned().collect();
            for s in snapshots {
                let prev = last_statuses.insert(s.id.clone(), s.status);
                let Some(prev_status) = prev else {
                    continue;
                };
                if prev_status == s.status {
                    continue;
                }
                let is_worker = s.parent_session_id.is_some() || s.worktree_branch.is_some();
                let label = s.role_label.as_deref().unwrap_or(&s.title);
                let now = chrono::Utc::now().to_rfc3339();
                let short_ts = chrono::Utc::now().timestamp_millis();

                if is_worker && prev_status == RunStatus::Running && s.status == RunStatus::Idle {
                    let ping = ButlerPing {
                        id: format!("ping_done_{short_ts}"),
                        kind: "worker_done".to_string(),
                        priority: "normal".to_string(),
                        title: format!("{label} đã hoàn thành ({})", s.provider.short_badge()),
                        body: if s.preview.trim().is_empty() {
                            format!(
                                "Phiên {} trên {} đã dừng và sẵn sàng kiểm tra.",
                                s.title, s.project_name
                            )
                        } else {
                            s.preview.chars().take(140).collect()
                        },
                        session_id: Some(s.id.clone()),
                        gate_id: None,
                        suggested_prompt: Some(format!(
                            "Đọc tóm tắt và diff của worker {} (phiên {}), kiểm tra nhanh rồi báo tôi có nên duyệt merge không.",
                            label, s.id
                        )),
                        dismissed: false,
                        created_at: now,
                    };
                    let _ = self.insert_butler_ping(&ping).await;
                } else if s.status == RunStatus::NeedsApproval {
                    let ping = ButlerPing {
                        id: format!("ping_appr_{short_ts}"),
                        kind: "needs_approval".to_string(),
                        priority: "urgent".to_string(),
                        title: format!("Cần duyệt lệnh: {label}"),
                        body: format!(
                            "{} ({}) đang chờ bạn xác nhận quyền thực thi.",
                            s.project_name,
                            s.provider.display_name()
                        ),
                        session_id: Some(s.id.clone()),
                        gate_id: None,
                        suggested_prompt: None,
                        dismissed: false,
                        created_at: now,
                    };
                    let _ = self.insert_butler_ping(&ping).await;
                } else if is_worker && s.status == RunStatus::Error {
                    let ping = ButlerPing {
                        id: format!("ping_err_{short_ts}"),
                        kind: "worker_error".to_string(),
                        priority: "urgent".to_string(),
                        title: format!("Worker gặp lỗi: {label}"),
                        body: format!(
                            "Phiên {} ({}) kết thúc với trạng thái lỗi.",
                            s.title,
                            s.provider.display_name()
                        ),
                        session_id: Some(s.id.clone()),
                        gate_id: None,
                        suggested_prompt: Some(format!(
                            "Kiểm tra nguyên nhân lỗi của phiên {} và đề xuất phương án khắc phục gọn nhất.",
                            s.id
                        )),
                        dismissed: false,
                        created_at: now,
                    };
                    let _ = self.insert_butler_ping(&ping).await;
                }
            }

            // 2. Check scheduled plain-language Poke Recipes
            let recipes = self.list_butler_recipes().await.unwrap_or_default();
            let now_dt = chrono::Utc::now();
            let now_iso = now_dt.to_rfc3339();
            for mut rec in recipes {
                if !rec.enabled {
                    continue;
                }
                let due = match rec.next_run_at.as_deref() {
                    Some(ts) => chrono::DateTime::parse_from_rfc3339(ts)
                        .map_or(true, |dt| dt.with_timezone(&chrono::Utc) <= now_dt),
                    None => true,
                };
                if !due {
                    continue;
                }
                let next_dt =
                    now_dt + chrono::Duration::minutes(i64::from(rec.interval_mins.max(5)));
                rec.last_run_at = Some(now_iso.clone());
                rec.next_run_at = Some(next_dt.to_rfc3339());
                rec.last_status = Some("triggered".to_string());
                let _ = self.upsert_butler_recipe(&rec).await;

                // Fire into active Butler session if one exists, and emit a calm proactive Poke ping
                if let Some(ref butler_sid) = cfg.butler_session_id {
                    let prompt = format!(
                        "[Tự động theo lịch · {}]\n{}\n(Trả lời ngắn gọn 3-5 gạch đầu dòng kiểu bản tin nhanh.)",
                        rec.title, rec.instruction
                    );
                    let _ = self.send_prompt(butler_sid, prompt, Vec::new()).await;
                }
                let ping = ButlerPing {
                    id: format!("ping_rec_{}_{}", rec.id, now_dt.timestamp_millis()),
                    kind: "recipe_run".to_string(),
                    priority: "info".to_string(),
                    title: format!("Lịch tự động: {}", rec.title),
                    body: rec.instruction.chars().take(140).collect(),
                    session_id: cfg.butler_session_id.clone(),
                    gate_id: None,
                    suggested_prompt: Some(rec.instruction.clone()),
                    dismissed: false,
                    created_at: now_iso.clone(),
                };
                let _ = self.insert_butler_ping(&ping).await;
            }
        }
    }

    pub async fn active_worker_count(&self) -> u32 {
        self.sessions
            .read()
            .await
            .values()
            .filter(|s| {
                s.parent_session_id.is_some()
                    && matches!(s.status, RunStatus::Running | RunStatus::NeedsApproval)
            })
            .count() as u32
    }

    /// Low-latency hook fast-path (<30ms) triggered by Antigravity Desktop hooks
    /// (`PostToolUse` / `PostInvocation` / `Stop`) or right after a Sidecar `agentapi` push.
    pub async fn nudge_desktop_sync(self: &Arc<Self>, conversation_id: Option<&str>) {
        if let Some(cid) = conversation_id.map(str::trim).filter(|s| !s.is_empty())
            && let Some(path) = self
                .vault_roots
                .as_ref()
                .and_then(|r| r.transcript_path(cid))
        {
            self.handle_transcript_delta(cid.to_string(), path).await;
        }
        if self.refresh_sessions_from_vault().await {
            let projects = self.list_projects().await;
            self.event_bus
                .emit(None, HubEventPayload::SessionsUpdated { projects })
                .await;
        }
    }
}
