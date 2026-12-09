use std::borrow::Cow;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::Path;
use std::time::SystemTime;

use chrono::{DateTime, Duration, Utc};
use gravity_protocol::{
    BackgroundTaskInfo, BackgroundTaskKind, DiffStats, NoticeLevel, TimelineItem, TimelineItemKind,
    TokenUsage, ToolCallInfo,
};
use memchr::memchr_iter;
use serde::Deserialize;
use serde_json::Value;

use crate::db::VaultError;
use crate::diff_stats::{clip_chars, compact_tool_args, compute_diff_stats, is_file_mutation_tool};

const MAX_RECORD_BYTES: usize = 4 * 1024 * 1024;
const MAX_TOOL_OUTPUT_CHARS: usize = 1_200;
const MAX_READ_OUTPUT_CHARS: usize = 240;

#[derive(Debug, Default, Clone)]
pub struct BackgroundTaskDelta {
    pub clear_all: bool,
    pub started: Vec<BackgroundTaskInfo>,
    pub ended_ids: Vec<String>,
    pub last_record_ended_turn: Option<bool>,
}

#[derive(Debug, Default, Clone)]
pub struct BackgroundTaskTracker {
    active: Vec<BackgroundTaskInfo>,
    pub last_record_ended_turn: bool,
}

impl BackgroundTaskTracker {
    pub fn apply_delta(&mut self, delta: &BackgroundTaskDelta) {
        if delta.clear_all {
            self.active.clear();
        }
        for task in &delta.started {
            let norm_label = task.label.trim().to_ascii_lowercase();
            self.active.retain(|existing| {
                if existing.id == task.id {
                    return false;
                }
                if task.kind != BackgroundTaskKind::Timer
                    && existing.kind == task.kind
                    && existing.label.trim().to_ascii_lowercase() == norm_label
                {
                    return false;
                }
                true
            });
            self.active.push(task.clone());
        }
        for ended_id in &delta.ended_ids {
            self.active.retain(|t| {
                if t.id == *ended_id {
                    return false;
                }
                if t.kind == BackgroundTaskKind::Timer
                    && let Some(ref cond) = t.timer_condition
                    && (cond == ended_id || cond == "any")
                {
                    return false;
                }
                true
            });
        }
        if let Some(ended) = delta.last_record_ended_turn {
            self.last_record_ended_turn = ended;
        }
    }

    pub fn snapshot_live(
        &self,
        now: DateTime<Utc>,
        not_fully_idle: bool,
        tasks_dir: Option<&Path>,
    ) -> Vec<BackgroundTaskInfo> {
        if !not_fully_idle {
            return Vec::new();
        }
        let max_cmd_age = Duration::hours(6);
        let max_log_age = std::time::Duration::from_hours(2);
        let sys_now = SystemTime::now();

        let mut out: Vec<BackgroundTaskInfo> = self
            .active
            .iter()
            .filter(|task| match task.kind {
                BackgroundTaskKind::Subagent => true,
                BackgroundTaskKind::Timer => task
                    .expires_at
                    .as_deref()
                    .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                    .is_some_and(|exp| exp.with_timezone(&Utc) > now),
                BackgroundTaskKind::Command | BackgroundTaskKind::Daemon => {
                    let recent_start = DateTime::parse_from_rfc3339(&task.started_at)
                        .ok()
                        .is_some_and(|st| {
                            now.signed_duration_since(st.with_timezone(&Utc)) <= max_cmd_age
                        });
                    if recent_start {
                        return true;
                    }
                    if let Some(dir) = tasks_dir
                        && let Some((_, short_id)) = task.id.rsplit_once('/')
                    {
                        let log_path = dir.join(format!("{short_id}.log"));
                        if let Ok(meta) = std::fs::metadata(log_path)
                            && let Ok(modified) = meta.modified()
                            && let Ok(elapsed) = sys_now.duration_since(modified)
                            && elapsed <= max_log_age
                        {
                            return true;
                        }
                    }
                    false
                }
            })
            .cloned()
            .collect();

        out.sort_by(|a, b| {
            let rank = |k: BackgroundTaskKind| match k {
                BackgroundTaskKind::Subagent => 0u8,
                BackgroundTaskKind::Timer => 1u8,
                BackgroundTaskKind::Command => 2u8,
                BackgroundTaskKind::Daemon => 3u8,
            };
            rank(a.kind).cmp(&rank(b.kind)).then_with(|| {
                if a.kind == BackgroundTaskKind::Timer {
                    a.expires_at.cmp(&b.expires_at)
                } else {
                    b.started_at.cmp(&a.started_at)
                }
            })
        });
        out
    }
}

#[derive(Debug, Default)]
struct PendingCommandMeta {
    summary: Option<String>,
    command_line: Option<String>,
    is_daemon: bool,
}

#[derive(Debug, Default)]
struct PendingScheduleMeta {
    duration_secs: Option<u64>,
    cron: Option<String>,
    timer_condition: Option<String>,
}

#[derive(Debug, Default)]
struct PendingBgCalls {
    commands: VecDeque<PendingCommandMeta>,
    schedules: VecDeque<PendingScheduleMeta>,
}

#[derive(Debug, Default)]
pub struct TranscriptParseStats {
    pub lines_total: u64,
    pub lines_parsed: u64,
    pub parse_errors: u64,
    pub bytes_read: u64,
    pub next_offset: u64,
    pub latest_model: Option<String>,
    pub bg_delta: BackgroundTaskDelta,
}

#[derive(Debug)]
pub struct TranscriptChunk {
    pub items: Vec<TimelineItem>,
    pub stats: TranscriptParseStats,
}

/// Zero-copy borrowed JSONL record view: avoids heap allocation for unescaped
/// `source`, `type`, `created_at`, `model`, `content`, and `thinking` strings.
#[derive(Debug, Deserialize)]
struct RawTranscriptLine<'a> {
    #[serde(default)]
    step_index: u64,
    #[serde(default, borrow)]
    source: Cow<'a, str>,
    #[serde(default, rename = "type", borrow)]
    record_type: Cow<'a, str>,
    #[serde(default, borrow)]
    created_at: Cow<'a, str>,
    #[serde(default, borrow)]
    content: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    model: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    thinking: Option<Cow<'a, str>>,
    #[serde(default)]
    input_tokens: Option<u64>,
    #[serde(default)]
    output_tokens: Option<u64>,
    #[serde(default)]
    cache_read_tokens: Option<u64>,
    #[serde(default)]
    tool_calls: Vec<RawToolCall<'a>>,
    #[serde(default)]
    media: Vec<RawMediaItem<'a>>,
    #[serde(default)]
    truncated_fields: Vec<Cow<'a, str>>,
}

