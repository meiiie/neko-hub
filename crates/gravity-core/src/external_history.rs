use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use chrono::{DateTime, Utc};
use gravity_protocol::{
    ProviderKind, RunStatus, SessionOrigin, SessionSummary, TimelineItem, TimelineItemKind,
    TokenUsage, ToolCallInfo, normalize_workspace_path,
};
use rusqlite::{Connection, OpenFlags};
use serde_json::Value;

const MAX_TAIL_BYTES: u64 = 4 * 1024 * 1024;
const MAX_TIMELINE_ITEMS: usize = 250;
const MAX_TOOL_OUTPUT_CHARS: usize = 6_000;

/// Fast, bounded read-only scanner for local Claude Code (`~/.claude/projects/*/*.jsonl`),
/// Codex (`~/.codex/sessions/*/*/*/*.jsonl`), `OpenCode` (`~/.local/share/opencode/opencode.db`),
/// Neko Core (`~/.neko/sessions/*`), plus scoped `GravityHub` per-nick directories.
pub fn scan_external_harness_history(max_per_provider: usize) -> Vec<SessionSummary> {
    let mut out = Vec::new();
    let Some(home) = dirs::home_dir() else {
        return out;
    };

    out.extend(scan_claude_history(
        &home.join(".claude").join("projects"),
        max_per_provider,
        "Mặc định",
    ));
    out.extend(scan_codex_history(
        &home.join(".codex").join("sessions"),
        max_per_provider,
        "Mặc định",
    ));
    out.extend(scan_opencode_sqlite(
        &home
            .join(".local")
            .join("share")
            .join("opencode")
            .join("opencode.db"),
        max_per_provider,
        "Mặc định",
    ));
    out.extend(scan_neko_history(&home, max_per_provider));

    // Also scan isolated per-nick directories under ~/.nekohub/accounts/ (plus legacy ~/.gravity-hub/accounts/)
    for root_name in [
        gravity_protocol::HUB_DIR_NAME,
        gravity_protocol::LEGACY_HUB_DIR_NAME,
    ] {
        let accounts_root = home.join(root_name).join("accounts");
        if let Ok(entries) = std::fs::read_dir(accounts_root.join("claude_code")) {
            for entry in entries.flatten() {
                let dir = entry.path();
                if dir.is_dir() {
                    let nick = entry.file_name().to_string_lossy().to_string();
                    out.extend(scan_claude_history(&dir.join("projects"), 10, &nick));
                }
            }
        }
        if let Ok(entries) = std::fs::read_dir(accounts_root.join("codex")) {
            for entry in entries.flatten() {
                let dir = entry.path();
                if dir.is_dir() {
                    let nick = entry.file_name().to_string_lossy().to_string();
                    out.extend(scan_codex_history(&dir.join("sessions"), 10, &nick));
                }
            }
        }
        if let Ok(entries) = std::fs::read_dir(accounts_root.join("open_code")) {
            for entry in entries.flatten() {
                let dir = entry.path();
                if dir.is_dir() {
                    let nick = entry.file_name().to_string_lossy().to_string();
                    let db = dir.join("data").join("opencode").join("opencode.db");
                    out.extend(scan_opencode_sqlite(&db, 10, &nick));
                }
            }
        }
    }

    out
}

/// Fast change-detection fingerprint (file byte length or `SQLite` `time_updated`) for an
/// external harness session so `HubRuntime` skips re-reading unchanged files on poll/ETag checks.
pub fn external_session_fingerprint(provider: ProviderKind, session_id: &str) -> Option<u64> {
    let home = dirs::home_dir()?;
    match provider {
        ProviderKind::Antigravity => None,
        ProviderKind::ClaudeCode => {
            let path = find_claude_session_file(&home, session_id)?;
            std::fs::metadata(path).ok().map(|m| m.len())
        }
        ProviderKind::Codex => {
            let path = find_codex_session_file(&home, session_id)?;
            std::fs::metadata(path).ok().map(|m| m.len())
        }
        ProviderKind::OpenCode => {
            for db in opencode_db_candidates(&home) {
                if let Some(ts) = query_opencode_session_fingerprint(&db, session_id) {
                    return Some(ts);
                }
            }
            None
        }
        ProviderKind::NekoCore => {
            let path = find_neko_session_file(&home, session_id)?;
            std::fs::metadata(path).ok().map(|m| m.len())
        }
    }
}

/// Bounded, strictly read-only timeline hydrator for external harness sessions
/// (Claude Code JSONL, Codex rollout JSONL, `OpenCode` `SQLite`, Neko Core JSONL).
/// Returns `(items, fingerprint)` capped to the last 4 MiB / 250 items for `< 40ms` latency.
pub fn load_external_session_timeline(
    provider: ProviderKind,
    session_id: &str,
) -> (Vec<TimelineItem>, u64) {
    let Some(home) = dirs::home_dir() else {
        return (Vec::new(), 0);
    };
    match provider {
        ProviderKind::Antigravity => (Vec::new(), 0),
        ProviderKind::ClaudeCode => {
            let Some(path) = find_claude_session_file(&home, session_id) else {
                return (Vec::new(), 0);
            };
            let fp = std::fs::metadata(&path).map_or(0, |m| m.len());
            (load_claude_timeline_from_file(&path), fp)
        }
        ProviderKind::Codex => {
            let Some(path) = find_codex_session_file(&home, session_id) else {
                return (Vec::new(), 0);
            };
            let fp = std::fs::metadata(&path).map_or(0, |m| m.len());
            (load_codex_timeline_from_file(&path), fp)
        }
        ProviderKind::OpenCode => {
            for db in opencode_db_candidates(&home) {
                let items = load_opencode_timeline_from_db(&db, session_id);
                if !items.is_empty() {
                    let fp = query_opencode_session_fingerprint(&db, session_id).unwrap_or(1);
                    return (items, fp);
                }
            }
            (Vec::new(), 0)
        }
        ProviderKind::NekoCore => {
            let Some(path) = find_neko_session_file(&home, session_id) else {
                return (Vec::new(), 0);
            };
            let fp = std::fs::metadata(&path).map_or(0, |m| m.len());
            (load_neko_timeline_from_file(&path), fp)
        }
    }
}

fn find_claude_session_file(home: &Path, session_id: &str) -> Option<PathBuf> {
    let filename = format!("{session_id}.jsonl");
    let mut roots = vec![home.join(".claude").join("projects")];
    for root_name in [
        gravity_protocol::HUB_DIR_NAME,
        gravity_protocol::LEGACY_HUB_DIR_NAME,
    ] {
        if let Ok(entries) =
            std::fs::read_dir(home.join(root_name).join("accounts").join("claude_code"))
        {
            for entry in entries.flatten() {
                let dir = entry.path().join("projects");
                if dir.is_dir() {
                    roots.push(dir);
                }
            }
        }
    }
    for root in roots {
        if let Some(found) = find_file_named(&root, &filename, 3) {
            return Some(found);
        }
    }
    None
}

