use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use chrono::Utc;

static NEXT_QUEUE_SEQ: AtomicU64 = AtomicU64::new(1);
use gravity_adapter::AdapterEvent;
use gravity_protocol::{
    ConfigOption, CreateSessionRequest, HubEventPayload, PromptImageAttachment, ProviderKind,
    QueuedMessage, RunStatus, SessionSummary, TimelineItem, TimelineItemKind, WorktreeMode,
};
use gravity_vault::title_quality_score_str;
use tokio::sync::mpsc;
use tracing::{debug, info, warn};

use crate::config::{
    augment_config_options, extract_selected_options, parse_transcript_model_against,
    resolve_session_workspace, select_turbo_allow_option,
};
use crate::{CoreError, HubRuntime, QueuedPromptEntry, SendPromptOutcome};

impl HubRuntime {
    pub async fn create_session(
        self: &Arc<Self>,
        req: CreateSessionRequest,
    ) -> Result<SessionSummary, CoreError> {
        let provider = req.provider.unwrap_or(ProviderKind::Antigravity);
        let resolved_account = self
            .resolve_account_for_session(provider, req.account_id.as_deref())
            .await;
        let adapter = self
            .adapter_for_provider_account(provider, resolved_account.as_ref())
            .await?;

        let (base_cwd_path, norm) = resolve_session_workspace(&req.cwd)?;

        // Smart 3-Mode Workspace Policy (Method B):
        // - Isolated: allocate dedicated git worktree (gracefully falls back to shared if non-Git)
        // - Auto: allocate isolated worktree when spawned as a sub-worker on a Git repo
        // - Shared / ReadOnly: run directly on base workspace
        let requested_wt_mode = req.worktree_mode.unwrap_or(WorktreeMode::Auto);
        let should_isolate = matches!(requested_wt_mode, WorktreeMode::Isolated)
            || (matches!(requested_wt_mode, WorktreeMode::Auto) && req.parent_session_id.is_some());

        let mut wt_alloc = None;
        let effective_cwd = if should_isolate {
            let role_hint = req
                .role_label
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(provider.short_badge());
            match crate::worktree::create_isolated_worktree(&base_cwd_path, role_hint) {
                Ok(alloc) => {
                    info!(
                        "allocated isolated worktree {} (branch {}) for {:?}",
                        alloc.worktree_path.display(),
                        alloc.branch_name,
                        provider
                    );
                    let path = alloc.worktree_path.clone();
                    wt_alloc = Some(alloc);
                    path
                }
                Err(reason) => {
                    debug!("worktree fallback to shared workspace: {reason}");
                    base_cwd_path.clone()
                }
            }
        } else {
            base_cwd_path.clone()
        };

        let has_prompt = req
            .initial_prompt
            .as_deref()
            .is_some_and(|p| !p.trim().is_empty());

        // Official Antigravity Desktop 2-Way Sidecar Fast Path (Single-Writer in Desktop RAM):
        // When creating a new Antigravity chat with an initial text prompt and Desktop Sidecar is
        // online, create it directly inside Antigravity Desktop so it appears live in the PC window.
        if provider == ProviderKind::Antigravity
            && !req.is_butler
            && req.parent_session_id.is_none()
            && req.images.is_empty()
            && !should_isolate
            && has_prompt
            && let Some(ref bridge) = self.desktop_bridge
            && bridge.is_available().await
        {
            let matched_project_id = gravity_vault::discover_registered_projects()
                .into_iter()
                .find(|p| p.group_key == norm.group_key)
                .map(|p| p.id);
            let prompt_text = req.initial_prompt.clone().unwrap_or_default();
            match bridge
                .create_conversation(&prompt_text, matched_project_id.as_deref())
                .await
            {
                Ok(Some(new_id)) => {
                    info!(
                        session_id = %new_id,
                        "created live Antigravity Desktop conversation via official sidecar bridge"
                    );
                    let _ = self.refresh_sessions_from_vault().await;
                    let mut summary =
                        if let Some(existing) = self.sessions.read().await.get(&new_id).cloned() {
                            existing
                        } else {
                            let derived_title = prompt_text
                                .lines()
                                .next()
                                .unwrap_or(&prompt_text)
                                .chars()
                                .take(64)
                                .collect::<String>();
                            let now = Utc::now().to_rfc3339();
                            let s = SessionSummary {
                                id: new_id.clone(),
                                title: if derived_title.trim().is_empty() {
                                    "New Conversation".to_string()
                                } else {
                                    derived_title
                                },
                                preview: prompt_text.chars().take(140).collect(),
                                project_path: Some(norm.display_path.clone()),
                                project_key: norm.group_key.clone(),
                                project_name: norm.project_name.clone(),
                                updated_at: now,
                                status: RunStatus::Running,
                                step_count: 1,
                                is_live_attached: false,
                                resumable: true,
                                origin: gravity_protocol::SessionOrigin::AntigravityApp,
                                provider: ProviderKind::Antigravity,
                                model: req.model.clone(),
                                mode: req.mode.clone(),
                                thought_level: req.thought_level.clone(),
                                context_used: None,
                                context_limit: None,
                                has_background_tasks: false,
                                background_tasks: Vec::new(),
                                is_butler: false,
                                role_label: None,
                                worktree_path: None,
                                worktree_branch: None,
                                parent_session_id: None,
                                account_id: None,
                                account_label: None,
                            };
                            self.sessions
                                .write()
                                .await
                                .insert(new_id.clone(), s.clone());
                            s
                        };
                    summary.status = RunStatus::Running;
                    let projects = self.list_projects().await;
                    self.event_bus
                        .emit(None, HubEventPayload::SessionsUpdated { projects })
                        .await;
                    let rt_nudge = Arc::clone(self);
                    let cid_nudge = new_id.clone();
                    tokio::spawn(async move {
                        for delay_ms in [350_u64, 1200_u64, 2500_u64] {
                            tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
                            rt_nudge.nudge_desktop_sync(Some(&cid_nudge)).await;
                        }
                    });
                    return Ok(summary);
                }
                Ok(None) => {
                    warn!(
                        "desktop bridge created conversation without returning ID; falling back to agy acp"
                    );
                }
                Err(err) => {
                    warn!("desktop bridge create_conversation fallback to agy acp: {err}");
                }
            }
        }

        let handle = adapter.create_session(&effective_cwd).await?;

        // Inject per-harness account isolation env + Cross-Harness Bus env + CARGO_TARGET_DIR
        let mut launch_env: HashMap<String, String> = self.bus_env.clone();
        launch_env.insert("GRAVITY_SESSION_ID".to_string(), handle.session_id.clone());
        if let Some(ref alloc) = wt_alloc
            && let Some(ref target_dir) = alloc.cargo_target_dir
        {
            launch_env.insert(
                "CARGO_TARGET_DIR".to_string(),
                target_dir.to_string_lossy().to_string(),
            );
        }
        if let Some(ref acc) = resolved_account
            && !acc.is_default
        {
            match provider {
                ProviderKind::ClaudeCode => {
                    if let Some(ref dir) = acc.profile_dir {
                        let _ = std::fs::create_dir_all(dir);
                        launch_env.insert("CLAUDE_CONFIG_DIR".to_string(), dir.clone());
                    }
                }
                ProviderKind::Codex => {
                    if let Some(ref dir) = acc.profile_dir {
                        let _ = std::fs::create_dir_all(dir);
                        launch_env.insert("CODEX_HOME".to_string(), dir.clone());
                    }
                }
                ProviderKind::OpenCode => {
                    if let Some(ref dir) = acc.profile_dir {
                        let data_d = PathBuf::from(dir).join("data");
                        let cfg_d = PathBuf::from(dir).join("config");
                        let _ = std::fs::create_dir_all(&data_d);
                        let _ = std::fs::create_dir_all(&cfg_d);
                        launch_env.insert(
                            "XDG_DATA_HOME".to_string(),
                            data_d.to_string_lossy().to_string(),
                        );
                        launch_env.insert(
                            "XDG_CONFIG_HOME".to_string(),
                            cfg_d.to_string_lossy().to_string(),
                        );
                    }
                }
                ProviderKind::NekoCore => {
                    if let Some(ref prof) = acc.profile_name {
                        launch_env.insert("NEKO_PROFILE".to_string(), prof.clone());
                    }
                }
                ProviderKind::Antigravity => {}
            }
        }
        let _ = adapter
            .configure_session_env(&handle.session_id, launch_env)
            .await;

        let now = Utc::now().to_rfc3339();
        let default_mode = self.settings.read().await.default_mode.clone();
        let requested_mode = req.mode.as_deref().unwrap_or(default_mode.as_str());

        let (model, mode, thought_level) = extract_selected_options(&handle.config_options);

        let mut summary = SessionSummary {
            id: handle.session_id.clone(),
            provider,
            origin: provider.default_origin(),
            title: if req.is_butler {
                "Quản gia GravityHub".to_string()
            } else if let Some(ref role) = req.role_label {
                format!("{role} · {}", provider.display_name())
            } else {
                "New Conversation".to_string()
            },
            preview: req.initial_prompt.clone().unwrap_or_default(),
            project_path: Some(norm.display_path.clone()),
            project_key: norm.group_key.clone(),
            project_name: norm.project_name.clone(),
            status: RunStatus::Idle,
            step_count: 0,
            updated_at: now,
            model,
            mode,
            thought_level,
            context_used: Some(0),
            context_limit: Some(1_048_576),
            resumable: true,
            is_live_attached: true,
            has_background_tasks: false,
            background_tasks: Vec::new(),
            account_id: resolved_account.as_ref().map(|a| a.id.clone()),
            account_label: resolved_account.as_ref().map(|a| a.label.clone()),
            worktree_path: wt_alloc
                .as_ref()
                .map(|w| w.worktree_path.to_string_lossy().to_string()),
            worktree_branch: wt_alloc.as_ref().map(|w| w.branch_name.clone()),
            parent_session_id: req.parent_session_id.clone(),
            role_label: req.role_label.clone(),
            is_butler: req.is_butler,
        };

        self.sessions
            .write()
            .await
            .insert(summary.id.clone(), summary.clone());

        if provider == ProviderKind::Antigravity {
            self.record_live_session_metadata(
                &handle.config_options,
                &handle.available_models,
                handle.account_tier.as_ref(),
            )
            .await;
        }
        {
            let mut live_map = self.live.write().await;
            let state = live_map.entry(summary.id.clone()).or_default();
            state.attached_in_acp = true;
            state.disk_cache_loaded = provider != ProviderKind::Antigravity;
            state.config_options.clone_from(&handle.config_options);
        }

        if let Some(ref m) = req.model
            && !m.trim().is_empty()
        {
            let _ = self.set_config_option(&summary.id, "model", m).await;
        }
        if let Some(ref tl) = req.thought_level
            && !tl.trim().is_empty()
        {
            let _ = self
                .set_config_option(&summary.id, "thought_level", tl)
                .await;
        }
        if !requested_mode.trim().is_empty() {
            let _ = self
                .set_config_option(&summary.id, "mode", requested_mode)
                .await;
        }

        if let Some(updated) = self.sessions.read().await.get(&summary.id).cloned() {
            summary = updated;
        }

        let _ = self.state_db.lock().await.pin_project(
            &norm.group_key,
            &norm.display_path,
            &norm.project_name,
        );
        self.record_pinned_in_memory(&norm.group_key, &norm.display_path, &norm.project_name)
            .await;

        let projects = self.list_projects().await;
        self.event_bus
            .emit(None, HubEventPayload::SessionsUpdated { projects })
            .await;

        if provider != ProviderKind::Antigravity {
            if !req.is_butler
                && let Some(prompt_title) = req
                    .initial_prompt
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
            {
                let derived = prompt_title
                    .lines()
                    .next()
                    .unwrap_or(prompt_title)
                    .chars()
                    .take(64)
                    .collect::<String>();
                if !derived.is_empty() {
                    summary.title = derived;
                    if let Some(s) = self.sessions.write().await.get_mut(&summary.id) {
                        s.title.clone_from(&summary.title);
                    }
                }
            }
            let _ = self
                .state_db
                .lock()
                .await
                .save_harness_session(&summary, &[]);
        }

        let has_prompt = req
            .initial_prompt
            .as_deref()
            .is_some_and(|p| !p.trim().is_empty());
        if has_prompt || !req.images.is_empty() {
            let prompt_text = req.initial_prompt.unwrap_or_default();
            self.send_prompt(&summary.id, prompt_text, req.images)
                .await?;
        }

        Ok(summary)
    }