#[derive(Debug, Deserialize)]
struct RawMediaItem<'a> {
    #[serde(default, borrow)]
    uri: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    mime_type: Option<Cow<'a, str>>,
}

#[derive(Debug, Deserialize)]
struct RawToolCall<'a> {
    #[serde(default, borrow)]
    id: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    name: Cow<'a, str>,
    #[serde(default)]
    args: Option<Value>,
}

#[derive(Debug, Deserialize)]
struct FullStepLine<'a> {
    #[serde(default)]
    step_index: u64,
    #[serde(default, borrow)]
    content: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    tool_calls: Vec<RawToolCall<'a>>,
}

/// Parses an Antigravity `transcript.jsonl` starting at `start_offset` using
/// single-read buffering, SIMD `memchr` newline scanning, and borrowed zero-copy JSON slices.
/// When compact `transcript.jsonl` truncates large `write_file`/`edit_file` args or long user
/// messages, enriches exact `+N -M` diff stats and full user text from sibling `transcript_full.jsonl`.
pub fn parse_transcript_from_offset(
    path: &Path,
    start_offset: u64,
) -> Result<TranscriptChunk, VaultError> {
    let mut file = File::open(path)?;
    let file_len = file.metadata()?.len();
    let effective_offset = if start_offset > file_len {
        0
    } else {
        start_offset
    };

    let remaining = usize::try_from(file_len.saturating_sub(effective_offset)).unwrap_or(0);
    let mut stats = TranscriptParseStats {
        next_offset: effective_offset,
        ..Default::default()
    };

    if remaining == 0 {
        return Ok(TranscriptChunk {
            items: Vec::new(),
            stats,
        });
    }

    file.seek(SeekFrom::Start(effective_offset))?;
    let mut data = Vec::with_capacity(remaining);
    file.read_to_end(&mut data)?;

    let mut items = Vec::with_capacity((data.len() / 2048).max(16));
    let mut truncated_diff_steps = HashSet::new();
    let mut truncated_user_steps = HashSet::new();
    let mut truncated_assistant_steps = HashSet::new();
    let mut pending_bg = PendingBgCalls::default();
    let session_id = extract_session_id_from_path(path);

    let mut pos = 0usize;
    for nl in memchr_iter(b'\n', &data) {
        let line_slice = &data[pos..nl];
        let consumed = (nl + 1 - pos) as u64;
        pos = nl + 1;
        process_line_slice(
            line_slice,
            consumed,
            session_id.as_deref(),
            &mut stats,
            &mut items,
            &mut truncated_diff_steps,
            &mut truncated_user_steps,
            &mut truncated_assistant_steps,
            &mut pending_bg,
        );
    }

    // Handle final line without trailing newline on cold reads (offset == 0) ONLY if it is
    // already a complete, valid JSON object; never advance `next_offset` past a mid-flush partial line.
    if pos < data.len() && effective_offset == 0 {
        let line_slice = &data[pos..];
        let trimmed = trim_ascii_whitespace(line_slice);
        if !trimmed.is_empty() && serde_json::from_slice::<RawTranscriptLine<'_>>(trimmed).is_ok() {
            let consumed = line_slice.len() as u64;
            process_line_slice(
                line_slice,
                consumed,
                session_id.as_deref(),
                &mut stats,
                &mut items,
                &mut truncated_diff_steps,
                &mut truncated_user_steps,
                &mut truncated_assistant_steps,
                &mut pending_bg,
            );
        }
    }

    if (!truncated_diff_steps.is_empty()
        || !truncated_user_steps.is_empty()
        || !truncated_assistant_steps.is_empty())
        && let Some(parent) = path.parent()
    {
        let full_path = parent.join("transcript_full.jsonl");
        if full_path.is_file() {
            enrich_truncated_from_full(
                &full_path,
                &truncated_diff_steps,
                &truncated_user_steps,
                &truncated_assistant_steps,
                &mut items,
            );
        }
    }

    Ok(TranscriptChunk { items, stats })
}

fn extract_session_id_from_path(path: &Path) -> Option<String> {
    let logs = path.parent()?;
    if logs.file_name()?.to_string_lossy() != "logs" {
        return None;
    }
    let sys = logs.parent()?;
    if sys.file_name()?.to_string_lossy() != ".system_generated" {
        return None;
    }
    let session_dir = sys.parent()?;
    let id = session_dir.file_name()?.to_string_lossy().to_string();
    if id.is_empty() || id.contains(['/', '\\']) || id.contains("..") {
        None
    } else {
        Some(id)
    }
}

fn extract_media_urls(session_id: Option<&str>, media: &[RawMediaItem<'_>]) -> Vec<String> {
    let Some(sid) = session_id else {
        return Vec::new();
    };
    let mut urls = Vec::new();
    for item in media {
        let Some(uri) = item.uri.as_deref() else {
            continue;
        };
        if let Some(mime) = item.mime_type.as_deref()
            && !mime.is_empty()
            && !mime.starts_with("image/")
        {
            continue;
        }
        let normalized = uri.replace('\\', "/");
        if let Some((_, file)) = normalized.rsplit_once("/.user_uploaded/") {
            let fname = file.trim();
            if !fname.is_empty() && !fname.contains(['/', '\\', '\0']) && !fname.contains("..") {
                urls.push(format!("/api/sessions/{sid}/media/{fname}"));
            }
        }
    }
    urls
}

#[allow(clippy::too_many_arguments)]
fn process_line_slice(
    raw_line: &[u8],
    consumed: u64,
    session_id: Option<&str>,
    stats: &mut TranscriptParseStats,
    items: &mut Vec<TimelineItem>,
    truncated_diff_steps: &mut HashSet<u64>,
    truncated_user_steps: &mut HashSet<u64>,
    truncated_assistant_steps: &mut HashSet<u64>,
    pending_bg: &mut PendingBgCalls,
) {
    let line_offset = stats.next_offset;
    stats.next_offset += consumed;
    stats.bytes_read += consumed;
    stats.lines_total += 1;

    if raw_line.len() > MAX_RECORD_BYTES {
        stats.parse_errors += 1;
        return;
    }

    let trimmed = trim_ascii_whitespace(raw_line);
    if trimmed.is_empty() {
        return;
    }

    match serde_json::from_slice::<RawTranscriptLine<'_>>(trimmed) {
        Ok(raw) => {
            stats.lines_parsed += 1;
            if let Some(ref m) = raw.model {
                let mt = m.trim();
                if !mt.is_empty() {
                    stats.latest_model = Some(mt.to_string());
                }
            }
            convert_record(
                raw,
                line_offset,
                session_id,
                items,
                truncated_diff_steps,
                truncated_user_steps,
                truncated_assistant_steps,
                pending_bg,
                &mut stats.bg_delta,
            );
        }
        Err(_) => {
            stats.parse_errors += 1;
        }
    }
}

