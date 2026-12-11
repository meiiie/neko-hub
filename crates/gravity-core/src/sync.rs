use std::path::PathBuf;
use std::sync::Arc;

use gravity_protocol::{HubEventPayload, RunStatus, TimelineItem, TimelineItemKind};
use gravity_vault::{
    BackgroundTaskTracker, VaultWatchEvent, read_transcript_file, scan_all_sessions,
    title_quality_score_str,
};
use tokio::sync::mpsc;
use tracing::{debug, info, warn};

use crate::HubRuntime;
use crate::config::{
    augment_config_options, compute_summaries_db_signature, is_placeholder_title,
    parse_transcript_model_against,
};

impl HubRuntime {
    pub async fn refresh_sessions_from_vault(self: &Arc<Self>) -> bool {
        let Some(ref roots) = self.vault_roots else {
            return false;
        };
        let roots_clone = roots.clone();
        let Ok(Ok(found)) =
            tokio::task::spawn_blocking(move || scan_all_sessions(&roots_clone)).await
        else {
            return false;
        };

        // Hydrate transcripts for sessions with live background activity so timers and
        // running command summaries appear immediately across Sidebar and Session views.
        let need_bg_hydrate: Vec<String> = {
            let live_map = self.live.read().await;
            found
                .iter()
                .filter(|s| {
                    s.has_background_tasks
                        && live_map.get(&s.id).is_none_or(|st| !st.disk_cache_loaded)
                })
                .map(|s| s.id.clone())
                .collect()
        };
        for sid in need_bg_hydrate {
            self.hydrate_disk_cache_if_grown(&sid).await;
        }

        let mut any_changed = false;
        let mut status_events: Vec<(String, RunStatus, Option<String>, bool)> = Vec::new();
        {
            let live_map = self.live.read().await;
            let mut sessions = self.sessions.write().await;
            for mut incoming in found {
                let state_ref = live_map.get(&incoming.id);
                self.apply_live_background_state(&mut incoming, state_ref);

                if let Some(existing) = sessions.get(&incoming.id) {
                    incoming.is_live_attached = existing.is_live_attached;
                    incoming.is_butler = existing.is_butler;
                    if incoming.role_label.is_none() {
                        incoming.role_label.clone_from(&existing.role_label);
                    }
                    if incoming.worktree_path.is_none() {
                        incoming.worktree_path.clone_from(&existing.worktree_path);
                    }
                    if incoming.worktree_branch.is_none() {
                        incoming
                            .worktree_branch
                            .clone_from(&existing.worktree_branch);
                    }
                    if incoming.parent_session_id.is_none() {
                        incoming
                            .parent_session_id
                            .clone_from(&existing.parent_session_id);
                    }
                    if incoming.account_id.is_none() {
                        incoming.account_id.clone_from(&existing.account_id);
                    }
                    if incoming.account_label.is_none() {
                        incoming.account_label.clone_from(&existing.account_label);
                    }
                    if title_quality_score_str(&existing.title, &existing.preview)
                        > title_quality_score_str(&incoming.title, &incoming.preview)
                    {
                        incoming.title.clone_from(&existing.title);
                    }
                    // Preserve Running/NeedsApproval when GravityHub has an active in-flight ACP turn
                    // OR during the brief 3.5s grace window right after a verified Desktop CDP prompt
                    // injection while Antigravity Desktop flushes Running state into summaries.db.
                    let hub_in_flight = state_ref.is_some_and(|st| {
                        st.in_flight_acp_turn
                            || st.desktop_dispatch_at.is_some_and(|t| {
                                t.elapsed() < std::time::Duration::from_millis(3500)
                            })
                    });
                    if hub_in_flight
                        && matches!(
                            existing.status,
                            RunStatus::Running | RunStatus::NeedsApproval
                        )
                    {
                        incoming.status = existing.status;
                    }
                    if incoming.model.is_none() {
                        incoming.model.clone_from(&existing.model);
                    }
                    if incoming.mode.is_none() {
                        incoming.mode.clone_from(&existing.mode);
                    }
                    if incoming.thought_level.is_none() {
                        incoming.thought_level.clone_from(&existing.thought_level);
                    }

                    let status_changed = existing.status != incoming.status;
                    let title_changed = existing.title != incoming.title;
                    let bg_changed = existing.has_background_tasks != incoming.has_background_tasks
                        || existing.background_tasks != incoming.background_tasks;
                    let ts_changed = existing.updated_at != incoming.updated_at;
                    if status_changed || title_changed || bg_changed || ts_changed {
                        any_changed = true;
                    }
                    if status_changed || title_changed {
                        let became_idle = existing.status != RunStatus::Idle
                            && incoming.status == RunStatus::Idle;
                        status_events.push((
                            incoming.id.clone(),
                            incoming.status,
                            title_changed.then(|| incoming.title.clone()),
                            became_idle,
                        ));
                    }
                } else {
                    any_changed = true;
                }
                sessions.insert(incoming.id.clone(), incoming);
            }
        }

        // Flush trailing transcript deltas right before announcing Running -> Idle
        // so the final assistant reply and diff stats arrive before the turn closes.
        let mut sessions_to_drain: Vec<String> = Vec::new();
        for (sid, status, title, became_idle) in status_events {
            if became_idle {
                if let Some(path) = self
                    .vault_roots
                    .as_ref()
                    .and_then(|r| r.transcript_path(&sid))
                {
                    self.handle_transcript_delta(sid.clone(), path).await;
                }
                let has_queued = self
                    .live
                    .read()
                    .await
                    .get(&sid)
                    .is_some_and(|st| !st.in_flight_acp_turn && !st.queued_messages.is_empty());
                if has_queued {
                    sessions_to_drain.push(sid.clone());
                }
            }
            self.event_bus
                .emit(
                    Some(sid),
                    HubEventPayload::SessionStatusChanged { status, title },
                )
                .await;
        }

        // Wait briefly for Antigravity Desktop SQLite WAL flush before draining queued mobile prompts.
        for sid in sessions_to_drain {
            let rt = Arc::clone(self);
            tokio::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
                rt.drain_next_queued_prompt(&sid).await;
            });
        }

        any_changed
    }

    pub async fn sync_sessions_from_adapter(&self) {
        let Some(ref adapter) = self.adapter else {
            return;
        };
        match adapter.list_sessions().await {
            Ok(list) => {
                let mut sessions = self.sessions.write().await;
                for incoming in list {
                    match sessions.get_mut(&incoming.id) {
                        Some(existing) => {
                            if !is_placeholder_title(&incoming.title)
                                && (is_placeholder_title(&existing.title)
                                    || existing.title == existing.preview)
                            {
                                existing.title = incoming.title;
                            }
                            if existing.project_path.is_none() && incoming.project_path.is_some() {
                                existing.project_path = incoming.project_path;
                                existing.project_key = incoming.project_key;
                                existing.project_name = incoming.project_name;
                            }
                            if incoming.updated_at > existing.updated_at {
                                existing.updated_at = incoming.updated_at;
                            }
                        }
                        None => {
                            sessions.insert(incoming.id.clone(), incoming);
                        }
                    }
                }
                drop(sessions);
                let projects = self.list_projects().await;
                self.event_bus
                    .emit(None, HubEventPayload::SessionsUpdated { projects })
                    .await;
            }
            Err(err) => {
                warn!("adapter session/list failed: {err}");
            }
        }
    }

    /// Discovers the signed-in account's live model catalog (`configOptions` + `availableModels`)
    /// and subscription tier (`_meta.antigravity.tier`) dynamically from `agy acp` / `agy models`.
    pub async fn sync_account_catalog_from_adapter(&self) {
        let Some(ref adapter) = self.adapter else {
            return;
        };

        // Fast path (~300ms): read-only `session/resume` on the most recent resumable session
        // yields full `configOptions` (including Orchestrator), `availableModels`, and live tier
        // in a single multiplexed ACP round-trip without spawning an extra CLI process.
        let probe_target = {
            let sessions = self.sessions.read().await;
            sessions
                .values()
                .filter(|s| s.resumable)
                .max_by(|a, b| a.updated_at.cmp(&b.updated_at))
                .map(|s| {
                    let cwd = s
                        .project_path
                        .as_deref()
                        .map(PathBuf::from)
                        .filter(|p| p.is_dir())
                        .or_else(dirs::home_dir)
                        .unwrap_or_else(|| PathBuf::from("."));
                    (s.id.clone(), cwd)
                })
        };

        if let Some((sid, cwd)) = probe_target {
            match adapter.resume_session(&sid, &cwd).await {
                Ok(handle) => {
                    self.record_live_session_metadata(
                        &handle.config_options,
                        &handle.available_models,
                        handle.account_tier.as_ref(),
                    )
                    .await;
                    let default_mode = self.settings.read().await.default_mode.clone();
                    let mut live_map = self.live.write().await;
                    let state = live_map.entry(sid).or_default();
                    state.attached_in_acp = true;
                    state.config_options.clone_from(&handle.config_options);
                    if state.custom_mode.is_none() && !default_mode.trim().is_empty() {
                        state.custom_mode = Some(default_mode);
                    }
                    drop(live_map);
                    info!(
                        models = handle.available_models.len(),
                        tier = handle
                            .account_tier
                            .as_ref()
                            .map_or("unknown", |t| t.name.as_str()),
                        "synced live Antigravity account catalog via ACP"
                    );
                }
                Err(err) => {
                    warn!("catalog probe via session/resume failed: {err}");
                }
            }
        }

        // Fallback for brand-new accounts with zero sessions yet (or if ACP omitted availableModels):
        // query `agy models` directly so the model picker is still 100% live and account-scoped.
        let missing_models = self.available_models.read().await.is_empty();
        if missing_models {
            match adapter.fetch_available_models().await {
                Ok(models) if !models.is_empty() => {
                    info!(
                        models = models.len(),
                        "synced live Antigravity account models via `agy models`"
                    );
                    *self.available_models.write().await = models;
                }
                Ok(_) => {}
                Err(err) => {
                    warn!("`agy models` catalog fetch failed: {err}");
                }
            }
        }
    }

    /// Zero-restart account switch handler: recycles long-lived `agy acp` processes
    /// (`antigravity` + `antigravity-cli`), clears all stale per-account caches (`usage`,
    /// `available_models`, `account_tier`, `default_config_options`, `attached_in_acp`),
    /// re-syncs the new signed-in account's catalog & sessions, and broadcasts
    /// `AccountChanged` + `SessionsUpdated` to every connected phone & desktop client.
    pub async fn handle_antigravity_account_changed(self: &Arc<Self>, reason: &str) {
        info!(
            reason,
            "Antigravity account change detected — recycling ACP processes and invalidating stale caches"
        );

        if let Some(ref adapter) = self.adapter {
            adapter.reset_process().await;
        }
        if let Some(ref cli_adapter) = self.cli_adapter {
            cli_adapter.reset_process().await;
        }

        // Clear all per-account cached metadata so subsequent reads & prompts bind to the new account.
        {
            let mut live_map = self.live.write().await;
            for state in live_map.values_mut() {
                state.attached_in_acp = false;
            }
        }
        *self.usage_cache.lock().await = None;
        self.available_models.write().await.clear();
        *self.account_tier.write().await = None;
        self.default_config_options.write().await.clear();

        // Re-hydrate sessions, live model catalog, tier & cloud quota from the newly signed-in account.
        let _ = self.refresh_sessions_from_vault().await;
        if self.adapter.is_some() {
            self.sync_sessions_from_adapter().await;
            self.sync_account_catalog_from_adapter().await;
        }
        let _ = self.usage_summary(true).await;

        let projects = self.list_projects().await;
        self.event_bus
            .emit(None, HubEventPayload::SessionsUpdated { projects })
            .await;

        let tier_name = self
            .account_tier
            .read()
            .await
            .as_ref()
            .map(|t| t.name.clone());
        self.event_bus
            .emit(
                None,
                HubEventPayload::AccountChanged {
                    reason: reason.to_string(),
                    tier_name,
                },
            )
            .await;
    }

    pub(crate) async fn run_vault_watch_loop(
        self: Arc<Self>,
        mut rx: mpsc::Receiver<VaultWatchEvent>,
    ) {
        // Hybrid OS-watcher + 350 ms active-subscriber `stat()` safety net:
        // Windows `ReadDirectoryChangesW` occasionally delays modify events on open
        // append-only JSONL/WAL handles; checking `metadata().len()` on subscribed sessions
        // guarantees sub-350 ms live parity for Desktop prompts, images, and idle transitions.
        let mut summaries_dirty = false;
        let mut flush_timer = Box::pin(tokio::time::sleep(std::time::Duration::from_hours(1)));
        let mut stat_tick = tokio::time::interval(std::time::Duration::from_millis(350));
        stat_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let mut tick_count: u64 = 0;
        let mut last_db_sig = self
            .vault_roots
            .as_ref()
            .map(compute_summaries_db_signature)
            .unwrap_or_default();

        loop {
            tokio::select! {
                maybe_ev = rx.recv() => {
                    let Some(ev) = maybe_ev else { break };
                    match ev {
                        VaultWatchEvent::SummariesChanged => {
                            if !summaries_dirty {
                                summaries_dirty = true;
                                flush_timer.as_mut().reset(
                                    tokio::time::Instant::now()
                                        + std::time::Duration::from_millis(60),
                                );
                            }
                        }
                        VaultWatchEvent::TranscriptChanged { session_id, path } => {
                            self.handle_transcript_delta(session_id, path).await;
                        }
                    }
                }
                () = &mut flush_timer, if summaries_dirty => {
                    summaries_dirty = false;
                    let _ = self.refresh_sessions_from_vault().await;
                    let projects = self.list_projects().await;
                    self.event_bus
                        .emit(None, HubEventPayload::SessionsUpdated { projects })
                        .await;
                }
                _ = stat_tick.tick() => {
                    tick_count = tick_count.wrapping_add(1);
                    let watched_ids: Vec<String> = {
                        let subs = self.active_subscribers.read().await;
                        subs.keys().cloned().collect()
                    };
                    if let Some(ref roots) = self.vault_roots {
                        for sid in &watched_ids {
                            let Some(path) = roots.transcript_path(sid) else {
                                continue;
                            };
                            let (offset, in_flight) = {
                                let live_map = self.live.read().await;
                                live_map
                                    .get(sid)
                                    .map_or((0, false), |s| (s.transcript_offset, s.in_flight_acp_turn))
                            };
                            if in_flight {
                                continue;
                            }
                            let file_len = std::fs::metadata(&path).map_or(0, |m| m.len());
                            if file_len != offset {
                                self.handle_transcript_delta(sid.clone(), path).await;
                            }
                        }

                        // Windows NTFS frequently updates memory-mapped SQLite `-wal` pages
                        // without bumping file length or mtime until checkpoint. Refresh every
                        // ~1.05s (3 ticks) while any session is active or watched so Desktop
                        // Running/Cancelling/Idle/Approval transitions never stall on mobile.
                        let has_active_session = self.sessions.read().await.values().any(|s| {
                            s.has_background_tasks
                                || matches!(
                                    s.status,
                                    RunStatus::Running
                                        | RunStatus::Cancelling
                                        | RunStatus::NeedsApproval
                                )
                        });
                        let sig = compute_summaries_db_signature(roots);
                        let periodic_refresh =
                            tick_count.is_multiple_of(3) && (has_active_session || !watched_ids.is_empty());
                        if sig != last_db_sig || periodic_refresh {
                            last_db_sig = sig;
                            if self.refresh_sessions_from_vault().await {
                                let projects = self.list_projects().await;
                                self.event_bus
                                    .emit(None, HubEventPayload::SessionsUpdated { projects })
                                    .await;
                            }
                        }
                    }
                }
            }
        }
    }

    pub(crate) async fn handle_transcript_delta(&self, session_id: String, path: PathBuf) {
        let (offset, in_flight, loaded) = {
            let live_map = self.live.read().await;
            live_map.get(&session_id).map_or((0, false, false), |s| {
                (
                    s.transcript_offset,
                    s.in_flight_acp_turn,
                    s.disk_cache_loaded,
                )
            })
        };
        if in_flight && offset == 0 {
            return;
        }
        let path_clone = path.clone();
        let Ok(Ok(chunk)) =
            tokio::task::spawn_blocking(move || read_transcript_file(&path_clone, offset)).await
        else {
            return;
        };
        let has_bg_delta = chunk.stats.bg_delta.clear_all
            || !chunk.stats.bg_delta.started.is_empty()
            || !chunk.stats.bg_delta.ended_ids.is_empty()
            || chunk.stats.bg_delta.last_record_ended_turn.is_some();
        if chunk.items.is_empty() && !has_bg_delta {
            return;
        }
        debug!(
            "tailed {} live item(s) from {}",
            chunk.items.len(),
            path.display()
        );
        let (synced_options, items_to_emit) = {
            let default_mode = self.settings.read().await.default_mode.clone();
            let fallback_catalog = self.default_catalog_options(&default_mode).await;
            let mut live_map = self.live.write().await;
            let entry = live_map.entry(session_id.clone()).or_default();
            let accepted_items = if offset == 0 {
                entry.transcript_offset = chunk.stats.next_offset;
                entry.cached_disk_items.clone_from(&chunk.items);
                entry.disk_cache_loaded = true;
                entry.bg_tracker = BackgroundTaskTracker::default();
                entry.bg_tracker.apply_delta(&chunk.stats.bg_delta);
                chunk.items
            } else if loaded {
                let prev_offset = entry.transcript_offset;
                let inserted = merge_incremental_disk_chunk(
                    entry,
                    offset,
                    chunk.stats.next_offset,
                    chunk.items,
                );
                if chunk.stats.next_offset > prev_offset {
                    entry.bg_tracker.apply_delta(&chunk.stats.bg_delta);
                }
                inserted
            } else {
                entry.transcript_offset = entry.transcript_offset.max(chunk.stats.next_offset);
                entry.bg_tracker.apply_delta(&chunk.stats.bg_delta);
                chunk.items
            };
            if let Some(last) = accepted_items.last() {
                entry.next_step_index = entry.next_step_index.max(last.step_index + 1);
            }

            // Reconcile disk-persisted transcript items against in-memory ACP `live_items`:
            // items we already delivered live over ACP (including multi-step concatenated
            // `live-*-asst` / `live-*-think` buffers) are pruned from `live_items` and
            // NOT re-emitted, preventing duplicate turns on remote clients while preserving
            // full live streaming for turns originating in the Desktop app.
            let mut novel_items = Vec::with_capacity(accepted_items.len());
            let mut latest_disk_ts: Option<String> = None;
            for item in accepted_items {
                if !item.timestamp.is_empty() {
                    latest_disk_ts = Some(item.timestamp.clone());
                }
                if let Some(pos) = entry
                    .live_items
                    .iter()
                    .position(|li| timeline_items_represent_same_event(li, &item))
                {
                    entry.live_items.remove(pos);
                } else {
                    novel_items.push(item);
                }
            }
            prune_reconciled_live_items(&mut entry.live_items, &entry.cached_disk_items, in_flight);
            // Never let stale optimistic `desktop-*` bubbles linger below newer disk replies.
            if !in_flight && let Some(ref disk_ts) = latest_disk_ts {
                entry.desktop_dispatch_at = None;
                prune_stale_desktop_optimistic_items(&mut entry.live_items, disk_ts);
                entry.stream_text_buf.clear();
                entry.stream_thought_buf.clear();
            }

            let mut model_changed = false;
            if let Some(ref latest_model) = chunk.stats.latest_model
                && entry.cached_model.as_deref() != Some(latest_model.as_str())
            {
                entry.cached_model = Some(latest_model.clone());
                if !in_flight {
                    // Desktop just executed a turn with a different model/effort: sync live.
                    entry.user_set_model = false;
                    entry.user_set_thought_level = false;
                    model_changed = true;
                }
            }
            let opts = if model_changed {
                let eff_mode = entry.custom_mode.as_deref().or(Some(default_mode.as_str()));
                let base_opts = if entry.config_options.is_empty() {
                    &fallback_catalog
                } else {
                    &entry.config_options
                };
                let (pm, pt) = entry.cached_model.as_deref().map_or((None, None), |raw| {
                    parse_transcript_model_against(raw, base_opts)
                });
                Some(augment_config_options(
                    base_opts,
                    eff_mode,
                    pm.as_deref(),
                    pt,
                ))
            } else {
                None
            };
            (opts, novel_items)
        };
        if let Some(options) = synced_options {
            self.apply_selected_options_to_summary(&session_id, &options, false)
                .await;
            self.event_bus
                .emit(
                    Some(session_id.clone()),
                    HubEventPayload::ConfigOptionsUpdated { options },
                )
                .await;
        }
        if !in_flight {
            let inferred_running = items_to_emit.last().is_some_and(|item| {
                matches!(
                    item.payload,
                    TimelineItemKind::UserMessage { .. }
                        | TimelineItemKind::Thinking { .. }
                        | TimelineItemKind::ToolCall { .. }
                        | TimelineItemKind::ToolOutput { .. }
                )
            });
            for item in items_to_emit {
                self.event_bus
                    .emit(
                        Some(session_id.clone()),
                        HubEventPayload::TimelineAppended { item },
                    )
                    .await;
            }
            if inferred_running {
                let flipped_running = {
                    let mut sessions = self.sessions.write().await;
                    if let Some(summary) = sessions.get_mut(&session_id)
                        && summary.status == RunStatus::Idle
                    {
                        summary.status = RunStatus::Running;
                        true
                    } else {
                        false
                    }
                };
                if flipped_running {
                    self.event_bus
                        .emit(
                            Some(session_id.clone()),
                            HubEventPayload::SessionStatusChanged {
                                status: RunStatus::Running,
                                title: None,
                            },
                        )
                        .await;
                }
            }
        }
        if has_bg_delta {
            let (changed, status_flipped) = {
                let live_map = self.live.read().await;
                let mut sessions = self.sessions.write().await;
                if let Some(summary) = sessions.get_mut(&session_id) {
                    let prev_status = summary.status;
                    let prev_tasks = summary.background_tasks.clone();
                    self.apply_live_background_state(summary, live_map.get(&session_id));
                    let changed =
                        prev_status != summary.status || prev_tasks != summary.background_tasks;
                    let flipped = (prev_status != summary.status).then_some(summary.status);
                    (changed, flipped)
                } else {
                    (false, None)
                }
            };
            if let Some(next_status) = status_flipped {
                self.event_bus
                    .emit(
                        Some(session_id.clone()),
                        HubEventPayload::SessionStatusChanged {
                            status: next_status,
                            title: None,
                        },
                    )
                    .await;
            }
            if changed {
                let projects = self.list_projects().await;
                self.event_bus
                    .emit(None, HubEventPayload::SessionsUpdated { projects })
                    .await;
            }
        }
    }
}