    pub async fn ensure_attached(&self, session_id: &str) -> Result<Vec<ConfigOption>, CoreError> {
        let default_mode = self.settings.read().await.default_mode.clone();
        {
            let live_map = self.live.read().await;
            if let Some(state) = live_map.get(session_id)
                && state.attached_in_acp
            {
                let eff_mode = state.custom_mode.as_deref().or(Some(default_mode.as_str()));
                let (parsed_model, parsed_tl) =
                    state.cached_model.as_deref().map_or((None, None), |raw| {
                        parse_transcript_model_against(raw, &state.config_options)
                    });
                let inferred_model = (!state.user_set_model).then_some(parsed_model).flatten();
                let inferred_tl = (!state.user_set_thought_level)
                    .then_some(parsed_tl)
                    .flatten();
                return Ok(augment_config_options(
                    &state.config_options,
                    eff_mode,
                    inferred_model.as_deref(),
                    inferred_tl,
                ));
            }
        }

        let adapter = self.adapter_for_session(session_id).await?;

        let cwd_path = {
            let sessions = self.sessions.read().await;
            let summary = sessions
                .get(session_id)
                .ok_or_else(|| CoreError::SessionNotFound(session_id.to_string()))?;
            summary
                .project_path
                .as_deref()
                .map(PathBuf::from)
                .filter(|p| p.is_dir())
                .or_else(dirs::home_dir)
                .unwrap_or_else(|| PathBuf::from("."))
        };

        let handle = match adapter.resume_session(session_id, &cwd_path).await {
            Ok(h) => h,
            Err(primary_err) => {
                if let Some(alt) = self.alternate_adapter_for_session(&adapter) {
                    match alt.resume_session(session_id, &cwd_path).await {
                        Ok(h) => h,
                        Err(_) => return Err(primary_err.into()),
                    }
                } else {
                    return Err(primary_err.into());
                }
            }
        };
        self.record_live_session_metadata(
            &handle.config_options,
            &handle.available_models,
            handle.account_tier.as_ref(),
        )
        .await;
        let (custom_mode, inferred_model, inferred_tl) = {
            let mut live_map = self.live.write().await;
            let state = live_map.entry(session_id.to_string()).or_default();
            state.attached_in_acp = true;
            state.config_options.clone_from(&handle.config_options);
            if state.custom_mode.is_none() && !default_mode.trim().is_empty() {
                state.custom_mode = Some(default_mode.clone());
            }
            let (pm, pt) = state.cached_model.as_deref().map_or((None, None), |raw| {
                parse_transcript_model_against(raw, &handle.config_options)
            });
            let m = (!state.user_set_model).then_some(pm).flatten();
            let tl = (!state.user_set_thought_level).then_some(pt).flatten();
            (state.custom_mode.clone(), m, tl)
        };

        let augmented = augment_config_options(
            &handle.config_options,
            custom_mode.as_deref(),
            inferred_model.as_deref(),
            inferred_tl,
        );
        self.apply_selected_options_to_summary(session_id, &augmented, true)
            .await;

        self.event_bus
            .emit(
                Some(session_id.to_string()),
                HubEventPayload::ConfigOptionsUpdated {
                    options: augmented.clone(),
                },
            )
            .await;

        Ok(augmented)
    }