fn find_codex_session_file(home: &Path, session_id: &str) -> Option<PathBuf> {
    let mut roots = vec![home.join(".codex").join("sessions")];
    for root_name in [
        gravity_protocol::HUB_DIR_NAME,
        gravity_protocol::LEGACY_HUB_DIR_NAME,
    ] {
        if let Ok(entries) = std::fs::read_dir(home.join(root_name).join("accounts").join("codex"))
        {
            for entry in entries.flatten() {
                let dir = entry.path().join("sessions");
                if dir.is_dir() {
                    roots.push(dir);
                }
            }
        }
    }
    // Fast path: Codex rollout filenames embed the session UUID (`rollout-...-<session_id>.jsonl`)
    for root in &roots {
        if let Some(found) = find_jsonl_containing_name(root, session_id, 4) {
            return Some(found);
        }
    }
    // Fallback: inspect session_meta line in the most recent rollout files
    for root in &roots {
        for (path, _) in collect_recent_jsonl_files(root, 4, 40) {
            if let Ok(file) = File::open(&path)
                && let Some(Ok(first_line)) = BufReader::new(file).lines().next()
                && let Ok(v) = serde_json::from_str::<Value>(&first_line)
                && extract_codex_session_id(&v).as_deref() == Some(session_id)
            {
                return Some(path);
            }
        }
    }
    None
}

fn opencode_db_candidates(home: &Path) -> Vec<PathBuf> {
    let mut out = vec![
        home.join(".local")
            .join("share")
            .join("opencode")
            .join("opencode.db"),
    ];
    for root_name in [
        gravity_protocol::HUB_DIR_NAME,
        gravity_protocol::LEGACY_HUB_DIR_NAME,
    ] {
        if let Ok(entries) =
            std::fs::read_dir(home.join(root_name).join("accounts").join("open_code"))
        {
            for entry in entries.flatten() {
                let db = entry
                    .path()
                    .join("data")
                    .join("opencode")
                    .join("opencode.db");
                if db.is_file() {
                    out.push(db);
                }
            }
        }
    }
    out
}

fn find_neko_session_file(home: &Path, session_id: &str) -> Option<PathBuf> {
    let filename = format!("{session_id}.jsonl");
    let candidates = [
        home.join(".neko").join("sessions"),
        home.join(".local")
            .join("share")
            .join("neko")
            .join("sessions"),
        home.join(".config").join("neko").join("sessions"),
    ];
    for dir in candidates {
        if let Some(found) = find_file_named(&dir, &filename, 2) {
            return Some(found);
        }
    }
    None
}

fn find_file_named(root: &Path, filename: &str, max_depth: usize) -> Option<PathBuf> {
    if !root.is_dir() {
        return None;
    }
    let mut stack = vec![(root.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if depth < max_depth {
                    stack.push((path, depth + 1));
                }
            } else if path.file_name().and_then(|n| n.to_str()) == Some(filename) {
                return Some(path);
            }
        }
    }
    None
}

fn find_jsonl_containing_name(root: &Path, needle: &str, max_depth: usize) -> Option<PathBuf> {
    if !root.is_dir() || needle.is_empty() {
        return None;
    }
    let mut stack = vec![(root.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if depth < max_depth {
                    stack.push((path, depth + 1));
                }
            } else if path.extension().and_then(|e| e.to_str()) == Some("jsonl")
                && path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.contains(needle))
            {
                return Some(path);
            }
        }
    }
    None
}

fn read_tail_lines(path: &Path, max_bytes: u64) -> Vec<String> {
    let Ok(mut file) = File::open(path) else {
        return Vec::new();
    };
    let len = file.metadata().map_or(0, |m| m.len());
    let skipped_head = if len > max_bytes {
        file.seek(SeekFrom::Start(len - max_bytes)).is_ok()
    } else {
        false
    };
    let mut reader = BufReader::new(file);
    if skipped_head {
        let mut discard = Vec::new();
        let _ = reader.read_until(b'\n', &mut discard);
    }
    let mut lines = Vec::new();
    let mut buf = Vec::new();
    loop {
        buf.clear();
        match reader.read_until(b'\n', &mut buf) {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let s = String::from_utf8_lossy(&buf).trim().to_string();
                if !s.is_empty() {
                    lines.push(s);
                }
            }
        }
    }
    lines
}

fn truncate_str(raw: &str, max_chars: usize) -> String {
    let mut chars = raw.chars();
    let taken: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{taken}\n…(truncated)")
    } else {
        taken
    }
}

fn finalize_timeline(mut items: Vec<TimelineItem>) -> Vec<TimelineItem> {
    if items.len() > MAX_TIMELINE_ITEMS {
        let drop_count = items.len() - MAX_TIMELINE_ITEMS;
        items.drain(..drop_count);
    }
    for (idx, item) in items.iter_mut().enumerate() {
        item.step_index = idx as u64;
    }
    items
}