/// Extracts the clean human prompt if a persisted `UserMessage` contains an internal
/// `[NEKOHUB CHIEF-OF-STAFF BRIEF]` (or legacy `[GRAVITYHUB CHIEF-OF-STAFF BRIEF]`) or
/// `[LIVE FLEET SNAPSHOT]` wrapper.
fn strip_internal_butler_wrapper(raw: &str) -> &str {
    const MARKERS: [&str; 6] = [
        "Tin nhắn của chủ nhân:",
        "[/NEKOHUB CHIEF-OF-STAFF BRIEF]",
        "[/GRAVITYHUB CHIEF-OF-STAFF BRIEF]",
        "[/LIVE FLEET SNAPSHOT]",
        "[USER REQUEST]",
        "[YÊU CẦU NGƯỜI DÙNG]",
    ];
    let trimmed = raw.trim();
    if !trimmed.starts_with("[NEKOHUB CHIEF-OF-STAFF BRIEF]")
        && !trimmed.starts_with("[GRAVITYHUB CHIEF-OF-STAFF BRIEF]")
        && !trimmed.starts_with("[LIVE FLEET SNAPSHOT")
    {
        return trimmed;
    }
    for marker in MARKERS {
        if let Some(idx) = trimmed.rfind(marker) {
            let after = trimmed[idx + marker.len()..].trim();
            if !after.is_empty() {
                return after;
            }
        }
    }
    trimmed
}