    pub async fn send_prompt(
        self: &Arc<Self>,
        session_id: &str,
        text: String,
        images: Vec<PromptImageAttachment>,
    ) -> Result<(), CoreError> {
        self.send_prompt_with_display(session_id, text.clone(), text, images)
            .await
    }

    pub async fn queued_messages_for_session(&self, session_id: &str) -> Vec<QueuedMessage> {
        let live_map = self.live.read().await;
        live_map
            .get(session_id)
            .map(|st| {
                st.queued_messages
                    .iter()
                    .map(QueuedPromptEntry::to_public)
                    .collect()
            })
            .unwrap_or_default()
    }

    async fn emit_queue_snapshot(&self, session_id: &str) -> Vec<QueuedMessage> {
        let entries: Vec<QueuedPromptEntry> = {
            let live_map = self.live.read().await;
            live_map
                .get(session_id)
                .map(|st| st.queued_messages.iter().cloned().collect())
                .unwrap_or_default()
        };
        if let Err(err) = self
            .state_db
            .lock()
            .await
            .replace_session_queue(session_id, &entries)
        {
            warn!("failed to persist queued prompts for {session_id}: {err}");
        }
        let snapshot: Vec<QueuedMessage> =
            entries.iter().map(QueuedPromptEntry::to_public).collect();
        self.event_bus
            .emit(
                Some(session_id.to_string()),
                HubEventPayload::QueueUpdated {
                    queued_messages: snapshot.clone(),
                },
            )
            .await;
        snapshot
    }

    /// Sends immediately if the session is idle, or enqueues cleanly if the session is currently
    /// running (either on `NekoHub` ACP or externally in Antigravity Desktop) so turns never collide.
    pub async fn send_or_queue_prompt(
        self: &Arc<Self>,
        session_id: &str,
        text: String,
        images: Vec<PromptImageAttachment>,
    ) -> Result<SendPromptOutcome, CoreError> {
        let is_busy = {
            let summary_busy = self.sessions.read().await.get(session_id).is_some_and(|s| {
                matches!(
                    s.status,
                    RunStatus::Running | RunStatus::NeedsApproval | RunStatus::Cancelling
                )
            });
            let live_busy = self
                .live
                .read()
                .await
                .get(session_id)
                .is_some_and(|st| st.in_flight_acp_turn || !st.queued_messages.is_empty());
            summary_busy || live_busy
        };

        if !is_busy {
            self.send_prompt_with_display(session_id, text.clone(), text, images)
                .await?;
            return Ok(SendPromptOutcome::Sent);
        }

        if !self.sessions.read().await.contains_key(session_id) {
            return Err(CoreError::SessionNotFound(session_id.to_string()));
        }

        let seq = NEXT_QUEUE_SEQ.fetch_add(1, Ordering::Relaxed);
        let entry = QueuedPromptEntry {
            id: format!("q-{}-{seq}", Utc::now().timestamp_millis()),
            adapter_text: text.clone(),
            display_text: text,
            images,
            created_at: Utc::now().to_rfc3339(),
        };
        {
            let mut live_map = self.live.write().await;
            let state = live_map.entry(session_id.to_string()).or_default();
            state.queued_messages.push_back(entry);
        }
        let snapshot = self.emit_queue_snapshot(session_id).await;
        Ok(SendPromptOutcome::Queued(snapshot))
    }

    pub async fn update_queued_message(
        &self,
        session_id: &str,
        queue_id: &str,
        new_text: String,
    ) -> Result<Vec<QueuedMessage>, CoreError> {
        let trimmed = new_text.trim().to_string();
        if trimmed.is_empty() {
            return self.remove_queued_message(session_id, queue_id).await;
        }
        {
            let mut live_map = self.live.write().await;
            if let Some(st) = live_map.get_mut(session_id)
                && let Some(item) = st.queued_messages.iter_mut().find(|q| q.id == queue_id)
            {
                item.adapter_text.clone_from(&trimmed);
                item.display_text = trimmed;
            }
        }
        Ok(self.emit_queue_snapshot(session_id).await)
    }

    pub async fn remove_queued_message(
        &self,
        session_id: &str,
        queue_id: &str,
    ) -> Result<Vec<QueuedMessage>, CoreError> {
        {
            let mut live_map = self.live.write().await;
            if let Some(st) = live_map.get_mut(session_id) {
                st.queued_messages.retain(|q| q.id != queue_id);
            }
        }
        Ok(self.emit_queue_snapshot(session_id).await)
    }

    pub async fn move_queued_message(
        &self,
        session_id: &str,
        queue_id: &str,
        direction: &str,
    ) -> Result<Vec<QueuedMessage>, CoreError> {
        {
            let mut live_map = self.live.write().await;
            if let Some(st) = live_map.get_mut(session_id)
                && let Some(pos) = st.queued_messages.iter().position(|q| q.id == queue_id)
            {
                let target = match direction {
                    "up" if pos > 0 => Some(pos - 1),
                    "down" if pos + 1 < st.queued_messages.len() => Some(pos + 1),
                    _ => None,
                };
                if let Some(next_pos) = target {
                    st.queued_messages.swap(pos, next_pos);
                }
            }
        }
        Ok(self.emit_queue_snapshot(session_id).await)
    }

    /// Promotes a queued message to run immediately. If a `NekoHub` ACP turn is currently active,
    /// cancels it so the turn-finished drain dispatches this item next; otherwise fires immediately.
    pub async fn send_queued_now(
        self: &Arc<Self>,
        session_id: &str,
        queue_id: &str,
    ) -> Result<Vec<QueuedMessage>, CoreError> {
        let in_flight = self
            .live
            .read()
            .await
            .get(session_id)
            .is_some_and(|st| st.in_flight_acp_turn);

        if in_flight {
            {
                let mut live_map = self.live.write().await;
                if let Some(st) = live_map.get_mut(session_id)
                    && let Some(pos) = st.queued_messages.iter().position(|q| q.id == queue_id)
                    && let Some(item) = st.queued_messages.remove(pos)
                {
                    st.queued_messages.push_front(item);
                }
            }
            let snapshot = self.emit_queue_snapshot(session_id).await;
            let _ = self.cancel_turn(session_id).await;
            return Ok(snapshot);
        }

        let popped = {
            let mut live_map = self.live.write().await;
            live_map.get_mut(session_id).and_then(|st| {
                st.queued_messages
                    .iter()
                    .position(|q| q.id == queue_id)
                    .and_then(|pos| st.queued_messages.remove(pos))
            })
        };
        let snapshot = self.emit_queue_snapshot(session_id).await;
        if let Some(entry) = popped {
            self.send_prompt_with_display(
                session_id,
                entry.adapter_text,
                entry.display_text,
                entry.images,
            )
            .await?;
        }
        Ok(snapshot)
    }