pub(crate) fn load_claude_timeline_from_file(path: &Path) -> Vec<TimelineItem> {
    let lines = read_tail_lines(path, MAX_TAIL_BYTES);
    let mut items: Vec<TimelineItem> = Vec::new();
    let mut tool_index_by_id: HashMap<String, usize> = HashMap::new();

    for (line_idx, line) in lines.iter().enumerate() {
        let Ok(v) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        let ev_type = v.get("type").and_then(Value::as_str).unwrap_or("");
        let ts = v
            .get("timestamp")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();

        match ev_type {
            "user" => {
                if let Some(content) = v.pointer("/message/content") {
                    if let Some(s) = content.as_str() {
                        let trimmed = s.trim();
                        if !trimmed.is_empty() && !is_claude_system_wrapper(trimmed) {
                            items.push(TimelineItem {
                                id: format!("claude-u-{line_idx}"),
                                step_index: 0,
                                timestamp: ts.clone(),
                                payload: TimelineItemKind::UserMessage {
                                    text: trimmed.to_string(),
                                    images: Vec::new(),
                                },
                            });
                        }
                    } else if let Some(arr) = content.as_array() {
                        for (bidx, block) in arr.iter().enumerate() {
                            let btype = block.get("type").and_then(Value::as_str).unwrap_or("");
                            if btype == "text" {
                                if let Some(t) = block.get("text").and_then(Value::as_str) {
                                    let trimmed = t.trim();
                                    if !trimmed.is_empty() && !is_claude_system_wrapper(trimmed) {
                                        items.push(TimelineItem {
                                            id: format!("claude-u-{line_idx}-{bidx}"),
                                            step_index: 0,
                                            timestamp: ts.clone(),
                                            payload: TimelineItemKind::UserMessage {
                                                text: trimmed.to_string(),
                                                images: Vec::new(),
                                            },
                                        });
                                    }
                                }
                            } else if btype == "tool_result"
                                && let Some(tool_id) =
                                    block.get("tool_use_id").and_then(Value::as_str)
                                && let Some(&item_pos) = tool_index_by_id.get(tool_id)
                                && let Some(TimelineItem {
                                    payload: TimelineItemKind::ToolCall { tool },
                                    ..
                                }) = items.get_mut(item_pos)
                            {
                                let is_err = block
                                    .get("is_error")
                                    .and_then(Value::as_bool)
                                    .unwrap_or(false);
                                tool.status = Some(if is_err {
                                    "failed".into()
                                } else {
                                    "completed".into()
                                });
                                if let Some(out_text) =
                                    extract_tool_result_text(block.get("content"))
                                {
                                    tool.output = Some(Value::String(truncate_str(
                                        &out_text,
                                        MAX_TOOL_OUTPUT_CHARS,
                                    )));
                                }
                            }
                        }
                    }
                }
            }
            "assistant" => {
                let model = v
                    .pointer("/message/model")
                    .and_then(Value::as_str)
                    .map(ToString::to_string);
                let usage = v.pointer("/message/usage").map(|u| TokenUsage {
                    input_tokens: u.get("input_tokens").and_then(Value::as_u64).unwrap_or(0),
                    output_tokens: u.get("output_tokens").and_then(Value::as_u64).unwrap_or(0),
                    cached_read_tokens: u
                        .get("cache_read_input_tokens")
                        .and_then(Value::as_u64)
                        .unwrap_or(0),
                    thought_tokens: 0,
                });
                if let Some(arr) = v.pointer("/message/content").and_then(Value::as_array) {
                    for (bidx, block) in arr.iter().enumerate() {
                        let btype = block.get("type").and_then(Value::as_str).unwrap_or("");
                        match btype {
                            "thinking" => {
                                if let Some(t) = block.get("thinking").and_then(Value::as_str)
                                    && !t.trim().is_empty()
                                {
                                    items.push(TimelineItem {
                                        id: format!("claude-th-{line_idx}-{bidx}"),
                                        step_index: 0,
                                        timestamp: ts.clone(),
                                        payload: TimelineItemKind::Thinking {
                                            text: t.trim().to_string(),
                                        },
                                    });
                                }
                            }
                            "tool_use" => {
                                let tool_id = block.get("id").and_then(Value::as_str).map_or_else(
                                    || format!("claude-tc-{line_idx}-{bidx}"),
                                    ToString::to_string,
                                );
                                let name = block
                                    .get("name")
                                    .and_then(Value::as_str)
                                    .unwrap_or("tool")
                                    .to_string();
                                let input = block.get("input").cloned();
                                let title = summarize_tool_title(&name, input.as_ref());
                                let pos = items.len();
                                tool_index_by_id.insert(tool_id.clone(), pos);
                                items.push(TimelineItem {
                                    id: format!("claude-tc-{tool_id}"),
                                    step_index: 0,
                                    timestamp: ts.clone(),
                                    payload: TimelineItemKind::ToolCall {
                                        tool: ToolCallInfo {
                                            id: tool_id,
                                            name,
                                            title,
                                            kind: Some("tool".into()),
                                            status: Some("completed".into()),
                                            input,
                                            output: None,
                                            diff_stats: None,
                                        },
                                    },
                                });
                            }
                            "text" => {
                                if let Some(t) = block.get("text").and_then(Value::as_str)
                                    && !t.trim().is_empty()
                                {
                                    items.push(TimelineItem {
                                        id: format!("claude-a-{line_idx}-{bidx}"),
                                        step_index: 0,
                                        timestamp: ts.clone(),
                                        payload: TimelineItemKind::AssistantMessage {
                                            text: t.trim().to_string(),
                                            model: model.clone(),
                                            usage: usage.clone(),
                                        },
                                    });
                                }
                            }
                            _ => {}
                        }
                    }
                }
            }
            _ => {}
        }
    }

    finalize_timeline(items)
}