/// Atomically merges an incremental transcript chunk while guarding against TOCTOU races
/// when a `<30ms` Hook nudge, the 350ms Vault Watcher, and an HTTP fetch read the same
/// starting offset concurrently. Returns only genuinely new items that were appended.
pub(crate) fn merge_incremental_disk_chunk(
    entry: &mut crate::LiveSessionState,
    read_offset: u64,
    chunk_next_offset: u64,
    chunk_items: Vec<TimelineItem>,
) -> Vec<TimelineItem> {
    if read_offset > 0 && entry.transcript_offset >= chunk_next_offset {
        return Vec::new();
    }
    let inserted = if read_offset > 0 && entry.transcript_offset != read_offset {
        let tail_start = entry.cached_disk_items.len().saturating_sub(128);
        let tail = &entry.cached_disk_items[tail_start..];
        chunk_items
            .into_iter()
            .filter(|item| !tail.iter().any(|existing| existing.id == item.id))
            .collect::<Vec<_>>()
    } else {
        chunk_items
    };
    entry.cached_disk_items.extend(inserted.iter().cloned());
    entry.transcript_offset = entry.transcript_offset.max(chunk_next_offset);
    inserted
}

/// Prunes optimistic `desktop-*` items whose timestamp is older than or equal to a newer
/// persisted disk assistant reply so stale bubbles can never sink below completed responses.
pub(crate) fn prune_stale_desktop_optimistic_items(
    live_items: &mut Vec<TimelineItem>,
    latest_disk_reply_ts: &str,
) {
    let Ok(reply_dt) = chrono::DateTime::parse_from_rfc3339(latest_disk_reply_ts) else {
        return;
    };
    live_items.retain(|li| {
        if !li.id.starts_with("desktop-") {
            return true;
        }
        chrono::DateTime::parse_from_rfc3339(&li.timestamp).is_ok_and(|dt| dt > reply_dt)
    });
}