    pub(crate) fn drain_next_queued_prompt<'a>(
        self: &'a Arc<Self>,
        session_id: &'a str,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + 'a>> {
        Box::pin(async move {
            let next_entry = {
                let summary_busy = self.sessions.read().await.get(session_id).is_some_and(|s| {
                    matches!(
                        s.status,
                        RunStatus::Running | RunStatus::NeedsApproval | RunStatus::Cancelling
                    )
                });
                let mut live_map = self.live.write().await;
                let Some(st) = live_map.get_mut(session_id) else {
                    return;
                };
                if summary_busy || st.in_flight_acp_turn {
                    return;
                }
                st.queued_messages.pop_front()
            };

            let Some(entry) = next_entry else {
                return;
            };
            let _ = self.emit_queue_snapshot(session_id).await;
            if let Err(err) = self
                .send_prompt_with_display(
                    session_id,
                    entry.adapter_text.clone(),
                    entry.display_text.clone(),
                    entry.images.clone(),
                )
                .await
            {
                warn!("failed to dispatch queued prompt for {session_id}: {err}");
                // Put it back at the front so the user never loses their queued prompt on transient errors.
                {
                    let mut live_map = self.live.write().await;
                    let st = live_map.entry(session_id.to_string()).or_default();
                    st.queued_messages.push_front(entry);
                }
                let _ = self.emit_queue_snapshot(session_id).await;
            }
        })
    }

    /// Routes follow-up text prompts directly into Antigravity Desktop when opt-in Localhost CDP
    /// (`--remote-debugging-port=9222`) is active on this machine (100% genuine `USER_EXPLICIT`
    /// turn inside Desktop RAM + `SQLite` DB!), or when `NEKOHUB_SIDECAR_FOLLOWUP=1` is opted in.
    ///
    /// Otherwise (or if Desktop is closed / viewing a different thread), falls back smoothly to
    /// durable `agy acp` with zero message loss.
    async fn try_send_via_desktop_bridge(
        self: &Arc<Self>,
        session_id: &str,
        adapter_text: &str,
        display_text: &str,
        images: &[PromptImageAttachment],
    ) -> bool {
        let Some(ref bridge) = self.desktop_bridge else {
            return false;
        };
        if !images.is_empty() || adapter_text.trim().is_empty() {
            return false;
        }
        let session_meta = {
            let sessions = self.sessions.read().await;
            sessions.get(session_id).and_then(|s| {
                (s.provider == ProviderKind::Antigravity
                    && !s.is_butler
                    && s.parent_session_id.is_none())
                .then(|| s.title.clone())
            })
        };
        let Some(session_title) = session_meta else {
            return false;
        };
        let has_in_flight_acp = self
            .live
            .read()
            .await
            .get(session_id)
            .is_some_and(|st| st.in_flight_acp_turn);
        if has_in_flight_acp {
            return false;
        }

        let sidecar_opt_in = std::env::var("NEKOHUB_SIDECAR_FOLLOWUP")
            .ok()
            .is_some_and(|v| matches!(v.trim(), "1" | "true" | "TRUE" | "yes"));
        let can_use_cdp = bridge.is_cdp_available().await;
        if !(can_use_cdp || (sidecar_opt_in && bridge.is_available().await)) {
            return false;
        }

        match bridge
            .send_message(session_id, Some(&session_title), adapter_text)
            .await
        {
            Ok(()) => {
                info!(
                    session_id,
                    "dispatched live prompt into Antigravity Desktop RAM via official sidecar bridge"
                );
                let user_item = {
                    let mut live_map = self.live.write().await;
                    let state = live_map.entry(session_id.to_string()).or_default();
                    let step = state.next_step_index;
                    state.next_step_index += 1;
                    state.desktop_dispatch_at = Some(std::time::Instant::now());
                    state.stream_text_buf.clear();
                    state.stream_thought_buf.clear();
                    let item = TimelineItem {
                        id: format!("desktop-{step}-user"),
                        step_index: step,
                        timestamp: Utc::now().to_rfc3339(),
                        payload: TimelineItemKind::UserMessage {
                            text: display_text.to_string(),
                            images: Vec::new(),
                        },
                    };
                    state.live_items.push(item.clone());
                    item
                };

                {
                    let mut sessions = self.sessions.write().await;
                    if let Some(s) = sessions.get_mut(session_id) {
                        s.status = RunStatus::Running;
                        s.updated_at = Utc::now().to_rfc3339();
                        s.preview = display_text.chars().take(140).collect();
                    }
                }

                self.event_bus
                    .emit(
                        Some(session_id.to_string()),
                        HubEventPayload::TimelineAppended { item: user_item },
                    )
                    .await;
                self.event_bus
                    .emit(
                        Some(session_id.to_string()),
                        HubEventPayload::SessionStatusChanged {
                            status: RunStatus::Running,
                            title: None,
                        },
                    )
                    .await;

                let rt_nudge = Arc::clone(self);
                let sid_nudge = session_id.to_string();
                tokio::spawn(async move {
                    for delay_ms in [300_u64, 1000_u64, 2200_u64] {
                        tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
                        rt_nudge.nudge_desktop_sync(Some(&sid_nudge)).await;
                    }
                });
                true
            }
            Err(err) => {
                warn!(
                    session_id,
                    "desktop bridge send_message fallback to agy acp: {err}"
                );
                false
            }
        }
    }