pub(crate) fn load_codex_timeline_from_file(path: &Path) -> Vec<TimelineItem> {
    let lines = read_tail_lines(path, MAX_TAIL_BYTES);
    let mut items: Vec<TimelineItem> = Vec::new();
    let mut tool_index_by_id: HashMap<String, usize> = HashMap::new();
    let mut latest_model: Option<String> = None;

    for (line_idx, line) in lines.iter().enumerate() {
        let Ok(v) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        let kind = v.get("type").and_then(Value::as_str).unwrap_or("");
        let ts = v
            .get("timestamp")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();

        match kind {
            "session_meta" | "turn_context" => {
                if let Some(m) = v.pointer("/payload/model").and_then(Value::as_str)
                    && !m.trim().is_empty()
                {
                    latest_model = Some(m.to_string());
                }
            }
            "event_msg" => {
                let ev = v
                    .pointer("/payload/type")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                match ev {
                    "user_message" => {
                        if let Some(msg) = v.pointer("/payload/message").and_then(Value::as_str) {
                            let trimmed = msg.trim();
                            if !trimmed.is_empty()
                                && !is_codex_bootstrap_prompt(trimmed)
                                && !last_user_matches(&items, trimmed)
                            {
                                items.push(TimelineItem {
                                    id: format!("codex-u-{line_idx}"),
                                    step_index: 0,
                                    timestamp: ts,
                                    payload: TimelineItemKind::UserMessage {
                                        text: trimmed.to_string(),
                                        images: Vec::new(),
                                    },
                                });
                            }
                        }
                    }
                    "agent_reasoning" => {
                        if let Some(text) = v
                            .pointer("/payload/text")
                            .or_else(|| v.pointer("/payload/message"))
                            .and_then(Value::as_str)
                        {
                            let trimmed = text.trim();
                            if !trimmed.is_empty() && !last_thinking_matches(&items, trimmed) {
                                items.push(TimelineItem {
                                    id: format!("codex-th-{line_idx}"),
                                    step_index: 0,
                                    timestamp: ts,
                                    payload: TimelineItemKind::Thinking {
                                        text: trimmed.to_string(),
                                    },
                                });
                            }
                        }
                    }
                    "agent_message" => {
                        if let Some(msg) = v
                            .pointer("/payload/message")
                            .or_else(|| v.pointer("/payload/text"))
                            .and_then(Value::as_str)
                        {
                            let trimmed = msg.trim();
                            if !trimmed.is_empty() && !last_assistant_matches(&items, trimmed) {
                                items.push(TimelineItem {
                                    id: format!("codex-a-{line_idx}"),
                                    step_index: 0,
                                    timestamp: ts,
                                    payload: TimelineItemKind::AssistantMessage {
                                        text: trimmed.to_string(),
                                        model: latest_model.clone(),
                                        usage: None,
                                    },
                                });
                            }
                        }
                    }
                    _ => {}
                }
            }
            "response_item" => {
                let ptype = v
                    .pointer("/payload/type")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                match ptype {
                    "message" => {
                        let role = v
                            .pointer("/payload/role")
                            .and_then(Value::as_str)
                            .unwrap_or("");
                        if let Some(arr) = v.pointer("/payload/content").and_then(Value::as_array) {
                            let combined = arr
                                .iter()
                                .filter_map(|c| c.get("text").and_then(Value::as_str))
                                .map(str::trim)
                                .filter(|t| !t.is_empty())
                                .collect::<Vec<_>>()
                                .join("\n\n");
                            if combined.is_empty() {
                                continue;
                            }
                            if role == "user" {
                                if !is_codex_bootstrap_prompt(&combined)
                                    && !last_user_matches(&items, &combined)
                                {
                                    items.push(TimelineItem {
                                        id: format!("codex-ru-{line_idx}"),
                                        step_index: 0,
                                        timestamp: ts,
                                        payload: TimelineItemKind::UserMessage {
                                            text: combined,
                                            images: Vec::new(),
                                        },
                                    });
                                }
                            } else if role == "assistant"
                                && !last_assistant_matches(&items, &combined)
                            {
                                items.push(TimelineItem {
                                    id: format!("codex-ra-{line_idx}"),
                                    step_index: 0,
                                    timestamp: ts,
                                    payload: TimelineItemKind::AssistantMessage {
                                        text: combined,
                                        model: latest_model.clone(),
                                        usage: None,
                                    },
                                });
                            }
                        }
                    }
                    "reasoning" => {
                        let summary_text = v
                            .pointer("/payload/summary")
                            .and_then(Value::as_array)
                            .map(|arr| {
                                arr.iter()
                                    .filter_map(|s| s.get("text").and_then(Value::as_str))
                                    .map(str::trim)
                                    .filter(|t| !t.is_empty())
                                    .collect::<Vec<_>>()
                                    .join("\n")
                            })
                            .unwrap_or_default();
                        if !summary_text.is_empty() && !last_thinking_matches(&items, &summary_text)
                        {
                            items.push(TimelineItem {
                                id: format!("codex-rth-{line_idx}"),
                                step_index: 0,
                                timestamp: ts,
                                payload: TimelineItemKind::Thinking { text: summary_text },
                            });
                        }
                    }
                    "function_call" | "custom_tool_call" | "local_shell_call" => {
                        let call_id = v
                            .pointer("/payload/call_id")
                            .or_else(|| v.pointer("/payload/id"))
                            .and_then(Value::as_str)
                            .map_or_else(|| format!("codex-tc-{line_idx}"), ToString::to_string);
                        let name = v
                            .pointer("/payload/name")
                            .and_then(Value::as_str)
                            .unwrap_or(if ptype == "local_shell_call" {
                                "run_command"
                            } else {
                                "tool"
                            })
                            .to_string();
                        let input = v
                            .pointer("/payload/arguments")
                            .or_else(|| v.pointer("/payload/input"))
                            .or_else(|| v.pointer("/payload/action"))
                            .map(|raw| {
                                raw.as_str()
                                    .and_then(|s| serde_json::from_str::<Value>(s).ok())
                                    .unwrap_or_else(|| raw.clone())
                            });
                        let title = summarize_tool_title(&name, input.as_ref());
                        let pos = items.len();
                        tool_index_by_id.insert(call_id.clone(), pos);
                        items.push(TimelineItem {
                            id: format!("codex-tc-{call_id}"),
                            step_index: 0,
                            timestamp: ts,
                            payload: TimelineItemKind::ToolCall {
                                tool: ToolCallInfo {
                                    id: call_id,
                                    name,
                                    title,
                                    kind: Some("tool".into()),
                                    status: Some("completed".into()),
                                    input,
                                    output: None,
                                    diff_stats: None,
                                },
                            },
                        });
                    }
                    "function_call_output" | "custom_tool_call_output" => {
                        if let Some(call_id) = v.pointer("/payload/call_id").and_then(Value::as_str)
                            && let Some(&pos) = tool_index_by_id.get(call_id)
                            && let Some(TimelineItem {
                                payload: TimelineItemKind::ToolCall { tool },
                                ..
                            }) = items.get_mut(pos)
                            && let Some(out_text) =
                                extract_tool_result_text(v.pointer("/payload/output"))
                        {
                            tool.output = Some(Value::String(truncate_str(
                                &out_text,
                                MAX_TOOL_OUTPUT_CHARS,
                            )));
                        }
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    }

    finalize_timeline(items)
}

fn query_opencode_session_fingerprint(db_path: &Path, session_id: &str) -> Option<u64> {
    if !db_path.is_file() {
        return None;
    }
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(db_path, flags).ok()?;
    let _ = conn.busy_timeout(std::time::Duration::from_millis(200));
    let updated: Option<i64> = conn
        .query_row(
            "SELECT time_updated FROM session WHERE id = ?1",
            [session_id],
            |row| row.get(0),
        )
        .ok()?;
    updated.and_then(|v| u64::try_from(v).ok())
}

pub(crate) fn load_opencode_timeline_from_db(
    db_path: &Path,
    session_id: &str,
) -> Vec<TimelineItem> {
    if !db_path.is_file() {
        return Vec::new();
    }
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let Ok(conn) = Connection::open_with_flags(db_path, flags) else {
        return Vec::new();
    };
    let _ = conn.busy_timeout(std::time::Duration::from_millis(250));

    let Ok(mut stmt) = conn.prepare(
        "SELECT m.id, m.time_created, m.data, p.id, p.time_created, p.data \
         FROM message m \
         JOIN part p ON p.message_id = m.id \
         WHERE m.session_id = ?1 \
         ORDER BY m.time_created ASC, p.time_created ASC",
    ) else {
        return Vec::new();
    };

    let Ok(rows) = stmt.query_map([session_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, Option<i64>>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, Option<i64>>(4)?,
            row.get::<_, String>(5)?,
        ))
    }) else {
        return Vec::new();
    };

    let mut items = Vec::new();
    for row in rows.flatten() {
        let (_msg_id, msg_ts, msg_data_raw, part_id, part_ts, part_data_raw) = row;
        let Ok(msg_data) = serde_json::from_str::<Value>(&msg_data_raw) else {
            continue;
        };
        let Ok(part_data) = serde_json::from_str::<Value>(&part_data_raw) else {
            continue;
        };
        let role = msg_data
            .get("role")
            .and_then(Value::as_str)
            .unwrap_or("assistant");
        let model = msg_data
            .get("modelID")
            .or_else(|| msg_data.pointer("/model/modelID"))
            .and_then(Value::as_str)
            .map(ToString::to_string);
        let usage = msg_data.get("tokens").map(|t| TokenUsage {
            input_tokens: t.get("input").and_then(Value::as_u64).unwrap_or(0),
            output_tokens: t.get("output").and_then(Value::as_u64).unwrap_or(0),
            cached_read_tokens: t
                .pointer("/cache/read")
                .and_then(Value::as_u64)
                .unwrap_or(0),
            thought_tokens: t.get("reasoning").and_then(Value::as_u64).unwrap_or(0),
        });
        let timestamp = format_epoch_timestamp(part_ts.or(msg_ts));
        let ptype = part_data.get("type").and_then(Value::as_str).unwrap_or("");

        match ptype {
            "text" => {
                let text = part_data
                    .get("text")
                    .and_then(Value::as_str)
                    .map_or("", str::trim);
                if text.is_empty() {
                    continue;
                }
                if role == "user" {
                    items.push(TimelineItem {
                        id: format!("oc-u-{part_id}"),
                        step_index: 0,
                        timestamp,
                        payload: TimelineItemKind::UserMessage {
                            text: text.to_string(),
                            images: Vec::new(),
                        },
                    });
                } else {
                    items.push(TimelineItem {
                        id: format!("oc-a-{part_id}"),
                        step_index: 0,
                        timestamp,
                        payload: TimelineItemKind::AssistantMessage {
                            text: text.to_string(),
                            model,
                            usage,
                        },
                    });
                }
            }
            "reasoning" => {
                if let Some(text) = part_data.get("text").and_then(Value::as_str)
                    && !text.trim().is_empty()
                {
                    items.push(TimelineItem {
                        id: format!("oc-th-{part_id}"),
                        step_index: 0,
                        timestamp,
                        payload: TimelineItemKind::Thinking {
                            text: text.trim().to_string(),
                        },
                    });
                }
            }
            "tool" => {
                let name = part_data
                    .get("tool")
                    .and_then(Value::as_str)
                    .unwrap_or("tool")
                    .to_string();
                let call_id = part_data
                    .get("callID")
                    .and_then(Value::as_str)
                    .unwrap_or(&part_id)
                    .to_string();
                let state = part_data.get("state").unwrap_or(&Value::Null);
                let status = state
                    .get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("completed");
                let input = state.get("input").cloned();
                let title = state
                    .get("title")
                    .and_then(Value::as_str)
                    .map(ToString::to_string)
                    .or_else(|| summarize_tool_title(&name, input.as_ref()));
                let output = state
                    .get("output")
                    .or_else(|| state.get("error"))
                    .and_then(|o| extract_tool_result_text(Some(o)))
                    .map(|s| Value::String(truncate_str(&s, MAX_TOOL_OUTPUT_CHARS)));
                items.push(TimelineItem {
                    id: format!("oc-tc-{part_id}"),
                    step_index: 0,
                    timestamp,
                    payload: TimelineItemKind::ToolCall {
                        tool: ToolCallInfo {
                            id: call_id,
                            name,
                            title,
                            kind: Some("tool".into()),
                            status: Some(status.to_string()),
                            input,
                            output,
                            diff_stats: None,
                        },
                    },
                });
            }
            _ => {}
        }
    }

    finalize_timeline(items)
}

fn load_neko_timeline_from_file(path: &Path) -> Vec<TimelineItem> {
    let lines = read_tail_lines(path, MAX_TAIL_BYTES);
    let mut items = Vec::new();
    for (idx, line) in lines.iter().enumerate() {
        let Ok(v) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        let role = v.get("role").and_then(Value::as_str).unwrap_or("");
        let content = v
            .get("content")
            .and_then(Value::as_str)
            .map_or("", str::trim);
        if content.is_empty() {
            continue;
        }
        let ts = v
            .get("timestamp")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        match role {
            "user" => items.push(TimelineItem {
                id: format!("neko-u-{idx}"),
                step_index: 0,
                timestamp: ts,
                payload: TimelineItemKind::UserMessage {
                    text: content.to_string(),
                    images: Vec::new(),
                },
            }),
            "assistant" => items.push(TimelineItem {
                id: format!("neko-a-{idx}"),
                step_index: 0,
                timestamp: ts,
                payload: TimelineItemKind::AssistantMessage {
                    text: content.to_string(),
                    model: None,
                    usage: None,
                },
            }),
            _ => {}
        }
    }
    finalize_timeline(items)
}

fn is_claude_system_wrapper(text: &str) -> bool {
    text.starts_with("<system-reminder>")
        || text.starts_with("<local-command-caveat>")
        || text.starts_with("<local-command-stdout>")
}

fn is_codex_bootstrap_prompt(trimmed: &str) -> bool {
    trimmed.starts_with("<environment_context>")
        || trimmed.starts_with("# AGENTS.md instructions")
        || trimmed.starts_with("<INSTRUCTIONS>")
        || trimmed.starts_with("<permissions instructions>")
        || trimmed.starts_with("<collaboration_mode>")
        || trimmed.contains("[NEKOHUB CHIEF-OF-STAFF BRIEF]")
        || trimmed.contains("[GRAVITYHUB CHIEF-OF-STAFF BRIEF]")
}

fn last_user_matches(items: &[TimelineItem], text: &str) -> bool {
    items
        .iter()
        .rev()
        .take(3)
        .any(|it| matches!(&it.payload, TimelineItemKind::UserMessage { text: t, .. } if t == text))
}

fn last_assistant_matches(items: &[TimelineItem], text: &str) -> bool {
    items.iter().rev().take(3).any(
        |it| matches!(&it.payload, TimelineItemKind::AssistantMessage { text: t, .. } if t == text),
    )
}

fn last_thinking_matches(items: &[TimelineItem], text: &str) -> bool {
    items
        .iter()
        .rev()
        .take(3)
        .any(|it| matches!(&it.payload, TimelineItemKind::Thinking { text: t } if t == text))
}

fn extract_tool_result_text(val: Option<&Value>) -> Option<String> {
    let v = val?;
    if let Some(s) = v.as_str() {
        return (!s.trim().is_empty()).then(|| s.to_string());
    }
    if let Some(arr) = v.as_array() {
        let joined = arr
            .iter()
            .filter_map(|item| {
                item.get("text")
                    .and_then(Value::as_str)
                    .or_else(|| item.as_str())
            })
            .collect::<Vec<_>>()
            .join("\n");
        return (!joined.trim().is_empty()).then_some(joined);
    }
    serde_json::to_string(v).ok()
}

fn summarize_tool_title(name: &str, input: Option<&Value>) -> Option<String> {
    let obj = input?.as_object()?;
    for key in [
        "command",
        "CommandLine",
        "cmd",
        "file_path",
        "path",
        "pattern",
        "query",
        "description",
    ] {
        if let Some(s) = obj.get(key).and_then(Value::as_str)
            && !s.trim().is_empty()
        {
            return Some(compact_title(s, 80));
        }
    }
    Some(name.to_string())
}

fn format_epoch_timestamp(raw: Option<i64>) -> String {
    raw.and_then(|v| {
        if v > 1_000_000_000_000 {
            DateTime::<Utc>::from_timestamp_millis(v)
        } else {
            DateTime::<Utc>::from_timestamp(v, 0)
        }
    })
    .unwrap_or_else(Utc::now)
    .to_rfc3339()
}

fn extract_codex_session_id(v: &Value) -> Option<String> {
    v.pointer("/payload/session_id")
        .or_else(|| v.pointer("/payload/id"))
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .map(ToString::to_string)
}

fn extract_codex_session_id_from_filename(path: &Path) -> Option<String> {
    let stem = path.file_stem()?.to_str()?;
    // Codex rollout filenames look like: rollout-2026-12-04T10-20-30-019d702a-32f9-7780-954d-f6a206a295d4
    if stem.len() >= 36 {
        let candidate = &stem[stem.len() - 36..];
        if candidate.chars().filter(|&c| c == '-').count() == 4 {
            return Some(candidate.to_string());
        }
    }
    None
}

fn collect_recent_jsonl_files(root: &Path, max_depth: usize, limit: usize) -> Vec<(PathBuf, i64)> {
    if !root.is_dir() {
        return Vec::new();
    }
    let mut found = Vec::new();
    let mut stack = vec![(root.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if depth < max_depth {
                    stack.push((path, depth + 1));
                }
            } else if path.extension().and_then(|e| e.to_str()) == Some("jsonl")
                && let Ok(meta) = entry.metadata()
                && let Ok(modified) = meta.modified()
            {
                let dt: DateTime<Utc> = modified.into();
                found.push((path, dt.timestamp()));
            }
        }
    }
    found.sort_by_key(|b| std::cmp::Reverse(b.1));
    found.truncate(limit);
    found
}

fn scan_claude_history(
    projects_dir: &Path,
    limit: usize,
    account_label: &str,
) -> Vec<SessionSummary> {
    let files = collect_recent_jsonl_files(projects_dir, 2, limit * 2);
    let mut out = Vec::new();

    for (path, mtime) in files {
        if out.len() >= limit {
            break;
        }
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        // Skip sidechain / agent subfiles
        if stem.starts_with("agent-") || stem.len() < 8 {
            continue;
        }
        let Ok(file) = File::open(&path) else {
            continue;
        };
        let reader = BufReader::new(file);
        let mut cwd: Option<String> = None;
        let mut first_prompt: Option<String> = None;
        let mut model: Option<String> = None;
        let mut steps: u64 = 0;

        for line in reader.lines().take(80).flatten() {
            let Ok(v) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            steps += 1;
            if cwd.is_none()
                && let Some(c) = v.get("cwd").and_then(Value::as_str)
                && !c.trim().is_empty()
            {
                cwd = Some(c.to_string());
            }
            if model.is_none()
                && let Some(m) = v.pointer("/message/model").and_then(Value::as_str)
            {
                model = Some(m.to_string());
            }
            if first_prompt.is_none()
                && v.get("type").and_then(Value::as_str) == Some("user")
                && let Some(text) = extract_claude_user_text(&v)
            {
                first_prompt = Some(text);
            }
            if cwd.is_some() && first_prompt.is_some() && model.is_some() {
                break;
            }
        }

        let Some(title_raw) = first_prompt else {
            continue;
        };
        let norm = cwd.as_deref().and_then(normalize_workspace_path);
        let (project_path, project_key, project_name) = match norm {
            Some(n) => (Some(n.display_path), n.group_key, n.project_name),
            None => (
                None,
                "claude-external".to_string(),
                "Claude Code".to_string(),
            ),
        };

        let updated_at = DateTime::<Utc>::from_timestamp(mtime, 0)
            .unwrap_or_else(Utc::now)
            .to_rfc3339();
        let title = compact_title(&title_raw, 68);

        out.push(SessionSummary {
            id: stem.to_string(),
            provider: ProviderKind::ClaudeCode,
            origin: SessionOrigin::ClaudeCode,
            title: title.clone(),
            preview: title,
            project_path,
            project_key,
            project_name,
            status: RunStatus::Idle,
            step_count: steps.max(1),
            updated_at,
            model,
            mode: Some("turbo".to_string()),
            thought_level: Some("high".to_string()),
            context_used: None,
            context_limit: None,
            resumable: true,
            is_live_attached: false,
            has_background_tasks: false,
            background_tasks: Vec::new(),
            account_id: None,
            account_label: Some(account_label.to_string()),
            worktree_path: None,
            worktree_branch: None,
            parent_session_id: None,
            role_label: None,
            is_butler: false,
        });
    }

    out
}

fn scan_codex_history(
    sessions_dir: &Path,
    limit: usize,
    account_label: &str,
) -> Vec<SessionSummary> {
    let files = collect_recent_jsonl_files(sessions_dir, 4, limit * 2);
    let mut out = Vec::new();

    for (path, mtime) in files {
        if out.len() >= limit {
            break;
        }
        let Ok(file) = File::open(&path) else {
            continue;
        };
        let reader = BufReader::new(file);
        let mut session_id: Option<String> = None;
        let mut cwd: Option<String> = None;
        let mut first_prompt: Option<String> = None;
        let mut model: Option<String> = None;
        let mut steps: u64 = 0;
        let mut skip_butler_file = false;

        for line in reader.lines().take(80).flatten() {
            let Ok(v) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            steps += 1;
            let kind = v.get("type").and_then(Value::as_str).unwrap_or("");
            if kind == "session_meta" {
                if let Some(id) = extract_codex_session_id(&v) {
                    session_id = Some(id);
                }
                if let Some(c) = v
                    .pointer("/payload/cwd")
                    .or_else(|| v.pointer("/payload/working_dir"))
                    .and_then(Value::as_str)
                {
                    cwd = Some(c.to_string());
                }
                if let Some(m) = v.pointer("/payload/model").and_then(Value::as_str) {
                    model = Some(m.to_string());
                }
            } else if kind == "turn_context" {
                if cwd.is_none()
                    && let Some(c) = v.pointer("/payload/cwd").and_then(Value::as_str)
                {
                    cwd = Some(c.to_string());
                }
                if model.is_none()
                    && let Some(m) = v.pointer("/payload/model").and_then(Value::as_str)
                {
                    model = Some(m.to_string());
                }
            } else if first_prompt.is_none()
                && kind == "event_msg"
                && v.pointer("/payload/type").and_then(Value::as_str) == Some("user_message")
                && let Some(msg) = v.pointer("/payload/message").and_then(Value::as_str)
            {
                let trimmed = msg.trim();
                if trimmed.contains("[NEKOHUB CHIEF-OF-STAFF BRIEF]")
                    || trimmed.contains("[GRAVITYHUB CHIEF-OF-STAFF BRIEF]")
                {
                    skip_butler_file = true;
                    break;
                }
                if !trimmed.is_empty() && !is_codex_bootstrap_prompt(trimmed) {
                    first_prompt = Some(trimmed.to_string());
                }
            } else if first_prompt.is_none()
                && kind == "response_item"
                && v.pointer("/payload/role").and_then(Value::as_str) == Some("user")
                && let Some(arr) = v.pointer("/payload/content").and_then(Value::as_array)
            {
                for item in arr {
                    if let Some(t) = item.get("text").and_then(Value::as_str) {
                        let trimmed = t.trim();
                        if trimmed.contains("[NEKOHUB CHIEF-OF-STAFF BRIEF]")
                            || trimmed.contains("[GRAVITYHUB CHIEF-OF-STAFF BRIEF]")
                        {
                            skip_butler_file = true;
                            break;
                        }
                        if !trimmed.is_empty() && !is_codex_bootstrap_prompt(trimmed) {
                            first_prompt = Some(trimmed.to_string());
                            break;
                        }
                    }
                }
                if skip_butler_file {
                    break;
                }
            }
            if session_id.is_some() && cwd.is_some() && first_prompt.is_some() && model.is_some() {
                break;
            }
        }

        if skip_butler_file {
            continue;
        }
        let sid = session_id.or_else(|| extract_codex_session_id_from_filename(&path));
        let Some(sid) = sid else {
            continue;
        };
        let Some(title_raw) = first_prompt else {
            continue;
        };
        let norm = cwd.as_deref().and_then(normalize_workspace_path);
        let (project_path, project_key, project_name) = match norm {
            Some(n) => (Some(n.display_path), n.group_key, n.project_name),
            None => (None, "codex-external".to_string(), "Codex".to_string()),
        };

        let updated_at = DateTime::<Utc>::from_timestamp(mtime, 0)
            .unwrap_or_else(Utc::now)
            .to_rfc3339();
        let title = compact_title(&title_raw, 68);

        out.push(SessionSummary {
            id: sid,
            provider: ProviderKind::Codex,
            origin: SessionOrigin::Codex,
            title: title.clone(),
            preview: title,
            project_path,
            project_key,
            project_name,
            status: RunStatus::Idle,
            step_count: steps.max(1),
            updated_at,
            model,
            mode: Some("auto".to_string()),
            thought_level: Some("high".to_string()),
            context_used: None,
            context_limit: None,
            resumable: true,
            is_live_attached: false,
            has_background_tasks: false,
            background_tasks: Vec::new(),
            account_id: None,
            account_label: Some(account_label.to_string()),
            worktree_path: None,
            worktree_branch: None,
            parent_session_id: None,
            role_label: None,
            is_butler: false,
        });
    }

    out
}

/// Strictly read-only `SQLite` reader for `OpenCode` (`~/.local/share/opencode/opencode.db`).
/// Filters out subagent child threads (`parent_id IS NULL`) and archived sessions.
fn scan_opencode_sqlite(db_path: &Path, limit: usize, account_label: &str) -> Vec<SessionSummary> {
    if !db_path.is_file() || limit == 0 {
        return Vec::new();
    }
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let Ok(conn) = Connection::open_with_flags(db_path, flags) else {
        return Vec::new();
    };
    let _ = conn.busy_timeout(std::time::Duration::from_millis(250));

    let Ok(mut stmt) = conn.prepare(
        "SELECT id, title, directory, time_updated \
         FROM session \
         WHERE parent_id IS NULL AND time_archived IS NULL \
         ORDER BY time_updated DESC \
         LIMIT ?1",
    ) else {
        return Vec::new();
    };

    let limit_i64 = i64::try_from(limit).unwrap_or(i64::MAX);
    let Ok(rows) = stmt.query_map([limit_i64], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, Option<String>>(1)?,
            row.get::<_, Option<String>>(2)?,
            row.get::<_, Option<i64>>(3)?,
        ))
    }) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for row in rows.flatten() {
        let (id, raw_title, raw_dir, time_updated_ms) = row;
        if id.trim().is_empty() {
            continue;
        }
        let norm = raw_dir.as_deref().and_then(normalize_workspace_path);
        let (project_path, project_key, project_name) = match norm {
            Some(n) => (Some(n.display_path), n.group_key, n.project_name),
            None => (
                None,
                "opencode-external".to_string(),
                "OpenCode".to_string(),
            ),
        };

        let updated_at = format_epoch_timestamp(time_updated_ms);
        let title = compact_title(
            raw_title
                .as_deref()
                .filter(|t| !t.trim().is_empty())
                .unwrap_or("OpenCode Session"),
            68,
        );

        out.push(SessionSummary {
            id,
            provider: ProviderKind::OpenCode,
            origin: SessionOrigin::OpenCode,
            title: title.clone(),
            preview: title,
            project_path,
            project_key,
            project_name,
            status: RunStatus::Idle,
            step_count: 1,
            updated_at,
            model: None,
            mode: Some("turbo".to_string()),
            thought_level: None,
            context_used: None,
            context_limit: None,
            resumable: true,
            is_live_attached: false,
            has_background_tasks: false,
            background_tasks: Vec::new(),
            account_id: None,
            account_label: Some(account_label.to_string()),
            worktree_path: None,
            worktree_branch: None,
            parent_session_id: None,
            role_label: None,
            is_butler: false,
        });
    }

    out
}

