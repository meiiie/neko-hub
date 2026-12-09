import type { ToolCallInfo } from '../types.ts';
import { computeLineDiffCounts, type EditDiffInfo } from './diff.ts';

export interface PlanStep {
  title: string;
  status: 'pending' | 'in_progress' | 'done' | 'skipped' | 'failed';
}

export interface CommandInfo {
  summary?: string;
  command: string;
}

export type ToolActionVerb =
  | 'Analyzed'
  | 'Edited'
  | 'Created'
  | 'Ran'
  | 'Searched'
  | 'Tool';

export type UserMessagePart =
  | { kind: 'text'; value: string }
  | { kind: 'file'; path: string; name: string };

export function unwrapJsonValue(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    trimmed === 'true' ||
    trimmed === 'false' ||
    /^-?\d+$/.test(trimmed)
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}

export function unwrapToolArgs(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    out[k] = unwrapJsonValue(v);
  }
  return out;
}

export function basename(pathValue: string): string {
  const unquoted = pathValue.trim().replace(/^["']+|["']+$/g, '');
  const normalized = unquoted.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = normalized.split('/');
  return parts[parts.length - 1] || unquoted;
}

export function parseUserMessageParts(text: string): UserMessagePart[] {
  const parts: UserMessagePart[] = [];
  const regex = /@\[([^\]]+)\]/g;
  let lastIndex = 0;

  for (const match of text.matchAll(regex)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      parts.push({ kind: 'text', value: text.slice(lastIndex, idx) });
    }
    const rawPath = match[1].trim();
    parts.push({ kind: 'file', path: rawPath, name: basename(rawPath) });
    lastIndex = idx + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push({ kind: 'text', value: text.slice(lastIndex) });
  }
  return parts.length > 0 ? parts : [{ kind: 'text', value: text }];
}

export function cleanToolOutput(raw: string): string {
  return raw
    .split('\n')
    .filter((line) => {
      const t = line.trim();
      return !t.startsWith('Created At:') && !t.startsWith('Completed At:');
    })
    .join('\n')
    .trim();
}

export function parsePlanSteps(args: Record<string, unknown> | null): PlanStep[] | null {
  if (!args) return null;
  const raw = args.steps;
  if (!Array.isArray(raw)) return null;
  const parsed: PlanStep[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    const status = typeof rec.status === 'string' ? rec.status : 'pending';
    if (!title) continue;
    const validStatus: PlanStep['status'] =
      status === 'done' ||
      status === 'in_progress' ||
      status === 'skipped' ||
      status === 'failed'
        ? status
        : 'pending';
    parsed.push({ title, status: validStatus });
  }
  return parsed.length > 0 ? parsed : null;
}

export function describeToolCall(tool: ToolCallInfo): {
  verb: ToolActionVerb;
  label: string;
  fileName?: string;
  lineRange?: string;
  linesAdded?: number;
  linesRemoved?: number;
  detail?: string;
  editDiff?: EditDiffInfo;
  commandInfo?: CommandInfo;
  unwrappedInput?: Record<string, unknown>;
} {
  const args = unwrapToolArgs(tool.input);
  const name = tool.name;

  const readPath = () => {
    const p =
      typeof args?.Path === 'string'
        ? args.Path
        : typeof args?.path === 'string'
          ? args.path
          : '';
    return p.trim();
  };

  if (name === 'read_file' || name === 'view_file') {
    const p = readPath();
    const startLine = typeof args?.StartLine === 'number' ? args.StartLine : undefined;
    const endLine = typeof args?.EndLine === 'number' ? args.EndLine : undefined;
    const lineRange =
      startLine !== undefined && endLine !== undefined
        ? `#L${startLine}-${endLine}`
        : startLine !== undefined
          ? `#L${startLine}`
          : undefined;
    const fileName = p ? basename(p) : undefined;
    return {
      verb: 'Analyzed',
      label: 'Analyzed',
      fileName,
      lineRange,
      detail: fileName,
      unwrappedInput: args ?? undefined,
    };
  }

  if (
    name === 'edit_file' ||
    name === 'replace_file_content' ||
    name === 'multi_replace_file_content'
  ) {
    const p = readPath();
    const fileName = p ? basename(p) : undefined;
    const target = typeof args?.Target === 'string' ? args.Target : '';
    const replacement = typeof args?.Replacement === 'string' ? args.Replacement : '';
    const fallbackCounts = computeLineDiffCounts(target, replacement);
    const added = tool.diffStats ? tool.diffStats.added : fallbackCounts.added;
    const removed = tool.diffStats ? tool.diffStats.removed : fallbackCounts.removed;
    const editDiff: EditDiffInfo | undefined =
      p && (target || replacement)
        ? {
            filePath: p,
            fileName: fileName || p,
            target,
            replacement,
            added,
            removed,
          }
        : undefined;
    const hasStats = Boolean(tool.diffStats || editDiff);
    return {
      verb: 'Edited',
      label: 'Edited',
      fileName,
      linesAdded: hasStats ? added : undefined,
      linesRemoved: hasStats ? removed : undefined,
      detail: fileName,
      editDiff,
      unwrappedInput: args ?? undefined,
    };
  }

  if (name === 'write_file' || name === 'write_to_file') {
    const p = readPath();
    const fileName = p ? basename(p) : undefined;
    const overwrite = args?.Overwrite === true;
    const content = typeof args?.Content === 'string' ? args.Content : '';
    const fallbackLines = content ? content.split('\n').length : 0;
    const added = tool.diffStats ? tool.diffStats.added : fallbackLines;
    const removed = tool.diffStats ? tool.diffStats.removed : 0;
    const isNew = tool.diffStats ? tool.diffStats.isNewFile : !overwrite;
    const verb: ToolActionVerb = isNew ? 'Created' : 'Edited';
    return {
      verb,
      label: verb,
      fileName,
      linesAdded: added > 0 ? added : undefined,
      linesRemoved: added > 0 ? removed : undefined,
      detail: fileName,
      unwrappedInput: args ?? undefined,
    };
  }

  if (name === 'run_command' || name === 'execute') {
    const summary = typeof args?.toolSummary === 'string' ? args.toolSummary.trim() : '';
    const cmd = typeof args?.CommandLine === 'string' ? args.CommandLine.trim() : '';
    const firstCmdLine = cmd.split('\n')[0]?.slice(0, 64);
    return {
      verb: 'Ran',
      label: 'Ran',
      detail: summary || firstCmdLine || undefined,
      commandInfo: cmd ? { summary: summary || undefined, command: cmd } : undefined,
      unwrappedInput: args ?? undefined,
    };
  }

  if (name === 'search_web') {
    const q = typeof args?.query === 'string' ? args.query.trim() : '';
    return {
      verb: 'Searched',
      label: 'Searched',
      detail: q ? q.slice(0, 64) : undefined,
      unwrappedInput: args ?? undefined,
    };
  }

  if (tool.title && tool.title.trim().length > 0 && tool.title !== name) {
    return { verb: 'Tool', label: tool.title.trim(), unwrappedInput: args ?? undefined };
  }

  return { verb: 'Tool', label: name, unwrappedInput: args ?? undefined };
}