    /// Sends `adapter_text` (which may include hidden Chief-of-Staff system brief / live state)
    /// to the underlying harness while recording only clean `display_text` in the user's visible timeline.
    pub async fn send_prompt_with_display(
        self: &Arc<Self>,
        session_id: &str,
        adapter_text: String,
        display_text: String,
        images: Vec<PromptImageAttachment>,
    ) -> Result<(), CoreError> {
        if self
            .try_send_via_desktop_bridge(session_id, &adapter_text, &display_text, &images)
            .await
        {
            return Ok(());
        }

        self.ensure_attached(session_id).await?;
        let adapter = self.adapter_for_session(session_id).await?;

        let user_item = {
            let mut live_map = self.live.write().await;
            let state = live_map.entry(session_id.to_string()).or_default();
            state.in_flight_acp_turn = true;
            let step = state.next_step_index;
            state.next_step_index += 1;
            state.stream_text_buf.clear();
            state.stream_thought_buf.clear();
            let image_urls: Vec<String> = images
                .iter()
                .map(|img| format!("data:{};base64,{}", img.mime_type, img.data_base64))
                .collect();
            let item = TimelineItem {
                id: format!("live-{step}-user"),
                step_index: step,
                timestamp: Utc::now().to_rfc3339(),
                payload: TimelineItemKind::UserMessage {
                    text: display_text.clone(),
                    images: image_urls,
                },
            };
            state.live_items.push(item.clone());
            item
        };

        {
            let mut sessions = self.sessions.write().await;
            if let Some(s) = sessions.get_mut(session_id) {
                s.status = RunStatus::Running;
                s.updated_at = Utc::now().to_rfc3339();
                s.preview = display_text.chars().take(140).collect();
            }
        }

        self.event_bus
            .emit(
                Some(session_id.to_string()),
                HubEventPayload::TimelineAppended { item: user_item },
            )
            .await;
        self.event_bus
            .emit(
                Some(session_id.to_string()),
                HubEventPayload::SessionStatusChanged {
                    status: RunStatus::Running,
                    title: None,
                },
            )
            .await;

        let rt = Arc::clone(self);
        let sid = session_id.to_string();
        let text = adapter_text;
        tokio::spawn(async move {
            let mut result = adapter.send_prompt(&sid, &text, &images).await;
            if let Err(ref err) = result {
                let err_lower = err.to_string().to_ascii_lowercase();
                let is_missing_session = err_lower.contains("trajectory not found")
                    || err_lower.contains("session not found")
                    || err_lower.contains("conversation not found");
                if is_missing_session {
                    // Clear stale attach bit and try re-attaching on current or alternate engine
                    if let Some(state) = rt.live.write().await.get_mut(&sid) {
                        state.attached_in_acp = false;
                    }
                    let cwd_path = {
                        rt.sessions
                            .read()
                            .await
                            .get(&sid)
                            .and_then(|s| s.project_path.as_deref())
                            .map(PathBuf::from)
                            .filter(|p| p.is_dir())
                            .or_else(dirs::home_dir)
                            .unwrap_or_else(|| PathBuf::from("."))
                    };
                    if adapter.resume_session(&sid, &cwd_path).await.is_ok() {
                        if let Some(state) = rt.live.write().await.get_mut(&sid) {
                            state.attached_in_acp = true;
                        }
                        result = adapter.send_prompt(&sid, &text, &images).await;
                    } else if let Some(alt) = rt.alternate_adapter_for_session(&adapter)
                        && alt.resume_session(&sid, &cwd_path).await.is_ok()
                    {
                        if let Some(state) = rt.live.write().await.get_mut(&sid) {
                            state.attached_in_acp = true;
                        }
                        result = alt.send_prompt(&sid, &text, &images).await;
                    }
                }
            }
            match result {
                Ok((stop_reason, usage)) => {
                    // Hydrate persisted Vault transcript BEFORE materializing live ACP buffers so
                    // multi-step turns already flushed to disk never produce duplicate `live-*` copies.
                    rt.hydrate_disk_cache_if_grown(&sid).await;

                    let final_items = {
                        let mut live_map = rt.live.write().await;
                        let state = live_map.entry(sid.clone()).or_default();
                        state.in_flight_acp_turn = false;
                        let mut produced = Vec::new();
                        if !state.stream_thought_buf.trim().is_empty() {
                            let step = state.next_step_index;
                            state.next_step_index += 1;
                            let item = TimelineItem {
                                id: format!("live-{step}-think"),
                                step_index: step,
                                timestamp: Utc::now().to_rfc3339(),
                                payload: TimelineItemKind::Thinking {
                                    text: std::mem::take(&mut state.stream_thought_buf),
                                },
                            };
                            let already_on_disk = crate::sync::live_item_covered_by_disk(
                                &item,
                                &state.cached_disk_items,
                            );
                            if !already_on_disk {
                                state.live_items.push(item.clone());
                                produced.push(item);
                            }
                        }
                        if !state.stream_text_buf.trim().is_empty() {
                            let step = state.next_step_index;
                            state.next_step_index += 1;
                            let model = rt
                                .sessions
                                .read()
                                .await
                                .get(&sid)
                                .and_then(|s| s.model.clone());
                            let item = TimelineItem {
                                id: format!("live-{step}-asst"),
                                step_index: step,
                                timestamp: Utc::now().to_rfc3339(),
                                payload: TimelineItemKind::AssistantMessage {
                                    text: std::mem::take(&mut state.stream_text_buf),
                                    model,
                                    usage: usage.clone(),
                                },
                            };
                            let already_on_disk = crate::sync::live_item_covered_by_disk(
                                &item,
                                &state.cached_disk_items,
                            );
                            if !already_on_disk {
                                state.live_items.push(item.clone());
                                produced.push(item);
                            }
                        }
                        crate::sync::prune_reconciled_live_items(
                            &mut state.live_items,
                            &state.cached_disk_items,
                            false,
                        );
                        produced
                    };

                    for item in final_items {
                        rt.event_bus
                            .emit(
                                Some(sid.clone()),
                                HubEventPayload::TimelineAppended { item },
                            )
                            .await;
                    }

                    {
                        let mut sessions = rt.sessions.write().await;
                        if let Some(s) = sessions.get_mut(&sid) {
                            s.status = RunStatus::Idle;
                            s.updated_at = Utc::now().to_rfc3339();
                        }
                    }

                    // Persist non-Antigravity harness sessions (Claude Code, Codex, OpenCode, NekoCore)
                    if let Some(s) = rt.sessions.read().await.get(&sid).cloned()
                        && s.provider != ProviderKind::Antigravity
                    {
                        let items = rt
                            .live
                            .read()
                            .await
                            .get(&sid)
                            .map(|st| st.live_items.clone())
                            .unwrap_or_default();
                        let _ = rt.state_db.lock().await.save_harness_session(&s, &items);
                    }

                    rt.event_bus
                        .emit(
                            Some(sid.clone()),
                            HubEventPayload::TurnFinished { stop_reason, usage },
                        )
                        .await;
                    rt.event_bus
                        .emit(
                            Some(sid.clone()),
                            HubEventPayload::SessionStatusChanged {
                                status: RunStatus::Idle,
                                title: None,
                            },
                        )
                        .await;
                    tokio::spawn(async move {
                        rt.drain_next_queued_prompt(&sid).await;
                    });
                }
                Err(err) => {
                    warn!("prompt failed for {sid}: {err}");
                    let raw_err = err.to_string();
                    let lower_err = raw_err.to_ascii_lowercase();
                    let is_missing_session = lower_err.contains("trajectory not found")
                        || lower_err.contains("session not found")
                        || lower_err.contains("conversation not found");
                    let friendly_msg = if is_missing_session {
                        "Không tìm thấy dữ liệu hội thoại này trên máy chủ (có thể phiên đã bị xóa hoặc đang bị khóa). Hãy đồng bộ lại hoặc mở Hội thoại mới.".to_string()
                    } else {
                        extract_clean_error_message(&raw_err)
                    };
                    let err_notice = {
                        let mut live_map = rt.live.write().await;
                        let state = live_map.entry(sid.clone()).or_default();
                        state.in_flight_acp_turn = false;
                        if is_missing_session {
                            state.attached_in_acp = false;
                        }
                        let step = state.next_step_index;
                        state.next_step_index += 1;
                        let item = TimelineItem {
                            id: format!("live-{step}-err"),
                            step_index: step,
                            timestamp: Utc::now().to_rfc3339(),
                            payload: TimelineItemKind::Notice {
                                level: gravity_protocol::NoticeLevel::Error,
                                text: friendly_msg.clone(),
                            },
                        };
                        state.live_items.push(item.clone());
                        item
                    };
                    {
                        let mut sessions = rt.sessions.write().await;
                        if let Some(s) = sessions.get_mut(&sid) {
                            s.status = RunStatus::Error;
                            s.updated_at = Utc::now().to_rfc3339();
                        }
                    }
                    if let Some(s) = rt.sessions.read().await.get(&sid).cloned()
                        && s.provider != ProviderKind::Antigravity
                    {
                        let items = rt
                            .live
                            .read()
                            .await
                            .get(&sid)
                            .map(|st| st.live_items.clone())
                            .unwrap_or_default();
                        let _ = rt.state_db.lock().await.save_harness_session(&s, &items);
                    }
                    rt.event_bus
                        .emit(
                            Some(sid.clone()),
                            HubEventPayload::TimelineAppended { item: err_notice },
                        )
                        .await;
                    rt.event_bus
                        .emit(
                            Some(sid.clone()),
                            HubEventPayload::Error {
                                message: friendly_msg,
                            },
                        )
                        .await;
                    rt.event_bus
                        .emit(
                            Some(sid.clone()),
                            HubEventPayload::SessionStatusChanged {
                                status: RunStatus::Error,
                                title: None,
                            },
                        )
                        .await;
                }
            }
        });

        Ok(())
    }