/// Best-effort read-only scanner for local Neko Core JSONL session files if present.
fn scan_neko_history(home: &Path, limit: usize) -> Vec<SessionSummary> {
    let candidates = [
        home.join(".neko").join("sessions"),
        home.join(".local")
            .join("share")
            .join("neko")
            .join("sessions"),
        home.join(".config").join("neko").join("sessions"),
    ];
    let mut out = Vec::new();
    for dir in candidates {
        if out.len() >= limit {
            break;
        }
        let files = collect_recent_jsonl_files(&dir, 2, limit.saturating_sub(out.len()));
        for (path, mtime) in files {
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            let Ok(file) = File::open(&path) else {
                continue;
            };
            let reader = BufReader::new(file);
            let mut cwd: Option<String> = None;
            let mut first_prompt: Option<String> = None;
            let mut steps: u64 = 0;
            for line in reader.lines().take(50).flatten() {
                let Ok(v) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                steps += 1;
                if cwd.is_none()
                    && let Some(c) = v.get("cwd").and_then(Value::as_str)
                    && !c.trim().is_empty()
                {
                    cwd = Some(c.to_string());
                }
                if first_prompt.is_none()
                    && matches!(v.get("role").and_then(Value::as_str), Some("user"))
                    && let Some(t) = v.get("content").and_then(Value::as_str)
                    && !t.trim().is_empty()
                {
                    first_prompt = Some(t.trim().to_string());
                }
                if cwd.is_some() && first_prompt.is_some() {
                    break;
                }
            }
            let title = compact_title(first_prompt.as_deref().unwrap_or(stem), 68);
            let norm = cwd.as_deref().and_then(normalize_workspace_path);
            let (project_path, project_key, project_name) = match norm {
                Some(n) => (Some(n.display_path), n.group_key, n.project_name),
                None => (None, "neko-external".to_string(), "Neko Core".to_string()),
            };
            let updated_at = DateTime::<Utc>::from_timestamp(mtime, 0)
                .unwrap_or_else(Utc::now)
                .to_rfc3339();
            out.push(SessionSummary {
                id: stem.to_string(),
                provider: ProviderKind::NekoCore,
                origin: SessionOrigin::NekoCore,
                title: title.clone(),
                preview: title,
                project_path,
                project_key,
                project_name,
                status: RunStatus::Idle,
                step_count: steps.max(1),
                updated_at,
                model: None,
                mode: Some("turbo".to_string()),
                thought_level: None,
                context_used: None,
                context_limit: None,
                resumable: true,
                is_live_attached: false,
                has_background_tasks: false,
                background_tasks: Vec::new(),
                account_id: None,
                account_label: Some("Mặc định".to_string()),
                worktree_path: None,
                worktree_branch: None,
                parent_session_id: None,
                role_label: None,
                is_butler: false,
            });
        }
    }
    out
}

