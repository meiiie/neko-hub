import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Loader2, WifiOff } from 'lucide-react';
import { api } from './api';
import { Composer, type PendingImage } from './components/Composer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NewConversationView } from './components/NewConversationView';
import type { InspectorTab } from './components/InspectorDrawer';
import { ConnectingScreen, CustomizeThemeStep, PairingGate } from './components/PairingGate';
import type { SettingsSection } from './components/SettingsModal';
import { type MainViewKind, Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { TurnTimeline } from './components/TurnTimeline';
import { modelSupportsThinkingEffort } from './domain/model-catalog';
import {
  exportConversationMarkdown,
  extractSessionFileChanges,
  groupTimelineIntoTurns,
} from './domain/turn-grouping';
import { useHubRealtime } from './hooks/useHubRealtime';
import { useIsDesktop } from './hooks/useIsDesktop';
import { useKeyboardNavigation } from './hooks/useKeyboardNavigation';
import { useMobileGestures } from './hooks/useMobileGestures';
import { useSessionCache } from './hooks/useSessionCache';
import { useSidebarResize } from './hooks/useSidebarResize';
import { useSmartAutoScroll, type ScrollSnapshot } from './hooks/useSmartAutoScroll';
import { useTheme } from './hooks/useTheme';
import { useI18n } from './i18n';
import { compressImageFile } from './lib/imageCompress';
import { triggerNativeHaptic } from './lib/nativeBridge';
import type {
  ApprovalRequest,
  ConfigOption,
  CustomizationsResponse,
  FleetNodeProjects,
  HubHealthResponse,
  HubSettings,
  ProjectGroup,
  ProviderAccount,
  ProviderKind,
  SavedPrompt,
  SessionDetail,
  SlashCommandInfo,
} from './types';

const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const InspectorDrawer = lazy(() =>
  import('./components/InspectorDrawer').then((m) => ({ default: m.InspectorDrawer }))
);
const CustomizationsView = lazy(() =>
  import('./components/CustomizationsView').then((m) => ({ default: m.CustomizationsView }))
);
const PromptVaultView = lazy(() =>
  import('./components/PromptVaultView').then((m) => ({ default: m.PromptVaultView }))
);
const MobilePairModal = lazy(() =>
  import('./components/MobilePairModal').then((m) => ({ default: m.MobilePairModal }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const SessionSearchBar = lazy(() =>
  import('./components/SessionSearchBar').then((m) => ({ default: m.SessionSearchBar }))
);
const FilePreviewModal = lazy(() =>
  import('./components/FilePreviewModal').then((m) => ({ default: m.FilePreviewModal }))
);
const FleetModal = lazy(() =>
  import('./components/FleetModal').then((m) => ({ default: m.FleetModal }))
);
const ButlerView = lazy(() =>
  import('./components/ButlerView').then((m) => ({ default: m.ButlerView }))
);

interface NavEntry {
  view: MainViewKind;
  sessionId: string | null;
  nodeId?: string;
  projectKey?: string | null;
}

const DEFAULT_SETTINGS: HubSettings = {
  defaultMode: 'turbo',
  theme: 'dark',
  fontScale: 'default',
  locale: 'vi',
  enterToSend: true,
  autoExpandActive: true,
  showThoughtsByDefault: false,
  soundNotifications: false,
};

export default function App() {
  const { locale, setLocale, m } = useI18n();
  const { theme, setTheme, toggleTheme } = useTheme();
  const isDesktop = useIsDesktop();
  const { getCached, storeCached, prefetchSession } = useSessionCache();

  const [authReady, setAuthReady] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  const [health, setHealth] = useState<HubHealthResponse | null>(null);
  const [settings, setSettings] = useState<HubSettings>(DEFAULT_SETTINGS);
  const [projects, setProjects] = useState<ProjectGroup[]>([]);
  const [fleetNodes, setFleetNodes] = useState<FleetNodeProjects[]>([]);
  const [sidebarNodeFilter, setSidebarNodeFilter] = useState<string>('all');
  const [draftTargetNodeId, setDraftTargetNodeId] = useState<string>('self');
  const [activeNodeId, setActiveNodeId] = useState<string>('self');
  const [customizations, setCustomizations] = useState<CustomizationsResponse | null>(null);
  const [loadingCust, setLoadingCust] = useState(false);

  const [activeView, setActiveView] = useState<MainViewKind>('new');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [previewFilePath, setPreviewFilePath] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [selectedNewProjectKey, setSelectedNewProjectKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);

  const [navHistory, setNavHistory] = useState<NavEntry[]>([{ view: 'new', sessionId: null }]);
  const [navIdx, setNavIdx] = useState(0);

  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [prompt, setPrompt] = useState('');
  const [images, setImages] = useState<PendingImage[]>([]);
  const [sending, setSending] = useState(false);
  const [promptHistory, setPromptHistory] = useState<string[]>([]);
  const [draftProvider, setDraftProvider] = useState<ProviderKind>('antigravity');
  const [draftAccountId, setDraftAccountId] = useState<string>('');
  const [providerAccounts, setProviderAccounts] = useState<ProviderAccount[]>([]);
  const [pendingGatesCount, setPendingGatesCount] = useState<number>(0);
  const [draftConfig, setDraftConfig] = useState<{
    model: string;
    thoughtLevel: string;
    mode: string;
  }>(() => {
    try {
      const raw = window.localStorage.getItem('gh_draft_config_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<{
          model: string;
          thoughtLevel: string;
          mode: string;
        }>;
        return {
          model: parsed.model || '',
          thoughtLevel: parsed.thoughtLevel || '',
          mode: parsed.mode || 'turbo',
        };
      }
    } catch {
      // ignore
    }
    return { model: '', thoughtLevel: '', mode: 'turbo' };
  });

  const updateDraftConfig = useCallback(
    (patch: Partial<{ model: string; thoughtLevel: string; mode: string }>) => {
      setDraftConfig((prev) => {
        const next = { ...prev, ...patch };
        try {
          window.localStorage.setItem('gh_draft_config_v1', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    []
  );
  const [revealTurnIndex, setRevealTurnIndex] = useState<number | null>(null);

  const [toast, setToast] = useState<{ msg: string; kind: 'info' | 'error' } | null>(null);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const {
    width: sidebarWidth,
    resizing: resizingSidebar,
    startResize: startSidebarResize,
    resetWidth: resetSidebarWidth,
  } = useSidebarResize(desktopSidebarOpen);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('hub');
  const [openFileTabs, setOpenFileTabs] = useState<string[]>([]);
  const [activeFileTab, setActiveFileTab] = useState<string | null>(null);
  const [sessionSearchOpen, setSessionSearchOpen] = useState(false);
  const [savedPrompts, setSavedPrompts] = useState<SavedPrompt[]>([]);
  const [commandOpen, setCommandOpen] = useState(false);
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [showWelcomeCustomize, setShowWelcomeCustomize] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('welcome') === '1';
    } catch {
      return false;
    }
  });
  const [fleetModalOpen, setFleetModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('general');

  const openSettings = useCallback((section: SettingsSection = 'general') => {
    setSettingsSection(section);
    setSettingsOpen(true);
  }, []);

  const activeIdRef = useRef<string | null>(null);
  const activeNodeIdRef = useRef<string>('self');
  const draftsByKeyRef = useRef<Record<string, string>>(
    (() => {
      try {
        const raw =
          window.localStorage.getItem('nekohub_drafts_v2') ??
          window.sessionStorage.getItem('gh_drafts_v1');
        return raw ? (JSON.parse(raw) as Record<string, string>) : {};
      } catch {
        return {};
      }
    })()
  );
  const scrollPosBySessionRef = useRef<Map<string, ScrollSnapshot>>(new Map());
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  activeIdRef.current = activeSessionId;
  activeNodeIdRef.current = activeNodeId;

  const applyProgressBar = useCallback((scrollTop: number, scrollHeight: number, clientHeight: number) => {
    const bar = progressBarRef.current;
    if (!bar) return;
    const scrollable = scrollHeight - clientHeight;
    if (scrollable <= 160) {
      bar.style.transform = 'scaleX(0)';
    } else {
      const ratio = Math.max(0, Math.min(1, scrollTop / scrollable));
      bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }
  }, []);

  const {
    containerRef: scrollContainerRef,
    showJumpPill,
    hasUnseenUpdates,
    scrolledFromTop,
    onWheel: handleTimelineWheel,
    onTouchStart: handleTimelineTouchStart,
    onTouchMove: handleTimelineTouchMove,
    onTouchEnd: handleTimelineTouchEnd,
    onScroll: onCanvasScroll,
    followIfPinned,
    adjustForContainerResize,
    jumpToBottomInstant,
    jumpToBottomSmooth,
    getScrollSnapshot,
    restoreScrollPosition,
  } = useSmartAutoScroll(applyProgressBar);

  const {
    drawerRef,
    scrimRef,
    sheetRef,
    sheetBackdropRef,
    mainTouchHandlers,
    drawerTouchHandlers,
    sheetHandleTouchHandlers,
  } = useMobileGestures({
    isDesktop,
    sidebarOpen: mobileSidebarOpen,
    onOpenSidebar: () => setMobileSidebarOpen(true),
    onCloseSidebar: () => setMobileSidebarOpen(false),
    onDismissSheet: () => setInspectorOpen(false),
  });

  // Listen for local laptop file links clicked inside any MarkdownView (`.md`, `.mp4`, `.png`, code, etc.)
  const handleOpenFileTab = useCallback((filePath: string) => {
    setOpenFileTabs((prev) => {
      if (prev.includes(filePath)) return prev;
      return [...prev.slice(-9), filePath];
    });
    setActiveFileTab(filePath);
    setInspectorOpen(true);
  }, []);

  const handleCloseFileTab = useCallback(
    (filePath: string) => {
      setOpenFileTabs((prev) => {
        const idx = prev.indexOf(filePath);
        if (idx === -1) return prev;
        const next = prev.filter((p) => p !== filePath);
        if (activeFileTab === filePath) {
          const fallback = next[Math.min(idx, next.length - 1)] ?? null;
          setActiveFileTab(fallback);
          if (!fallback) setInspectorTab('hub');
        }
        return next;
      });
    },
    [activeFileTab]
  );

  useEffect(() => {
    setOpenFileTabs([]);
    setActiveFileTab(null);
  }, [activeSessionId]);

  useEffect(() => {
    const onOpenLocalFile = (ev: Event) => {
      const href = (ev as CustomEvent<{ href?: string }>).detail?.href;
      if (!href) return;
      const isImage = /\.(png|jpe?g|webp|gif|avif|bmp)(?:#.*)?$/i.test(href);
      if (isImage) {
        setPreviewFilePath(href);
        return;
      }
      if (activeView === 'session') {
        handleOpenFileTab(href);
      } else {
        setPreviewFilePath(href);
      }
    };
    window.addEventListener('gh:open-local-file', onOpenLocalFile);
    return () => window.removeEventListener('gh:open-local-file', onOpenLocalFile);
  }, [activeView, handleOpenFileTab]);

  // Per-session draft isolation + sessionStorage backup so switching apps on iPhone never loses typed text
  const activeDraftKey = activeView === 'session' && activeSessionId ? activeSessionId : '__new__';
  const prevDraftKeyRef = useRef(activeDraftKey);
  const persistDrafts = useCallback(() => {
    try {
      const pruned: Record<string, string> = {};
      const entries = Object.entries(draftsByKeyRef.current).filter(([, v]) => v.length > 0);
      for (const [k, v] of entries.slice(-32)) {
        pruned[k] = v;
      }
      draftsByKeyRef.current = pruned;
      window.localStorage.setItem('nekohub_drafts_v2', JSON.stringify(pruned));
    } catch {
      // ignore storage quota
    }
  }, []);
  const updatePrompt = useCallback(
    (next: string) => {
      draftsByKeyRef.current[prevDraftKeyRef.current] = next;
      persistDrafts();
      setPrompt(next);
    },
    [persistDrafts]
  );

  useEffect(() => {
    if (prevDraftKeyRef.current !== activeDraftKey) {
      prevDraftKeyRef.current = activeDraftKey;
      setPrompt(draftsByKeyRef.current[activeDraftKey] ?? '');
    }
  }, [activeDraftKey]);

  // Pre-warm lazy desktop modal chunks during idle time (skip on mobile to save radio & CPU)
  useEffect(() => {
    if (!authenticated || !isDesktop) return;
    const warm = () => {
      void import('./components/CommandPalette');
      void import('./components/InspectorDrawer');
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void) => number })
      .requestIdleCallback;
    if (ric) {
      const id = ric(warm);
      return () => {
        (window as unknown as { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(warm, 1800);
    return () => window.clearTimeout(timer);
  }, [authenticated, isDesktop]);

  useEffect(() => {
    document.documentElement.setAttribute('data-font-scale', settings.fontScale);
  }, [settings.fontScale]);

  const showToast = useCallback((msg: string, kind: 'info' | 'error' = 'error') => {
    setToast({ msg, kind });
    window.setTimeout(
      () => setToast((cur) => (cur?.msg === msg ? null : cur)),
      kind === 'info' ? 2400 : 3800
    );
  }, []);

  const syncProgressBar = useCallback(() => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;
    applyProgressBar(scroller.scrollTop, scroller.scrollHeight, scroller.clientHeight);
  }, [scrollContainerRef, applyProgressBar]);

  const pushNav = useCallback(
    (entry: NavEntry) => {
      setNavHistory((prev) => {
        const sliced = prev.slice(0, navIdx + 1);
        const last = sliced[sliced.length - 1];
        if (last && last.view === entry.view && last.sessionId === entry.sessionId) return sliced;
        const next = [...sliced, entry].slice(-30);
        setNavIdx(next.length - 1);
        return next;
      });
    },
    [navIdx]
  );

  // Auto-pair from `#token=...` or `?token=...` on initial load AND on hashchange (e.g. pasting URL into an open tab)
  useEffect(() => {
    let cancelled = false;

    const extractTokenFromUrl = (): string | null => {
      const hashMatch = /^#token=([a-fA-F0-9]+)$/.exec(window.location.hash);
      const searchParams = new URLSearchParams(window.location.search);
      const queryToken = searchParams.get('token');
      return (
        hashMatch?.[1] ??
        (queryToken && /^[a-fA-F0-9]+$/.test(queryToken) ? queryToken : null)
      );
    };

    const scrubTokenFromUrl = () => {
      const searchParams = new URLSearchParams(window.location.search);
      searchParams.delete('token');
      const nextSearch = searchParams.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`;
      window.history.replaceState(null, '', cleanUrl);
    };

    const runPairIfPresent = async (fallbackToStatus: boolean) => {
      try {
        const extractedToken = extractTokenFromUrl();
        if (extractedToken) {
          scrubTokenFromUrl();
          await api.pair(extractedToken);
          if (!cancelled) {
            setAuthenticated(true);
            setAuthReady(true);
          }
          return;
        }
        if (fallbackToStatus) {
          const st = await api.authStatus();
          if (!cancelled) {
            setAuthenticated(st.authenticated);
            setAuthReady(true);
          }
        }
      } catch {
        if (!cancelled && fallbackToStatus) {
          setAuthenticated(false);
          setAuthReady(true);
        }
      }
    };

    void runPairIfPresent(true);

    const onHashChange = () => {
      if (extractTokenFromUrl()) {
        void runPairIfPresent(false);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  const refreshFleetNodes = useCallback(async () => {
    try {
      const res = await api.fleetProjects();
      setFleetNodes(res.nodes);
    } catch {
      // keep existing fleet snapshot if a peer is offline
    }
  }, []);

  const refreshProjects = useCallback(async () => {
    try {
      const [p, h] = await Promise.all([api.listProjects(), api.health()]);
      setProjects(p.projects);
      setHealth(h);
      void refreshFleetNodes();
    } catch (err) {
      if (err instanceof Error && err.message === 'UNAUTHORIZED') {
        setAuthenticated(false);
      }
    }
  }, [refreshFleetNodes]);

  const refreshCustomizations = useCallback(async () => {
    setLoadingCust(true);
    try {
      setCustomizations(await api.customizations());
    } catch {
      // ignore read-only errors
    } finally {
      setLoadingCust(false);
    }
  }, []);

  const refreshSavedPrompts = useCallback(async () => {
    try {
      const res = await api.listPrompts();
      setSavedPrompts(res.prompts);
    } catch {
      // ignore initial offline read errors
    }
  }, []);

  const refreshProviderAccountsAndGates = useCallback(async () => {
    try {
      const [accRes, gatesRes, butlerRes] = await Promise.all([
        api.listProviderAccounts(),
        api.listGates(),
        api.getButler().catch(() => null),
      ]);
      setProviderAccounts(accRes.accounts);
      const pendingGates = gatesRes.gates.filter((g) => g.status === 'pending').length;
      const unreadPings = butlerRes?.unreadPingsCount ?? 0;
      setPendingGatesCount(pendingGates + unreadPings);
    } catch {
      // ignore offline read errors
    }
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    void refreshProjects();
    void refreshCustomizations();
    void refreshSavedPrompts();
    void refreshProviderAccountsAndGates();
    api
      .getSettings()
      .then((s) => {
        setSettings(s);
        setDraftConfig((prev) => ({ ...prev, mode: s.defaultMode || 'turbo' }));
        if (s.theme === 'dark' || s.theme === 'light') setTheme(s.theme);
        if (s.locale === 'vi' || s.locale === 'en') setLocale(s.locale);
      })
      .catch(() => undefined);
  }, [
    authenticated,
    refreshProjects,
    refreshCustomizations,
    refreshSavedPrompts,
    refreshProviderAccountsAndGates,
    setTheme,
    setLocale,
  ]);

  // If the daemon just started and is finishing its background ACP account catalog probe,
  // re-poll `/api/health` cleanly until live account models & tier are populated.
  useEffect(() => {
    if (!authenticated) return;
    const hasCatalog = Boolean(
      health?.defaultConfigOptions?.some((o) => o.id === 'model' && o.options.length > 0) &&
        health?.availableModels &&
        health.availableModels.length > 0
    );
    if (hasCatalog) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      if (tries > 6) {
        window.clearInterval(timer);
        return;
      }
      api
        .health()
        .then((h) => {
          setHealth(h);
          if (
            h.defaultConfigOptions?.some((o) => o.id === 'model' && o.options.length > 0) &&
            h.availableModels &&
            h.availableModels.length > 0
          ) {
            window.clearInterval(timer);
          }
        })
        .catch(() => undefined);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [authenticated, health?.defaultConfigOptions, health?.availableModels]);

  // Reconcile stored `draftConfig` against the signed-in account's live model catalog so
  // switching Antigravity accounts never leaves a stale model ID selected.
  useEffect(() => {
    const liveOpts = health?.defaultConfigOptions;
    if (!liveOpts || liveOpts.length === 0) return;
    const liveModel = liveOpts.find((o) => o.id === 'model');
    const liveEffort = liveOpts.find((o) => o.id === 'thought_level');
    if (!liveModel || liveModel.options.length === 0) return;

    setDraftConfig((prev) => {
      const nextModel =
        prev.model && liveModel.options.some((c) => c.value === prev.model)
          ? prev.model
          : liveModel.currentValue || liveModel.options[0].value;
      const nextEffort =
        liveEffort && liveEffort.options.length > 0
          ? prev.thoughtLevel && liveEffort.options.some((c) => c.value === prev.thoughtLevel)
            ? prev.thoughtLevel
            : liveEffort.currentValue || liveEffort.options[0].value
          : prev.thoughtLevel;
      if (nextModel === prev.model && nextEffort === prev.thoughtLevel) return prev;
      const next = { ...prev, model: nextModel, thoughtLevel: nextEffort };
      try {
        window.localStorage.setItem('gh_draft_config_v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [health?.defaultConfigOptions]);

  const handleAccountChanged = useCallback(() => {
    void refreshProjects();
    api
      .health()
      .then(setHealth)
      .catch(() => undefined);
    const sid = activeIdRef.current;
    if (sid && activeNodeIdRef.current === 'self') {
      api
        .getSession(sid, null)
        .then((res) => {
          if (res.notModified || activeIdRef.current !== sid) return;
          storeCached(res.detail, res.etag);
          setDetail(res.detail);
          setApprovals(res.detail.pendingApprovals ?? []);
        })
        .catch(() => undefined);
    }
  }, [refreshProjects, storeCached]);

  const {
    wsConnected,
    wsDropped,
    streamText,
    streamThought,
    liveTools,
    sendWs,
    setLastSeq,
    resetStreamState,
    reconnectNow,
  } = useHubRealtime({
    authenticated,
    activeSessionId,
    soundNotifications: settings.soundNotifications,
    getCached,
    storeCached,
    refreshProjects,
    followIfPinned,
    setProjects,
    setDetail,
    setApprovals,
    setSending,
    showToast,
    onAccountChanged: handleAccountChanged,
  });

  // Unified Multi-Device projects list (local live WS projects + all connected peer laptops)
  const mergedProjects = useMemo<ProjectGroup[]>(() => {
    const selfLabel = health?.nodeLabel || health?.hostname || m.fleet.thisDevice;
    const localTagged: ProjectGroup[] = projects.map((g) => ({
      ...g,
      nodeId: 'self',
      nodeLabel: selfLabel,
      rawKey: g.key,
      sessions: g.sessions.map((s) => ({
        ...s,
        nodeId: 'self',
        nodeLabel: selfLabel,
      })),
    }));
    const remoteTagged: ProjectGroup[] = [];
    for (const node of fleetNodes) {
      if (node.isSelf || !node.online) continue;
      for (const g of node.projects) {
        remoteTagged.push({
          ...g,
          key: `${node.nodeId}::${g.key}`,
          rawKey: g.key,
          nodeId: node.nodeId,
          nodeLabel: node.label,
          sessions: g.sessions.map((s) => ({
            ...s,
            nodeId: node.nodeId,
            nodeLabel: node.label,
          })),
        });
      }
    }
    return [...localTagged, ...remoteTagged];
  }, [projects, fleetNodes, health?.nodeLabel, health?.hostname, m.fleet.thisDevice]);

  const sessionSummaryById = useMemo(() => {
    const map = new Map<string, import('./types').SessionSummary>();
    for (const g of mergedProjects) {
      for (const s of g.sessions) {
        map.set(s.id, s);
      }
    }
    return map;
  }, [mergedProjects]);

  const activeTopSummary = useMemo(() => {
    if (activeView !== 'session') return null;
    if (detail?.summary && detail.summary.id === activeSessionId) return detail.summary;
    return activeSessionId ? sessionSummaryById.get(activeSessionId) ?? detail?.summary ?? null : null;
  }, [activeView, detail?.summary, activeSessionId, sessionSummaryById]);

  const sessionNodeMap = useMemo(() => {
    const map = new Map<string, { nodeId: string; nodeLabel: string }>();
    for (const g of mergedProjects) {
      const nodeId = g.nodeId ?? 'self';
      const nodeLabel = g.nodeLabel ?? m.fleet.thisDevice;
      for (const s of g.sessions) {
        map.set(s.id, { nodeId, nodeLabel });
      }
    }
    return map;
  }, [mergedProjects, m.fleet.thisDevice]);

  const openSession = useCallback(
    async (sessionId: string, recordHistory = true, explicitNodeId?: string) => {
      const targetNodeId = explicitNodeId ?? sessionNodeMap.get(sessionId)?.nodeId ?? 'self';
      const isRemote = targetNodeId !== 'self';
      const prevId = activeIdRef.current;
      const prevNode = activeNodeIdRef.current;
      if (prevId && (prevId !== sessionId || prevNode !== targetNodeId)) {
        scrollPosBySessionRef.current.set(prevId, getScrollSnapshot());
        if (prevNode === 'self') {
          sendWs({ type: 'unsubscribe', session_id: prevId });
        }
      }
      setActiveView('session');
      setMobileSidebarOpen(false);
      setActiveSessionId(sessionId);
      setActiveNodeId(targetNodeId);
      activeNodeIdRef.current = targetNodeId;
      setSessionSearchOpen(false);
      resetStreamState();
      if (recordHistory) pushNav({ view: 'session', sessionId, nodeId: targetNodeId });

      const cachedEntry = getCached(sessionId);
      const cached = cachedEntry?.detail;
      if (cached) {
        setDetail(cached);
        setApprovals(cached.pendingApprovals);
        setLoadingSession(false);
        setLastSeq(cached.latestSeq);
        if (!isRemote) {
          sendWs({ type: 'subscribe', session_id: sessionId, after_seq: cached.latestSeq });
        }
      } else {
        setLoadingSession(true);
      }

      try {
        const res = await api.getSession(sessionId, cachedEntry?.etag ?? null, targetNodeId);
        if (!res.notModified) {
          const d = res.detail;
          storeCached(d, res.etag);
          if (activeIdRef.current !== sessionId) return;
          setDetail((cur) => {
            if (
              cur &&
              cur.summary.id === d.summary.id &&
              cur.items.length === d.items.length &&
              cur.summary.status === d.summary.status &&
              cur.summary.updatedAt === d.summary.updatedAt &&
              cur.summary.title === d.summary.title &&
              cur.summary.hasBackgroundTasks === d.summary.hasBackgroundTasks &&
              (cur.summary.backgroundTasks?.length ?? 0) === (d.summary.backgroundTasks?.length ?? 0)
            ) {
              return cur.configOptions.length > 0 || d.configOptions.length === 0
                ? cur
                : { ...cur, configOptions: d.configOptions };
            }
            return cur && cur.configOptions.length > 0 && d.configOptions.length === 0
              ? { ...d, configOptions: cur.configOptions }
              : d;
          });
          setApprovals(d.pendingApprovals);
          setLastSeq(d.latestSeq);
          if (!cached && !isRemote) {
            sendWs({ type: 'subscribe', session_id: sessionId, after_seq: d.latestSeq });
          }
        }
        api
          .attachSession(sessionId, targetNodeId)
          .then((att) => {
            if (att.configOptions.length > 0) {
              setDetail((cur) => {
                if (!cur || cur.summary.id !== sessionId) return cur;
                const updated = { ...cur, configOptions: att.configOptions };
                storeCached(updated);
                return updated;
              });
            }
          })
          .catch(() => undefined);
      } catch (err) {
        if (!cached) {
          showToast(err instanceof Error ? err.message : m.errors.cannotOpenSession);
        }
      } finally {
        setLoadingSession(false);
      }
    },
    [
      sessionNodeMap,
      showToast,
      resetStreamState,
      pushNav,
      getCached,
      storeCached,
      getScrollSnapshot,
      sendWs,
      setLastSeq,
      m.errors.cannotOpenSession,
    ]
  );

  // Adaptive conditional-ETag live refresh when viewing/chatting in a remote peer laptop's session
  useEffect(() => {
    if (!authenticated || activeView !== 'session' || !activeSessionId || activeNodeId === 'self') {
      return;
    }
    let cancelled = false;
    const isRemoteActive =
      detail?.summary.status === 'running' ||
      detail?.summary.status === 'cancelling' ||
      detail?.summary.status === 'needs_approval' ||
      sending;
    const intervalMs = isRemoteActive ? 1300 : 4500;

    const timer = window.setInterval(async () => {
      if (cancelled || activeIdRef.current !== activeSessionId) return;
      try {
        const cached = getCached(activeSessionId);
        const res = await api.getSession(activeSessionId, cached?.etag ?? null, activeNodeId);
        if (cancelled || activeIdRef.current !== activeSessionId) return;
        if (!res.notModified) {
          storeCached(res.detail, res.etag);
          setDetail(res.detail);
          setApprovals(res.detail.pendingApprovals);
          if (
            res.detail.summary.status !== 'running' &&
            res.detail.summary.status !== 'cancelling'
          ) {
            setSending(false);
          }
          followIfPinned();
        }
      } catch {
        // transient peer hiccup; next tick retries cleanly
      }
    }, intervalMs);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    authenticated,
    activeView,
    activeSessionId,
    activeNodeId,
    detail?.summary.status,
    sending,
    getCached,
    storeCached,
    followIfPinned,
  ]);

  // Restore saved mid-history scroll offset OR snap to bottom + immediately sync progress bar
  useLayoutEffect(() => {
    if (activeView !== 'session' || loadingSession || !detail) return;
    const saved = scrollPosBySessionRef.current.get(detail.summary.id);
    if (saved && !saved.pinned && (saved.anchorTurnId || saved.scrollTop > 0)) {
      restoreScrollPosition(saved);
      syncProgressBar();
      const id = window.requestAnimationFrame(() => {
        restoreScrollPosition(saved);
        syncProgressBar();
        window.requestAnimationFrame(() => {
          restoreScrollPosition(saved);
          syncProgressBar();
        });
      });
      return () => window.cancelAnimationFrame(id);
    }
    jumpToBottomInstant();
    syncProgressBar();
    const id1 = window.requestAnimationFrame(() => {
      jumpToBottomInstant();
      syncProgressBar();
      window.requestAnimationFrame(() => {
        jumpToBottomInstant();
        syncProgressBar();
      });
    });
    return () => window.cancelAnimationFrame(id1);
  }, [
    activeView,
    loadingSession,
    detail?.summary.id,
    jumpToBottomInstant,
    restoreScrollPosition,
    syncProgressBar,
  ]);

  const openNewConversation = useCallback(
    (projectKey?: string, recordHistory = true) => {
      if (activeIdRef.current) {
        scrollPosBySessionRef.current.set(activeIdRef.current, getScrollSnapshot());
      }
      if (projectKey) {
        const remoteMatch = mergedProjects.find((p) => p.key === projectKey);
        if (remoteMatch?.nodeId && remoteMatch.nodeId !== 'self') {
          setDraftTargetNodeId(remoteMatch.nodeId);
          setSelectedNewProjectKey(remoteMatch.rawKey ?? projectKey);
        } else {
          setDraftTargetNodeId('self');
          setSelectedNewProjectKey(projectKey);
        }
      }
      setActiveView('new');
      setMobileSidebarOpen(false);
      setActiveSessionId(null);
      setActiveNodeId('self');
      setInspectorOpen(false);
      if (recordHistory) {
        pushNav({ view: 'new', sessionId: null, projectKey: projectKey ?? null });
      }
    },
    [mergedProjects, pushNav, getScrollSnapshot]
  );

  const openPromptVault = useCallback(
    (recordHistory = true) => {
      if (activeIdRef.current) {
        scrollPosBySessionRef.current.set(activeIdRef.current, getScrollSnapshot());
      }
      setActiveView('prompts');
      setMobileSidebarOpen(false);
      setInspectorOpen(false);
      setSessionSearchOpen(false);
      void refreshSavedPrompts();
      if (recordHistory) {
        pushNav({ view: 'prompts', sessionId: activeIdRef.current });
      }
    },
    [pushNav, refreshSavedPrompts, getScrollSnapshot]
  );

  const openCustomizations = useCallback(
    (recordHistory = true) => {
      if (activeIdRef.current) {
        scrollPosBySessionRef.current.set(activeIdRef.current, getScrollSnapshot());
      }
      setActiveView('customizations');
      setMobileSidebarOpen(false);
      setInspectorOpen(false);
      setSessionSearchOpen(false);
      void refreshCustomizations();
      if (recordHistory) {
        pushNav({ view: 'customizations', sessionId: activeIdRef.current });
      }
    },
    [pushNav, refreshCustomizations, getScrollSnapshot]
  );

  const openButler = useCallback(
    (recordHistory = true) => {
      if (activeIdRef.current) {
        scrollPosBySessionRef.current.set(activeIdRef.current, getScrollSnapshot());
      }
      setActiveView('butler');
      setMobileSidebarOpen(false);
      setInspectorOpen(false);
      setSessionSearchOpen(false);
      void refreshProviderAccountsAndGates();
      if (recordHistory) {
        pushNav({ view: 'butler', sessionId: activeIdRef.current });
      }
    },
    [pushNav, refreshProviderAccountsAndGates, getScrollSnapshot]
  );

  const attachButlerSession = useCallback(
    async (sessionId: string) => {
      const prevId = activeIdRef.current;
      if (prevId && prevId !== sessionId) {
        sendWs({ type: 'unsubscribe', session_id: prevId });
      }
      setActiveSessionId(sessionId);
      const cachedEntry = getCached(sessionId);
      const cached = cachedEntry?.detail;
      if (cached) {
        setDetail(cached);
        setApprovals(cached.pendingApprovals);
        setLastSeq(cached.latestSeq);
        sendWs({ type: 'subscribe', session_id: sessionId, after_seq: cached.latestSeq });
      }
      try {
        const res = await api.getSession(sessionId, cachedEntry?.etag ?? null);
        if (!res.notModified) {
          storeCached(res.detail, res.etag);
          if (activeIdRef.current !== sessionId) return;
          setDetail(res.detail);
          setApprovals(res.detail.pendingApprovals);
          setLastSeq(res.detail.latestSeq);
          if (!cached) {
            sendWs({ type: 'subscribe', session_id: sessionId, after_seq: res.detail.latestSeq });
          }
        }
        void api.attachSession(sessionId).catch(() => undefined);
      } catch {
        // ignore if butler session was reset
      }
    },
    [getCached, storeCached, sendWs, setLastSeq]
  );

  const navigateHistory = useCallback(
    (delta: -1 | 1) => {
      const targetIdx = navIdx + delta;
      if (targetIdx < 0 || targetIdx >= navHistory.length) return;
      const entry = navHistory[targetIdx];
      setNavIdx(targetIdx);
      if (entry.view === 'session' && entry.sessionId) {
        void openSession(entry.sessionId, false, entry.nodeId);
      }
      else if (entry.view === 'butler') openButler(false);
      else if (entry.view === 'prompts') openPromptVault(false);
      else if (entry.view === 'customizations') openCustomizations(false);
      else openNewConversation(entry.projectKey ?? undefined, false);
    },
    [
      navIdx,
      navHistory,
      openSession,
      openButler,
      openPromptVault,
      openCustomizations,
      openNewConversation,
    ]
  );

  useKeyboardNavigation({
    activeView,
    hasActiveDetail: Boolean(detail),
    scrollContainerRef,
    onToggleCommandPalette: useCallback(() => setCommandOpen((v) => !v), []),
    onOpenNewConversation: useCallback(() => openNewConversation(), [openNewConversation]),
    onToggleDesktopSidebar: useCallback(() => setDesktopSidebarOpen((v) => !v), []),
    onToggleSettings: useCallback(() => setSettingsOpen((v) => !v), []),
    onToggleInspector: useCallback(() => setInspectorOpen((v) => !v), []),
    onToggleSessionSearch: useCallback(() => setSessionSearchOpen((v) => !v), []),
    onNavigateHistory: navigateHistory,
    onJumpToBottomSmooth: jumpToBottomSmooth,
  });

  const detailItems = detail?.items;
  const turns = useMemo(
    () => (detailItems ? groupTimelineIntoTurns(detailItems) : []),
    [detailItems]
  );
  const fileChanges = useMemo(() => extractSessionFileChanges(turns), [turns]);
  const liveToolsList = useMemo(() => Object.values(liveTools), [liveTools]);

  const mergedSlashCommands = useMemo<SlashCommandInfo[]>(() => {
    const builtinSlash: SlashCommandInfo[] = [
      { name: 'plan', description: m.slashBuiltins.plan },
      { name: 'goal', description: m.slashBuiltins.goal },
      { name: 'compact', description: m.slashBuiltins.compact },
      { name: 'grill-me', description: m.slashBuiltins.grillMe },
      { name: 'boost', description: m.slashBuiltins.boost },
    ];
    const seen = new Set<string>();
    const merged: SlashCommandInfo[] = [];
    for (const cmd of detail?.slashCommands ?? []) {
      if (!seen.has(cmd.name)) {
        seen.add(cmd.name);
        merged.push(cmd);
      }
    }
    for (const cmd of builtinSlash) {
      if (!seen.has(cmd.name)) {
        seen.add(cmd.name);
        merged.push(cmd);
      }
    }
    for (const sk of customizations?.skills ?? []) {
      if (!seen.has(sk.name)) {
        seen.add(sk.name);
        merged.push({ name: sk.name, description: sk.description || `Skill (${sk.source})` });
      }
    }
    return merged;
  }, [detail?.slashCommands, customizations?.skills, m.slashBuiltins]);

  const recordPromptHistory = (text: string) => {
    if (!text) return;
    setPromptHistory((prev) =>
      prev[prev.length - 1] === text ? prev : [...prev.slice(-29), text]
    );
  };

  const handleSubmitNewConversation = async () => {
    if ((!prompt.trim() && images.length === 0) || sending) return;
    const targetNodeId = draftTargetNodeId || 'self';
    const isRemote = targetNodeId !== 'self';
    const targetNode = isRemote
      ? fleetNodes.find((n) => n.nodeId === targetNodeId) ?? null
      : null;
    const targetProjects = isRemote && targetNode ? targetNode.projects : projects;
    const selectable = targetProjects.filter((p) => Boolean(p.path));
    const chosen =
      selectable.find(
        (p) => p.key === selectedNewProjectKey || p.rawKey === selectedNewProjectKey
      ) ??
      selectable.find((p) => p.name !== 'CLI Project' && p.sessions.length > 0) ??
      selectable.find((p) => p.name !== 'CLI Project') ??
      selectable[0];
    const cwd = chosen?.path || (!isRemote ? health?.cliProjectPath : undefined) || 'default-cli-project';
    if (images.some((img) => img.status === 'processing')) return;
    const text = prompt.trim();
    const prevPrompt = prompt;
    const prevImages = images;
    const attached = images
      .filter((img) => img.status === 'ready' && img.dataBase64)
      .map(({ mimeType, dataBase64 }) => ({ mimeType, dataBase64 }));

    recordPromptHistory(text);
    draftsByKeyRef.current['__new__'] = '';
    persistDrafts();
    setPrompt('');
    setImages([]);
    setSending(true);
    try {
      const targetConfigOpts = isRemote
        ? targetNode?.defaultConfigOptions
        : health?.defaultConfigOptions;
      const targetProviders = isRemote ? targetNode?.providers : health?.providers;
      const targetAvailModels = isRemote ? targetNode?.availableModels : health?.availableModels;
      const liveModelOpt = targetConfigOpts?.find((o) => o.id === 'model');
      const selectedProvInfo = targetProviders?.find((p) => p.provider === draftProvider);
      const resolvedModel =
        draftProvider === 'antigravity'
          ? draftConfig.model || liveModelOpt?.currentValue || liveModelOpt?.options[0]?.value || undefined
          : draftConfig.model ||
            selectedProvInfo?.defaultModel ||
            selectedProvInfo?.models?.[0]?.modelId ||
            undefined;
      const resolvedThought =
        draftProvider === 'antigravity'
          ? resolvedModel &&
            modelSupportsThinkingEffort(resolvedModel, targetAvailModels, liveModelOpt)
            ? draftConfig.thoughtLevel || undefined
            : undefined
          : draftProvider === 'claude_code' || draftProvider === 'codex'
            ? draftConfig.thoughtLevel || undefined
            : undefined;
      const { session } = await api.createSession(
        {
          cwd,
          provider: draftProvider,
          accountId: !isRemote ? draftAccountId || undefined : undefined,
          initialPrompt: text,
          model: resolvedModel,
          thoughtLevel: resolvedThought,
          mode: draftConfig.mode,
          images: attached,
        },
        targetNodeId
      );
      void refreshProjects();
      await openSession(session.id, true, targetNodeId);
    } catch (err) {
      setSending(false);
      // Never lose user's prompt or attached photos on network/403/413 failure
      draftsByKeyRef.current['__new__'] = prevPrompt;
      persistDrafts();
      setPrompt((cur) => (cur.trim() ? cur : prevPrompt));
      setImages((cur) => (cur.length > 0 ? cur : prevImages));
      const msg = err instanceof Error ? err.message : '';
      const friendly =
        msg === 'HTTP_413'
          ? m.errors.sendTooLarge
          : msg === 'HTTP_403'
            ? m.errors.sendBlocked403
            : msg || m.errors.cannotCreateSession;
      showToast(friendly);
    }
  };

  const handlePinProject = useCallback(
    async (path: string) => {
      try {
        await api.pinProject(path);
        await refreshProjects();
      } catch (err) {
        showToast(err instanceof Error ? err.message : m.errors.invalidPath);
      }
    },
    [refreshProjects, showToast, m.errors.invalidPath]
  );

  const handleUnpinProject = useCallback(
    async (key: string) => {
      try {
        await api.unpinProject(key);
        await refreshProjects();
      } catch (err) {
        showToast(err instanceof Error ? err.message : m.errors.cannotUnpin);
      }
    },
    [refreshProjects, showToast, m.errors.cannotUnpin]
  );

  const handleSync = useCallback(async () => {
    try {
      const res = await api.sync();
      setProjects(res.projects);
      api
        .health()
        .then((h) => setHealth(h))
        .catch(() => undefined);
      void refreshFleetNodes();
      showToast(m.errors.syncedAll, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : m.errors.syncFailed);
    }
  }, [refreshFleetNodes, showToast, m.errors.syncedAll, m.errors.syncFailed]);

  const handleSaveSettings = useCallback(
    async (next: HubSettings) => {
      setSettings(next);
      setDraftConfig((prev) => ({ ...prev, mode: next.defaultMode || prev.mode }));
      try {
        const saved = await api.updateSettings(next);
        setSettings(saved);
        void refreshProjects();
      } catch (err) {
        showToast(err instanceof Error ? err.message : m.errors.saveSettingsFailed);
      }
    },
    [refreshProjects, showToast, m.errors.saveSettingsFailed]
  );

  const handleAddImages = useCallback((files: File[]) => {
    if (files.length === 0) return;
    // Mount instant preview thumbnails synchronously (0 ms) with per-item loading state,
    // then compress each photo independently in the background so the user sees immediate feedback.
    const staged: { file: File; entry: PendingImage }[] = files.map((file, idx) => {
      const id = `img-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
      let previewUrl: string | undefined;
      try {
        previewUrl = URL.createObjectURL(file);
      } catch {
        previewUrl = undefined;
      }
      return {
        file,
        entry: {
          id,
          mimeType: file.type || 'image/jpeg',
          dataBase64: '',
          previewUrl,
          name: file.name || 'image.png',
          status: 'processing',
        },
      };
    });

    setImages((prev) => [...prev, ...staged.map((s) => s.entry)]);

    for (const { file, entry } of staged) {
      void compressImageFile(file)
        .then((compressed) => {
          setImages((prev) =>
            prev.map((item) =>
              item.id === entry.id
                ? {
                    ...item,
                    mimeType: compressed.mimeType,
                    dataBase64: compressed.dataBase64,
                    name: compressed.name,
                    status: 'ready',
                  }
                : item
            )
          );
        })
        .catch(() => {
          setImages((prev) =>
            prev.map((item) => (item.id === entry.id ? { ...item, status: 'error' } : item))
          );
        });
    }
  }, []);

  const handleRemoveImage = useCallback((idx: number) => {
    setImages((prev) => {
      const target = prev[idx];
      if (target?.previewUrl) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {
          // ignore
        }
      }
      return prev.filter((_, i) => i !== idx);
    });
  }, []);

  const handleSend = async () => {
    if (
      !activeSessionId ||
      images.some((img) => img.status === 'processing') ||
      (!prompt.trim() && !images.some((img) => img.status === 'ready'))
    ) {
      return;
    }
    triggerNativeHaptic('light');
    const targetSessionId = activeSessionId;
    const prevPrompt = prompt;
    const prevImages = images;
    const text = prompt.trim();
    const attached = images
      .filter((img) => img.status === 'ready' && img.dataBase64)
      .map(({ mimeType, dataBase64 }) => ({ mimeType, dataBase64 }));
    recordPromptHistory(text);
    draftsByKeyRef.current[targetSessionId] = '';
    persistDrafts();
    scrollPosBySessionRef.current.delete(targetSessionId);
    const wasRunning = isRunning;
    setPrompt('');
    setImages([]);
    if (!wasRunning) setSending(true);
    jumpToBottomInstant();
    try {
      const sendRes = await api.sendPrompt(targetSessionId, text, attached, activeNodeIdRef.current);
      if (sendRes.queued) {
        setSending(false);
        if (sendRes.queuedMessages && activeIdRef.current === targetSessionId) {
          setDetail((cur) => (cur ? { ...cur, queuedMessages: sendRes.queuedMessages } : cur));
        }
      }
      if (activeNodeIdRef.current !== 'self') {
        const latest = await api
          .getSession(targetSessionId, null, activeNodeIdRef.current)
          .catch(() => null);
        if (latest && !latest.notModified && activeIdRef.current === targetSessionId) {
          storeCached(latest.detail, latest.etag);
          setDetail(latest.detail);
        }
      }
      for (const img of prevImages) {
        if (img.previewUrl) {
          try {
            URL.revokeObjectURL(img.previewUrl);
          } catch {
            // ignore
          }
        }
      }
    } catch (err) {
      setSending(false);
      // Always preserve prompt & attached images if sending fails (403/413/offline)
      draftsByKeyRef.current[targetSessionId] = prevPrompt;
      persistDrafts();
      if (activeIdRef.current === targetSessionId) {
        setPrompt((cur) => (cur.trim() ? cur : prevPrompt));
        setImages((cur) => (cur.length > 0 ? cur : prevImages));
      }
      const msg = err instanceof Error ? err.message : '';
      const friendly =
        msg === 'HTTP_413'
          ? m.errors.sendTooLarge
          : msg === 'HTTP_403'
            ? m.errors.sendBlocked403
            : msg || m.errors.sendFailed;
      showToast(friendly);
    }
  };

  const handleCancel = async () => {
    if (!activeSessionId) return;
    triggerNativeHaptic('medium');
    try {
      await api.cancelTurn(activeSessionId, activeNodeIdRef.current);
    } catch (err) {
      showToast(err instanceof Error ? err.message : m.errors.stopFailed);
    }
  };

  const handleConfigChange = async (opt: ConfigOption, value: string) => {
    if (!activeSessionId) return;
    const prevOpts = detail?.configOptions;
    // Instant optimistic update for zero-latency picker feel
    setDetail((cur) =>
      cur
        ? {
            ...cur,
            configOptions: cur.configOptions.map((o) =>
              o.id === opt.id ? { ...o, currentValue: value } : o
            ),
          }
        : cur
    );
    try {
      const res = await api.setConfig(activeSessionId, opt.id, value, activeNodeIdRef.current);
      setDetail((cur) => (cur ? { ...cur, configOptions: res.configOptions } : cur));
    } catch (err) {
      if (prevOpts) {
        setDetail((cur) => (cur ? { ...cur, configOptions: prevOpts } : cur));
      }
      showToast(err instanceof Error ? err.message : m.errors.configFailed);
    }
  };

  const handleModelAndEffortChange = async (modelValue: string, effortValue?: string) => {
    if (!activeSessionId || !detail) return;
    const prevOpts = detail.configOptions;
    const curModel = prevOpts.find((o) => o.id === 'model')?.currentValue;
    const curEffort = prevOpts.find((o) => o.id === 'thought_level')?.currentValue;
    const modelChanged = modelValue !== curModel;
    const effortChanged = Boolean(effortValue && effortValue !== curEffort);
    if (!modelChanged && !effortChanged) return;

    // Instant atomic optimistic update on both model and thinking effort
    setDetail((cur) =>
      cur
        ? {
            ...cur,
            configOptions: cur.configOptions.map((o) => {
              if (o.id === 'model' && modelChanged) return { ...o, currentValue: modelValue };
              if (o.id === 'thought_level' && effortChanged && effortValue) {
                return { ...o, currentValue: effortValue };
              }
              return o;
            }),
          }
        : cur
    );

    try {
      let latest = prevOpts;
      if (modelChanged) {
        const res = await api.setConfig(activeSessionId, 'model', modelValue, activeNodeIdRef.current);
        latest = res.configOptions;
      }
      if (effortChanged && effortValue) {
        const res = await api.setConfig(
          activeSessionId,
          'thought_level',
          effortValue,
          activeNodeIdRef.current
        );
        latest = res.configOptions;
      }
      setDetail((cur) => (cur ? { ...cur, configOptions: latest } : cur));
    } catch (err) {
      setDetail((cur) => (cur ? { ...cur, configOptions: prevOpts } : cur));
      showToast(err instanceof Error ? err.message : m.errors.modelChangeFailed);
    }
  };

  const handleApproval = useCallback(
    async (requestId: string, optionId: string | null, cancelled: boolean) => {
      try {
        await api.respondApproval(requestId, optionId, cancelled, activeNodeIdRef.current);
        setApprovals((prev) => prev.filter((a) => a.requestId !== requestId));
      } catch (err) {
        showToast(err instanceof Error ? err.message : m.errors.approvalFailed);
      }
    },
    [showToast, m.errors.approvalFailed]
  );

  const handleOpenChangesDrawer = useCallback(() => {
    setInspectorTab('changes');
    setInspectorOpen(true);
  }, []);

  const handleCommentFile = useCallback(
    (filePath: string) => {
      const mention = `@[${filePath}] `;
      const key = prevDraftKeyRef.current;
      const cur = draftsByKeyRef.current[key] ?? '';
      const next = cur.includes(mention) ? cur : cur ? `${cur.trimEnd()} ${mention}` : mention;
      draftsByKeyRef.current[key] = next;
      setPrompt(next);
      window.requestAnimationFrame(() => {
        const ta = document.querySelector<HTMLTextAreaElement>('main textarea');
        if (ta) {
          ta.focus();
          ta.setSelectionRange(next.length, next.length);
        }
      });
    },
    []
  );

  const handleExportMarkdown = useCallback(() => {
    if (!detail) return;
    const md = exportConversationMarkdown(detail.summary.title, detail.summary.projectName, turns);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${detail.summary.title.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 48) || 'conversation'}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(m.errors.exportedMarkdown, 'info');
  }, [detail, turns, showToast, m.errors.exportedMarkdown]);

  const handleJumpToTurn = useCallback((turnIndex: number) => {
    setRevealTurnIndex(turnIndex);
    const scrollAndPulse = (attempt: number) => {
      const el = document.getElementById(`turn-${turnIndex}`);
      if (!el) {
        if (attempt < 5) {
          window.requestAnimationFrame(() => scrollAndPulse(attempt + 1));
        }
        return;
      }
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.classList.remove('gh-turn-found');
      void el.offsetWidth;
      el.classList.add('gh-turn-found');
      window.setTimeout(() => el.classList.remove('gh-turn-found'), 1350);
    };
    window.requestAnimationFrame(() => scrollAndPulse(0));
  }, []);

  const handleToggleSessionSearch = useCallback(() => setSessionSearchOpen((v) => !v), []);
  const handleCloseSessionSearch = useCallback(() => setSessionSearchOpen(false), []);

  const savedPromptByContent = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of savedPrompts) {
      map.set(p.content.trim(), p.id);
    }
    return map;
  }, [savedPrompts]);

  const handleToggleSavePrompt = useCallback(
    (text: string, existingId: string | null) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      triggerNativeHaptic('light');
      if (existingId) {
        void api
          .deletePrompt(existingId)
          .then(() => {
            setSavedPrompts((prev) => prev.filter((p) => p.id !== existingId));
            showToast(m.prompts.removedToast, 'info');
          })
          .catch((err) => showToast(err instanceof Error ? err.message : m.errors.saveSettingsFailed));
      } else {
        void api
          .createPrompt({ content: trimmed })
          .then(({ prompt: created }) => {
            setSavedPrompts((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
            showToast(m.prompts.savedToast, 'info');
          })
          .catch((err) => showToast(err instanceof Error ? err.message : m.errors.saveSettingsFailed));
      }
    },
    [showToast, m.prompts.removedToast, m.prompts.savedToast, m.errors.saveSettingsFailed]
  );

  const handleCreateSavedPrompt = useCallback(
    async (title: string | undefined, content: string) => {
      try {
        const { prompt: created } = await api.createPrompt({ title, content });
        setSavedPrompts((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
        showToast(m.prompts.savedToast, 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : m.errors.saveSettingsFailed);
      }
    },
    [showToast, m.prompts.savedToast, m.errors.saveSettingsFailed]
  );

  const handleUpdateSavedPrompt = useCallback(
    async (id: string, patch: { title?: string; content?: string; pinned?: boolean }) => {
      try {
        const { prompt: updated } = await api.updatePrompt(id, patch);
        setSavedPrompts((prev) => {
          const next = prev.map((p) => (p.id === id ? updated : p));
          next.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
          return next;
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : m.errors.saveSettingsFailed);
      }
    },
    [showToast, m.errors.saveSettingsFailed]
  );

  const handleDeleteSavedPrompt = useCallback(
    async (id: string) => {
      try {
        await api.deletePrompt(id);
        setSavedPrompts((prev) => prev.filter((p) => p.id !== id));
        showToast(m.prompts.removedToast, 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : m.errors.saveSettingsFailed);
      }
    },
    [showToast, m.prompts.removedToast, m.errors.saveSettingsFailed]
  );

  const handleInsertSavedPrompt = useCallback(
    (item: SavedPrompt) => {
      const targetKey = activeSessionId ?? '__new__';
      draftsByKeyRef.current[targetKey] = item.content;
      setPrompt(item.content);
      if (activeSessionId) setActiveView('session');
      else openNewConversation();
      void api
        .recordPromptUsage(item.id)
        .then(({ prompt: updated }) => {
          setSavedPrompts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        })
        .catch(() => undefined);
      window.requestAnimationFrame(() => {
        const ta = document.querySelector<HTMLTextAreaElement>('main textarea');
        if (ta) {
          ta.focus();
          ta.setSelectionRange(item.content.length, item.content.length);
        }
      });
    },
    [activeSessionId, openNewConversation]
  );

  const handleReusePromptText = useCallback(
    (text: string) => {
      const targetKey = activeSessionId ?? '__new__';
      draftsByKeyRef.current[targetKey] = text;
      setPrompt(text);
      window.requestAnimationFrame(() => {
        const ta = document.querySelector<HTMLTextAreaElement>('main textarea');
        if (ta) {
          ta.focus();
          ta.setSelectionRange(text.length, text.length);
        }
      });
    },
    [activeSessionId]
  );

  // Stable callbacks & memoized objects so typing in Composer never re-renders Sidebar or TopBar
  const handleToggleDesktopSidebar = useCallback(() => {
    if (isDesktop) setDesktopSidebarOpen((v) => !v);
    else setMobileSidebarOpen(false);
  }, [isDesktop]);
  const handleOpenCommandPalette = useCallback(() => {
    setMobileSidebarOpen(false);
    setCommandOpen(true);
  }, []);
  const handleOpenSettingsGeneral = useCallback(() => {
    setMobileSidebarOpen(false);
    openSettings('general');
  }, [openSettings]);
  const handleOpenSettingsModels = useCallback(() => {
    setMobileSidebarOpen(false);
    openSettings('models');
  }, [openSettings]);
  const handleOpenPairModal = useCallback(() => {
    setMobileSidebarOpen(false);
    setPairModalOpen(true);
  }, []);
  const handleOpenFleetModal = useCallback(() => {
    setMobileSidebarOpen(false);
    setFleetModalOpen(true);
  }, []);
  const handleCopyPathToast = useCallback(
    () => showToast(m.errors.copiedProjectPath, 'info'),
    [showToast, m.errors.copiedProjectPath]
  );
  const handleSelectSessionCb = useCallback((id: string) => void openSession(id), [openSession]);
  const handlePrefetchSessionCb = useCallback(
    (id: string) => prefetchSession(id, sessionNodeMap.get(id)?.nodeId),
    [prefetchSession, sessionNodeMap]
  );
  const handleOpenMobileSidebar = useCallback(() => {
    triggerNativeHaptic('light');
    setMobileSidebarOpen(true);
  }, []);
  const handleToggleChangesPanel = useCallback(() => {
    setInspectorOpen((open) => {
      if (open && !activeFileTab && inspectorTab === 'changes') return false;
      setActiveFileTab(null);
      setInspectorTab('changes');
      return true;
    });
  }, [inspectorTab, activeFileTab]);
  const handleToggleInspectorInfo = useCallback(() => {
    setInspectorOpen((open) => {
      if (open && (activeFileTab !== null || inspectorTab !== 'changes')) return false;
      setActiveFileTab(null);
      setInspectorTab('hub');
      return true;
    });
  }, [inspectorTab, activeFileTab]);
  const handleToggleThemeWithSave = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    void handleSaveSettings({ ...settings, theme: next });
  }, [theme, setTheme, handleSaveSettings, settings]);
  const handleToggleLocaleWithSave = useCallback(() => {
    const next = locale === 'vi' ? 'en' : 'vi';
    setLocale(next);
    void handleSaveSettings({ ...settings, locale: next });
  }, [locale, setLocale, handleSaveSettings, settings]);
  const handleSyncVoid = useCallback(() => void handleSync(), [handleSync]);

  const composerUsageInfo = useMemo(
    () => ({
      contextUsed: detail?.summary.contextUsed,
      contextLimit: detail?.summary.contextLimit,
      agyVersion: health?.agyVersion,
      accountTierName: health?.accountTier?.name,
      activeSessions: health?.activeSessions,
      totalSessions: health?.totalSessions,
    }),
    [
      detail?.summary.contextUsed,
      detail?.summary.contextLimit,
      health?.agyVersion,
      health?.accountTier?.name,
      health?.activeSessions,
      health?.totalSessions,
    ]
  );

  // Non-fighting iOS keyboard handling:
  // - Inside native SwiftUI WKWebView, SwiftUI already resizes the webview frame cleanly on keyboard
  //   show/hide; we NEVER override root height (eliminating the double-push stutter) and only lock window.scrollY=0.
  // - In mobile Safari where the keyboard overlays window.innerHeight, glide only the GPU Composer dock via --gh-kb.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || isDesktop) {
      document.documentElement.style.removeProperty('--gh-kb');
      return;
    }
    const isNativeIos =
      (window as unknown as { __GRAVITYHUB_NATIVE__?: { platform?: string } }).__GRAVITYHUB_NATIVE__
        ?.platform === 'ios';

    const syncViewport = () => {
      if (window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
      if (isNativeIos) {
        document.documentElement.style.setProperty('--gh-kb', '0px');
        return;
      }
      const overlayKb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      document.documentElement.style.setProperty('--gh-kb', overlayKb > 60 ? `${overlayKb}px` : '0px');
    };

    const onFocusIn = () => {
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      window.requestAnimationFrame(() => {
        if (window.scrollY !== 0) window.scrollTo(0, 0);
      });
      window.setTimeout(() => {
        if (window.scrollY !== 0) window.scrollTo(0, 0);
      }, 60);
    };

    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
      document.removeEventListener('focusin', onFocusIn);
      document.documentElement.style.removeProperty('--gh-kb');
    };
  }, [isDesktop]);

  // Symmetrically anchor the visible reading edge when the iOS keyboard or Composer resizes the canvas
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let prevHeight = el.clientHeight;
    const ro = new ResizeObserver(() => {
      const nextHeight = el.clientHeight;
      const delta = nextHeight - prevHeight;
      if (delta !== 0) {
        adjustForContainerResize(delta);
        prevHeight = nextHeight;
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [scrollContainerRef, adjustForContainerResize, activeView]);

  // Update document title dynamically across SPA views & sessions (WCAG 2.4.2)
  useEffect(() => {
    if (!authReady || !authenticated) {
      document.title = 'NekoHub';
      return;
    }
    const viewTitle =
      activeView === 'session'
        ? detail?.summary.title || activeTopSummary?.title || ''
        : activeView === 'butler'
          ? m.sidebar.butler
          : activeView === 'prompts'
            ? m.sidebar.promptVault
            : activeView === 'customizations'
              ? m.sidebar.customizations
              : '';
    document.title = viewTitle ? `${viewTitle} · NekoHub` : 'NekoHub';
  }, [
    authReady,
    authenticated,
    activeView,
    detail?.summary.title,
    activeTopSummary?.title,
    m.sidebar.butler,
    m.sidebar.promptVault,
    m.sidebar.customizations,
  ]);

  // Deep-link support (e.g. Cloud Portal 1-click "Install iPhone App via USB" -> ?action=install-ios,
  // or fresh NekoHubSetup.exe silent install -> ?welcome=1)
  useEffect(() => {
    if (!authReady || !authenticated) return;
    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    let mutated = false;
    if (action === 'install-ios' || action === 'pair') {
      setPairModalOpen(true);
      params.delete('action');
      mutated = true;
    }
    const targetSession = params.get('session');
    if (targetSession) {
      void openSession(targetSession);
      params.delete('session');
      mutated = true;
    }
    if (params.has('welcome')) {
      params.delete('welcome');
      mutated = true;
    }
    if (params.has('desktop')) {
      params.delete('desktop');
      mutated = true;
    }
    if (mutated) {
      const qs = params.toString();
      const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', cleanUrl);
    }
  }, [authReady, authenticated, openSession]);

  // Deep-link from iOS native notification tap, Windows Desktop System Tray, or PWA Service Worker
  useEffect(() => {
    const win = window as unknown as {
      __nekohubOpenSession?: (sid: string) => void;
      __nekohubDesktopAction?: (action: string) => void;
    };
    win.__nekohubOpenSession = (sid: string) => {
      if (sid) void openSession(sid);
    };
    win.__nekohubDesktopAction = (action: string) => {
      if (action === 'pair') {
        setPairModalOpen(true);
      } else if (action === 'new') {
        setActiveView('new');
        setActiveSessionId(null);
      }
    };
    const onSwMessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'NEKOHUB_OPEN_SESSION' && typeof ev.data.sessionId === 'string') {
        void openSession(ev.data.sessionId);
      }
    };
    navigator.serviceWorker?.addEventListener('message', onSwMessage);
    return () => {
      delete win.__nekohubOpenSession;
      delete win.__nekohubDesktopAction;
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    };
  }, [openSession]);

  if (!authReady) return <ConnectingScreen />;
  if (!authenticated) {
    return (
      <PairingGate
        theme={theme}
        onSelectTheme={setTheme}
        onAuthenticated={() => setAuthenticated(true)}
      />
    );
  }
  if (showWelcomeCustomize) {
    const detected = (health?.providers ?? []).filter((p) => p.available).map((p) => p.name);
    return (
      <CustomizeThemeStep
        theme={theme}
        onSelectTheme={(next) => {
          setTheme(next);
          void handleSaveSettings({ ...settings, theme: next });
        }}
        ctaLabel={m.pairing.startWorkspace}
        playSplash
        detectedProviders={detected}
        onConnectPhone={() => setPairModalOpen(true)}
        onSetupNotifications={() => {
          setSettingsSection('notifications');
          setSettingsOpen(true);
        }}
        onContinue={() => setShowWelcomeCustomize(false)}
      />
    );
  }

  const isRunning =
    detail?.summary.status === 'running' || detail?.summary.status === 'cancelling' || sending;
  const contextPct =
    detail?.summary.contextUsed && detail?.summary.contextLimit
      ? Math.min(100, Math.round((detail.summary.contextUsed / detail.summary.contextLimit) * 100))
      : null;

  const activeRemoteNodeLabel =
    activeNodeId !== 'self'
      ? fleetNodes.find((n) => n.nodeId === activeNodeId)?.label ?? activeNodeId
      : null;

  const sidebarNode = (
    <Sidebar
      projects={mergedProjects}
      health={health}
      fleetNodes={fleetNodes}
      selectedNodeFilter={sidebarNodeFilter}
      onSelectNodeFilter={setSidebarNodeFilter}
      activeView={activeView}
      activeSessionId={activeSessionId}
      savedPromptsCount={savedPrompts.length}
      pendingGatesCount={pendingGatesCount}
      wsConnected={wsConnected}
      onToggleDesktopSidebar={handleToggleDesktopSidebar}
      onOpenNewConversation={openNewConversation}
      onOpenButler={openButler}
      onOpenPromptVault={openPromptVault}
      onOpenCustomizations={openCustomizations}
      onSelectSession={handleSelectSessionCb}
      onPrefetchSession={handlePrefetchSessionCb}
      onPinProject={handlePinProject}
      onUnpinProject={handleUnpinProject}
      onCopyPath={handleCopyPathToast}
      onSync={handleSync}
      onOpenCommandPalette={handleOpenCommandPalette}
      onOpenSettings={handleOpenSettingsGeneral}
      onOpenPairModal={handleOpenPairModal}
      onOpenFleetModal={handleOpenFleetModal}
    />
  );

  return (
    <div className="gh-app-shell relative flex w-full overflow-hidden bg-[var(--bg-shell)] pt-[env(safe-area-inset-top)] md:pt-0 text-[var(--ink-primary)]">
      <a
        href="#main-content"
        className="visually-hidden fixed top-2 left-2 z-50 rounded-lg bg-[var(--cta-fill)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--cta-ink)] shadow-md"
      >
        Skip to content
      </a>
      {isDesktop && (
        <aside
          aria-hidden={!desktopSidebarOpen}
          inert={!desktopSidebarOpen}
          style={{ width: desktopSidebarOpen ? sidebarWidth : 0 }}
          className={`relative shrink-0 h-full overflow-hidden bg-[var(--bg-shell)] ${
            resizingSidebar
              ? 'transition-none'
              : 'transition-[width,opacity] duration-[220ms] ease-[var(--ease-out-expo)]'
          } ${
            desktopSidebarOpen
              ? 'opacity-100'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          <div
            style={{ width: sidebarWidth }}
            className={`h-full ${
              resizingSidebar
                ? 'transition-none'
                : 'transition-[transform,opacity] duration-[220ms] ease-[var(--ease-out-expo)]'
            } ${desktopSidebarOpen ? 'translate-x-0 opacity-100' : '-translate-x-3 opacity-0'}`}
          >
            {sidebarNode}
          </div>
          {desktopSidebarOpen && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={m.sidebar.resizeHandleLabel}
              title={m.sidebar.resizeHandleTitle}
              onPointerDown={startSidebarResize}
              onDoubleClick={resetSidebarWidth}
              className={`absolute inset-y-0 right-0 z-20 w-[5px] cursor-col-resize transition-colors duration-150 ${
                resizingSidebar
                  ? 'bg-[var(--border-focus)]/70'
                  : 'bg-transparent hover:bg-[var(--border-strong)]/60'
              }`}
            />
          )}
        </aside>
      )}

      {/* Native iOS Slide-Over Sidebar Drawer (zero mount/unmount flash; <main> stays stationary underneath) */}
      {!isDesktop && (
        <>
          <div
            ref={scrimRef}
            aria-hidden={!mobileSidebarOpen}
            onClick={() => setMobileSidebarOpen(false)}
            {...drawerTouchHandlers}
            className={`gh-mobile-scrim fixed inset-0 z-30 bg-black/50 ${
              mobileSidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
            }`}
          />
          <aside
            ref={drawerRef}
            data-mobile-sidebar-drawer
            data-open={mobileSidebarOpen ? 'true' : 'false'}
            aria-hidden={!mobileSidebarOpen}
            inert={!mobileSidebarOpen}
            {...drawerTouchHandlers}
            className={`gh-mobile-drawer fixed inset-y-0 left-0 z-40 w-[min(84vw,320px)] max-w-[320px] bg-[var(--bg-sidebar)] pt-[env(safe-area-inset-top)] ${
              mobileSidebarOpen
                ? 'translate-x-0 pointer-events-auto border-r border-[var(--border-subtle)] shadow-[16px_0_48px_rgba(0,0,0,0.45)]'
                : '-translate-x-full pointer-events-none border-r-0 shadow-none'
            }`}
          >
            {sidebarNode}
          </aside>
        </>
      )}

      <main
        id="main-content"
        tabIndex={-1}
        {...mainTouchHandlers}
        className={`relative z-10 flex min-w-0 flex-1 flex-col h-full bg-[var(--bg-shell)] ${
          desktopSidebarOpen ? 'md:pr-[12px] md:pb-[12px]' : 'md:px-[12px] md:pb-[12px]'
        }`}
      >
        <TopBar
          activeView={activeView}
          summary={activeTopSummary}
          activeNodeLabel={activeRemoteNodeLabel}
          userDisplayName={health?.userDisplayName}
          changedFilesCount={fileChanges.length}
          scrolled={activeView === 'session' && scrolledFromTop}
          progressBarRef={progressBarRef}
          sidebarVisible={desktopSidebarOpen}
          canGoBack={navIdx > 0}
          canGoForward={navIdx < navHistory.length - 1}
          inspectorOpen={inspectorOpen}
          inspectorTab={inspectorTab}
          sessionSearchOpen={sessionSearchOpen}
          theme={theme}
          onToggleTheme={handleToggleThemeWithSave}
          onToggleDesktopSidebar={handleToggleDesktopSidebar}
          onNavigateHistory={navigateHistory}
          onBackToMobileInbox={handleOpenMobileSidebar}
          onOpenChangesPanel={handleToggleChangesPanel}
          onToggleInspector={handleToggleInspectorInfo}
          onToggleSessionSearch={handleToggleSessionSearch}
          onExportMarkdown={handleExportMarkdown}
          onSync={handleSyncVoid}
          onOpenPairModal={handleOpenPairModal}
          onOpenSettings={handleOpenSettingsGeneral}
          onOpenAccountUsage={handleOpenSettingsModels}
          onOpenButler={openButler}
        />

        {/* Antigravity Framed Obsidian Canvas (#070708 dark / #ffffff light) inset inside #111114 shell */}
        <div
          data-workspace-frame
          className="relative flex min-h-0 flex-1 flex-col bg-[var(--bg-canvas)] md:rounded-[12px] md:border md:border-[var(--border-frame)] md:shadow-[var(--shadow-frame)]"
        >
          {wsDropped && !wsConnected && (
            <div
              role="status"
              data-ws-reconnect-banner
              className="gh-popover-down flex shrink-0 items-center justify-between gap-2 border-b border-[var(--status-approval)]/30 bg-[var(--status-approval-bg)] px-3.5 py-2 text-[12px] text-[var(--status-approval-ink)] md:rounded-t-[12px]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <WifiOff className="h-3.5 w-3.5 shrink-0 text-[var(--status-approval)]" />
                <span className="truncate font-medium">
                  {m.timeline.wsDisconnectedBanner}
                </span>
              </div>
              <button
                type="button"
                onClick={reconnectNow}
                className="gh-pressable shrink-0 rounded-md border border-[var(--status-approval)]/40 bg-[var(--bg-canvas)]/60 px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
              >
                {m.common.retry}
              </button>
            </div>
          )}
          {activeView === 'session' && (
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-0 top-0 z-10 h-5 bg-gradient-to-b from-[var(--bg-canvas)] to-transparent transition-opacity duration-200 md:rounded-t-[12px] ${
                scrolledFromTop ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}
          {activeView === 'session' && sessionSearchOpen && detail && (
            <Suspense fallback={null}>
              <SessionSearchBar
                open={sessionSearchOpen}
                turns={turns}
                onJumpToTurn={handleJumpToTurn}
                onClose={handleCloseSessionSearch}
              />
            </Suspense>
          )}
          <div
            ref={scrollContainerRef}
            onWheel={handleTimelineWheel}
            onTouchStart={handleTimelineTouchStart}
            onTouchMove={handleTimelineTouchMove}
            onTouchEnd={handleTimelineTouchEnd}
            onScroll={onCanvasScroll}
            className="gh-scroll-canvas relative flex-1 overflow-x-hidden overflow-y-auto px-5 sm:px-6 pt-5 pb-4 md:rounded-t-[12px]"
          >
            <div
              key={activeView}
              className={`gh-view-enter w-full min-w-0 ${
                activeView === 'new' || activeView === 'butler' ? 'h-full' : 'min-h-full'
              }`}
            >
            {activeView === 'new' ? (
              <NewConversationView
                projects={projects}
                health={health}
                fleetNodes={fleetNodes}
                selectedNodeId={draftTargetNodeId}
                onSelectNodeId={(nid) => {
                  setDraftTargetNodeId(nid);
                  setSelectedNewProjectKey(null);
                }}
                onOpenFleetModal={handleOpenFleetModal}
                selectedProjectKey={selectedNewProjectKey}
                onSelectProjectKey={setSelectedNewProjectKey}
                prompt={prompt}
                onPromptChange={updatePrompt}
                promptHistory={promptHistory}
                images={images}
                onAddImages={handleAddImages}
                onRemoveImage={(idx) => setImages((prev) => prev.filter((_, i) => i !== idx))}
                slashCommands={mergedSlashCommands}
                savedPrompts={savedPrompts}
                defaultMode={settings.defaultMode}
                enterToSend={settings.enterToSend}
                selectedProvider={draftProvider}
                onSelectProvider={setDraftProvider}
                providerAccounts={providerAccounts}
                selectedAccountId={draftAccountId}
                onSelectAccountId={setDraftAccountId}
                draftConfig={draftConfig}
                onDraftConfigChange={updateDraftConfig}
                creating={sending}
                onSubmitNew={() => void handleSubmitNewConversation()}
                onSelectSession={handleSelectSessionCb}
                onSelectSavedPrompt={handleInsertSavedPrompt}
                onOpenPromptVault={openPromptVault}
                onOpenUsage={() => openSettings('models')}
              />
            ) : activeView === 'butler' ? (
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center text-[13px] text-[var(--ink-muted)]">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {m.butler.title}
                  </div>
                }
              >
                <ButlerView
                  health={health}
                  projects={projects}
                  fleetNodes={fleetNodes}
                  providerAccounts={providerAccounts}
                  butlerDetail={detail}
                  butlerTurns={turns}
                  butlerLiveTools={liveToolsList}
                  butlerStreamThought={streamThought}
                  butlerStreamText={streamText}
                  butlerIsRunning={isRunning}
                  butlerApprovals={approvals}
                  scrollContainerRef={scrollContainerRef}
                  autoExpandActive={settings.autoExpandActive}
                  showThoughtsByDefault={settings.showThoughtsByDefault}
                  onAttachButlerSession={(sid) => void attachButlerSession(sid)}
                  onSelectSession={handleSelectSessionCb}
                  onRespondApproval={handleApproval}
                  onCancelButler={() => void handleCancel()}
                  onRefreshProjects={async () => {
                    await refreshProjects();
                    await refreshProviderAccountsAndGates();
                  }}
                  onToast={showToast}
                />
              </Suspense>
            ) : activeView === 'prompts' ? (
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center text-[13px] text-[var(--ink-muted)]">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {m.prompts.title}
                  </div>
                }
              >
                <PromptVaultView
                  prompts={savedPrompts}
                  onCreate={handleCreateSavedPrompt}
                  onUpdate={handleUpdateSavedPrompt}
                  onDelete={handleDeleteSavedPrompt}
                  onUse={handleInsertSavedPrompt}
                />
              </Suspense>
            ) : activeView === 'customizations' ? (
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center text-[13px] text-[var(--ink-muted)]">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {m.customizations.loading}
                  </div>
                }
              >
                <CustomizationsView
                  data={customizations}
                  loading={loadingCust}
                  onRefresh={() => void refreshCustomizations()}
                  onUseSkill={(skillName) => {
                    const targetKey = activeSessionId ?? '__new__';
                    draftsByKeyRef.current[targetKey] = `/${skillName} `;
                    setPrompt(`/${skillName} `);
                    if (activeSessionId) setActiveView('session');
                    else openNewConversation();
                    window.requestAnimationFrame(() => {
                      document.querySelector<HTMLTextAreaElement>('main textarea')?.focus();
                    });
                  }}
                />
              </Suspense>
            ) : loadingSession ? (
              <div className="mx-auto w-full max-w-[720px] space-y-6 py-4" aria-busy="true">
                <div className="flex justify-end">
                  <div className="gh-skeleton h-10 w-52 rounded-2xl" />
                </div>
                <div className="space-y-2.5">
                  <div className="gh-skeleton h-3.5 w-36 rounded-md" />
                  <div className="gh-skeleton h-3.5 w-full rounded-md" />
                  <div className="gh-skeleton h-3.5 w-5/6 rounded-md" />
                  <div className="gh-skeleton h-3.5 w-2/3 rounded-md" />
                </div>
                <div className="flex justify-end">
                  <div className="gh-skeleton h-10 w-64 rounded-2xl" />
                </div>
                <div className="space-y-2.5">
                  <div className="gh-skeleton h-3.5 w-4/5 rounded-md" />
                  <div className="gh-skeleton h-3.5 w-3/4 rounded-md" />
                </div>
              </div>
            ) : (
              <ErrorBoundary label={m.errors.conversation} resetKey={activeSessionId}>
                <TurnTimeline
                  sessionId={activeSessionId}
                  turns={turns}
                  liveTools={liveToolsList}
                  streamThought={streamThought}
                  streamText={streamText}
                  isRunning={isRunning}
                  sessionStatus={detail?.summary.status}
                  hasBackgroundTasks={Boolean(detail?.summary.hasBackgroundTasks)}
                  backgroundTasks={detail?.summary.backgroundTasks}
                  autoExpandActive={settings.autoExpandActive}
                  showThoughtsByDefault={settings.showThoughtsByDefault}
                  revealTurnIndex={revealTurnIndex}
                  scrollContainerRef={scrollContainerRef}
                  approvals={approvals}
                  savedPromptByContent={savedPromptByContent}
                  onToggleSavePrompt={handleToggleSavePrompt}
                  onReusePrompt={handleReusePromptText}
                  onRespondApproval={handleApproval}
                  onOpenChanges={handleOpenChangesDrawer}
                  onCancel={handleCancel}
                />
                <div className="gh-scroll-anchor-none h-px" />
              </ErrorBoundary>
            )}
            </div>
          </div>

          {activeView === 'session' && activeSessionId && (
            <Composer
              prompt={prompt}
              onPromptChange={updatePrompt}
              promptHistory={promptHistory}
              images={images}
              onAddImages={handleAddImages}
              onRemoveImage={handleRemoveImage}
              configOptions={detail?.configOptions ?? []}
              availableModels={health?.availableModels}
              slashCommands={mergedSlashCommands}
              savedPrompts={savedPrompts}
              contextPct={contextPct}
              usageInfo={composerUsageInfo}
              activeCwd={detail?.summary.projectPath}
              defaultMode={settings.defaultMode}
              enterToSend={settings.enterToSend}
              isRunning={isRunning}
              queuedMessages={detail?.queuedMessages ?? []}
              onSendQueuedNow={(qid) => {
                if (!activeSessionId) return;
                void api
                  .sendQueuedNow(activeSessionId, qid, activeNodeIdRef.current)
                  .then((res) => {
                    if (activeIdRef.current === activeSessionId) {
                      setDetail((cur) => {
                        if (!cur) return cur;
                        const next = { ...cur, queuedMessages: res.queuedMessages };
                        storeCached(next);
                        return next;
                      });
                    }
                  })
                  .catch((err) => showToast(err instanceof Error ? err.message : m.errors.sendFailed));
              }}
              onUpdateQueued={(qid, newText) => {
                if (!activeSessionId) return;
                void api
                  .updateQueuedMessage(activeSessionId, qid, newText, activeNodeIdRef.current)
                  .then((res) => {
                    if (activeIdRef.current === activeSessionId) {
                      setDetail((cur) => {
                        if (!cur) return cur;
                        const next = { ...cur, queuedMessages: res.queuedMessages };
                        storeCached(next);
                        return next;
                      });
                    }
                  })
                  .catch((err) => showToast(err instanceof Error ? err.message : m.errors.sendFailed));
              }}
              onRemoveQueued={(qid) => {
                if (!activeSessionId) return;
                void api
                  .deleteQueuedMessage(activeSessionId, qid, activeNodeIdRef.current)
                  .then((res) => {
                    if (activeIdRef.current === activeSessionId) {
                      setDetail((cur) => {
                        if (!cur) return cur;
                        const next = { ...cur, queuedMessages: res.queuedMessages };
                        storeCached(next);
                        return next;
                      });
                    }
                  })
                  .catch((err) => showToast(err instanceof Error ? err.message : m.errors.sendFailed));
              }}
              onMoveQueued={(qid, direction) => {
                if (!activeSessionId) return;
                // Optimistic swap for instant tactile feedback
                setDetail((cur) => {
                  if (!cur || !cur.queuedMessages?.length) return cur;
                  const list = [...cur.queuedMessages];
                  const idx = list.findIndex((q) => q.id === qid);
                  const target = direction === 'up' ? idx - 1 : idx + 1;
                  if (idx < 0 || target < 0 || target >= list.length) return cur;
                  [list[idx], list[target]] = [list[target], list[idx]];
                  return { ...cur, queuedMessages: list };
                });
                void api
                  .moveQueuedMessage(activeSessionId, qid, direction, activeNodeIdRef.current)
                  .then((res) => {
                    if (activeIdRef.current === activeSessionId) {
                      setDetail((cur) => {
                        if (!cur) return cur;
                        const next = { ...cur, queuedMessages: res.queuedMessages };
                        storeCached(next);
                        return next;
                      });
                    }
                  })
                  .catch((err) => showToast(err instanceof Error ? err.message : m.errors.sendFailed));
              }}
              floatingSlot={
                showJumpPill ? (
                  <button
                    type="button"
                    onClick={jumpToBottomSmooth}
                    className="gh-popover-in gh-pressable pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] sm:bg-[var(--bg-elevated)]/95 px-2.5 py-1 text-[11.5px] font-medium text-[var(--ink-primary)] shadow-[var(--shadow-popover)] sm:backdrop-blur-md hover:bg-[var(--bg-hover)]"
                  >
                    {hasUnseenUpdates && <span className="h-1.5 w-1.5 rounded-full bg-[#3b82f6]" />}
                    <ArrowDown className="h-3.5 w-3.5" />
                    <span>{hasUnseenUpdates ? m.timeline.newUpdatesPill : m.timeline.latestPill}</span>
                  </button>
                ) : null
              }
              onSend={() => void handleSend()}
              onCancel={() => void handleCancel()}
              onConfigChange={(opt, val) => void handleConfigChange(opt, val)}
              onSelectModelAndEffort={(m, tl) => void handleModelAndEffortChange(m, tl)}
              onSelectSavedPrompt={handleInsertSavedPrompt}
              onOpenPromptVault={openPromptVault}
              onOpenUsageInspector={handleOpenSettingsModels}
            />
          )}
        </div>
      </main>

      {activeView === 'session' && inspectorOpen && detail && (
        <Suspense fallback={null}>
          <div className="hidden lg:flex h-full shrink-0 bg-[var(--bg-shell)] pt-[44px] pr-[12px] pb-[12px]">
            <InspectorDrawer
              detail={detail}
              turns={turns}
              fileChanges={fileChanges}
              activeTab={inspectorTab}
              openFileTabs={openFileTabs}
              activeFileTab={activeFileTab}
              onChangeTab={setInspectorTab}
              onOpenFileTab={handleOpenFileTab}
              onSelectFileTab={setActiveFileTab}
              onCloseFileTab={handleCloseFileTab}
              onJumpToTurn={handleJumpToTurn}
              onCommentFile={handleCommentFile}
              onClose={() => setInspectorOpen(false)}
            />
          </div>
          <div
            ref={sheetBackdropRef}
            className="fixed inset-0 z-40 flex items-end bg-[var(--bg-backdrop)] lg:hidden will-change-[opacity]"
          >
            <div onClick={() => setInspectorOpen(false)} className="fixed inset-0" />
            <div
              ref={sheetRef}
              className="gh-sheet-in relative z-10 max-h-[90dvh] w-full overflow-hidden rounded-t-2xl bg-[var(--bg-sidebar)] shadow-[var(--shadow-modal)] will-change-transform"
            >
              <div
                {...sheetHandleTouchHandlers}
                className="flex cursor-grab items-center justify-center py-2.5 active:cursor-grabbing"
              >
                <div className="h-1 w-10 rounded-full bg-[var(--border-strong)]" />
              </div>
              <div className="h-[85dvh] [&>aside]:w-full [&>aside]:border-l-0">
                <InspectorDrawer
                  detail={detail}
                  turns={turns}
                  fileChanges={fileChanges}
                  activeTab={inspectorTab}
                  openFileTabs={openFileTabs}
                  activeFileTab={activeFileTab}
                  onChangeTab={setInspectorTab}
                  onOpenFileTab={handleOpenFileTab}
                  onSelectFileTab={setActiveFileTab}
                  onCloseFileTab={handleCloseFileTab}
                  onJumpToTurn={(idx) => {
                    setInspectorOpen(false);
                    handleJumpToTurn(idx);
                  }}
                  onCommentFile={(fp) => {
                    setInspectorOpen(false);
                    handleCommentFile(fp);
                  }}
                  onClose={() => setInspectorOpen(false)}
                />
              </div>
            </div>
          </div>
        </Suspense>
      )}

      <Suspense fallback={null}>
        {commandOpen && (
          <CommandPalette
            open={commandOpen}
            projects={mergedProjects}
            skills={mergedSlashCommands}
            savedPrompts={savedPrompts}
            theme={theme}
            onClose={() => setCommandOpen(false)}
            onSelectSession={(id) => void openSession(id)}
            onOpenNewConversation={(pk) => openNewConversation(pk)}
            onOpenPromptVault={() => openPromptVault()}
            onOpenCustomizations={() => openCustomizations()}
            onOpenSettings={() => openSettings('general')}
            onOpenUsage={() => openSettings('models')}
            onUseSavedPrompt={handleInsertSavedPrompt}
            onUseSkill={(skillName) => {
              const targetKey = activeSessionId ?? '__new__';
              draftsByKeyRef.current[targetKey] = `/${skillName} `;
              setPrompt(`/${skillName} `);
              if (activeSessionId) setActiveView('session');
              else openNewConversation();
              window.requestAnimationFrame(() => {
                document.querySelector<HTMLTextAreaElement>('main textarea')?.focus();
              });
            }}
            onToggleTheme={toggleTheme}
            onToggleLocale={handleToggleLocaleWithSave}
            onOpenPairModal={() => setPairModalOpen(true)}
            onSync={() => void handleSync()}
          />
        )}

        {settingsOpen && (
          <SettingsModal
            open={settingsOpen}
            initialSection={settingsSection}
            settings={settings}
            health={health}
            theme={theme}
            wsConnected={wsConnected}
            onClose={() => setSettingsOpen(false)}
            onSaveSettings={handleSaveSettings}
            onChangeTheme={setTheme}
            onOpenPairModal={handleOpenPairModal}
            onSync={handleSyncVoid}
          />
        )}

        {pairModalOpen && (
          <MobilePairModal open={pairModalOpen} onClose={() => setPairModalOpen(false)} />
        )}

        {fleetModalOpen && (
          <FleetModal
            open={fleetModalOpen}
            health={health}
            initialProviderAccounts={providerAccounts}
            onClose={() => setFleetModalOpen(false)}
            onToast={showToast}
            onAccountsChanged={() => void refreshProviderAccountsAndGates()}
            onFleetChanged={() => void refreshFleetNodes()}
          />
        )}

        {previewFilePath && (
          <FilePreviewModal
            filePath={previewFilePath}
            onClose={() => setPreviewFilePath(null)}
          />
        )}
      </Suspense>

      {toast && (
        <div
          role={toast.kind === 'error' ? 'alert' : 'status'}
          aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}
          aria-atomic="true"
          data-app-toast
          className={`gh-popover-down fixed top-[calc(env(safe-area-inset-top)+52px)] inset-x-3 sm:inset-x-auto sm:top-auto sm:bottom-4 sm:right-4 sm:max-w-md z-50 rounded-xl border px-3.5 py-2.5 text-[12.5px] leading-snug shadow-[var(--shadow-popover)] backdrop-blur-md ${
            toast.kind === 'error'
              ? 'border-[var(--status-error)]/40 bg-[var(--status-error-bg)] text-[var(--status-error)]'
              : 'border-[var(--border-strong)] bg-[var(--bg-elevated)]/95 text-[var(--ink-primary)]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
