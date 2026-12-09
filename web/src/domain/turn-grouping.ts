import type { TimelineItem, TokenUsage, ToolCallInfo } from '../types.ts';
import type { EditDiffInfo, SessionFileChange } from './diff.ts';
import { computeElapsedSec, formatDuration } from './time.ts';
import {
  basename,
  cleanToolOutput,
  describeToolCall,
  parsePlanSteps,
  unwrapToolArgs,
  type CommandInfo,
  type PlanStep,
  type ToolActionVerb,
} from './tool-descriptor.ts';

export {
  buildContextualDiffLines,
  computeLineDiffCounts,
  type ContextualDiffLine,
  type EditDiffInfo,
  type SessionFileChange,
} from './diff.ts';
export {
  computeElapsedSec,
  formatClockTime,
  formatDuration,
  formatRelativeTime,
} from './time.ts';
export {
  basename,
  describeToolCall,
  parseUserMessageParts,
  unwrapJsonValue,
  unwrapToolArgs,
  type CommandInfo,
  type PlanStep,
  type ToolActionVerb,
  type UserMessagePart,
} from './tool-descriptor.ts';

export interface ActivityToolStep {
  kind: 'tool';
  id: string;
  tool: ToolCallInfo;
  verb: ToolActionVerb;
  label: string;
  fileName?: string;
  lineRange?: string;
  linesAdded?: number;
  linesRemoved?: number;
  detail?: string;
  outputText?: string;
  exitCode?: number;
  editDiff?: EditDiffInfo;
  commandInfo?: CommandInfo;
  unwrappedInput?: Record<string, unknown>;
}

export interface ActivityThoughtStep {
  kind: 'thought';
  id: string;
  text: string;
  headline: string;
  timestamp: string;
  durationSec: number | null;
  wordCount: number;
  thoughtIndex: number;
}

export type ActivityStep = ActivityToolStep | ActivityThoughtStep;

export interface ActivityClusterSegment {
  kind: 'activity';
  id: string;
  focusTitle?: string;
  /** True chronological interleaving of thought and tool steps. */
  steps: ActivityStep[];
  actionSteps: ActivityToolStep[];
  thoughtSteps: ActivityThoughtStep[];
  toolCount: number;
  thoughtCount: number;
  durationSec: number | null;
  summaryText: string;
  planSteps: PlanStep[];
  firstTimestamp: string;
  lastTimestamp: string;
}

export interface SubagentSegment {
  kind: 'subagent';
  id: string;
  role: string;
  typeName: string;
  prompt?: string;
  timestamp: string;
}

export interface AssistantSegment {
  kind: 'assistant';
  id: string;
  text: string;
  model?: string;
  usage?: TokenUsage;
  timestamp: string;
}

export interface NoticeSegment {
  kind: 'notice';
  id: string;
  level: 'info' | 'warning' | 'error';
  text: string;
  timestamp: string;
}

export type TurnSegment =
  | ActivityClusterSegment
  | SubagentSegment
  | AssistantSegment
  | NoticeSegment;

export interface ConversationTurn {
  id: string;
  index: number;
  userMessage?: {
    id: string;
    text: string;
    images?: string[];
    timestamp: string;
  };
  segments: TurnSegment[];
  latestFocus?: string;
  latestPlanSteps: PlanStep[];
  fileChanges: SessionFileChange[];
  totalAdded: number;
  totalRemoved: number;
  lastTimestamp: string;
  model?: string;
  usage?: TokenUsage;
}

/**
 * Extracts a clean, scannable 1-line headline from raw agent reasoning markdown
 * (strips headings, bold wrappers, list markers, and clips cleanly on word boundaries).
 */
