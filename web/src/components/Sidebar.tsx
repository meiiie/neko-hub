import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrandMark } from './BrandMark';
import { HARNESS_ACCENT_CLASS, HarnessIcon } from './HarnessIcon';
import { Bookmark, FolderPlus, ListFilter, Plus, Search, X } from 'lucide-react';
import { useDismissible } from '../hooks/useDismissible';
import { useI18n } from '../i18n';
import type { FleetNodeProjects, HubHealthResponse, ProjectGroup } from '../types';
import { HostStatusFooter } from './sidebar/HostStatusFooter';
import { ProjectGroupRow } from './sidebar/ProjectGroupRow';
import { CustomizationsIcon, SidebarToggleIcon } from './sidebar/SidebarIcons';

export type MainViewKind = 'new' | 'session' | 'prompts' | 'customizations' | 'butler';

const COLLAPSED_STORAGE_KEY = 'gh_sidebar_collapsed_v1';

function readStoredCollapsed(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export const Sidebar = memo(function Sidebar({
  projects,
  health,
  fleetNodes,
  selectedNodeFilter = 'all',
  onSelectNodeFilter,
  activeView,
  activeSessionId,
  savedPromptsCount = 0,
  pendingGatesCount = 0,
  wsConnected,
  onToggleDesktopSidebar,
  onOpenNewConversation,
  onOpenButler,
  onOpenPromptVault,
  onOpenCustomizations,
  onSelectSession,
  onPrefetchSession,
  onPinProject,
  onUnpinProject,
  onCopyPath,
  onSync,
  onOpenCommandPalette,
  onOpenSettings,
  onOpenPairModal,
  onOpenFleetModal,
}: {
  projects: ProjectGroup[];
  health: HubHealthResponse | null;
  fleetNodes?: FleetNodeProjects[];
  selectedNodeFilter?: string;
  onSelectNodeFilter?: (nodeId: string) => void;
  activeView: MainViewKind;
  activeSessionId: string | null;
  savedPromptsCount?: number;
  pendingGatesCount?: number;
  wsConnected: boolean;
  onToggleDesktopSidebar: () => void;
  onOpenNewConversation: (projectKey?: string) => void;
  onOpenButler: () => void;
  onOpenPromptVault: () => void;
  onOpenCustomizations: () => void;
  onSelectSession: (sessionId: string) => void;
  onPrefetchSession?: (sessionId: string) => void;
  onPinProject: (path: string) => Promise<void>;
  onUnpinProject: (key: string) => Promise<void>;
  onCopyPath?: (path: string) => void;
  onSync: () => Promise<void>;
  onOpenCommandPalette: () => void;
  onOpenSettings: () => void;
  onOpenPairModal: () => void;
  onOpenFleetModal: () => void;
}) {
  const { m } = useI18n();
  const [filterMode, setFilterMode] = useState<'app' | 'all' | 'active' | 'cli'>('app');
  const [providerFilter, setProviderFilter] = useState<'all' | import('../types').ProviderKind>('all');
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(readStoredCollapsed);
  const [showPinForm, setShowPinForm] = useState(false);
  const [pinPath, setPinPath] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [openProjectMenu, setOpenProjectMenu] = useState<{ key: string; upward: boolean } | null>(
    null
  );
  const [fadeTop, setFadeTop] = useState(false);
  const [fadeBottom, setFadeBottom] = useState(false);

  const filterRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pinInputRef = useRef<HTMLInputElement | null>(null);
  const prefetchTimerRef = useRef<number | null>(null);

  const closeFilterMenu = useCallback(() => setFilterMenuOpen(false), []);
  useDismissible(filterMenuOpen, closeFilterMenu, filterRef);

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(collapsed));
    } catch {
      // ignore private-mode quota failures
    }
  }, [collapsed]);

  useEffect(() => {
    if (!showPinForm) return;
    const t = window.setTimeout(() => pinInputRef.current?.focus(), 40);
    return () => window.clearTimeout(t);
  }, [showPinForm]);

  useEffect(() => {
    if (!openProjectMenu) return;
    const onDoc = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest('[data-project-menu]')) {
        setOpenProjectMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenProjectMenu(null);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [openProjectMenu]);

  const updateScrollFades = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const top = el.scrollTop > 3;
    const bottom = el.scrollHeight - el.clientHeight - el.scrollTop > 6;
    setFadeTop((prev) => (prev === top ? prev : top));
    setFadeBottom((prev) => (prev === bottom ? prev : bottom));
  }, []);

  useEffect(() => {
    updateScrollFades();
  }, [projects, filterMode, providerFilter, sidebarQuery, collapsed, updateScrollFades]);

  // Keep active session smoothly visible inside the sidebar scroll viewport
  useEffect(() => {
    if (!activeSessionId || !scrollRef.current) return;
    const activeBtn = scrollRef.current.querySelector<HTMLElement>(
      `[data-session-id="${CSS.escape(activeSessionId)}"]`
    );
    activeBtn?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeSessionId]);

  const schedulePrefetch = useCallback(
    (sessionId: string) => {
      if (!onPrefetchSession || sessionId === activeSessionId) return;
      if (prefetchTimerRef.current !== null) window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = window.setTimeout(() => {
        prefetchTimerRef.current = null;
        onPrefetchSession(sessionId);
      }, 85);
    },
    [onPrefetchSession, activeSessionId]
  );

  const cancelPrefetch = useCallback(() => {
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => cancelPrefetch(), [cancelPrefetch]);

  const counts = useMemo(() => {
    let total = 0;
    let app = 0;
    let cli = 0;
    let active = 0;
    const byProvider: Record<string, number> = {
      antigravity: 0,
      claude_code: 0,
      codex: 0,
      open_code: 0,
      neko_core: 0,
    };
    for (const g of projects) {
      for (const s of g.sessions) {
        total += 1;
        if (s.origin === 'antigravity_cli') {
          cli += 1;
          if (g.name === 'CLI Project') app += 1;
        } else {
          app += 1;
        }
        if (s.status === 'running' || s.status === 'needs_approval' || s.status === 'cancelling') {
          active += 1;
        }
        const pk = s.provider || 'antigravity';
        byProvider[pk] = (byProvider[pk] ?? 0) + 1;
      }
    }
    return { total, app, cli, active, byProvider };
  }, [projects]);

  const visibleProjects = useMemo(() => {
    const nodeScoped =
      selectedNodeFilter && selectedNodeFilter !== 'all'
        ? projects.filter((g) => (g.nodeId ?? 'self') === selectedNodeFilter)
        : projects;
    const providerScoped =
      providerFilter === 'all'
        ? nodeScoped
        : nodeScoped
            .map((g) => ({
              ...g,
              sessions: g.sessions.filter((s) => (s.provider || 'antigravity') === providerFilter),
            }))
            .filter((g) => g.sessions.length > 0);
    let base: ProjectGroup[];
    if (filterMode === 'all') base = providerScoped;
    else if (filterMode === 'active') {
      base = providerScoped
        .map((g) => ({
          ...g,
          sessions: g.sessions.filter(
            (s) =>
              s.status === 'running' ||
              s.status === 'needs_approval' ||
              s.status === 'cancelling'
          ),
        }))
        .filter((g) => g.sessions.length > 0);
    } else if (filterMode === 'app') {
      base = providerScoped
        .map((g) => ({
          ...g,
          sessions:
            g.name === 'CLI Project'
              ? g.sessions
              : g.sessions.filter((s) => s.origin !== 'antigravity_cli'),
        }))
        .filter((g) => g.sessions.length > 0 || (providerFilter === 'all' && g.name === 'CLI Project'));
    } else {
      base = providerScoped
        .map((g) => ({
          ...g,
          sessions: g.sessions.filter((s) => s.origin === 'antigravity_cli'),
        }))
        .filter((g) => g.sessions.length > 0);
    }

    const q = sidebarQuery.trim().toLowerCase();
    if (!q) return base;
    return base
      .map((g) => {
        if (g.name.toLowerCase().includes(q) || (g.nodeLabel?.toLowerCase().includes(q) ?? false)) {
          return g;
        }
        return {
          ...g,
          sessions: g.sessions.filter(
            (s) => s.title.toLowerCase().includes(q) || s.preview.toLowerCase().includes(q)
          ),
        };
      })
      .filter(
        (g) =>
          g.name.toLowerCase().includes(q) ||
          (g.nodeLabel?.toLowerCase().includes(q) ?? false) ||
          g.sessions.length > 0
      );
  }, [projects, selectedNodeFilter, providerFilter, filterMode, sidebarQuery]);

  const handleSyncClick = async () => {
    setSyncing(true);
    try {
      await onSync();
    } finally {
      window.setTimeout(() => setSyncing(false), 350);
    }
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinPath.trim()) return;
    await onPinProject(pinPath.trim());
    setPinPath('');
    setShowPinForm(false);
  };

  const handleToggleProjectMenu = useCallback(
    (projectKey: string, triggerEl?: HTMLElement | null) => {
      setOpenProjectMenu((cur) => {
        if (cur?.key === projectKey) return null;
        let upward = false;
        if (triggerEl && scrollRef.current) {
          const triggerRect = triggerEl.getBoundingClientRect();
          const containerRect = scrollRef.current.getBoundingClientRect();
          upward = containerRect.bottom - triggerRect.bottom < 145;
        }
        return { key: projectKey, upward };
      });
    },
    []
  );

  // Roving keyboard tree navigation (ArrowUp/Down/Home/End/ArrowLeft/ArrowRight)
  const handleTreeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (
        e.key !== 'ArrowDown' &&
        e.key !== 'ArrowUp' &&
        e.key !== 'Home' &&
        e.key !== 'End' &&
        e.key !== 'ArrowLeft' &&
        e.key !== 'ArrowRight'
      ) {
        return;
      }
      const container = scrollRef.current;
      if (!container) return;
      const target = e.target as HTMLElement | null;
      if (!target || target.tagName === 'INPUT') return;

      const items = Array.from(container.querySelectorAll<HTMLElement>('[data-sidebar-nav]'));
      const idx = items.indexOf(target);
      if (idx === -1) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = items[Math.min(items.length - 1, idx + 1)];
        next?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = items[Math.max(0, idx - 1)];
        prev?.focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0]?.focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1]?.focus();
      } else if (e.key === 'ArrowLeft') {
        const navType = target.dataset.sidebarNav;
        const pKey = target.dataset.projectKey;
        if (!pKey) return;
        e.preventDefault();
        if (navType === 'project') {
          setCollapsed((prev) => ({ ...prev, [pKey]: true }));
        } else {
          const parentBtn = container.querySelector<HTMLElement>(
            `[data-sidebar-nav="project"][data-project-key="${CSS.escape(pKey)}"]`
          );
          parentBtn?.focus();
        }
      } else if (e.key === 'ArrowRight') {
        const navType = target.dataset.sidebarNav;
        const pKey = target.dataset.projectKey;
        if (navType === 'project' && pKey) {
          e.preventDefault();
          if (collapsed[pKey]) {
            setCollapsed((prev) => ({ ...prev, [pKey]: false }));
          } else {
            const next = items[idx + 1];
            if (next && next.dataset.projectKey === pKey) next.focus();
          }
        }
      }
    },
    [collapsed]
  );

  return (
    <div className="flex h-full flex-col bg-[var(--bg-sidebar)] text-[var(--ink-primary)] select-none">
      {/* Top Header: Brand wordmark + Sidebar toggle + Search (exact 44px aligned with TopBar chrome) */}
      <div className="flex h-[44px] shrink-0 items-center gap-1.5 px-3.5">
        <button
          type="button"
          onClick={() => onOpenNewConversation()}
          title={m.sidebar.homeTitle}
          className="gh-pressable-subtle mr-2 inline-flex items-center gap-2 text-[15.5px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)] hover:opacity-90"
        >
          <BrandMark size={21} />
          <span>NekoHub</span>
        </button>

        <button
          type="button"
          data-close-mobile-sidebar
          onClick={onToggleDesktopSidebar}
          title={m.sidebar.hideSidebarTitle}
          aria-label={m.sidebar.hideSidebar}
          className="gh-pressable inline-flex h-9 w-9 md:h-7 md:w-7 items-center justify-center rounded-md text-[var(--ink-secondary)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-primary)]"
        >
          <SidebarToggleIcon open className="h-[16px] w-[16px] md:h-[15px] md:w-[15px]" />
        </button>

        <button
          type="button"
          onClick={onOpenCommandPalette}
          title={m.sidebar.quickSearchTitle}
          aria-label={m.sidebar.quickSearch}
          className="gh-pressable inline-flex h-9 w-9 md:h-7 md:w-7 items-center justify-center rounded-md text-[var(--ink-secondary)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-primary)]"
        >
          <Search strokeWidth={1.85} className="h-[16px] w-[16px] md:h-[15px] md:w-[15px]" />
        </button>
      </div>

      {/* Primary Actions */}
      <div className="px-2 space-y-1.5">
        <button
          type="button"
          onClick={() => onOpenNewConversation()}
          className={`gh-pressable-subtle flex h-[42px] md:h-[34px] w-full items-center gap-2.5 rounded-[9px] md:rounded-[8px] border px-2.5 text-[14px] md:text-[13px] font-medium ${
            activeView === 'new'
              ? 'border-[var(--border-sidebar-active)] bg-[var(--bg-sidebar-active)] text-[var(--ink-primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar-btn)] text-[var(--ink-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-sidebar-btn-hover)]'
          }`}
        >
          <Plus strokeWidth={1.85} className="h-[16px] w-[16px] md:h-[15px] md:w-[15px] text-[var(--ink-secondary)]" />
          <span>{m.sidebar.newConversation}</span>
        </button>

        <button
          type="button"
          data-open-butler
          onClick={onOpenButler}
          className={`gh-pressable-subtle flex h-[40px] md:h-[32px] w-full items-center gap-2.5 rounded-[9px] md:rounded-[8px] px-2.5 text-[14px] md:text-[13px] ${
            activeView === 'butler'
              ? 'bg-[var(--bg-sidebar-active)] font-medium text-[var(--ink-primary)]'
              : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-primary)]'
          }`}
        >
          <BrandMark size={15} variant="mono" className="text-[var(--ink-muted)]" />
          <span className="min-w-0 flex-1 truncate text-left">{m.sidebar.butler}</span>
          {pendingGatesCount > 0 && (
            <span className="rounded bg-[var(--status-approval-bg)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--status-approval-ink)]">
              {pendingGatesCount}
            </span>
          )}
        </button>

        <button
          type="button"
          data-open-prompt-vault
          onClick={onOpenPromptVault}
          className={`gh-pressable-subtle flex h-[40px] md:h-[32px] w-full items-center gap-2.5 rounded-[9px] md:rounded-[8px] px-2.5 text-[14px] md:text-[13px] ${
            activeView === 'prompts'
              ? 'bg-[var(--bg-sidebar-active)] font-medium text-[var(--ink-primary)]'
              : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-primary)]'
          }`}
        >
          <Bookmark className="h-[16px] w-[16px] md:h-[15px] md:w-[15px] text-[var(--ink-muted)]" />
          <span className="min-w-0 flex-1 truncate text-left">{m.sidebar.promptVault}</span>
          {savedPromptsCount > 0 && (
            <span className="font-mono text-[10.5px] tabular-nums text-[var(--ink-muted)]">
              {savedPromptsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenCustomizations}
          className={`gh-pressable-subtle flex h-[40px] md:h-[32px] w-full items-center gap-2.5 rounded-[9px] md:rounded-[8px] px-2.5 text-[14px] md:text-[13px] ${
            activeView === 'customizations'
              ? 'bg-[var(--bg-sidebar-active)] font-medium text-[var(--ink-primary)]'
              : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-primary)]'
          }`}
        >
          <CustomizationsIcon className="h-[15px] w-[15px] text-[var(--ink-muted)]" />
          <span>{m.sidebar.customizations}</span>
        </button>
      </div>

      {/* Projects Section Header */}
      <div className="mt-6 flex items-center justify-between px-3 pb-1.5 text-[12px] font-semibold tracking-[-0.005em] text-[var(--ink-muted)]">
        <span>{m.sidebar.projects}</span>
        <div className="flex items-center gap-1">
          <div ref={filterRef} className="relative">
            <button
              type="button"
              data-sidebar-filter-trigger
              onClick={() => setFilterMenuOpen((v) => !v)}
              title={m.sidebar.filterSourcesTitle}
              aria-label={m.sidebar.filterSources}
              aria-expanded={filterMenuOpen}
              className={`gh-pressable inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium tabular-nums ${
                filterMode !== 'app' || providerFilter !== 'all' || filterMenuOpen
                  ? 'bg-[var(--bg-sidebar-active)] text-[var(--ink-primary)]'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <ListFilter className="h-3.5 w-3.5" />
              {filterMode === 'all' && <span>{m.sidebar.filterAllBadge}</span>}
              {filterMode === 'cli' && <span>CLI</span>}
              {filterMode === 'active' && <span>{counts.active}</span>}
              {providerFilter !== 'all' && (
                <span className="font-mono text-[10px]">
                  {
                    {
                      antigravity: 'AGY',
                      claude_code: 'CC',
                      codex: 'CX',
                      open_code: 'OC',
                      neko_core: 'NK',
                    }[providerFilter]
                  }
                </span>
              )}
            </button>

            {filterMenuOpen && (
              <div
                role="menu"
                data-sidebar-filter-menu
                className="gh-popover-down absolute right-0 top-full mt-1 z-30 w-52 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-popover)] text-[12px] font-normal"
              >
                {(
                  [
                    ['app', m.sidebar.filterApp, counts.app],
                    ['all', m.sidebar.filterAll, counts.total],
                    ['active', m.sidebar.filterActive, counts.active],
                    ['cli', m.sidebar.filterCli, counts.cli],
                  ] as const
                ).map(([id, label, count]) => (
                  <button
                    key={id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={filterMode === id}
                    onClick={() => {
                      setFilterMode(id);
                      closeFilterMenu();
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                      filterMode === id
                        ? 'bg-[var(--bg-active)] font-medium text-[var(--ink-primary)]'
                        : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    <span>{label}</span>
                    <span className="flex items-center gap-1.5 tabular-nums text-[11px] text-[var(--ink-muted)]">
                      <span>{count}</span>
                      {filterMode === id && (
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--ink-primary)]" />
                      )}
                    </span>
                  </button>
                ))}
                <div className="my-1 border-t border-[var(--border-subtle)] pt-1.5">
                  <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    {m.newConv.harnessLabel}
                  </div>
                  <div className="grid grid-cols-2 gap-1 px-1 pb-0.5">
                    {(
                      [
                        ['all', m.sidebar.filterAllBadge, counts.total],
                        ['antigravity', 'Antigravity', counts.byProvider.antigravity],
                        ['claude_code', 'Claude', counts.byProvider.claude_code],
                        ['codex', 'Codex', counts.byProvider.codex],
                        ['open_code', 'OpenCode', counts.byProvider.open_code],
                        ['neko_core', 'Neko Core', counts.byProvider.neko_core],
                      ] as const
                    ).map(([pid, label, cnt]) => (
                      <button
                        key={pid}
                        type="button"
                        data-sidebar-harness-filter={pid}
                        onClick={() => {
                          setProviderFilter(pid);
                          closeFilterMenu();
                        }}
                        className={`flex items-center justify-between gap-1 whitespace-nowrap rounded-md px-2 py-1 text-[11px] tabular-nums transition-colors ${
                          providerFilter === pid
                            ? 'bg-[var(--bg-active)] font-semibold text-[var(--ink-primary)]'
                            : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                          {pid !== 'all' && (
                            <HarnessIcon
                              provider={pid}
                              size={12}
                              className={HARNESS_ACCENT_CLASS[pid]}
                            />
                          )}
                          <span className="truncate font-medium">{label}</span>
                        </span>
                        <span className="text-[10px] opacity-65">{cnt}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowPinForm((v) => !v)}
            title={m.sidebar.pinFolder}
            aria-label={m.sidebar.pinFolder}
            aria-expanded={showPinForm}
            className={`gh-pressable inline-flex h-6 w-6 items-center justify-center rounded-md ${
              showPinForm
                ? 'bg-[var(--bg-sidebar-active)] text-[var(--ink-primary)]'
                : 'text-[var(--ink-muted)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <FolderPlus strokeWidth={1.75} className="h-[14px] w-[14px]" />
          </button>
        </div>
      </div>

      {/* Compact Multi-Device Filter Pills (only shown when 2+ machines are connected in Fleet) */}
      {fleetNodes && fleetNodes.length > 1 && onSelectNodeFilter && (
        <div
          data-sidebar-device-filter
          className="gh-scroll-fade-x flex items-center gap-1 overflow-x-auto px-2 pb-2 no-scrollbar"
        >
          <button
            type="button"
            onClick={() => onSelectNodeFilter('all')}
            className={`gh-pressable-subtle shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
              selectedNodeFilter === 'all'
                ? 'border-[var(--border-strong)] bg-[var(--bg-sidebar-active)] text-[var(--ink-primary)]'
                : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-secondary)]'
            }`}
          >
            {m.fleet.allDevices}
          </button>
          {fleetNodes.map((node) => {
            const active = selectedNodeFilter === node.nodeId;
            return (
              <button
                key={node.nodeId}
                type="button"
                onClick={() => onSelectNodeFilter(node.nodeId)}
                className={`gh-pressable-subtle inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  active
                    ? 'border-[var(--border-strong)] bg-[var(--bg-sidebar-active)] text-[var(--ink-primary)]'
                    : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-secondary)]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    node.online ? 'bg-[var(--status-online-dot)]' : 'bg-[var(--status-error)]'
                  }`}
                />
                <span className="max-w-[96px] truncate">
                  {node.isSelf ? m.fleet.thisDevice : node.label}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Inline Quick Filter for Projects & Conversations */}
      {projects.length > 3 && (
        <div className="px-2 pb-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--ink-muted)] opacity-75" />
            <input
              type="search"
              data-sidebar-filter
              value={sidebarQuery}
              onChange={(e) => setSidebarQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Escape') {
                  e.preventDefault();
                  if (sidebarQuery) setSidebarQuery('');
                  else e.currentTarget.blur();
                }
              }}
              placeholder={m.sidebar.filterInlinePlaceholder}
              className="h-[36px] md:h-[28px] w-full rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 pl-8 pr-7 text-[16px] md:text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]/80 outline-none transition-colors focus:border-[var(--border-focus)] focus:bg-[var(--bg-canvas)]"
            />
            {sidebarQuery && (
              <button
                type="button"
                aria-label={m.common.clearFilter}
                onClick={() => setSidebarQuery('')}
                className="absolute right-2 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Smooth Inline Pin Folder Form (mounted on demand for clean DOM & a11y) */}
      {showPinForm && (
        <form
          data-pin-form
          onSubmit={handlePinSubmit}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Escape') setShowPinForm(false);
          }}
          className="gh-popover-down mx-2 mb-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 p-2 space-y-2"
        >
          <input
            ref={pinInputRef}
            type="text"
            value={pinPath}
            onChange={(e) => setPinPath(e.target.value)}
            placeholder={m.sidebar.pinPlaceholder}
            className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[16px] sm:text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none transition-colors focus:border-[var(--border-focus)]"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setShowPinForm(false)}
              className="rounded-md px-2 py-1 text-[11.5px] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              {m.common.cancel}
            </button>
            <button
              type="submit"
              className="gh-pressable rounded-md bg-[var(--cta-fill)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--cta-ink)] hover:bg-[var(--cta-fill-hover)]"
            >
              {m.common.add}
            </button>
          </div>
        </form>
      )}

      {/* Scrollable Projects List with Soft Top & Bottom Edge Fades */}
      <div className="relative flex-1 min-h-0">
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 z-10 h-3.5 bg-gradient-to-b from-[var(--bg-sidebar)] to-transparent transition-opacity duration-150 ${
            fadeTop ? 'opacity-100' : 'opacity-0'
          }`}
        />

        <div
          ref={scrollRef}
          role="tree"
          aria-label={m.sidebar.treeAriaLabel}
          onScroll={updateScrollFades}
          onKeyDown={handleTreeKeyDown}
          className="gh-sidebar-scroll h-full overflow-y-auto px-2 pt-0.5 pb-3 space-y-[10px]"
        >
          {visibleProjects.length === 0 ? (
            <div className="px-3 py-8 text-center text-[12px] text-[var(--ink-muted)]">
              {filterMode === 'active' ? m.sidebar.emptyActive : m.sidebar.emptyAll}
            </div>
          ) : (
            visibleProjects.map((group) => (
              <ProjectGroupRow
                key={group.key}
                group={group}
                isCollapsed={sidebarQuery.trim() ? false : Boolean(collapsed[group.key])}
                menuOpen={openProjectMenu?.key === group.key}
                openMenuUpward={
                  openProjectMenu?.key === group.key ? openProjectMenu.upward : false
                }
                activeViewIsSession={activeView === 'session'}
                activeSessionId={activeSessionId}
                onToggleCollapse={() =>
                  setCollapsed((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                }
                onToggleMenu={(el) => handleToggleProjectMenu(group.key, el)}
                onCloseMenu={() => setOpenProjectMenu(null)}
                onOpenNewConversation={onOpenNewConversation}
                onUnpinProject={onUnpinProject}
                onCopyPath={onCopyPath}
                onSelectSession={onSelectSession}
                onSchedulePrefetch={schedulePrefetch}
                onCancelPrefetch={cancelPrefetch}
                onPrefetchImmediate={onPrefetchSession}
              />
            ))
          )}
        </div>

        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 h-5 bg-gradient-to-t from-[var(--bg-sidebar)] to-transparent transition-opacity duration-150 ${
            fadeBottom ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>

      <HostStatusFooter
        health={health}
        wsConnected={wsConnected}
        syncing={syncing}
        totalSessions={counts.total}
        activeSessions={counts.active}
        onOpenSettings={onOpenSettings}
        onOpenPairModal={onOpenPairModal}
        onOpenFleetModal={onOpenFleetModal}
        onSync={() => void handleSyncClick()}
      />
    </div>
  );
});