    pub async fn cancel_turn(self: &Arc<Self>, session_id: &str) -> Result<(), CoreError> {
        let (provider, title) = {
            let sessions = self.sessions.read().await;
            let s = sessions
                .get(session_id)
                .ok_or_else(|| CoreError::SessionNotFound(session_id.to_string()))?;
            (s.provider, s.title.clone())
        };
        let in_flight_acp = {
            let mut live_map = self.live.write().await;
            let st = live_map.entry(session_id.to_string()).or_default();
            st.desktop_dispatch_at = None;
            st.in_flight_acp_turn
        };

        let mut cancelled_any = false;
        let mut desktop_already_idle = false;

        if provider == ProviderKind::Antigravity
            && let Some(ref bridge) = self.desktop_bridge
            && bridge.is_cdp_available().await
        {
            match bridge.cancel_turn(session_id, Some(&title)).await {
                Ok(method) => {
                    info!(
                        session_id,
                        method = %method,
                        "cancelled Antigravity Desktop turn via localhost CDP"
                    );
                    cancelled_any = true;
                    if method == "already_idle" {
                        desktop_already_idle = true;
                    }
                }
                Err(err) => {
                    warn!(session_id, "desktop CDP cancel_turn fallback: {err}");
                }
            }
        }

        if in_flight_acp || !cancelled_any || provider != ProviderKind::Antigravity {
            if let Ok(adapter) = self.adapter_for_session(session_id).await {
                let _ = adapter.cancel_turn(session_id).await;
            } else if !cancelled_any {
                return Err(CoreError::AdapterUnavailable(
                    "adapter not available".into(),
                ));
            }
        }

        let next_status = if desktop_already_idle && !in_flight_acp {
            RunStatus::Idle
        } else {
            RunStatus::Cancelling
        };
        {
            let mut sessions = self.sessions.write().await;
            if let Some(s) = sessions.get_mut(session_id) {
                s.status = next_status;
            }
        }
        self.event_bus
            .emit(
                Some(session_id.to_string()),
                HubEventPayload::SessionStatusChanged {
                    status: next_status,
                    title: None,
                },
            )
            .await;

        if provider == ProviderKind::Antigravity {
            let rt_nudge = Arc::clone(self);
            let sid_nudge = session_id.to_string();
            tokio::spawn(async move {
                for delay_ms in [250_u64, 800_u64, 1600_u64, 3000_u64] {
                    tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
                    rt_nudge.nudge_desktop_sync(Some(&sid_nudge)).await;
                }
            });
        }
        Ok(())
    }

    pub async fn set_config_option(
        &self,
        session_id: &str,
        config_id: &str,
        value: &str,
    ) -> Result<Vec<ConfigOption>, CoreError> {
        self.ensure_attached(session_id).await?;
        let adapter = self.adapter_for_session(session_id).await?;

        let custom_mode_choice = if config_id == "mode" {
            match value {
                "turbo" => Some(("auto", Some("turbo".to_string()))),
                "request-review" => Some(("default", Some("request-review".to_string()))),
                other => Some((other, None)),
            }
        } else {
            None
        };
        let acp_value = custom_mode_choice
            .as_ref()
            .map_or(value, |(mapped, _)| *mapped);

        let options = adapter
            .set_config_option(session_id, config_id, acp_value)
            .await?;
        self.record_live_catalog(&options).await;

        let (custom_mode, inferred_model, inferred_tl) = {
            let mut live_map = self.live.write().await;
            let state = live_map.entry(session_id.to_string()).or_default();
            if let Some((_, cm)) = custom_mode_choice {
                state.custom_mode = cm;
            }
            if config_id == "model" {
                state.user_set_model = true;
            }
            if config_id == "thought_level" {
                state.user_set_thought_level = true;
            }
            state.config_options.clone_from(&options);
            let (pm, pt) = state.cached_model.as_deref().map_or((None, None), |raw| {
                parse_transcript_model_against(raw, &options)
            });
            let m = (!state.user_set_model).then_some(pm).flatten();
            let tl = (!state.user_set_thought_level).then_some(pt).flatten();
            (state.custom_mode.clone(), m, tl)
        };

        let augmented = augment_config_options(
            &options,
            custom_mode.as_deref(),
            inferred_model.as_deref(),
            inferred_tl,
        );
        self.apply_selected_options_to_summary(session_id, &augmented, false)
            .await;
        self.event_bus
            .emit(
                Some(session_id.to_string()),
                HubEventPayload::ConfigOptionsUpdated {
                    options: augmented.clone(),
                },
            )
            .await;
        Ok(augmented)
    }

    pub async fn respond_approval(
        &self,
        request_id: &str,
        option_id: Option<&str>,
        cancelled: bool,
    ) -> Result<(), CoreError> {
        let approval = self.pending_approvals.write().await.remove(request_id);
        let adapter = if let Some(ref req) = approval {
            self.adapter_for_session(&req.session_id).await?
        } else {
            Arc::clone(
                self.adapter
                    .as_ref()
                    .ok_or_else(|| CoreError::AdapterUnavailable("agy CLI not found".into()))?,
            )
        };
        adapter
            .respond_approval(request_id, option_id, cancelled)
            .await?;
        if let Some(req) = approval {
            {
                let mut sessions = self.sessions.write().await;
                if let Some(s) = sessions.get_mut(&req.session_id) {
                    s.status = RunStatus::Running;
                }
            }
            self.event_bus
                .emit(
                    Some(req.session_id.clone()),
                    HubEventPayload::ApprovalResolved {
                        request_id: request_id.to_string(),
                        selected_option_id: option_id.map(ToString::to_string),
                        cancelled,
                    },
                )
                .await;
            self.event_bus
                .emit(
                    Some(req.session_id),
                    HubEventPayload::SessionStatusChanged {
                        status: RunStatus::Running,
                        title: None,
                    },
                )
                .await;
        }
        Ok(())
    }