export function extractThoughtHeadline(raw: string, maxChars = 96): string {
  const firstNonEmpty = raw
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^#{1,6}\s+/, '')
        .replace(/^[-*+]\s+/, '')
        .replace(/^\d+\.\s+/, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .find((line) => line.length > 0);

  if (!firstNonEmpty) return 'Reasoning step';

  // Prefer the opening sentence when it fits comfortably in one line
  const sentenceMatch = /^(.{16,}?[.!?])(?:\s|$)/.exec(firstNonEmpty);
  const candidate =
    sentenceMatch && sentenceMatch[1].length <= maxChars ? sentenceMatch[1] : firstNonEmpty;

  if (candidate.length <= maxChars) return candidate;
  const clipped = candidate.slice(0, maxChars - 1);
  const lastSpace = clipped.lastIndexOf(' ');
  const clean = lastSpace > maxChars * 0.55 ? clipped.slice(0, lastSpace) : clipped;
  return `${clean.replace(/[,;:\-–]+$/, '').trimEnd()}…`;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function summarizeCluster(cluster: ActivityClusterSegment): string {
  const dur = formatDuration(cluster.durationSec);
  if (cluster.focusTitle) return cluster.focusTitle;
  if (dur) return `Worked for ${dur}`;
  if (cluster.toolCount === 0) {
    return cluster.thoughtCount === 1 ? 'Thought briefly' : `Thought · ${cluster.thoughtCount}`;
  }
  return cluster.toolCount === 1 ? 'Worked · 1 step' : `Worked · ${cluster.toolCount} steps`;
}

const groupedTurnsCache = new WeakMap<TimelineItem[], ConversationTurn[]>();
const sessionChangesCache = new WeakMap<ConversationTurn[], SessionFileChange[]>();

interface IncrementalGroupSnapshot {
  firstId: string;
  len: number;
  lastId: string;
  lastTurnStartIdx: number;
  turns: ConversationTurn[];
}

let lastGroupedSnapshot: IncrementalGroupSnapshot | null = null;

/** Strips hidden Chief-of-Staff system briefs / live snapshots so user bubbles only show clean human text. */
export function stripInternalButlerBrief(raw: string): string {
  if (!raw) return raw;
  let cleaned = raw;
  const nekoBriefEnd = cleaned.indexOf('[/NEKOHUB');
  const legacyBriefEnd = cleaned.indexOf('[/GRAVITYHUB');
  const briefEnd = nekoBriefEnd !== -1 ? nekoBriefEnd : legacyBriefEnd;
  if (briefEnd !== -1) {
    const closeBracket = cleaned.indexOf(']', briefEnd);
    if (closeBracket !== -1) {
      cleaned = cleaned.slice(closeBracket + 1);
    }
  }
  const snapEnd = cleaned.indexOf('[/LIVE FLEET SNAPSHOT]');
  if (snapEnd !== -1) {
    cleaned = cleaned.slice(snapEnd + '[/LIVE FLEET SNAPSHOT]'.length);
  }
  cleaned = cleaned.replace(/^\s*(?:Yêu cầu của chủ nhân|Tin nhắn của chủ nhân):\s*/i, '').trim();
  return cleaned || raw;
}

function groupTurnSlice(
  items: TimelineItem[],
  startIdx: number,
  initialTurnCount: number
): { turns: ConversationTurn[]; lastTurnStartIdx: number } {
  const turns: ConversationTurn[] = [];
  let current: ConversationTurn | null = null;
  let activeCluster: ActivityClusterSegment | null = null;
  let lastTurnAnchorTs = '';
  let lastTurnStartIdx = startIdx;

  const ensureTurn = (fallbackId: string, ts: string, itemIdx: number): ConversationTurn => {
    if (!current) {
      const turnNum = initialTurnCount + turns.length;
      lastTurnStartIdx = itemIdx;
      current = {
        id: `turn-${turnNum}-${fallbackId}`,
        index: turnNum + 1,
        segments: [],
        latestPlanSteps: [],
        fileChanges: [],
        totalAdded: 0,
        totalRemoved: 0,
        lastTimestamp: ts,
      };
      turns.push(current);
    }
    return current;
  };

  const getActiveCluster = (): ActivityClusterSegment | null => activeCluster;

  const ensureCluster = (id: string, ts: string, turn: ConversationTurn): ActivityClusterSegment => {
    if (!activeCluster) {
      activeCluster = {
        kind: 'activity',
        id: `act-${id}`,
        steps: [],
        actionSteps: [],
        thoughtSteps: [],
        toolCount: 0,
        thoughtCount: 0,
        durationSec: null,
        summaryText: '',
        planSteps: [...turn.latestPlanSteps],
        firstTimestamp: lastTurnAnchorTs || ts,
        lastTimestamp: ts,
      };
    }
    return activeCluster;
  };

  const flushCluster = (endTimestamp?: string) => {
    if (
      activeCluster &&
      (activeCluster.actionSteps.length > 0 ||
        activeCluster.thoughtSteps.length > 0 ||
        activeCluster.planSteps.length > 0) &&
      current
    ) {
      const endTs = endTimestamp || activeCluster.lastTimestamp;
      activeCluster.durationSec = computeElapsedSec(
        activeCluster.firstTimestamp || lastTurnAnchorTs,
        endTs
      );
      activeCluster.summaryText = summarizeCluster(activeCluster);
      current.segments.push(activeCluster);
    }
    activeCluster = null;
  };

  for (let idx = startIdx; idx < items.length; idx += 1) {
    const item = items[idx];
    const { payload } = item;

    if (payload.kind === 'user_message') {
      flushCluster();
      lastTurnAnchorTs = item.timestamp;
      lastTurnStartIdx = idx;
      const turnNum = initialTurnCount + turns.length;
      current = {
        id: `turn-${turnNum}-${item.id}`,
        index: turnNum + 1,
        userMessage: {
          id: item.id,
          text: stripInternalButlerBrief(payload.text),
          images: payload.images,
          timestamp: item.timestamp,
        },
        segments: [],
        latestPlanSteps: [],
        fileChanges: [],
        totalAdded: 0,
        totalRemoved: 0,
        lastTimestamp: item.timestamp,
      };
      turns.push(current);
      continue;
    }

    const turn = ensureTurn(item.id, item.timestamp, idx);
    if (item.timestamp) turn.lastTimestamp = item.timestamp;

    if (payload.kind === 'thinking') {
      const prevTs = getActiveCluster()?.lastTimestamp || lastTurnAnchorTs;
      const cluster = ensureCluster(item.id, item.timestamp, turn);
      const stepDuration =
        prevTs && item.timestamp ? computeElapsedSec(prevTs, item.timestamp) : null;
      cluster.lastTimestamp = item.timestamp || cluster.lastTimestamp;
      cluster.thoughtCount += 1;
      const thoughtStep: ActivityThoughtStep = {
        kind: 'thought',
        id: item.id,
        text: payload.text,
        headline: extractThoughtHeadline(payload.text),
        timestamp: item.timestamp,
        durationSec: stepDuration,
        wordCount: countWords(payload.text),
        thoughtIndex: cluster.thoughtCount,
      };
      cluster.thoughtSteps.push(thoughtStep);
      cluster.steps.push(thoughtStep);
      continue;
    }

    if (payload.kind === 'tool_call') {
      const args = unwrapToolArgs(payload.tool.input);

      if (payload.tool.name === 'update_focus') {
        const focus = typeof args?.focus === 'string' ? args.focus.trim() : '';
        if (focus) {
          turn.latestFocus = focus;
          const cluster = ensureCluster(item.id, item.timestamp, turn);
          cluster.focusTitle = focus;
          cluster.lastTimestamp = item.timestamp || cluster.lastTimestamp;
        }
        continue;
      }

      if (payload.tool.name === 'update_steps') {
        const parsedSteps = parsePlanSteps(args);
        if (parsedSteps) {
          turn.latestPlanSteps = parsedSteps;
          const cluster = ensureCluster(item.id, item.timestamp, turn);
          cluster.planSteps = parsedSteps;
          cluster.lastTimestamp = item.timestamp || cluster.lastTimestamp;
        }
        continue;
      }

      if (payload.tool.name === 'invoke_subagent') {
        const role =
          typeof args?.Role === 'string' && args.Role.trim()
            ? args.Role.trim()
            : typeof args?.TypeName === 'string'
              ? args.TypeName.trim()
              : 'Subagent';
        const typeName = typeof args?.TypeName === 'string' ? args.TypeName.trim() : 'subagent';
        const promptText = typeof args?.Prompt === 'string' ? args.Prompt.trim() : undefined;
        flushCluster(item.timestamp);
        turn.segments.push({
          kind: 'subagent',
          id: `sub-${item.id}`,
          role,
          typeName,
          prompt: promptText,
          timestamp: item.timestamp,
        });
        lastTurnAnchorTs = item.timestamp;
        continue;
      }

      const cluster = ensureCluster(item.id, item.timestamp, turn);
      cluster.lastTimestamp = item.timestamp || cluster.lastTimestamp;
      const described = describeToolCall(payload.tool);
      const toolStep: ActivityToolStep = {
        kind: 'tool',
        id: item.id,
        tool: payload.tool,
        verb: described.verb,
        label: described.label,
        fileName: described.fileName,
        lineRange: described.lineRange,
        linesAdded: described.linesAdded,
        linesRemoved: described.linesRemoved,
        detail: described.detail,
        editDiff: described.editDiff,
        commandInfo: described.commandInfo,
        unwrappedInput: described.unwrappedInput,
      };
      cluster.actionSteps.push(toolStep);
      cluster.steps.push(toolStep);
      cluster.toolCount += 1;
      continue;
    }

    if (payload.kind === 'tool_output') {
      const cleaned = cleanToolOutput(payload.text);
      if (!cleaned) continue;

      const cluster = getActiveCluster();
      if (cluster) {
        cluster.lastTimestamp = item.timestamp || cluster.lastTimestamp;
        for (let i = cluster.actionSteps.length - 1; i >= 0; i -= 1) {
          const step = cluster.actionSteps[i];
          if (!step.outputText) {
            step.outputText = cleaned;
            step.exitCode = payload.exitCode;
            break;
          }
        }
      }
      continue;
    }

    if (payload.kind === 'assistant_message') {
      flushCluster(item.timestamp);
      lastTurnAnchorTs = item.timestamp;
      if (payload.model) turn.model = payload.model;
      if (payload.usage) turn.usage = payload.usage;
      turn.segments.push({
        kind: 'assistant',
        id: item.id,
        text: payload.text,
        model: payload.model,
        usage: payload.usage,
        timestamp: item.timestamp,
      });
      continue;
    }

    if (payload.kind === 'notice') {
      flushCluster(item.timestamp);
      turn.segments.push({
        kind: 'notice',
        id: item.id,
        level: payload.level,
        text: payload.text,
        timestamp: item.timestamp,
      });
    }
  }

  flushCluster();

  for (const turn of turns) {
    const changes = extractTurnFileChanges(turn);
    turn.fileChanges = changes;
    let added = 0;
    let removed = 0;
    for (const c of changes) {
      added += c.added;
      removed += c.removed;
    }
    turn.totalAdded = added;
    turn.totalRemoved = removed;
  }

  return { turns, lastTurnStartIdx };
}

export function groupTimelineIntoTurns(items: TimelineItem[]): ConversationTurn[] {
  const hit = groupedTurnsCache.get(items);
  if (hit) return hit;

  if (items.length === 0) {
    const empty: ConversationTurn[] = [];
    groupedTurnsCache.set(items, empty);
    return empty;
  }

  // Incremental structural-sharing fast path: when live WS updates append to an existing
  // conversation, keep all completed prefix turns by exact object reference (`===`) so
  // React.memo(TurnSection) skips 100% of completed turns and work stays < 0.2 ms.
  const snap = lastGroupedSnapshot;
  if (
    snap &&
    snap.turns.length > 0 &&
    items.length >= snap.len &&
    items[0]?.id === snap.firstId &&
    items[snap.len - 1]?.id === snap.lastId
  ) {
    if (items.length === snap.len) {
      groupedTurnsCache.set(items, snap.turns);
      return snap.turns;
    }
    const prefix = snap.turns.slice(0, -1);
    const { turns: tailTurns, lastTurnStartIdx } = groupTurnSlice(
      items,
      snap.lastTurnStartIdx,
      prefix.length
    );
    const merged = [...prefix, ...tailTurns];
    lastGroupedSnapshot = {
      firstId: items[0].id,
      len: items.length,
      lastId: items[items.length - 1].id,
      lastTurnStartIdx,
      turns: merged,
    };
    groupedTurnsCache.set(items, merged);
    return merged;
  }

  const { turns, lastTurnStartIdx } = groupTurnSlice(items, 0, 0);
  lastGroupedSnapshot = {
    firstId: items[0].id,
    len: items.length,
    lastId: items[items.length - 1].id,
    lastTurnStartIdx,
    turns,
  };
  groupedTurnsCache.set(items, turns);
  return turns;
}

function collectFileChangesIntoMap(
  turn: ConversationTurn,
  byPath: Map<string, SessionFileChange>
): void {
  for (const seg of turn.segments) {
    if (seg.kind !== 'activity') continue;
    for (const step of seg.actionSteps) {
      if (step.verb !== 'Created' && step.verb !== 'Edited') continue;
      const rawPath =
        step.editDiff?.filePath ||
        (typeof step.unwrappedInput?.Path === 'string'
          ? step.unwrappedInput.Path
          : typeof step.unwrappedInput?.path === 'string'
            ? step.unwrappedInput.path
            : step.fileName || '');
      if (!rawPath) continue;
      const key = rawPath.replace(/\\/g, '/').toLowerCase();
      const existing = byPath.get(key);
      const add = step.linesAdded ?? 0;
      const rem = step.linesRemoved ?? 0;

      if (!existing) {
        byPath.set(key, {
          filePath: rawPath,
          fileName: step.fileName || basename(rawPath),
          verb: step.verb,
          added: add,
          removed: rem,
          touches: 1,
          latestDiff: step.editDiff,
        });
      } else {
        existing.added += add;
        existing.removed += rem;
        existing.touches += 1;
        if (step.editDiff) existing.latestDiff = step.editDiff;
      }
    }
  }
}

export function extractTurnFileChanges(turn: ConversationTurn): SessionFileChange[] {
  const byPath = new Map<string, SessionFileChange>();
  collectFileChangesIntoMap(turn, byPath);
  return Array.from(byPath.values());
}

/** Aggregates every file created or edited across all turns for the Header Changes panel. */
export function extractSessionFileChanges(turns: ConversationTurn[]): SessionFileChange[] {
  const hit = sessionChangesCache.get(turns);
  if (hit) return hit;
  const byPath = new Map<string, SessionFileChange>();
  for (const turn of turns) {
    collectFileChangesIntoMap(turn, byPath);
  }
  const result = Array.from(byPath.values());
  sessionChangesCache.set(turns, result);
  return result;
}

/** Exports a clean Markdown transcript of the current conversation. */
export function exportConversationMarkdown(
  title: string,
  projectName: string,
  turns: ConversationTurn[]
): string {
  const lines: string[] = [`# ${projectName} / ${title}`, ''];
  for (const turn of turns) {
    if (turn.userMessage) {
      lines.push(`## User`, '', turn.userMessage.text, '');
    }
    const assistantParts = turn.segments
      .filter((s) => s.kind === 'assistant')
      .map((s) => s.text);
    if (assistantParts.length > 0) {
      lines.push(`## Assistant`, '', assistantParts.join('\n\n'), '');
    }
  }
  return lines.join('\n');
}

/**
 * Estimates wrapped visual lines inside a ~68-char user message bubble so long single-line
 * paragraphs are measured honestly and never collapsed to hide just 1-2 overflow lines.
 */
export function estimateVisualLines(text: string, charsPerLine = 68): number {
  if (!text) return 0;
  let total = 0;
  for (const rawLine of text.split('\n')) {
    total += Math.max(1, Math.ceil(rawLine.length / charsPerLine));
  }
  return total;
}

export interface SessionSearchMatch {
  turnIndex: number;
  snippet: string;
  source: 'user' | 'assistant' | 'tool';
}

function buildMatchSnippet(raw: string, queryLower: string, maxLen = 96): string {
  const compact = raw.replace(/\s+/g, ' ').trim();
  const idx = compact.toLowerCase().indexOf(queryLower);
  if (idx < 0) return compact.slice(0, maxLen);
  const start = Math.max(0, idx - 26);
  const end = Math.min(compact.length, start + maxLen);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < compact.length ? '…' : '';
  return `${prefix}${compact.slice(start, end)}${suffix}`;
}

/**
 * Full-history conversation search across ALL turns (including unmounted/older turns),
 * scanning user prompts, assistant replies, file paths, and tool commands.
 */
export function searchSessionTurns(
  turns: ConversationTurn[],
  query: string
): SessionSearchMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const matches: SessionSearchMatch[] = [];

  for (const turn of turns) {
    if (turn.userMessage?.text && turn.userMessage.text.toLowerCase().includes(q)) {
      matches.push({
        turnIndex: turn.index,
        snippet: buildMatchSnippet(turn.userMessage.text, q),
        source: 'user',
      });
      continue;
    }

    let matchedAssistant: string | null = null;
    for (const seg of turn.segments) {
      if (seg.kind === 'assistant' && seg.text.toLowerCase().includes(q)) {
        matchedAssistant = seg.text;
        break;
      }
      if (seg.kind === 'notice' && seg.text.toLowerCase().includes(q)) {
        matchedAssistant = seg.text;
        break;
      }
    }
    if (matchedAssistant) {
      matches.push({
        turnIndex: turn.index,
        snippet: buildMatchSnippet(matchedAssistant, q),
        source: 'assistant',
      });
      continue;
    }

    let matchedTool: string | null = null;
    for (const seg of turn.segments) {
      if (seg.kind === 'activity') {
        for (const step of seg.actionSteps) {
          const hay = [
            step.fileName,
            step.detail,
            step.editDiff?.filePath,
            step.commandInfo?.command,
            step.commandInfo?.summary,
          ]
            .filter(Boolean)
            .join(' ');
          if (hay.toLowerCase().includes(q)) {
            matchedTool = hay;
            break;
          }
        }
        if (matchedTool) break;
      } else if (seg.kind === 'subagent') {
        const hay = `${seg.role} ${seg.prompt ?? ''}`;
        if (hay.toLowerCase().includes(q)) {
          matchedTool = hay;
          break;
        }
      }
    }
    if (matchedTool) {
      matches.push({
        turnIndex: turn.index,
        snippet: buildMatchSnippet(matchedTool, q),
        source: 'tool',
      });
    }
  }

  return matches;
}