fn extract_claude_user_text(v: &Value) -> Option<String> {
    let content = v.pointer("/message/content")?;
    if let Some(s) = content.as_str() {
        let t = s.trim();
        if !t.is_empty() && !t.starts_with('<') {
            return Some(t.to_string());
        }
    }
    if let Some(arr) = content.as_array() {
        for item in arr {
            if item.get("type").and_then(Value::as_str) == Some("text")
                && let Some(t) = item.get("text").and_then(Value::as_str)
            {
                let trimmed = t.trim();
                if !trimmed.is_empty() && !trimmed.starts_with('<') {
                    return Some(trimmed.to_string());
                }
            }
        }
    }
    None
}

fn compact_title(raw: &str, max_chars: usize) -> String {
    let first_line = raw
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("Session");
    let compact: String = first_line.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = compact.chars();
    let taken: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{}…", taken.trim_end())
    } else {
        taken
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn scans_opencode_sqlite_readonly_and_skips_subagents() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("opencode.db");
        let conn = Connection::open(&db_path).unwrap();
        conn.execute_batch(
            "CREATE TABLE session (
                id TEXT PRIMARY KEY,
                parent_id TEXT,
                directory TEXT,
                title TEXT,
                time_updated INTEGER,
                time_archived INTEGER
            );
            CREATE TABLE message (
                id TEXT PRIMARY KEY,
                session_id TEXT,
                time_created INTEGER,
                time_updated INTEGER,
                data TEXT
            );
            CREATE TABLE part (
                id TEXT PRIMARY KEY,
                message_id TEXT,
                session_id TEXT,
                time_created INTEGER,
                time_updated INTEGER,
                data TEXT
            );
            INSERT INTO session (id, parent_id, directory, title, time_updated, time_archived) VALUES
                ('ses_main_1', NULL, 'E:\\\\Sach\\\\Test\\\\GravityHub', 'Build multi-device view', 1796021698813, NULL),
                ('ses_child_1', 'ses_main_1', 'E:\\\\Sach\\\\Test\\\\GravityHub', 'Subagent thread', 1796021699999, NULL),
                ('ses_arch_1', NULL, 'E:\\\\Sach\\\\Test\\\\GravityHub', 'Archived chat', 1796021700000, 1796021700500);
            INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES
                ('msg_1', 'ses_main_1', 1796021698000, 1796021698000, '{\"role\":\"user\"}'),
                ('msg_2', 'ses_main_1', 1796021698500, 1796021698800, '{\"role\":\"assistant\",\"modelID\":\"claude-opus-4-6\"}');
            INSERT INTO part (id, message_id, session_id, time_created, time_updated, data) VALUES
                ('p_1', 'msg_1', 'ses_main_1', 1796021698001, 1796021698001, '{\"type\":\"text\",\"text\":\"Inspect repo\"}'),
                ('p_2', 'msg_2', 'ses_main_1', 1796021698501, 1796021698501, '{\"type\":\"reasoning\",\"text\":\"Checking files\"}'),
                ('p_3', 'msg_2', 'ses_main_1', 1796021698600, 1796021698600, '{\"type\":\"tool\",\"tool\":\"bash\",\"callID\":\"call_9\",\"state\":{\"status\":\"completed\",\"input\":{\"command\":\"git status\"},\"output\":\"clean\"}}'),
                ('p_4', 'msg_2', 'ses_main_1', 1796021698800, 1796021698800, '{\"type\":\"text\",\"text\":\"Repo is clean.\"}');",
        )
        .unwrap();
        drop(conn);

        let items = scan_opencode_sqlite(&db_path, 10, "OpenCode #2");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].id, "ses_main_1");
        assert_eq!(items[0].provider, ProviderKind::OpenCode);
        assert_eq!(items[0].title, "Build multi-device view");
        assert_eq!(items[0].account_label.as_deref(), Some("OpenCode #2"));

        let timeline = load_opencode_timeline_from_db(&db_path, "ses_main_1");
        assert_eq!(timeline.len(), 4);
        assert!(matches!(
            timeline[0].payload,
            TimelineItemKind::UserMessage { .. }
        ));
        assert!(matches!(
            timeline[1].payload,
            TimelineItemKind::Thinking { .. }
        ));
        match &timeline[2].payload {
            TimelineItemKind::ToolCall { tool } => {
                assert_eq!(tool.name, "bash");
                assert_eq!(tool.output, Some(Value::String("clean".into())));
            }
            other => panic!("expected tool call, got {other:?}"),
        }
        assert!(matches!(
            timeline[3].payload,
            TimelineItemKind::AssistantMessage { .. }
        ));
    }

    #[test]
    fn scans_and_hydrates_codex_0160_session_id_and_rollout() {
        let dir = tempdir().unwrap();
        let file_path = dir
            .path()
            .join("rollout-2026-12-04T20-00-00-019d702a-32f9-7780-954d-f6a206a295d4.jsonl");
        let content = concat!(
            "{\"timestamp\":\"2026-12-04T13:00:00Z\",\"type\":\"session_meta\",\"payload\":{\"session_id\":\"019d702a-32f9-7780-954d-f6a206a295d4\",\"working_dir\":\"E:/Sach/Test/GravityHub\"}}\n",
            "{\"timestamp\":\"2026-12-04T13:00:01Z\",\"type\":\"turn_context\",\"payload\":{\"model\":\"gpt-6.1-terra\"}}\n",
            "{\"timestamp\":\"2026-12-04T13:00:02Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"user_message\",\"message\":\"Fix codex adapter\"}}\n",
            "{\"timestamp\":\"2026-12-04T13:00:03Z\",\"type\":\"response_item\",\"payload\":{\"type\":\"function_call\",\"call_id\":\"fc_1\",\"name\":\"shell\",\"arguments\":\"{\\\"command\\\":\\\"cargo check\\\"}\"}}\n",
            "{\"timestamp\":\"2026-12-04T13:00:04Z\",\"type\":\"response_item\",\"payload\":{\"type\":\"function_call_output\",\"call_id\":\"fc_1\",\"output\":\"Finished dev\"}}\n",
            "{\"timestamp\":\"2026-12-04T13:00:05Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"agent_message\",\"message\":\"Done!\"}}\n"
        );
        std::fs::write(&file_path, content).unwrap();

        let summaries = scan_codex_history(dir.path(), 10, "Mặc định");
        assert_eq!(summaries.len(), 1);
        assert_eq!(summaries[0].id, "019d702a-32f9-7780-954d-f6a206a295d4");
        assert_eq!(summaries[0].model.as_deref(), Some("gpt-6.1-terra"));

        let timeline = load_codex_timeline_from_file(&file_path);
        assert_eq!(timeline.len(), 3);
        match &timeline[1].payload {
            TimelineItemKind::ToolCall { tool } => {
                assert_eq!(tool.name, "shell");
                assert_eq!(tool.output, Some(Value::String("Finished dev".into())));
            }
            other => panic!("expected tool call, got {other:?}"),
        }
    }

    #[test]
    fn hydrates_claude_code_jsonl_with_tool_results() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("sess-claude-1234.jsonl");
        let content = concat!(
            "{\"type\":\"user\",\"timestamp\":\"2026-12-04T12:00:00Z\",\"message\":{\"role\":\"user\",\"content\":\"Check tests\"}}\n",
            "{\"type\":\"assistant\",\"timestamp\":\"2026-12-04T12:00:01Z\",\"message\":{\"model\":\"claude-opus-4-6\",\"content\":[{\"type\":\"thinking\",\"thinking\":\"Need cargo test\"},{\"type\":\"tool_use\",\"id\":\"tu_1\",\"name\":\"Bash\",\"input\":{\"command\":\"cargo test\"}}]}}\n",
            "{\"type\":\"user\",\"timestamp\":\"2026-12-04T12:00:02Z\",\"message\":{\"role\":\"user\",\"content\":[{\"type\":\"tool_result\",\"tool_use_id\":\"tu_1\",\"content\":\"all 10 passed\"}]}}\n",
            "{\"type\":\"assistant\",\"timestamp\":\"2026-12-04T12:00:03Z\",\"message\":{\"model\":\"claude-opus-4-6\",\"content\":[{\"type\":\"text\",\"text\":\"All tests pass.\"}]}}\n"
        );
        std::fs::write(&file_path, content).unwrap();

        let timeline = load_claude_timeline_from_file(&file_path);
        assert_eq!(timeline.len(), 4);
        assert!(matches!(
            timeline[0].payload,
            TimelineItemKind::UserMessage { .. }
        ));
        assert!(matches!(
            timeline[1].payload,
            TimelineItemKind::Thinking { .. }
        ));
        match &timeline[2].payload {
            TimelineItemKind::ToolCall { tool } => {
                assert_eq!(tool.name, "Bash");
                assert_eq!(tool.status.as_deref(), Some("completed"));
                assert_eq!(tool.output, Some(Value::String("all 10 passed".into())));
            }
            other => panic!("expected tool call, got {other:?}"),
        }
        assert!(matches!(
            timeline[3].payload,
            TimelineItemKind::AssistantMessage { .. }
        ));
    }
}