/// Strips all whitespace for resilient comparison between a single concatenated ACP
/// stream buffer (`T1 + T2`) and individual Vault `transcript.jsonl` records (`[T1, T2]`).
fn compact_no_ws(raw: &str) -> String {
    raw.chars().filter(|c| !c.is_whitespace()).collect()
}

/// Returns `true` when an in-memory ACP `live-*` item is already represented by one or
/// more persisted disk transcript items (handling both 1:1 exact matches and multi-step
/// turns where `agy acp` concatenated multiple planner responses/thoughts into one
/// `live-*-asst` / `live-*-think` buffer while Vault wrote separate `step-*` records).
pub(crate) fn live_item_covered_by_disk(live: &TimelineItem, disk_items: &[TimelineItem]) -> bool {
    if disk_items.is_empty() {
        return false;
    }
    let tail_start = disk_items.len().saturating_sub(96);
    let tail = &disk_items[tail_start..];
    if tail
        .iter()
        .any(|di| timeline_items_represent_same_event(live, di))
    {
        return true;
    }

    let (live_text, is_thinking) = match &live.payload {
        TimelineItemKind::AssistantMessage { text, .. } => (text.as_str(), false),
        TimelineItemKind::Thinking { text } => (text.as_str(), true),
        _ => return false,
    };
    let live_compact = compact_no_ws(live_text);
    if live_compact.is_empty() {
        return true;
    }

    // Check multi-step coverage across same-kind disk items in the recent tail.
    let mut covered = vec![false; live_compact.len()];
    for di in tail {
        let disk_text = match (&di.payload, is_thinking) {
            (TimelineItemKind::AssistantMessage { text, .. }, false)
            | (TimelineItemKind::Thinking { text }, true) => text.as_str(),
            _ => continue,
        };
        let disk_compact = compact_no_ws(disk_text);
        if disk_compact.is_empty() {
            continue;
        }
        if disk_compact == live_compact {
            return true;
        }
        if live_compact.len() >= 16 && disk_compact.contains(&live_compact) {
            return true;
        }
        if disk_compact.len() >= 12 {
            let mut search_from = 0;
            while search_from < live_compact.len() {
                let Some(rel) = live_compact[search_from..].find(&disk_compact) else {
                    break;
                };
                let start = search_from + rel;
                let end = start + disk_compact.len();
                covered[start..end].fill(true);
                search_from = end;
            }
        }
    }

    let covered_bytes = covered.iter().filter(|&&b| b).count();
    let total_bytes = live_compact.len();
    covered_bytes * 100 >= total_bytes * 75
        || (covered_bytes > 0 && total_bytes.saturating_sub(covered_bytes) < 32)
}

