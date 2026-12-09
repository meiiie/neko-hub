import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { searchSessionTurns, type ConversationTurn } from '../domain/turn-grouping';
import { useI18n } from '../i18n';

function unwrapSearchMarks(): void {
  const marks = document.querySelectorAll('mark.gh-search-mark');
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(mark.textContent ?? ''), mark);
    parent.normalize();
  });
}

function highlightInTurn(turnIndex: number, rawQuery: string): HTMLElement | null {
  unwrapSearchMarks();
  const q = rawQuery.trim();
  if (!q) return null;
  const root = document.getElementById(`turn-${turnIndex}`);
  if (!root) return null;

  const qLower = q.toLowerCase();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      const tag = parent.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'BUTTON' || tag === 'INPUT' || tag === 'MARK') {
        return NodeFilter.FILTER_REJECT;
      }
      if ((node.nodeValue ?? '').toLowerCase().includes(qLower)) {
        return NodeFilter.FILTER_ACCEPT;
      }
      return NodeFilter.FILTER_SKIP;
    },
  });

  const nodes: Text[] = [];
  let cur = walker.nextNode();
  while (cur && nodes.length < 40) {
    nodes.push(cur as Text);
    cur = walker.nextNode();
  }

  let firstMark: HTMLElement | null = null;
  for (const textNode of nodes) {
    const val = textNode.nodeValue ?? '';
    const lower = val.toLowerCase();
    let pos = 0;
    let idx = lower.indexOf(qLower, pos);
    if (idx < 0) continue;

    const frag = document.createDocumentFragment();
    while (idx >= 0) {
      if (idx > pos) frag.appendChild(document.createTextNode(val.slice(pos, idx)));
      const mark = document.createElement('mark');
      mark.className = 'gh-search-mark';
      mark.textContent = val.slice(idx, idx + q.length);
      if (!firstMark) firstMark = mark;
      frag.appendChild(mark);
      pos = idx + q.length;
      idx = lower.indexOf(qLower, pos);
    }
    if (pos < val.length) frag.appendChild(document.createTextNode(val.slice(pos)));
    textNode.parentNode?.replaceChild(frag, textNode);
  }

  return firstMark;
}

export function SessionSearchBar({
  open,
  turns,
  onJumpToTurn,
  onClose,
}: {
  open: boolean;
  turns: ConversationTurn[];
  onJumpToTurn: (turnIndex: number) => void;
  onClose: () => void;
}) {
  const { m } = useI18n();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevQueryRef = useRef('');

  const matches = useMemo(() => searchSessionTurns(turns, query), [turns, query]);

  useEffect(() => {
    if (!open) {
      unwrapSearchMarks();
      return;
    }
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => {
      window.cancelAnimationFrame(id);
      unwrapSearchMarks();
    };
  }, [open]);

  useEffect(() => {
    if (prevQueryRef.current === query) return;
    prevQueryRef.current = query;
    setActiveIdx(0);
    if (matches.length > 0) {
      onJumpToTurn(matches[0].turnIndex);
    }
  }, [query, matches, onJumpToTurn]);

  const hasQuery = query.trim().length > 0;
  const clampedIdx = matches.length > 0 ? Math.min(activeIdx, matches.length - 1) : 0;
  const activeMatch = matches[clampedIdx] ?? null;

  useEffect(() => {
    if (!open || !activeMatch || !hasQuery) {
      unwrapSearchMarks();
      return;
    }
    let cancelled = false;
    const apply = (attempt: number) => {
      if (cancelled) return;
      const root = document.getElementById(`turn-${activeMatch.turnIndex}`);
      if (!root) {
        if (attempt < 6) window.requestAnimationFrame(() => apply(attempt + 1));
        return;
      }
      const firstMark = highlightInTurn(activeMatch.turnIndex, query);
      if (firstMark) {
        firstMark.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    };
    const rafId = window.requestAnimationFrame(() => apply(0));
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [open, activeMatch, hasQuery, query]);

  if (!open) return null;

  const step = (delta: -1 | 1) => {
    if (matches.length === 0) return;
    const next = (clampedIdx + delta + matches.length) % matches.length;
    setActiveIdx(next);
    onJumpToTurn(matches[next].turnIndex);
  };

  return (
    <div
      role="search"
      data-session-search
      aria-label={m.topBar.findInSessionAria}
      className="gh-popover-down absolute right-3 top-2.5 z-30 w-[min(360px,calc(100%-1.5rem))] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)]/95 shadow-[var(--shadow-popover)] backdrop-blur-md"
    >
      <div className="flex items-center gap-1.5 px-2.5 py-1.5">
        <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            } else if (e.key === 'Enter') {
              e.preventDefault();
              step(e.shiftKey ? -1 : 1);
            }
          }}
          placeholder={m.timeline.searchPlaceholder}
          className="min-w-0 flex-1 bg-transparent text-[16px] sm:text-[12.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
        />
        {hasQuery && (
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
            {matches.length > 0 ? `${clampedIdx + 1}/${matches.length}` : m.timeline.searchNoMatch}
          </span>
        )}
        <div className="flex shrink-0 items-center gap-0.5 border-l border-[var(--border-subtle)] pl-1.5">
          <button
            type="button"
            disabled={matches.length < 2}
            onClick={() => step(-1)}
            title={m.timeline.searchPrev}
            aria-label={m.timeline.searchPrev}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ink-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={matches.length < 2}
            onClick={() => step(1)}
            title={m.timeline.searchNext}
            aria-label={m.timeline.searchNext}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ink-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title={m.timeline.searchClose}
            aria-label={m.timeline.searchClose}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--ink-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {activeMatch && (
        <div className="flex items-center gap-2 border-t border-[var(--border-subtle)]/80 px-2.5 py-1.5 text-[11px] text-[var(--ink-muted)]">
          <span className="shrink-0 rounded bg-[var(--bg-active)] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--ink-primary)]">
            {m.timeline.searchTurnBadge(activeMatch.turnIndex)}
          </span>
          <span className="min-w-0 flex-1 truncate text-[var(--ink-secondary)]">
            {activeMatch.snippet}
          </span>
        </div>
      )}
    </div>
  );
}