fn trim_ascii_whitespace(mut bytes: &[u8]) -> &[u8] {
    while let Some((first, rest)) = bytes.split_first() {
        if first.is_ascii_whitespace() {
            bytes = rest;
        } else {
            break;
        }
    }
    while let Some((last, rest)) = bytes.split_last() {
        if last.is_ascii_whitespace() {
            bytes = rest;
        } else {
            break;
        }
    }
    bytes
}

/// Fast zero-deserialization extractor for `"step_index":<u64>` near the start of a JSONL line.
fn extract_step_index_fast(line: &[u8]) -> Option<u64> {
    const NEEDLE: &[u8] = b"\"step_index\":";
    let search_window = &line[..line.len().min(128)];
    let idx = search_window
        .windows(NEEDLE.len())
        .position(|w| w == NEEDLE)?;
    let mut rest = &search_window[idx + NEEDLE.len()..];
    while let Some((b, tail)) = rest.split_first() {
        if b.is_ascii_whitespace() {
            rest = tail;
        } else {
            break;
        }
    }
    let mut num = 0u64;
    let mut digits = 0usize;
    for &b in rest {
        if b.is_ascii_digit() {
            num = num.checked_mul(10)?.checked_add(u64::from(b - b'0'))?;
            digits += 1;
        } else {
            break;
        }
    }
    (digits > 0).then_some(num)
}