/// Prunes reconciled or superseded optimistic (`live-*` / `desktop-*`) items against the
/// authoritative persisted disk transcript. Safe no-op when `disk_items` is empty (e.g.,
/// non-Vault harness sessions whose history lives in memory + `state.db`).
pub(crate) fn prune_reconciled_live_items(
    live_items: &mut Vec<TimelineItem>,
    disk_items: &[TimelineItem],
    in_flight: bool,
) {
    if live_items.is_empty() || disk_items.is_empty() {
        return;
    }

    let latest_disk_user_dt = if in_flight {
        None
    } else {
        disk_items
            .iter()
            .rev()
            .find(|di| matches!(di.payload, TimelineItemKind::UserMessage { .. }))
            .and_then(|di| chrono::DateTime::parse_from_rfc3339(&di.timestamp).ok())
    };

    live_items.retain(|li| {
        if live_item_covered_by_disk(li, disk_items) {
            return false;
        }
        // Once a newer turn (`UserMessage`) has persisted to disk while no ACP turn is
        // in-flight, drop stale `live-*` bubbles from earlier turns (preserving error notices).
        if !in_flight
            && li.id.starts_with("live-")
            && !li.id.ends_with("-err")
            && let Some(user_dt) = latest_disk_user_dt
            && let Ok(li_dt) = chrono::DateTime::parse_from_rfc3339(&li.timestamp)
            && li_dt + chrono::Duration::seconds(1) < user_dt
        {
            return false;
        }
        true
    });
}