    pub(crate) async fn run_adapter_event_loop(
        self: Arc<Self>,
        mut rx: mpsc::Receiver<AdapterEvent>,
    ) {
        while let Some(ev) = rx.recv().await {
            match ev {
                AdapterEvent::AssistantDelta {
                    session_id,
                    text,
                    is_thought,
                } => {
                    let accept = {
                        let mut live_map = self.live.write().await;
                        let state = live_map.entry(session_id.clone()).or_default();
                        if state.in_flight_acp_turn {
                            if is_thought {
                                state.stream_thought_buf.push_str(&text);
                            } else {
                                state.stream_text_buf.push_str(&text);
                            }
                            true
                        } else {
                            // Ignore historical replay chunks emitted by `agy acp` during
                            // `session/resume` or `session/load`; Vault disk transcript is authoritative.
                            false
                        }
                    };
                    if accept {
                        self.event_bus
                            .emit(
                                Some(session_id),
                                HubEventPayload::AssistantDelta { text, is_thought },
                            )
                            .await;
                    }
                }
                AdapterEvent::ToolCallUpdated { session_id, tool } => {
                    self.event_bus
                        .emit(Some(session_id), HubEventPayload::ToolCallUpdated { tool })
                        .await;
                }
                AdapterEvent::UsageUpdated {
                    session_id,
                    used,
                    limit,
                } => {
                    {
                        let mut sessions = self.sessions.write().await;
                        if let Some(s) = sessions.get_mut(&session_id) {
                            s.context_used = Some(used);
                            s.context_limit = Some(limit);
                        }
                    }
                    self.event_bus
                        .emit(
                            Some(session_id),
                            HubEventPayload::UsageUpdated { used, limit },
                        )
                        .await;
                }
                AdapterEvent::TitleUpdated { session_id, title } => {
                    let (current_status, accepted_title) = {
                        let mut sessions = self.sessions.write().await;
                        if let Some(s) = sessions.get_mut(&session_id) {
                            let cur_score = title_quality_score_str(&s.title, &s.preview);
                            let new_score = title_quality_score_str(&title, &s.preview);
                            if new_score >= cur_score {
                                s.title.clone_from(&title);
                                (s.status, Some(title))
                            } else {
                                (s.status, None)
                            }
                        } else {
                            (RunStatus::Idle, None)
                        }
                    };
                    if let Some(accepted) = accepted_title {
                        self.event_bus
                            .emit(
                                Some(session_id),
                                HubEventPayload::SessionStatusChanged {
                                    status: current_status,
                                    title: Some(accepted),
                                },
                            )
                            .await;
                        let projects = self.list_projects().await;
                        self.event_bus
                            .emit(None, HubEventPayload::SessionsUpdated { projects })
                            .await;
                    }
                }
                AdapterEvent::SlashCommandsUpdated {
                    session_id,
                    commands,
                } => {
                    {
                        let mut live_map = self.live.write().await;
                        live_map
                            .entry(session_id.clone())
                            .or_default()
                            .slash_commands
                            .clone_from(&commands);
                    }
                    self.event_bus
                        .emit(
                            Some(session_id),
                            HubEventPayload::SlashCommandsUpdated { commands },
                        )
                        .await;
                }
                AdapterEvent::ConfigOptionsUpdated {
                    session_id,
                    options,
                } => {
                    self.record_live_catalog(&options).await;
                    let (custom_mode, inferred_model, inferred_tl) = {
                        let mut live_map = self.live.write().await;
                        let entry = live_map.entry(session_id.clone()).or_default();
                        entry.config_options.clone_from(&options);
                        let (pm, pt) = entry.cached_model.as_deref().map_or((None, None), |raw| {
                            parse_transcript_model_against(raw, &options)
                        });
                        let m = (!entry.user_set_model).then_some(pm).flatten();
                        let tl = (!entry.user_set_thought_level).then_some(pt).flatten();
                        (entry.custom_mode.clone(), m, tl)
                    };
                    let augmented = augment_config_options(
                        &options,
                        custom_mode.as_deref(),
                        inferred_model.as_deref(),
                        inferred_tl,
                    );
                    self.apply_selected_options_to_summary(&session_id, &augmented, false)
                        .await;
                    self.event_bus
                        .emit(
                            Some(session_id),
                            HubEventPayload::ConfigOptionsUpdated { options: augmented },
                        )
                        .await;
                }
                AdapterEvent::ApprovalRequested(approval) => {
                    let sid = approval.session_id.clone();
                    let auto_approve = !approval.is_question
                        && self
                            .live
                            .read()
                            .await
                            .get(&sid)
                            .is_some_and(|s| s.custom_mode.as_deref() == Some("turbo"));

                    if auto_approve
                        && let Some(ref adapter) = self.adapter
                        && let Some(opt) = select_turbo_allow_option(&approval)
                    {
                        debug!(
                            "turbo auto-approving request {} with option {}",
                            approval.request_id, opt.option_id
                        );
                        if adapter
                            .respond_approval(&approval.request_id, Some(&opt.option_id), false)
                            .await
                            .is_ok()
                        {
                            continue;
                        }
                    }

                    self.pending_approvals
                        .write()
                        .await
                        .insert(approval.request_id.clone(), approval.clone());
                    {
                        let mut sessions = self.sessions.write().await;
                        if let Some(s) = sessions.get_mut(&sid) {
                            s.status = RunStatus::NeedsApproval;
                        }
                    }
                    self.event_bus
                        .emit(
                            Some(sid.clone()),
                            HubEventPayload::ApprovalRequested { approval },
                        )
                        .await;
                    self.event_bus
                        .emit(
                            Some(sid),
                            HubEventPayload::SessionStatusChanged {
                                status: RunStatus::NeedsApproval,
                                title: None,
                            },
                        )
                        .await;
                }
            }
        }
    }

    pub(crate) async fn apply_selected_options_to_summary(
        &self,
        session_id: &str,
        augmented: &[ConfigOption],
        mark_attached: bool,
    ) {
        let (model, mode, thought_level) = extract_selected_options(augmented);
        let mut sessions = self.sessions.write().await;
        if let Some(s) = sessions.get_mut(session_id) {
            if mark_attached {
                s.is_live_attached = true;
            }
            if model.is_some() {
                s.model = model;
            }
            if mode.is_some() {
                s.mode = mode;
            }
            if thought_level.is_some() {
                s.thought_level = thought_level;
            }
        }
    }
}

/// Cleans raw adapter/CLI error strings into concise, human-readable text.
/// Strips nested `adapter error:` / `protocol error:` wrappers and extracts
/// JSON `{"detail": ...}` or `{"error": {"message": ...}}` payloads when present.
pub(crate) fn extract_clean_error_message(raw: &str) -> String {
    let mut s = raw.trim();
    for _ in 0..4 {
        let lower = s.to_ascii_lowercase();
        if let Some(rest) = lower
            .strip_prefix("adapter error:")
            .or_else(|| lower.strip_prefix("protocol error:"))
            .or_else(|| lower.strip_prefix("acp error:"))
            .or_else(|| lower.strip_prefix("codex error:"))
            .or_else(|| lower.strip_prefix("error:"))
        {
            let prefix_len = s.len() - rest.len();
            s = s[prefix_len..].trim();
        } else {
            break;
        }
    }

    // Attempt to pull a clean message out of an embedded JSON payload if present.
    if let Some(start) = s.find('{')
        && let Some(end) = s.rfind('}')
        && end > start
        && let Ok(val) = serde_json::from_str::<serde_json::Value>(&s[start..=end])
        && let Some(msg) = val
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
            .or_else(|| val.get("detail").and_then(|m| m.as_str()))
            .or_else(|| val.get("message").and_then(|m| m.as_str()))
        && !msg.trim().is_empty()
    {
        return msg.trim().to_string();
    }

    if s.is_empty() {
        "Yêu cầu thất bại không rõ nguyên nhân.".to_string()
    } else {
        s.to_string()
    }
}