/// Streams `transcript_full.jsonl` with a reusable 64 KiB line buffer and early-exits
/// as soon as every requested truncated step has been enriched (1,000× lower peak RAM).
fn enrich_truncated_from_full(
    full_path: &Path,
    wanted_diff_steps: &HashSet<u64>,
    wanted_user_steps: &HashSet<u64>,
    wanted_assistant_steps: &HashSet<u64>,
    items: &mut [TimelineItem],
) {
    let Ok(file) = File::open(full_path) else {
        return;
    };
    let Ok(meta) = file.metadata() else {
        return;
    };
    if meta.len() > 64 * 1024 * 1024 {
        return;
    }

    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut line_buf = Vec::with_capacity(16 * 1024);
    let mut exact_stats: HashMap<(u64, usize), DiffStats> = HashMap::new();
    let mut exact_user_text: HashMap<u64, String> = HashMap::new();
    let mut exact_assistant_text: HashMap<u64, String> = HashMap::new();
    let mut resolved_diff_steps = 0usize;

    loop {
        line_buf.clear();
        let Ok(n) = reader.read_until(b'\n', &mut line_buf) else {
            break;
        };
        if n == 0 {
            break;
        }
        let Some(step) = extract_step_index_fast(&line_buf) else {
            continue;
        };
        let need_diff = wanted_diff_steps.contains(&step);
        let need_user = wanted_user_steps.contains(&step);
        let need_asst = wanted_assistant_steps.contains(&step);
        if !need_diff && !need_user && !need_asst {
            continue;
        }
        if let Ok(parsed) =
            serde_json::from_slice::<FullStepLine<'_>>(trim_ascii_whitespace(&line_buf))
        {
            if need_diff {
                resolved_diff_steps += 1;
                for (idx, tc) in parsed.tool_calls.iter().enumerate() {
                    if let Some(ds) = compute_diff_stats(tc.name.as_ref(), tc.args.as_ref()) {
                        exact_stats.insert((parsed.step_index, idx), ds);
                    }
                }
            }
            if need_user
                && let Some(full_text) = parsed.content.as_deref().and_then(|c| {
                    extract_user_request(c).or_else(|| extract_sidecar_user_prompt(c))
                })
            {
                exact_user_text.insert(parsed.step_index, full_text);
            }
            if need_asst
                && let Some(full_text) = parsed.content.as_deref()
                && !full_text.trim().is_empty()
            {
                exact_assistant_text.insert(parsed.step_index, full_text.to_string());
            }
            if resolved_diff_steps >= wanted_diff_steps.len()
                && exact_user_text.len() >= wanted_user_steps.len()
                && exact_assistant_text.len() >= wanted_assistant_steps.len()
            {
                break;
            }
        }
    }

    if exact_stats.is_empty() && exact_user_text.is_empty() && exact_assistant_text.is_empty() {
        return;
    }

    let mut per_step_counter: HashMap<u64, usize> = HashMap::new();
    for item in items.iter_mut() {
        match &mut item.payload {
            TimelineItemKind::ToolCall { tool } => {
                let entry = per_step_counter.entry(item.step_index).or_insert(0);
                let idx = *entry;
                *entry += 1;
                if let Some(ds) = exact_stats.get(&(item.step_index, idx)) {
                    tool.diff_stats = Some(*ds);
                }
            }
            TimelineItemKind::UserMessage { text, .. } => {
                if text.contains("<truncated ")
                    && let Some(full) = exact_user_text.get(&item.step_index)
                {
                    text.clone_from(full);
                }
            }
            TimelineItemKind::AssistantMessage { text, .. } => {
                if text.contains("<truncated ")
                    && let Some(full) = exact_assistant_text.get(&item.step_index)
                {
                    text.clone_from(full);
                }
            }
            _ => {}
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn convert_record(
    raw: RawTranscriptLine<'_>,
    line_offset: u64,
    session_id: Option<&str>,
    out: &mut Vec<TimelineItem>,
    truncated_diff_steps: &mut HashSet<u64>,
    truncated_user_steps: &mut HashSet<u64>,
    truncated_assistant_steps: &mut HashSet<u64>,
    pending_bg: &mut PendingBgCalls,
    bg_delta: &mut BackgroundTaskDelta,
) {
    let step = raw.step_index;
    let source = raw.source.as_ref();
    let record_type = raw.record_type.as_ref();

    if source == "SYSTEM" && record_type == "SYSTEM_MESSAGE" {
        if let Some(content) = raw.content.as_deref() {
            if content.contains("All your background tasks have been stopped") {
                bg_delta.clear_all = true;
                bg_delta.started.clear();
                bg_delta.ended_ids.clear();
            }
            let ended = extract_ended_task_ids(content);
            if !ended.is_empty() {
                bg_delta.ended_ids.extend(ended);
                bg_delta.last_record_ended_turn = Some(false);
            } else if let Some(prompt_text) = extract_sidecar_user_prompt(content) {
                bg_delta.last_record_ended_turn = Some(false);
                if raw.truncated_fields.iter().any(|f| f.as_ref() == "content")
                    || prompt_text.contains("<truncated ")
                {
                    truncated_user_steps.insert(step);
                }
                out.push(TimelineItem {
                    id: format!("step-{step}-o{line_offset}-user"),
                    step_index: step,
                    timestamp: raw.created_at.into_owned(),
                    payload: TimelineItemKind::UserMessage {
                        text: prompt_text,
                        images: Vec::new(),
                    },
                });
            }
        }
        return;
    }

    if (source == "USER_EXPLICIT" || source == "USER")
        && (record_type == "USER_INPUT" || record_type == "REQUEST")
    {
        bg_delta.last_record_ended_turn = Some(false);
        let images = extract_media_urls(session_id, &raw.media);
        let text_opt = raw.content.as_deref().and_then(extract_user_request);
        if text_opt.is_some() || !images.is_empty() {
            let text = text_opt.unwrap_or_default();
            if raw.truncated_fields.iter().any(|f| f.as_ref() == "content")
                || text.contains("<truncated ")
            {
                truncated_user_steps.insert(step);
            }
            out.push(TimelineItem {
                id: format!("step-{step}-o{line_offset}-user"),
                step_index: step,
                timestamp: raw.created_at.into_owned(),
                payload: TimelineItemKind::UserMessage { text, images },
            });
        }
        return;
    }

    if source == "MODEL" && record_type == "PLANNER_RESPONSE" {
        let ts = raw.created_at.as_ref();
        let has_truncated_tools = raw
            .truncated_fields
            .iter()
            .any(|f| f.as_ref() == "tool_calls");
        let had_tool_calls = !raw.tool_calls.is_empty();

        if let Some(thought) = raw.thinking.as_deref() {
            let trimmed = thought.trim();
            if !trimmed.is_empty() {
                out.push(TimelineItem {
                    id: format!("step-{step}-o{line_offset}-think"),
                    step_index: step,
                    timestamp: ts.to_string(),
                    payload: TimelineItemKind::Thinking {
                        text: trimmed.to_string(),
                    },
                });
            }
        }

        if had_tool_calls {
            // Tool outputs always follow their immediately preceding PLANNER_RESPONSE;
            // clearing stale entries prevents earlier synchronous commands from mislabeling
            // later background tasks.
            pending_bg.commands.clear();
            pending_bg.schedules.clear();
        }

        for (idx, tc) in raw.tool_calls.into_iter().enumerate() {
            if tc.name.is_empty() {
                continue;
            }
            if tc.name.as_ref() == "run_command" {
                pending_bg.commands.push_back(PendingCommandMeta {
                    summary: extract_bg_arg_str(tc.args.as_ref(), "toolSummary"),
                    command_line: extract_bg_arg_str(tc.args.as_ref(), "CommandLine"),
                    is_daemon: extract_bg_arg_bool(tc.args.as_ref(), "IsDaemon"),
                });
                if pending_bg.commands.len() > 16 {
                    pending_bg.commands.pop_front();
                }
            } else if tc.name.as_ref() == "schedule" {
                pending_bg.schedules.push_back(PendingScheduleMeta {
                    duration_secs: extract_bg_arg_u64(tc.args.as_ref(), "DurationSeconds"),
                    cron: extract_bg_arg_str(tc.args.as_ref(), "CronExpression"),
                    timer_condition: extract_bg_arg_str(tc.args.as_ref(), "TimerCondition"),
                });
                if pending_bg.schedules.len() > 8 {
                    pending_bg.schedules.pop_front();
                }
            }
            if has_truncated_tools && is_file_mutation_tool(tc.name.as_ref()) {
                truncated_diff_steps.insert(step);
            }
            let diff_stats = compute_diff_stats(tc.name.as_ref(), tc.args.as_ref());
            let compact_input = compact_tool_args(tc.name.as_ref(), tc.args);
            let call_id = tc.id.map_or_else(
                || format!("step-{step}-o{line_offset}-tool-{idx}"),
                Cow::into_owned,
            );
            out.push(TimelineItem {
                id: format!("step-{step}-o{line_offset}-tc-{idx}"),
                step_index: step,
                timestamp: ts.to_string(),
                payload: TimelineItemKind::ToolCall {
                    tool: ToolCallInfo {
                        id: call_id,
                        name: tc.name.into_owned(),
                        title: None,
                        kind: None,
                        status: Some("completed".to_string()),
                        input: compact_input,
                        output: None,
                        diff_stats,
                    },
                },
            });
        }

        if let Some(content) = raw.content
            && !content.trim().is_empty()
        {
            if raw.truncated_fields.iter().any(|f| f.as_ref() == "content")
                || content.contains("<truncated ")
            {
                truncated_assistant_steps.insert(step);
            }
            if !had_tool_calls {
                bg_delta.last_record_ended_turn = Some(true);
            }
            let usage = match (raw.input_tokens, raw.output_tokens) {
                (Some(inp), Some(out_tok)) => Some(TokenUsage {
                    input_tokens: inp,
                    output_tokens: out_tok,
                    cached_read_tokens: raw.cache_read_tokens.unwrap_or(0),
                    thought_tokens: 0,
                }),
                _ => None,
            };
            out.push(TimelineItem {
                id: format!("step-{step}-o{line_offset}-asst"),
                step_index: step,
                timestamp: raw.created_at.into_owned(),
                payload: TimelineItemKind::AssistantMessage {
                    text: content.into_owned(),
                    model: raw.model.map(Cow::into_owned),
                    usage,
                },
            });
        } else if had_tool_calls {
            bg_delta.last_record_ended_turn = Some(false);
        }
        return;
    }

    if source == "MODEL"
        && record_type == "GENERIC"
        && let Some(content) = raw.content.as_deref()
    {
        let trimmed = strip_tool_timestamp_boilerplate(content.trim());
        track_generic_background_events(
            trimmed,
            step,
            session_id,
            raw.created_at.as_ref(),
            pending_bg,
            bg_delta,
        );
        if trimmed.is_empty() || trimmed == "OK" || trimmed.starts_with("<SYSTEM_MESSAGE>") {
            return;
        }
        // Raw `read_file` and listing dumps account for most heavy transcript bytes and are
        // collapsed by default; keep a compact preview while preserving command exit logs.
        let is_verbose_listing = trimmed.contains("Showing lines ")
            || trimmed.contains("Showing binary file")
            || trimmed.starts_with("Made 1 replacement")
            || trimmed.starts_with("Created file.");
        let limit = if is_verbose_listing {
            MAX_READ_OUTPUT_CHARS
        } else {
            MAX_TOOL_OUTPUT_CHARS
        };
        let clipped = clip_chars(trimmed, limit);
        out.push(TimelineItem {
            id: format!("step-{step}-o{line_offset}-out"),
            step_index: step,
            timestamp: raw.created_at.into_owned(),
            payload: TimelineItemKind::ToolOutput {
                tool_call_id: None,
                text: clipped,
                exit_code: None,
            },
        });
        return;
    }

    if record_type.contains("ERROR")
        && let Some(content) = raw.content.as_deref()
    {
        let trimmed = content.trim();
        if !trimmed.is_empty() {
            out.push(TimelineItem {
                id: format!("step-{step}-o{line_offset}-err"),
                step_index: step,
                timestamp: raw.created_at.into_owned(),
                payload: TimelineItemKind::Notice {
                    level: NoticeLevel::Error,
                    text: trimmed.to_string(),
                },
            });
        }
    }
}

/// Extracts a user prompt delivered into Antigravity Desktop RAM via the official Sidecar
/// `agentapi send-message` CLI, which Antigravity records as:
/// `<SYSTEM_MESSAGE>\n[Message] timestamp=... sender=system priority=MESSAGE_PRIORITY_HIGH content=<prompt>\n</SYSTEM_MESSAGE>`.
/// Internal notices (`[Notice]`, `Task id`, `Background command`, etc.) are filtered out.
fn extract_sidecar_user_prompt(raw: &str) -> Option<String> {
    const MARKER: &str = "sender=system priority=MESSAGE_PRIORITY_HIGH content=";
    let start = raw.find(MARKER)? + MARKER.len();
    let tail = &raw[start..];
    let body = tail
        .split("</SYSTEM_MESSAGE>")
        .next()
        .unwrap_or(tail)
        .trim();
    let body = body.strip_prefix("-- ").unwrap_or(body).trim();
    if body.is_empty()
        || body.starts_with("[Notice]")
        || body.starts_with("Task id ")
        || body.starts_with("Background command ")
    {
        return None;
    }
    Some(body.to_string())
}

fn extract_bg_arg_str(args: Option<&Value>, key: &str) -> Option<String> {
    let val = args?.as_object()?.get(key)?;
    if let Some(s) = val.as_str() {
        let trimmed = s.trim();
        if trimmed.starts_with('"')
            && trimmed.ends_with('"')
            && let Ok(unquoted) = serde_json::from_str::<String>(trimmed)
        {
            let clean = unquoted.trim();
            return (!clean.is_empty()).then(|| clean.to_string());
        }
        return (!trimmed.is_empty()).then(|| trimmed.to_string());
    }
    None
}

fn extract_bg_arg_u64(args: Option<&Value>, key: &str) -> Option<u64> {
    let val = args?.as_object()?.get(key)?;
    if let Some(n) = val.as_u64() {
        return Some(n);
    }
    if let Some(s) = val.as_str() {
        return s.trim().trim_matches('"').parse::<u64>().ok();
    }
    None
}

fn extract_bg_arg_bool(args: Option<&Value>, key: &str) -> bool {
    let Some(val) = args.and_then(Value::as_object).and_then(|o| o.get(key)) else {
        return false;
    };
    val.as_bool().unwrap_or_else(|| {
        val.as_str()
            .is_some_and(|s| s.trim().eq_ignore_ascii_case("true"))
    })
}

fn format_timer_label(duration_secs: Option<u64>, cron: Option<&str>) -> String {
    if let Some(secs) = duration_secs {
        if secs >= 3600 && secs % 3600 == 0 {
            return format!("{}h timer", secs / 3600);
        }
        if secs >= 60 && secs % 60 == 0 {
            return format!("{}m timer", secs / 60);
        }
        return format!("{secs}s timer");
    }
    if let Some(c) = cron {
        return format!("Cron {c}");
    }
    "Timer".to_string()
}

fn parse_duration_from_timer_desc(desc: &str) -> Option<u64> {
    let rest = desc.strip_prefix("Timer:")?.trim();
    let token = rest.split(|c: char| c == ',' || c.is_whitespace()).next()?;
    let (num_str, mult) = if let Some(n) = token.strip_suffix('h') {
        (n, 3600u64)
    } else if let Some(n) = token.strip_suffix('m') {
        (n, 60u64)
    } else {
        let n = token.strip_suffix('s')?;
        (n, 1u64)
    };
    num_str.parse::<u64>().ok().map(|n| n.saturating_mul(mult))
}

fn extract_ended_task_ids(content: &str) -> Vec<String> {
    let mut ended = Vec::new();
    let mut rest = content;
    while let Some(idx) = rest.find("Task id \"") {
        let after = &rest[idx + 9..];
        if let Some(end_quote) = after.find('"') {
            let tid = &after[..end_quote];
            let tail = &after[end_quote + 1..];
            if !tid.is_empty()
                && (tail.starts_with(" finished")
                    || tail.starts_with(" was canceled")
                    || tail.starts_with(" was cancelled"))
            {
                ended.push(tid.to_string());
            }
            rest = tail;
        } else {
            break;
        }
    }
    ended
}

fn track_generic_background_events(
    trimmed: &str,
    step: u64,
    session_id: Option<&str>,
    created_at: &str,
    pending_bg: &mut PendingBgCalls,
    bg_delta: &mut BackgroundTaskDelta,
) {
    const MARKER: &str = "Tool is running as a background task with task id:";
    // 1. Explicit `manage_task` cancel confirmation: `Task "<tid>" cancelled.`
    if let Some(idx) = trimmed.find("Task \"") {
        let after = &trimmed[idx + 6..];
        if let Some(end_q) = after.find('"') {
            let tid = &after[..end_q];
            let tail = &after[end_q + 1..];
            if !tid.is_empty() && (tail.starts_with(" cancelled") || tail.starts_with(" canceled"))
            {
                bg_delta.ended_ids.push(tid.to_string());
            }
        }
    }

    // 2. Timer cancelled synchronously on creation: `Wait cancelled (task <other> has already finished).`
    if trimmed.contains("Wait cancelled (") {
        if let Some(sid) = session_id {
            bg_delta.ended_ids.push(format!("{sid}/task-{step}"));
        }
        let _ = pending_bg.schedules.pop_front();
        return;
    }

    // 3. Background task launch marker
    let Some(pos) = trimmed.find(MARKER) else {
        return;
    };
    let after_marker = trimmed[pos + MARKER.len()..].trim_start();
    let tid = after_marker
        .split_whitespace()
        .next()
        .unwrap_or("")
        .trim_end_matches('.');
    if tid.is_empty() {
        return;
    }

    let desc_line = trimmed
        .lines()
        .find_map(|line| line.trim().strip_prefix("Task Description:"))
        .map_or("", str::trim);
    let is_timer = desc_line.starts_with("Timer:") || desc_line.starts_with("Cron:");

    if is_timer {
        let meta = pending_bg.schedules.pop_front().unwrap_or_default();
        let dur_secs = meta
            .duration_secs
            .or_else(|| parse_duration_from_timer_desc(desc_line));
        let expires_at = dur_secs.and_then(|secs| {
            DateTime::parse_from_rfc3339(created_at).ok().map(|dt| {
                (dt.with_timezone(&Utc) + Duration::seconds(secs.cast_signed()))
                    .to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
            })
        });
        bg_delta.started.push(BackgroundTaskInfo {
            id: tid.to_string(),
            kind: BackgroundTaskKind::Timer,
            label: format_timer_label(dur_secs, meta.cron.as_deref()),
            started_at: created_at.to_string(),
            duration_secs: dur_secs,
            expires_at,
            timer_condition: meta.timer_condition,
            agent_name: None,
            detail: None,
        });
    } else {
        // Prefer matching by CommandLine prefix against Task Description when parallel commands run
        let matched_idx = (!desc_line.is_empty())
            .then(|| {
                let desc_head = desc_line.chars().take(24).collect::<String>();
                pending_bg.commands.iter().position(|c| {
                    c.command_line
                        .as_deref()
                        .is_some_and(|cmd| cmd.trim().starts_with(&desc_head))
                })
            })
            .flatten();
        let meta = match matched_idx {
            Some(idx) => pending_bg.commands.remove(idx).unwrap_or_default(),
            None => pending_bg.commands.pop_front().unwrap_or_default(),
        };
        let clean_desc = desc_line
            .split("… [truncated]")
            .next()
            .unwrap_or(desc_line)
            .trim();
        let fallback_desc = if !clean_desc.is_empty() {
            clip_chars(clean_desc, 64)
        } else if let Some(ref cmd) = meta.command_line {
            let first = cmd.lines().next().unwrap_or(cmd).trim();
            clip_chars(first, 64)
        } else {
            "Background task".to_string()
        };
        let label = meta
            .summary
            .filter(|s| !s.is_empty())
            .unwrap_or(fallback_desc);
        let kind = if meta.is_daemon {
            BackgroundTaskKind::Daemon
        } else {
            BackgroundTaskKind::Command
        };
        bg_delta.started.push(BackgroundTaskInfo {
            id: tid.to_string(),
            kind,
            label,
            started_at: created_at.to_string(),
            duration_secs: None,
            expires_at: None,
            timer_condition: None,
            agent_name: None,
            detail: None,
        });
    }
}

/// Strips repetitive `Created At: ...\nCompleted At: ...\n` tool wrapper headers already
/// stored on `TimelineItem.timestamp`, cutting ~60 bytes × thousands of tool outputs.
fn strip_tool_timestamp_boilerplate(mut text: &str) -> &str {
    for _ in 0..2 {
        if let Some(rest) = text.strip_prefix("Created At:")
            && let Some((_, tail)) = rest.split_once('\n')
        {
            text = tail.trim_start();
            continue;
        }
        if let Some(rest) = text.strip_prefix("Completed At:")
            && let Some((_, tail)) = rest.split_once('\n')
        {
            text = tail.trim_start();
            continue;
        }
        break;
    }
    text
}

pub fn extract_user_request(content: &str) -> Option<String> {
    const OPENER: &str = "<USER_REQUEST>";
    const CLOSER: &str = "</USER_REQUEST>";
    let body = if let Some(start) = content.find(OPENER) {
        let after = &content[start + OPENER.len()..];
        if let Some(end) = after.find(CLOSER) {
            &after[..end]
        } else {
            after
        }
    } else {
        content
    };
    let trimmed = body.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn parses_full_transcript_and_supports_incremental_tail() {
        let mut tmp = tempfile::NamedTempFile::new().unwrap();
        writeln!(
            tmp,
            r#"{{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","created_at":"2026-11-25T13:00:00Z","content":"<USER_REQUEST>\nhello world\n</USER_REQUEST>"}}"#
        )
        .unwrap();
        writeln!(
            tmp,
            r#"{{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":"2026-11-25T13:00:02Z","model":"gemini-4-neon-high","thinking":"pondering","input_tokens":100,"output_tokens":20,"tool_calls":[{{"name":"read_file","args":{{"Path":"a.rs"}}}}],"content":"done!"}}"#
        )
        .unwrap();
        tmp.flush().unwrap();

        let first = parse_transcript_from_offset(tmp.path(), 0).unwrap();
        assert_eq!(first.stats.lines_parsed, 2);
        assert_eq!(first.stats.parse_errors, 0);
        assert_eq!(first.items.len(), 4);
        assert_eq!(
            first.stats.latest_model.as_deref(),
            Some("gemini-4-neon-high")
        );

        writeln!(
            tmp,
            r#"{{"step_index":2,"source":"USER_EXPLICIT","type":"USER_INPUT","created_at":"2026-11-25T13:01:00Z","content":"<USER_REQUEST>\nnext turn\n</USER_REQUEST>"}}"#
        )
        .unwrap();
        tmp.flush().unwrap();

        let delta = parse_transcript_from_offset(tmp.path(), first.stats.next_offset).unwrap();
        assert_eq!(delta.stats.lines_parsed, 1);
        assert_eq!(delta.items.len(), 1);
        match &delta.items[0].payload {
            TimelineItemKind::UserMessage { text, images } => {
                assert_eq!(text, "next turn");
                assert!(images.is_empty());
            }
            other => panic!("unexpected payload: {other:?}"),
        }
    }

    #[test]
    fn enriches_truncated_write_file_diff_stats_from_sibling_full_log() {
        let dir = tempfile::tempdir().unwrap();
        let compact = dir.path().join("transcript.jsonl");
        let full = dir.path().join("transcript_full.jsonl");

        std::fs::write(
            &compact,
            "{\"step_index\":7,\"source\":\"MODEL\",\"type\":\"PLANNER_RESPONSE\",\"created_at\":\"2026-11-25T13:00:00Z\",\"truncated_fields\":[\"tool_calls\"],\"tool_calls\":[{\"name\":\"write_file\",\"args\":{\"Path\":\"a.ts\",\"Content\":\"line1\\nline2\"}}]}\n",
        )
        .unwrap();
        std::fs::write(
            &full,
            "{\"step_index\":7,\"source\":\"MODEL\",\"type\":\"PLANNER_RESPONSE\",\"created_at\":\"2026-11-25T13:00:00Z\",\"tool_calls\":[{\"name\":\"write_file\",\"args\":{\"Path\":\"a.ts\",\"Content\":\"l1\\nl2\\nl3\\nl4\\nl5\"}}]}\n",
        )
        .unwrap();

        let chunk = parse_transcript_from_offset(&compact, 0).unwrap();
        assert_eq!(chunk.items.len(), 1);
        match &chunk.items[0].payload {
            TimelineItemKind::ToolCall { tool } => {
                let ds = tool.diff_stats.expect("expected exact diff_stats");
                assert_eq!(ds.added, 5);
                assert_eq!(ds.removed, 0);
                assert!(ds.is_new_file);
            }
            other => panic!("unexpected payload: {other:?}"),
        }
    }

    #[test]
    fn tracks_live_background_tasks_timers_and_conditional_cancellation() {
        let mut tmp = tempfile::NamedTempFile::new().unwrap();
        let now = Utc::now();
        let started_ts = now.to_rfc3339_opts(chrono::SecondsFormat::Secs, true);

        writeln!(
            tmp,
            r#"{{"step_index":10,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":"{started_ts}","tool_calls":[{{"name":"run_command","args":{{"CommandLine":"cargo build","toolSummary":"Build release binary"}}}},{{"name":"run_command","args":{{"CommandLine":"cloudflared tunnel","IsDaemon":true,"toolSummary":"Restart Cloudflare Tunnel"}}}}]}}"#
        )
        .unwrap();
        writeln!(
            tmp,
            r#"{{"step_index":11,"source":"MODEL","type":"GENERIC","created_at":"{started_ts}","content":"Created At: x\nTool is running as a background task with task id: sess/task-11\nTask Description: cargo build"}}"#
        )
        .unwrap();
        writeln!(
            tmp,
            r#"{{"step_index":12,"source":"MODEL","type":"GENERIC","created_at":"{started_ts}","content":"Created At: x\nTool is running as a background task with task id: sess/task-12\nTask Description: cloudflared tunnel"}}"#
        )
        .unwrap();
        writeln!(
            tmp,
            r#"{{"step_index":13,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":"{started_ts}","tool_calls":[{{"name":"schedule","args":{{"DurationSeconds":"300","TimerCondition":"\"sess/task-11\"","Prompt":"\"Check build\""}}}}]}}"#
        )
        .unwrap();
        writeln!(
            tmp,
            r#"{{"step_index":14,"source":"MODEL","type":"GENERIC","created_at":"{started_ts}","content":"Created At: x\nTool is running as a background task with task id: sess/task-14\nTask Description: Timer: 5m, Prompt: Check build"}}"#
        )
        .unwrap();
        writeln!(
            tmp,
            r#"{{"step_index":15,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":"{started_ts}","content":"Waiting for build to finish."}}"#
        )
        .unwrap();
        tmp.flush().unwrap();

        let first = parse_transcript_from_offset(tmp.path(), 0).unwrap();
        let mut tracker = BackgroundTaskTracker::default();
        tracker.apply_delta(&first.stats.bg_delta);
        assert!(tracker.last_record_ended_turn);

        let live = tracker.snapshot_live(now + Duration::seconds(30), true, None);
        assert_eq!(live.len(), 3);
        assert_eq!(live[0].kind, BackgroundTaskKind::Timer);
        assert_eq!(live[0].label, "5m timer");
        assert_eq!(live[1].kind, BackgroundTaskKind::Command);
        assert_eq!(live[1].label, "Build release binary");
        assert_eq!(live[2].kind, BackgroundTaskKind::Daemon);
        assert_eq!(live[2].label, "Restart Cloudflare Tunnel");

        // When task-11 finishes, both task-11 AND conditional timer task-14 are cleared,
        // leaving only daemon task-12 active.
        writeln!(
            tmp,
            r#"{{"step_index":16,"source":"SYSTEM","type":"SYSTEM_MESSAGE","created_at":"{started_ts}","content":"Task id \"sess/task-11\" finished with result:\nCommand exited with code 0."}}"#
        )
        .unwrap();
        tmp.flush().unwrap();

        let delta = parse_transcript_from_offset(tmp.path(), first.stats.next_offset).unwrap();
        tracker.apply_delta(&delta.stats.bg_delta);
        assert!(!tracker.last_record_ended_turn);

        let after = tracker.snapshot_live(now + Duration::seconds(45), true, None);
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].id, "sess/task-12");

        // When DB says not_fully_idle == false, snapshot_live guarantees empty list
        assert!(
            tracker
                .snapshot_live(now + Duration::seconds(45), false, None)
                .is_empty()
        );
    }

    #[test]
    fn enriches_truncated_assistant_message_from_sibling_full_log() {
        let dir = tempfile::tempdir().unwrap();
        let compact = dir.path().join("transcript.jsonl");
        let full = dir.path().join("transcript_full.jsonl");

        std::fs::write(
            &compact,
            concat!(
                r#"{"step_index":7,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":"2026-12-02T04:00:00Z","#,
                r#""content":"Start of long report...\n<truncated 2279 bytes>\nEnd of report","truncated_fields":["content"]}"#,
                "\n"
            ),
        )
        .unwrap();
        std::fs::write(
            &full,
            concat!(
                r#"{"step_index":7,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":"2026-12-02T04:00:00Z","#,
                r#""content":"Start of long report...\nComplete middle paragraph with all details.\nEnd of report"}"#,
                "\n"
            ),
        )
        .unwrap();

        let chunk = parse_transcript_from_offset(&compact, 0).unwrap();
        assert_eq!(chunk.items.len(), 1);
        match &chunk.items[0].payload {
            TimelineItemKind::AssistantMessage { text, .. } => {
                assert!(!text.contains("<truncated"));
                assert!(text.contains("Complete middle paragraph with all details."));
            }
            other => panic!("expected AssistantMessage, got {other:?}"),
        }
    }

    #[test]
    fn extracts_sidecar_user_prompt_and_ignores_internal_system_notices() {
        let sidecar = concat!(
            "The following is a <SYSTEM_MESSAGE> not actually sent by the user.\n\n",
            "<SYSTEM_MESSAGE>\n",
            "[Message] timestamp=2026-12-04T11:13:47Z sender=system priority=MESSAGE_PRIORITY_HIGH ",
            "content=Xin chào từ iPhone!\n",
            "</SYSTEM_MESSAGE>"
        );
        assert_eq!(
            extract_sidecar_user_prompt(sidecar).as_deref(),
            Some("Xin chào từ iPhone!")
        );

        let notice = concat!(
            "<SYSTEM_MESSAGE>\n",
            "[Message] timestamp=2026-12-04T11:13:47Z sender=system priority=MESSAGE_PRIORITY_LOW ",
            "content=[Notice] All your background tasks have been stopped.\n",
            "</SYSTEM_MESSAGE>"
        );
        assert_eq!(extract_sidecar_user_prompt(notice), None);
    }

    #[test]
    fn generates_unique_ids_when_step_index_rolls_back_after_restart() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("transcript.jsonl");
        std::fs::write(
            &path,
            concat!(
                r#"{"step_index":10725,"source":"USER_EXPLICIT","type":"USER_INPUT","created_at":"2026-12-04T11:12:00Z","content":"<USER_REQUEST>\nFirst prompt\n</USER_REQUEST>"}"#,
                "\n",
                r#"{"step_index":10726,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":"2026-12-04T11:12:05Z","content":"First reply"}"#,
                "\n",
                r#"{"step_index":10725,"source":"USER_EXPLICIT","type":"USER_INPUT","created_at":"2026-12-04T11:19:25Z","content":"<USER_REQUEST>\nSecond prompt after restart\n</USER_REQUEST>"}"#,
                "\n",
                r#"{"step_index":10726,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":"2026-12-04T11:19:30Z","content":"Second reply after restart"}"#,
                "\n"
            ),
        )
        .unwrap();

        let chunk = parse_transcript_from_offset(&path, 0).unwrap();
        assert_eq!(chunk.items.len(), 4);
        let ids: HashSet<&str> = chunk.items.iter().map(|i| i.id.as_str()).collect();
        assert_eq!(
            ids.len(),
            4,
            "rolled-back step_index lines must never collide on item.id"
        );
    }

    #[test]
    fn differential_incremental_parse_matches_full_parse_across_chunk_sizes() {
        let full_transcript = concat!(
            r#"{"step_index":1,"source":"USER_EXPLICIT","type":"USER_INPUT","created_at":"2026-12-08T10:00:00Z","content":"<USER_REQUEST>\nKiểm tra tiếng Việt 🚀 và emoji\n</USER_REQUEST>"}"#,
            "\n",
            r#"{"step_index":2,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":"2026-12-08T10:00:01Z","thinking":"Phân tích dữ liệu đầu vào 🔍","content":"Đang kiểm tra","tool_calls":[{"id":"tc-1","name":"read_file","args":{"Path":"E:/lab/test.rs"}}]}"#,
            "\n",
            r#"{"step_index":3,"source":"MODEL","type":"GENERIC","created_at":"2026-12-08T10:00:02Z","content":"Created At: 2026-12-08\nOK ✅"}"#,
            "\n",
            r#"{"step_index":4,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":"2026-12-08T10:00:03Z","content":"Hoàn tất kiểm định toàn bộ hệ thống 🎯"}"#,
            "\n"
        );

        let dir = tempfile::tempdir().unwrap();
        let full_path = dir.path().join("full.jsonl");
        std::fs::write(&full_path, full_transcript).unwrap();
        let expected = parse_transcript_from_offset(&full_path, 0).unwrap();
        assert!(expected.items.len() >= 4);

        let raw_bytes = full_transcript.as_bytes();
        // Test arbitrary chunk sizes including 1-byte and prime sizes that split mid-UTF-8
        // characters and mid-JSON objects (differential testing against full parse).
        for chunk_size in [1usize, 3, 7, 13, 64, 257] {
            let inc_path = dir.path().join(format!("inc-{chunk_size}.jsonl"));
            let mut written = Vec::with_capacity(raw_bytes.len());
            let mut offset = 0u64;
            let mut collected = Vec::new();

            for slice in raw_bytes.chunks(chunk_size) {
                written.extend_from_slice(slice);
                std::fs::write(&inc_path, &written).unwrap();
                let delta = parse_transcript_from_offset(&inc_path, offset).unwrap();
                assert!(
                    delta.stats.next_offset >= offset,
                    "offset must never move backward (chunk_size={chunk_size})"
                );
                offset = delta.stats.next_offset;
                collected.extend(delta.items);
            }

            assert_eq!(
                offset,
                raw_bytes.len() as u64,
                "final offset must consume entire file (chunk_size={chunk_size})"
            );
            assert_eq!(
                collected.len(),
                expected.items.len(),
                "item count mismatch for chunk_size={chunk_size}"
            );
            for (got, want) in collected.iter().zip(expected.items.iter()) {
                assert_eq!(got.id, want.id, "id mismatch for chunk_size={chunk_size}");
                assert_eq!(
                    serde_json::to_value(&got.payload).unwrap(),
                    serde_json::to_value(&want.payload).unwrap(),
                    "payload mismatch for chunk_size={chunk_size}"
                );
            }
        }
    }
}