/// Returns `true` when an in-memory ACP live item and a Vault disk transcript item
/// represent the exact same conversation event (different IDs: `live-0-user` vs `step-0`).
pub(crate) fn timeline_items_represent_same_event(
    live: &TimelineItem,
    disk: &TimelineItem,
) -> bool {
    if live.id == disk.id {
        return true;
    }
    match (&live.payload, &disk.payload) {
        (
            TimelineItemKind::UserMessage { text: a, .. },
            TimelineItemKind::UserMessage { text: b, .. },
        ) => {
            let ca = strip_internal_butler_wrapper(a);
            let cb = strip_internal_butler_wrapper(b);
            !ca.is_empty() && ca == cb
        }
        (
            TimelineItemKind::AssistantMessage { text: a, .. },
            TimelineItemKind::AssistantMessage { text: b, .. },
        )
        | (TimelineItemKind::Thinking { text: a }, TimelineItemKind::Thinking { text: b })
        | (
            TimelineItemKind::ToolOutput { text: a, .. },
            TimelineItemKind::ToolOutput { text: b, .. },
        ) => !a.trim().is_empty() && a.trim() == b.trim(),
        (TimelineItemKind::ToolCall { tool: a }, TimelineItemKind::ToolCall { tool: b }) => {
            a.id == b.id || (!a.name.is_empty() && a.name == b.name && a.title == b.title)
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_user(id: &str, step: u64, text: &str) -> TimelineItem {
        TimelineItem {
            id: id.to_string(),
            step_index: step,
            timestamp: "2026-11-26T17:00:00Z".to_string(),
            payload: TimelineItemKind::UserMessage {
                text: text.to_string(),
                images: Vec::new(),
            },
        }
    }

    fn mk_asst(id: &str, step: u64, text: &str) -> TimelineItem {
        TimelineItem {
            id: id.to_string(),
            step_index: step,
            timestamp: "2026-11-26T17:00:02Z".to_string(),
            payload: TimelineItemKind::AssistantMessage {
                text: text.to_string(),
                model: None,
                usage: None,
            },
        }
    }

    #[test]
    fn reconciles_live_acp_items_against_persisted_vault_items_without_duplicates() {
        let mut live_items = vec![
            mk_user("live-0-user", 0, "Reply OK"),
            mk_asst("live-1-asst", 1, "OK"),
        ];
        let disk_chunk = vec![
            mk_user("step-0", 0, "Reply OK"),
            mk_asst("step-1", 1, "OK"),
            mk_user("step-2", 2, "Second desktop prompt"),
        ];

        let mut novel = Vec::new();
        for item in disk_chunk {
            if let Some(pos) = live_items
                .iter()
                .position(|li| timeline_items_represent_same_event(li, &item))
            {
                live_items.remove(pos);
            } else {
                novel.push(item);
            }
        }

        assert!(live_items.is_empty(), "matched live items should be pruned");
        assert_eq!(novel.len(), 1, "only genuine new disk item should emit");
        assert_eq!(novel[0].id, "step-2");
    }

    #[test]
    fn reconciles_clean_butler_live_prompt_with_wrapped_disk_prompt() {
        let live = mk_user("live-0-user", 0, "Tóm tắt 5 công cụ AI");
        let disk = mk_user(
            "step-0",
            0,
            "[GRAVITYHUB CHIEF-OF-STAFF BRIEF]\nYou are Butler.\n[/GRAVITYHUB CHIEF-OF-STAFF BRIEF]\n\nTin nhắn của chủ nhân:\nTóm tắt 5 công cụ AI",
        );
        assert!(timeline_items_represent_same_event(&live, &disk));
    }

    #[test]
    fn concurrent_duplicate_offset_read_produces_zero_duplicate_items() {
        let mut entry = crate::LiveSessionState {
            disk_cache_loaded: true,
            transcript_offset: 100,
            ..Default::default()
        };
        let chunk = vec![mk_asst("step-10-o100-asst", 10, "Hello")];

        let first = merge_incremental_disk_chunk(&mut entry, 100, 240, chunk.clone());
        assert_eq!(first.len(), 1);
        assert_eq!(entry.cached_disk_items.len(), 1);
        assert_eq!(entry.transcript_offset, 240);

        // Second concurrent reader started at the same offset 100 and finished later.
        let second = merge_incremental_disk_chunk(&mut entry, 100, 240, chunk);
        assert!(second.is_empty(), "stale concurrent read must emit 0 items");
        assert_eq!(entry.cached_disk_items.len(), 1);
    }

    fn mk_think(id: &str, step: u64, text: &str) -> TimelineItem {
        TimelineItem {
            id: id.to_string(),
            step_index: step,
            timestamp: "2026-12-09T04:30:23Z".to_string(),
            payload: TimelineItemKind::Thinking {
                text: text.to_string(),
            },
        }
    }

    #[test]
    fn reconciles_multi_step_concatenated_live_reply_against_split_disk_steps() {
        let t1 = "Đang chụp đủ 5 màn hình hiện tại của NekoHub để bạn soi trực tiếp.";
        let t2 = "[ROUTE] web-audit | status=agy-restored\n\n### 1. Xác nhận lỗi mô hình đã hết";
        let th1 = "Let us run a headless Edge capture across all 5 surfaces first.";
        let th2 = "Now inspect the captured PNGs and summarize the UX friction points.";

        // ACP concatenated both steps into single `live-*` buffers with zero separator
        let mut live_items = vec![
            mk_think("live-12071-think", 12071, &format!("{th1}{th2}")),
            mk_asst("live-12072-asst", 12072, &format!("{t1}\n\n{t2}")),
        ];
        // Vault persisted them as separate `step-*` records
        let disk_items = vec![
            mk_user("step-12057-user", 12057, "Chụp màn hình web hiện tại"),
            mk_think("step-12059-think", 12059, th1),
            mk_asst("step-12063-asst", 12063, t1),
            mk_think("step-12071-think", 12071, th2),
            mk_asst("step-12071-asst", 12071, t2),
        ];

        prune_reconciled_live_items(&mut live_items, &disk_items, false);
        assert!(
            live_items.is_empty(),
            "multi-step concatenated live items must be fully pruned once split disk steps exist, remaining: {live_items:?}"
        );
    }

    #[test]
    fn prunes_stale_live_items_when_newer_user_turn_exists_on_disk_but_keeps_errors() {
        let mut old_asst = mk_asst("live-100-asst", 100, "Old turn reply that diverged");
        old_asst.timestamp = "2026-12-09T04:30:23Z".to_string();
        let err_notice = TimelineItem {
            id: "live-101-err".to_string(),
            step_index: 101,
            timestamp: "2026-12-09T04:30:25Z".to_string(),
            payload: TimelineItemKind::Notice {
                level: gravity_protocol::NoticeLevel::Error,
                text: "Timeout".to_string(),
            },
        };
        let mut newer_user = mk_user("step-200-user", 200, "Follow-up prompt");
        newer_user.timestamp = "2026-12-09T04:35:11Z".to_string();

        let mut live_items = vec![old_asst, err_notice];
        let disk_items = vec![newer_user];

        prune_reconciled_live_items(&mut live_items, &disk_items, false);
        assert_eq!(live_items.len(), 1);
        assert_eq!(live_items[0].id, "live-101-err");
    }

    #[test]
    fn keeps_unpersisted_live_reply_until_disk_catches_up() {
        let mut live_asst = mk_asst("live-300-asst", 300, "Brand new response not yet flushed");
        live_asst.timestamp = "2026-12-09T04:36:00Z".to_string();
        let mut prev_user = mk_user("step-299-user", 299, "Ask something new");
        prev_user.timestamp = "2026-12-09T04:35:50Z".to_string();

        let mut live_items = vec![live_asst];
        let disk_items = vec![prev_user];

        prune_reconciled_live_items(&mut live_items, &disk_items, false);
        assert_eq!(
            live_items.len(),
            1,
            "unpersisted live reply must remain visible"
        );
    }

    struct MockResetAdapter {
        resets: Arc<std::sync::atomic::AtomicUsize>,
        tier_name: String,
    }

    #[async_trait::async_trait]
    impl gravity_adapter::AgentAdapter for MockResetAdapter {
        fn provider(&self) -> gravity_protocol::ProviderKind {
            gravity_protocol::ProviderKind::Antigravity
        }

        async fn version(&self) -> Option<String> {
            Some("mock-1.0".to_string())
        }

        async fn fetch_available_models(
            &self,
        ) -> Result<Vec<gravity_protocol::AvailableModelInfo>, gravity_adapter::AdapterError>
        {
            Ok(vec![gravity_protocol::AvailableModelInfo {
                model_id: "gemini-new-account".to_string(),
                name: "Gemini New Account".to_string(),
            }])
        }

        async fn list_sessions(
            &self,
        ) -> Result<Vec<gravity_protocol::SessionSummary>, gravity_adapter::AdapterError> {
            Ok(Vec::new())
        }

        async fn create_session(
            &self,
            _cwd: &std::path::Path,
        ) -> Result<gravity_adapter::SessionHandleInfo, gravity_adapter::AdapterError> {
            Err(gravity_adapter::AdapterError::Disconnected)
        }

        async fn resume_session(
            &self,
            session_id: &str,
            _cwd: &std::path::Path,
        ) -> Result<gravity_adapter::SessionHandleInfo, gravity_adapter::AdapterError> {
            Ok(gravity_adapter::SessionHandleInfo {
                session_id: session_id.to_string(),
                config_options: Vec::new(),
                available_models: vec![gravity_protocol::AvailableModelInfo {
                    model_id: "gemini-new-account".to_string(),
                    name: "Gemini New Account".to_string(),
                }],
                account_tier: Some(gravity_protocol::AccountTierInfo {
                    id: "ultra".to_string(),
                    name: self.tier_name.clone(),
                    upgrade_uri: None,
                }),
            })
        }

        async fn send_prompt(
            &self,
            _session_id: &str,
            _text: &str,
            _images: &[gravity_protocol::PromptImageAttachment],
        ) -> Result<(String, Option<gravity_protocol::TokenUsage>), gravity_adapter::AdapterError>
        {
            Ok(("end_turn".to_string(), None))
        }

        async fn cancel_turn(
            &self,
            _session_id: &str,
        ) -> Result<(), gravity_adapter::AdapterError> {
            Ok(())
        }

        async fn set_config_option(
            &self,
            _session_id: &str,
            _config_id: &str,
            _value: &str,
        ) -> Result<Vec<gravity_protocol::ConfigOption>, gravity_adapter::AdapterError> {
            Ok(Vec::new())
        }

        async fn respond_approval(
            &self,
            _request_id: &str,
            _option_id: Option<&str>,
            _cancelled: bool,
        ) -> Result<(), gravity_adapter::AdapterError> {
            Ok(())
        }

        async fn reset_process(&self) {
            self.resets
                .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        }
    }

    #[tokio::test]
    async fn account_switch_recycles_acp_clears_caches_and_emits_event() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db_path = dir.path().join("state.db");
        let main_resets = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let cli_resets = Arc::new(std::sync::atomic::AtomicUsize::new(0));

        let main_adapter: Arc<dyn gravity_adapter::AgentAdapter> = Arc::new(MockResetAdapter {
            resets: Arc::clone(&main_resets),
            tier_name: "Google AI Ultra (New)".to_string(),
        });
        let cli_adapter: Arc<dyn gravity_adapter::AgentAdapter> = Arc::new(MockResetAdapter {
            resets: Arc::clone(&cli_resets),
            tier_name: "Google AI Ultra (New)".to_string(),
        });

        let runtime = HubRuntime::start_with_cli_adapter(
            &db_path,
            None,
            Some(main_adapter),
            Some(cli_adapter),
            None,
        )
        .await
        .expect("runtime start");

        // Seed stale per-account state simulating an old signed-in account.
        runtime
            .available_models
            .write()
            .await
            .push(gravity_protocol::AvailableModelInfo {
                model_id: "stale-old-model".to_string(),
                name: "Stale Old Model".to_string(),
            });
        *runtime.account_tier.write().await = Some(gravity_protocol::AccountTierInfo {
            id: "old".to_string(),
            name: "Old Account Tier".to_string(),
            upgrade_uri: None,
        });
        runtime.live.write().await.insert(
            "sess-1".to_string(),
            crate::LiveSessionState {
                attached_in_acp: true,
                ..Default::default()
            },
        );
        runtime.sessions.write().await.insert(
            "sess-1".to_string(),
            gravity_protocol::SessionSummary {
                id: "sess-1".to_string(),
                provider: gravity_protocol::ProviderKind::Antigravity,
                origin: gravity_protocol::SessionOrigin::AntigravityApp,
                title: "Session 1".to_string(),
                preview: String::new(),
                project_path: None,
                project_key: "default".to_string(),
                project_name: "default".to_string(),
                status: RunStatus::Idle,
                step_count: 1,
                updated_at: "2026-12-11T00:00:00Z".to_string(),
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

        let mut rx = runtime.subscribe_events();
        runtime
            .handle_antigravity_account_changed("os_keyring_changed")
            .await;

        assert_eq!(main_resets.load(std::sync::atomic::Ordering::SeqCst), 1);
        assert_eq!(cli_resets.load(std::sync::atomic::Ordering::SeqCst), 1);

        let models = runtime.available_models.read().await.clone();
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].model_id, "gemini-new-account");

        let tier = runtime.account_tier.read().await.clone();
        assert_eq!(
            tier.as_ref().map(|t| t.name.as_str()),
            Some("Google AI Ultra (New)")
        );

        let mut saw_account_changed = false;
        while let Ok(ev) = rx.try_recv() {
            let parsed: gravity_protocol::HubEvent =
                serde_json::from_str(&ev.json).expect("valid HubEvent JSON");
            if let HubEventPayload::AccountChanged { reason, tier_name } = parsed.payload {
                assert_eq!(reason, "os_keyring_changed");
                assert_eq!(tier_name.as_deref(), Some("Google AI Ultra (New)"));
                saw_account_changed = true;
            }
        }
        assert!(
            saw_account_changed,
            "AccountChanged event must be broadcast after account switch"
        );
    }
}