#[cfg(test)]
mod acp_error_tests {
    use super::extract_clean_error_message;

    #[test]
    fn extracts_json_error_message_from_codex_model_not_found() {
        let raw = r#"adapter error: protocol error: {"detail":"The 'gpt-5.4' model is not supported when using Codex with a ChatGPT account."}"#;
        assert_eq!(
            extract_clean_error_message(raw),
            "The 'gpt-5.4' model is not supported when using Codex with a ChatGPT account."
        );
    }

    #[test]
    fn extracts_nested_openai_error_message() {
        let raw = r#"adapter error: {"error":{"message":"Model not found","type":"invalid_request_error"}}"#;
        assert_eq!(extract_clean_error_message(raw), "Model not found");
    }

    #[test]
    fn strips_prefixes_for_plain_errors() {
        let raw = "adapter error: protocol error: CLI exited with status 1";
        assert_eq!(extract_clean_error_message(raw), "CLI exited with status 1");
    }

    #[tokio::test]
    async fn queued_messages_fifo_edit_and_remove_work_on_busy_session() {
        use crate::{HubRuntime, SendPromptOutcome};
        use gravity_protocol::{ProviderKind, RunStatus, SessionOrigin, SessionSummary};

        let tmp = std::env::temp_dir().join(format!(
            "nekohub-queue-test-{}.sqlite",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let runtime = HubRuntime::start(&tmp, None, None, None)
            .await
            .expect("runtime starts");

        let sid = "sess-busy-1".to_string();
        runtime.sessions.write().await.insert(
            sid.clone(),
            SessionSummary {
                id: sid.clone(),
                provider: ProviderKind::Antigravity,
                origin: SessionOrigin::AntigravityApp,
                title: "Busy session".into(),
                preview: String::new(),
                project_path: None,
                project_key: "proj".into(),
                project_name: "proj".into(),
                status: RunStatus::Running,
                step_count: 1,
                updated_at: "2026-12-04T00:00:00Z".into(),
                model: None,
                mode: None,
                thought_level: None,
                context_used: None,
                context_limit: None,
                resumable: true,
                is_live_attached: false,
                has_background_tasks: false,
                background_tasks: Vec::new(),
                account_id: None,
                account_label: None,
                worktree_path: None,
                worktree_branch: None,
                parent_session_id: None,
                role_label: None,
                is_butler: false,
            },
        );

        let first = runtime
            .send_or_queue_prompt(&sid, "first follow-up".into(), Vec::new())
            .await
            .expect("first enqueue succeeds");
        let q1_id = match first {
            SendPromptOutcome::Queued(items) => {
                assert_eq!(items.len(), 1);
                assert_eq!(items[0].text, "first follow-up");
                items[0].id.clone()
            }
            SendPromptOutcome::Sent => panic!("busy session must enqueue, not send immediately"),
        };

        let second = runtime
            .send_or_queue_prompt(&sid, "second follow-up".into(), Vec::new())
            .await
            .expect("second enqueue succeeds");
        let q2_id = match second {
            SendPromptOutcome::Queued(items) => {
                assert_eq!(items.len(), 2);
                assert_eq!(items[0].id, q1_id);
                assert_eq!(items[1].text, "second follow-up");
                items[1].id.clone()
            }
            SendPromptOutcome::Sent => panic!("busy session must preserve FIFO queue"),
        };

        let edited = runtime
            .update_queued_message(&sid, &q1_id, "  first follow-up edited  ".into())
            .await
            .expect("update succeeds");
        assert_eq!(edited.len(), 2);
        assert_eq!(edited[0].text, "first follow-up edited");
        assert_eq!(edited[1].id, q2_id);

        // Blank edit removes the item cleanly
        let after_blank = runtime
            .update_queued_message(&sid, &q1_id, "   ".into())
            .await
            .expect("blank update removes");
        assert_eq!(after_blank.len(), 1);
        assert_eq!(after_blank[0].id, q2_id);

        let after_remove = runtime
            .remove_queued_message(&sid, &q2_id)
            .await
            .expect("remove succeeds");
        assert!(after_remove.is_empty());

        let _ = std::fs::remove_file(&tmp);
    }

    #[tokio::test]
    async fn queued_messages_survive_runtime_restart_and_support_reorder() {
        use crate::{HubRuntime, SendPromptOutcome};
        use gravity_protocol::{ProviderKind, RunStatus, SessionOrigin, SessionSummary};

        let tmp = std::env::temp_dir().join(format!(
            "nekohub-queue-persist-{}.sqlite",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let sid = "sess-persist-1".to_string();
        let make_summary = || SessionSummary {
            id: sid.clone(),
            provider: ProviderKind::Antigravity,
            origin: SessionOrigin::AntigravityApp,
            title: "Durable Queue".into(),
            preview: String::new(),
            project_path: None,
            project_key: "proj".into(),
            project_name: "proj".into(),
            status: RunStatus::Running,
            step_count: 1,
            updated_at: "2026-12-04T00:00:00Z".into(),
            model: None,
            mode: None,
            thought_level: None,
            context_used: None,
            context_limit: None,
            resumable: true,
            is_live_attached: false,
            has_background_tasks: false,
            background_tasks: Vec::new(),
            account_id: None,
            account_label: None,
            worktree_path: None,
            worktree_branch: None,
            parent_session_id: None,
            role_label: None,
            is_butler: false,
        };

        let q2_id = {
            let rt = HubRuntime::start(&tmp, None, None, None)
                .await
                .expect("rt1 starts");
            rt.sessions
                .write()
                .await
                .insert(sid.clone(), make_summary());
            let _ = rt
                .send_or_queue_prompt(&sid, "alpha".into(), Vec::new())
                .await
                .unwrap();
            let second = rt
                .send_or_queue_prompt(&sid, "beta".into(), Vec::new())
                .await
                .unwrap();
            let q2 = match second {
                SendPromptOutcome::Queued(items) => items[1].id.clone(),
                SendPromptOutcome::Sent => panic!("expected queued"),
            };
            let moved = rt.move_queued_message(&sid, &q2, "up").await.unwrap();
            assert_eq!(moved[0].text, "beta");
            assert_eq!(moved[1].text, "alpha");
            q2
        };

        // Restart fresh HubRuntime on the same SQLite DB and verify persisted order!
        let rt2 = HubRuntime::start(&tmp, None, None, None)
            .await
            .expect("rt2 starts");
        let restored = rt2.queued_messages_for_session(&sid).await;
        assert_eq!(restored.len(), 2);
        assert_eq!(restored[0].id, q2_id);
        assert_eq!(restored[0].text, "beta");
        assert_eq!(restored[1].text, "alpha");

        let _ = std::fs::remove_file(&tmp);
    }
}
