import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Check,
  Compass,
  Copy,
  Cpu,
  Eye,
  FileCheck2,
  Gauge,
  Globe,
  Info,
  Keyboard,
  Loader2,
  Lock,
  Palette,
  RefreshCw,
  Send,
  Shield,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Usb,
  X,
} from 'lucide-react';
import { api, type DesktopBridgeStatusResponse } from '../api';
import { formatUptime } from '../domain/time';
import type { ThemeMode } from '../hooks/useTheme';
import { type Locale, useI18n } from '../i18n';
import {
  copyTextUniversal,
  getWebNotificationState,
  requestWebNotificationPermission,
  sendNativeNotification,
  type WebNotifySupportState,
} from '../lib/nativeBridge';
import type { HubHealthResponse, HubSettings, UsageSummaryResponse } from '../types';
import { NativeDialog } from './NativeDialog';
import { QrCodeSvg } from './QrCodeSvg';
import { formatResetCountdown, QuotaRing } from './QuotaRing';

let cachedSettingsUsage: { at: number; data: UsageSummaryResponse } | null = null;
const SETTINGS_USAGE_TTL_MS = 15_000;

export type SettingsSection =
  | 'general'
  | 'models'
  | 'appearance'
  | 'permissions'
  | 'remote'
  | 'notifications'
  | 'shortcuts'
  | 'performance';

function formatTokensCompact(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
        checked ? 'bg-[#3b82f6]' : 'bg-[var(--border-strong)]'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  );
}

const PERMISSION_ORDER = [
  'request-review',
  'default',
  'accept-edits',
  'auto',
  'plan',
  'turbo',
] as const;

function PermissionModeIcon({ value }: { value: string }) {
  const cls = 'h-4 w-4 shrink-0 text-[var(--ink-secondary)]';
  if (value === 'request-review') return <Eye className={cls} />;
  if (value === 'turbo') return <ShieldCheck className={cls} />;
  if (value === 'auto') return <Shield className={cls} />;
  if (value === 'accept-edits') return <FileCheck2 className={cls} />;
  if (value === 'plan') return <Compass className={cls} />;
  return <Lock className={cls} />;
}

export function SettingsModal({
  open,
  initialSection = 'general',
  settings,
  health,
  theme,
  wsConnected,
  onClose,
  onSaveSettings,
  onChangeTheme,
  onOpenPairModal,
  onSync,
}: {
  open: boolean;
  initialSection?: SettingsSection;
  settings: HubSettings;
  health: HubHealthResponse | null;
  theme: ThemeMode;
  wsConnected: boolean;
  onClose: () => void;
  onSaveSettings: (next: HubSettings) => Promise<void>;
  onChangeTheme: (mode: ThemeMode) => void;
  onOpenPairModal?: () => void;
  onSync?: () => void;
}) {
  const { locale, setLocale, m } = useI18n();
  const [section, setSection] = useState<SettingsSection>(initialSection);
  const [draft, setDraft] = useState<HubSettings>(settings);
  const [savedPulse, setSavedPulse] = useState(false);
  const [token, setToken] = useState('');
  const [baseUrl, setBaseUrl] = useState(window.location.origin);
  const [lanOrigin, setLanOrigin] = useState<string | null>(null);
  const [publicOrigin, setPublicOrigin] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState<DesktopBridgeStatusResponse | null>(null);
  const [bridgeBusy, setBridgeBusy] = useState(false);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [shortcutCreatedPulse, setShortcutCreatedPulse] = useState(false);
  const [usage, setUsage] = useState<UsageSummaryResponse | null>(
    () => cachedSettingsUsage?.data ?? null
  );
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageWindow, setUsageWindow] = useState<'5h' | '7d'>('5h');
  const [webNotifyState, setWebNotifyState] = useState<WebNotifySupportState>(() =>
    getWebNotificationState()
  );
  const [notifyTestBusy, setNotifyTestBusy] = useState(false);
  const [notifyTestResults, setNotifyTestResults] = useState<
    { channel: string; ok: boolean; detail: string }[] | null
  >(null);
  const savedTimerRef = useRef<number | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const sheetDragStartRef = useRef<{ y: number; at: number } | null>(null);
  const [sheetDragY, setSheetDragY] = useState(0);

  useEffect(() => {
    if (!open) setSheetDragY(0);
  }, [open]);

  const fetchUsage = useCallback((refresh = false) => {
    if (!refresh && cachedSettingsUsage && Date.now() - cachedSettingsUsage.at < SETTINGS_USAGE_TTL_MS) {
      setUsage(cachedSettingsUsage.data);
      return;
    }
    setUsageLoading(true);
    api
      .usage(refresh)
      .then((res) => {
        cachedSettingsUsage = { at: Date.now(), data: res };
        setUsage(res);
      })
      .catch(() => undefined)
      .finally(() => setUsageLoading(false));
  }, []);

  useEffect(() => {
    if (open) {
      setSection(initialSection);
    }
  }, [open, initialSection]);

  useEffect(() => {
    if (open) {
      setDraft(settings);
    }
  }, [open, settings]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (open && section === 'models') {
      fetchUsage(false);
    }
  }, [open, section, fetchUsage]);

  useEffect(() => {
    if (!open || section !== 'remote') return;
    let active = true;
    api
      .pairInfo()
      .then((res) => {
        if (!active) return;
        setToken(res.token);
        setLanOrigin(res.lanOrigin ?? null);
        setPublicOrigin(res.publicOrigin ?? null);
        const curIsLoopback =
          window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
        if (res.publicOrigin) {
          setBaseUrl(res.publicOrigin);
        } else if (curIsLoopback && res.lanOrigin) {
          setBaseUrl(res.lanOrigin);
        } else {
          setBaseUrl(window.location.origin);
        }
      })
      .catch(() => undefined);
    api
      .desktopBridgeStatus()
      .then((st) => {
        if (active) setBridgeStatus(st);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, section]);

  const refreshBridgeStatus = async () => {
    setBridgeBusy(true);
    setBridgeError(null);
    try {
      setBridgeStatus(await api.desktopBridgeStatus());
    } catch (e) {
      setBridgeError(e instanceof Error ? e.message : String(e));
    } finally {
      setBridgeBusy(false);
    }
  };

  const toggleDesktopBridge = async (install: boolean) => {
    setBridgeBusy(true);
    setBridgeError(null);
    try {
      const res = install
        ? await api.installDesktopBridge()
        : await api.uninstallDesktopBridge();
      setBridgeStatus(res.status);
    } catch (e) {
      setBridgeError(e instanceof Error ? e.message : String(e));
    } finally {
      setBridgeBusy(false);
    }
  };

  const createCdpShortcut = async () => {
    setBridgeBusy(true);
    setBridgeError(null);
    try {
      const res = await api.createDesktopCdpShortcut();
      setBridgeStatus(res.status);
      setShortcutCreatedPulse(true);
      window.setTimeout(() => setShortcutCreatedPulse(false), 3000);
    } catch (e) {
      setBridgeError(e instanceof Error ? e.message : String(e));
    } finally {
      setBridgeBusy(false);
    }
  };

  const pairUrl = token ? `${baseUrl.replace(/\/+$/, '')}/#token=${token}` : '';

  if (!open) return null;

  const commit = (patch: Partial<HubSettings>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    void onSaveSettings(next);
    setSavedPulse(true);
    if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(() => setSavedPulse(false), 1400);
  };

  const switchLocale = (nextLocale: Locale) => {
    setLocale(nextLocale);
    commit({ locale: nextLocale });
  };

  const navItems: { id: SettingsSection; label: string; icon: React.ReactNode }[] = [
    { id: 'general', label: m.settings.tabs.general, icon: <Sliders className="h-3.5 w-3.5" /> },
    { id: 'models', label: m.settings.tabs.models, icon: <Cpu className="h-3.5 w-3.5" /> },
    { id: 'appearance', label: m.settings.tabs.appearance, icon: <Palette className="h-3.5 w-3.5" /> },
    { id: 'permissions', label: m.settings.tabs.permissions, icon: <Shield className="h-3.5 w-3.5" /> },
    { id: 'remote', label: m.settings.tabs.remote, icon: <Smartphone className="h-3.5 w-3.5" /> },
    {
      id: 'notifications',
      label: locale === 'vi' ? 'Thông báo' : 'Notifications',
      icon: <Bell className="h-3.5 w-3.5" />,
    },
    { id: 'shortcuts', label: m.settings.tabs.shortcuts, icon: <Keyboard className="h-3.5 w-3.5" /> },
    { id: 'performance', label: m.settings.tabs.performance, icon: <Gauge className="h-3.5 w-3.5" /> },
  ];

  const shortcutsList: { keys: string[]; desc: string }[] = [
    { keys: ['Ctrl', 'K'], desc: m.settings.shortcuts.cmdPalette },
    { keys: ['/'], desc: m.settings.shortcuts.focusComposer },
    { keys: ['Ctrl', 'N'], desc: m.settings.shortcuts.newConv },
    { keys: ['Ctrl', 'B'], desc: m.settings.shortcuts.toggleSidebar },
    { keys: ['Ctrl', '.'], desc: m.settings.shortcuts.toggleInspector },
    { keys: ['Ctrl', ','], desc: m.settings.shortcuts.openSettings },
    { keys: ['Ctrl', 'F'], desc: m.settings.shortcuts.findInSession },
    { keys: ['Alt', '← / →'], desc: m.settings.shortcuts.navHistory },
    { keys: ['Alt', '↑ / ↓'], desc: m.settings.shortcuts.jumpTurns },
    { keys: ['↑ / ↓'], desc: m.settings.shortcuts.promptHistory },
    { keys: ['Enter', 'Shift+Enter'], desc: m.settings.shortcuts.sendOrNewline },
    { keys: ['@', '/'], desc: m.settings.shortcuts.mentionOrSlash },
    { keys: ['Esc'], desc: m.settings.shortcuts.closeOverlay },
  ];

  const tunnelCmd = `cloudflared tunnel --url ${window.location.origin}`;
  const liveModels = health?.defaultConfigOptions?.find((o) => o.id === 'model')?.options ?? [];
  const liveModelCount = liveModels.length;

  return (
    <NativeDialog
      open={open}
      onClose={onClose}
      ariaLabel={m.settings.title}
      align="bottom-sheet"
      dataAttrs={{ 'data-settings-dialog': '' }}
      panelStyle={
        sheetDragY > 0
          ? { transform: `translate3d(0, ${sheetDragY}px, 0)`, transition: 'none' }
          : undefined
      }
      panelClassName="w-full sm:w-[min(780px,calc(100vw-2.5rem))] h-[88dvh] sm:h-[min(600px,86dvh)] overflow-hidden rounded-t-2xl sm:rounded-2xl bg-[var(--bg-elevated)] shadow-[var(--shadow-modal)]"
    >
      <div className="flex h-full w-full flex-col sm:flex-row">
        {/* Left Navigation */}
        <div className="relative shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] sm:w-[208px] sm:border-b-0 sm:border-r">
          <div
            data-settings-sheet-handle
            onTouchStart={(e) => {
              const y = e.touches[0]?.clientY;
              if (y !== undefined) sheetDragStartRef.current = { y, at: performance.now() };
            }}
            onTouchMove={(e) => {
              const start = sheetDragStartRef.current;
              const y = e.touches[0]?.clientY;
              if (!start || y === undefined) return;
              const dy = Math.max(0, y - start.y);
              setSheetDragY(dy);
            }}
            onTouchEnd={() => {
              const start = sheetDragStartRef.current;
              sheetDragStartRef.current = null;
              if (!start) return;
              const dt = Math.max(1, performance.now() - start.at);
              const velocity = sheetDragY / dt;
              if (sheetDragY > 84 || (sheetDragY > 36 && velocity > 0.45)) {
                setSheetDragY(0);
                onClose();
              } else {
                setSheetDragY(0);
              }
            }}
            className="flex cursor-grab items-center justify-center pt-2 pb-1 active:cursor-grabbing sm:hidden"
          >
            <div className="h-1 w-10 rounded-full bg-[var(--border-strong)]" />
          </div>
          <nav
            ref={navRef}
            role="tablist"
            aria-label={m.settings.navAria}
            onKeyDown={(e) => {
              const curIdx = navItems.findIndex((n) => n.id === section);
              if (curIdx < 0) return;
              let nextIdx = -1;
              if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                nextIdx = (curIdx + 1) % navItems.length;
              } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                nextIdx = (curIdx - 1 + navItems.length) % navItems.length;
              } else if (e.key === 'Home') {
                nextIdx = 0;
              } else if (e.key === 'End') {
                nextIdx = navItems.length - 1;
              }
              if (nextIdx >= 0) {
                e.preventDefault();
                const nextId = navItems[nextIdx].id;
                setSection(nextId);
                navRef.current
                  ?.querySelector<HTMLButtonElement>(`[data-settings-tab="${nextId}"]`)
                  ?.focus();
              }
            }}
            className="gh-scroll-fade-x flex flex-row gap-1 overflow-x-auto p-2 sm:flex-col sm:p-3"
          >
            <div className="hidden px-2.5 pb-2 pt-1 text-[12px] font-semibold text-[var(--ink-muted)] sm:block">
              {m.settings.title}
            </div>
            {navItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  data-settings-tab={item.id}
                  tabIndex={active ? 0 : -1}
                  aria-selected={active}
                  onClick={() => setSection(item.id)}
                  className={`gh-pressable-subtle flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium transition ${
                    active
                      ? 'bg-[var(--bg-active)] text-[var(--ink-primary)]'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <span className="opacity-80">{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Right Detail Panel */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-11 sm:h-12 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4 sm:px-5">
            <div className="flex items-center gap-2.5">
              <h2 className="text-[14px] font-semibold text-[var(--ink-primary)]">
                {navItems.find((n) => n.id === section)?.label}
              </h2>
              {savedPulse && (
                <span className="gh-popover-in inline-flex items-center gap-1 rounded-full bg-[var(--diff-add-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--status-success)]">
                  <Check className="h-3 w-3" />
                  {m.common.saved}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={m.settings.closeAria}
              className="gh-pressable inline-flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-lg text-[var(--ink-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="gh-scroll-hints flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {section === 'general' && (
              <div className="space-y-4">
                {/* Language Switcher + Identity */}
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--ink-primary)]">
                      <Globe className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                      <span>{m.settings.general.languageLabel}</span>
                    </span>
                    <div
                      role="group"
                      aria-label={m.settings.general.languageLabel}
                      data-locale-switcher
                      className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-composer)] p-0.5 text-[11.5px]"
                    >
                      {(
                        [
                          ['vi', m.settings.general.languageVi],
                          ['en', m.settings.general.languageEn],
                        ] as const
                      ).map(([code, label]) => (
                        <button
                          key={code}
                          type="button"
                          data-locale-option={code}
                          aria-pressed={locale === code}
                          onClick={() => switchLocale(code)}
                          className={`rounded-md px-2.5 py-1 font-medium transition ${
                            locale === code
                              ? 'bg-[var(--bg-active)] text-[var(--ink-primary)]'
                              : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1 border-t border-[var(--border-subtle)] pt-3">
                    <label className="block text-[12px] font-medium text-[var(--ink-primary)]">
                      {m.settings.general.greetingName}
                    </label>
                    <input
                      type="text"
                      value={draft.greetingName ?? ''}
                      onChange={(e) => setDraft({ ...draft, greetingName: e.target.value })}
                      onBlur={() => commit({ greetingName: draft.greetingName?.trim() || undefined })}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      placeholder={health?.userDisplayName || 'Hùng'}
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-composer)] px-3 py-1.5 text-[16px] sm:text-[12.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none focus:border-[var(--border-focus)]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[12px] font-medium text-[var(--ink-primary)]">
                      {m.settings.general.deviceAlias}
                    </label>
                    <input
                      type="text"
                      value={draft.deviceAlias ?? ''}
                      onChange={(e) => setDraft({ ...draft, deviceAlias: e.target.value })}
                      onBlur={() => commit({ deviceAlias: draft.deviceAlias?.trim() || undefined })}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      placeholder={health?.hostname || 'desktop-host'}
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-composer)] px-3 py-1.5 font-mono text-[16px] sm:text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none focus:border-[var(--border-focus)]"
                    />
                  </div>
                </div>

                {/* Behavior toggles */}
                <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-4">
                  <div className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <div className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                        {m.settings.general.enterToSend}
                      </div>
                      <div className="text-[11.5px] text-[var(--ink-muted)]">
                        {m.settings.general.enterToSendDesc}
                      </div>
                    </div>
                    <ToggleSwitch
                      label={m.settings.general.enterToSend}
                      checked={draft.enterToSend}
                      onChange={(v) => commit({ enterToSend: v })}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <div className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                        {m.settings.general.autoExpand}
                      </div>
                      <div className="text-[11.5px] text-[var(--ink-muted)]">
                        {m.settings.general.autoExpandDesc}
                      </div>
                    </div>
                    <ToggleSwitch
                      label={m.settings.general.autoExpand}
                      checked={draft.autoExpandActive}
                      onChange={(v) => commit({ autoExpandActive: v })}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <div className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                        {m.settings.general.showThoughts}
                      </div>
                      <div className="text-[11.5px] text-[var(--ink-muted)]">
                        {m.settings.general.showThoughtsDesc}
                      </div>
                    </div>
                    <ToggleSwitch
                      label={m.settings.general.showThoughts}
                      checked={draft.showThoughtsByDefault}
                      onChange={(v) => commit({ showThoughtsByDefault: v })}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <div className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                        {m.settings.general.soundNotify}
                      </div>
                      <div className="text-[11.5px] text-[var(--ink-muted)]">
                        {m.settings.general.soundNotifyDesc}
                      </div>
                    </div>
                    <ToggleSwitch
                      label={m.settings.general.soundNotify}
                      checked={draft.soundNotifications}
                      onChange={(v) => commit({ soundNotifications: v })}
                    />
                  </div>
                </div>
              </div>
            )}

            {section === 'models' && (() => {
              const is5h = usageWindow === '5h';
              const totalCalls = is5h ? (usage?.totalCalls5h ?? 0) : (usage?.totalCalls7d ?? 0);
              const totalIn = is5h ? (usage?.totalInput5h ?? 0) : (usage?.totalInput7d ?? 0);
              const totalCached = is5h ? (usage?.totalCached5h ?? 0) : (usage?.totalCached7d ?? 0);
              const totalOut = is5h ? (usage?.totalOutput5h ?? 0) : (usage?.totalOutput7d ?? 0);
              const cacheHitPct =
                totalIn + totalCached > 0
                  ? Math.round((totalCached / (totalIn + totalCached)) * 100)
                  : 0;
              const rows = (usage?.models ?? []).filter((mod) =>
                is5h ? mod.calls5h > 0 || mod.cachedQuotaPct != null : mod.calls7d > 0 || mod.cachedQuotaPct != null
              );
              const maxOut = Math.max(
                1,
                ...rows.map((mod) => (is5h ? mod.outputTokens5h : mod.outputTokens7d))
              );
              const tierLabel = usage?.planName ?? health?.accountTier?.name ?? 'Antigravity';
              const tierCode = usage?.planTier ?? health?.accountTier?.id;
              const variantCount = health?.availableModels?.length ?? liveModelCount;
              const sumPoolCalls7d = Math.max(
                1,
                (usage?.pools ?? []).reduce((acc, p) => acc + p.calls7d, 0)
              );
              const sumPoolCalls5h = Math.max(
                1,
                (usage?.pools ?? []).reduce((acc, p) => acc + p.calls5h, 0)
              );

              return (
                <div className="space-y-4" data-models-usage-panel>
                  {/* Subscription Plan Header (clean, zero raw SKU clutter) */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-[var(--status-success)]" />
                        <span
                          title={tierCode ?? undefined}
                          className="text-[14px] font-semibold text-[var(--ink-primary)]"
                        >
                          {tierLabel}
                        </span>
                      </div>
                      <div className="text-[12px] text-[var(--ink-muted)] tabular-nums">
                        {liveModelCount > 0 && (
                          <>
                            <span
                              title={m.settings.models.variantsHint(variantCount)}
                              className="font-medium text-[var(--ink-secondary)]"
                            >
                              {m.settings.models.modelsAvailable(liveModelCount)}
                            </span>
                            {' · '}
                          </>
                        )}
                        <span className="font-mono text-[var(--ink-secondary)]">
                          agy {health?.agyVersion ?? '—'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-composer)] p-0.5 text-[11.5px]">
                        <button
                          type="button"
                          onClick={() => setUsageWindow('5h')}
                          className={`rounded-md px-2.5 py-1 font-medium transition ${
                            is5h
                              ? 'bg-[var(--bg-active)] text-[var(--ink-primary)]'
                              : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {m.settings.models.window5h}
                        </button>
                        <button
                          type="button"
                          onClick={() => setUsageWindow('7d')}
                          className={`rounded-md px-2.5 py-1 font-medium transition ${
                            !is5h
                              ? 'bg-[var(--bg-active)] text-[var(--ink-primary)]'
                              : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {m.settings.models.window7d}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => fetchUsage(true)}
                        title={m.settings.models.refreshTitle}
                        aria-label={m.settings.models.refreshAria}
                        className="gh-pressable inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-composer)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${usageLoading ? 'animate-spin' : ''}`} />
                      </button>
                    </div>
                  </div>

                  {/* Two-Pool Overview (Honest: real QuotaRing ONLY when cloud % exists; proportional bar when local-only) */}
                  {usageLoading && !usage ? (
                    <>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {[0, 1].map((k) => (
                          <div
                            key={k}
                            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3.5 space-y-3"
                          >
                            <div className="gh-skeleton h-4 w-28 rounded" />
                            <div className="gh-skeleton h-3.5 w-full rounded" />
                            <div className="gh-skeleton h-3.5 w-5/6 rounded" />
                          </div>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        {[0, 1, 2, 3].map((k) => (
                          <div
                            key={k}
                            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3 space-y-2"
                          >
                            <div className="gh-skeleton h-3 w-16 rounded" />
                            <div className="gh-skeleton h-5 w-12 rounded" />
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      {usage?.pools && usage.pools.length > 0 && (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {usage.pools.map((pool) => {
                            const poolTitle =
                              pool.poolId === 'gemini'
                                ? m.settings.models.poolGemini
                                : pool.poolId === 'claude_gpt'
                                  ? m.settings.models.poolClaudeGpt
                                  : pool.label;
                            const reset7d = formatResetCountdown(pool.resetAt7d, locale);
                            const reset5h = formatResetCountdown(pool.resetAt5h, locale);
                            const share7d =
                              pool.calls7d > 0
                                ? Math.max(4, Math.round((pool.calls7d / sumPoolCalls7d) * 100))
                                : 0;
                            const share5h =
                              pool.calls5h > 0
                                ? Math.max(4, Math.round((pool.calls5h / sumPoolCalls5h) * 100))
                                : 0;

                            return (
                              <div
                                key={pool.poolId}
                                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3.5 space-y-2.5"
                              >
                                <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                                  {poolTitle}
                                </div>

                                <div className="space-y-1.5 text-[12px]">
                                  <div className="flex items-center justify-between gap-2">
                                    <div>
                                      <div className="text-[var(--ink-secondary)]">
                                        {pool.quotaPct7d != null
                                          ? m.composer.weeklyLimit
                                          : m.composer.past7d}
                                      </div>
                                      <div className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                                        {reset7d ??
                                          (pool.calls7d > 0
                                            ? m.composer.generatedTokensShort(
                                                formatTokensCompact(pool.outputTokens7d)
                                              )
                                            : m.composer.noCallsYet)}
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono text-[11.5px] tabular-nums text-[var(--ink-primary)]">
                                        {pool.quotaPct7d != null
                                          ? m.composer.pctLeft(pool.quotaPct7d)
                                          : m.composer.callsCount(pool.calls7d)}
                                      </span>
                                      {pool.quotaPct7d != null && (
                                        <QuotaRing pct={pool.quotaPct7d} size={20} />
                                      )}
                                    </div>
                                  </div>
                                  {pool.quotaPct7d == null && (
                                    <div
                                      data-local-activity-bar
                                      className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-active)]"
                                    >
                                      <div
                                        style={{ width: `${share7d}%` }}
                                        className="h-full rounded-full bg-[var(--status-success)]/75 transition-all duration-300"
                                      />
                                    </div>
                                  )}
                                </div>

                                <div className="space-y-1.5 border-t border-[var(--border-subtle)]/70 pt-2 text-[12px]">
                                  <div className="flex items-center justify-between gap-2">
                                    <div>
                                      <div className="text-[var(--ink-secondary)]">
                                        {pool.quotaPct5h != null
                                          ? m.composer.fiveHourLimit
                                          : m.composer.past5h}
                                      </div>
                                      <div className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                                        {reset5h ??
                                          (pool.calls5h > 0
                                            ? m.composer.generatedTokensShort(
                                                formatTokensCompact(pool.outputTokens5h)
                                              )
                                            : m.composer.noCallsYet)}
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono text-[11.5px] tabular-nums text-[var(--ink-primary)]">
                                        {pool.quotaPct5h != null
                                          ? m.composer.pctLeft(pool.quotaPct5h)
                                          : m.composer.callsCount(pool.calls5h)}
                                      </span>
                                      {pool.quotaPct5h != null && (
                                        <QuotaRing pct={pool.quotaPct5h} size={20} />
                                      )}
                                    </div>
                                  </div>
                                  {pool.quotaPct5h == null && (
                                    <div
                                      data-local-activity-bar
                                      className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-active)]"
                                    >
                                      <div
                                        style={{ width: `${share5h}%` }}
                                        className="h-full rounded-full bg-[var(--status-success)]/75 transition-all duration-300"
                                      />
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* 4 Clear KPI Tiles */}
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3">
                          <div className="text-[11px] text-[var(--ink-muted)]">
                            {m.settings.models.callsMetric}
                          </div>
                          <div className="mt-1 font-mono text-[15px] font-semibold tabular-nums text-[var(--ink-primary)]">
                            {totalCalls.toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3">
                          <div className="text-[11px] text-[var(--ink-muted)]">
                            {m.settings.models.generatedMetric}
                          </div>
                          <div className="mt-1 font-mono text-[15px] font-semibold tabular-nums text-[var(--ink-primary)]">
                            {formatTokensCompact(totalOut)}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3">
                          <div className="text-[11px] text-[var(--ink-muted)]">
                            {m.settings.models.inputMetric}
                          </div>
                          <div className="mt-1 font-mono text-[15px] font-semibold tabular-nums text-[var(--ink-primary)]">
                            {formatTokensCompact(totalIn)}
                          </div>
                        </div>
                        <div
                          title={m.settings.models.cacheReuseTip}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3"
                        >
                          <div className="flex items-center gap-1 text-[11px] text-[var(--ink-muted)]">
                            <span>{m.settings.models.cacheReuseMetric}</span>
                            <Info className="h-3 w-3 opacity-65" />
                          </div>
                          <div className="mt-1 font-mono text-[15px] font-semibold tabular-nums text-[var(--status-success)]">
                            {cacheHitPct}%
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {/* Per-Model Breakdown (clean primary numbers, details on hover) */}
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                        {m.settings.models.usageByModel(
                          is5h ? m.settings.models.window5h : m.settings.models.window7d
                        )}
                      </div>
                      {usageLoading && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--ink-muted)]" />
                      )}
                    </div>

                    {usageLoading && !usage ? (
                      <div className="space-y-3 py-1">
                        {[0, 1, 2].map((k) => (
                          <div key={k} className="space-y-1.5">
                            <div className="gh-skeleton h-3.5 w-44 rounded" />
                            <div className="gh-skeleton h-1.5 w-full rounded-full" />
                          </div>
                        ))}
                      </div>
                    ) : rows.length === 0 ? (
                      <p className="text-[12px] text-[var(--ink-muted)]">
                        {m.settings.models.noActivityInWindow}
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {rows.map((mod) => {
                          const calls = is5h ? mod.calls5h : mod.calls7d;
                          const inTok = is5h ? mod.inputTokens5h : mod.inputTokens7d;
                          const cacheTok = is5h ? mod.cachedTokens5h : mod.cachedTokens7d;
                          const outTok = is5h ? mod.outputTokens5h : mod.outputTokens7d;
                          const barPct =
                            mod.cachedQuotaPct != null
                              ? mod.cachedQuotaPct
                              : Math.max(6, Math.round((outTok / maxOut) * 100));
                          return (
                            <div
                              key={mod.modelKey}
                              title={m.settings.models.modelHoverDetail(
                                formatTokensCompact(inTok),
                                formatTokensCompact(cacheTok)
                              )}
                              className="space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                                <span className="font-medium text-[var(--ink-primary)]">
                                  {mod.displayName}
                                </span>
                                <span className="font-mono text-[11px] tabular-nums text-[var(--ink-secondary)]">
                                  {m.composer.callsCount(calls)} ·{' '}
                                  {m.settings.models.generatedShort(formatTokensCompact(outTok))}
                                  {mod.cachedQuotaPct != null
                                    ? ` · ${m.settings.models.quotaPctShort(mod.cachedQuotaPct)}`
                                    : ''}
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-active)]">
                                <div
                                  style={{ width: `${barPct}%` }}
                                  className="h-full rounded-full bg-[var(--status-success)]/80 transition-all duration-300"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Available Models Chips */}
                  {liveModels.length > 0 && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3.5 space-y-2">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-semibold text-[var(--ink-primary)]">
                          {m.settings.models.availableModelsTitle}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
                          {m.settings.models.modelsAvailable(liveModels.length)}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {liveModels.map((mod) => (
                          <span
                            key={mod.value}
                            title={mod.value}
                            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-code-block)] px-2 py-0.5 text-[11px] text-[var(--ink-secondary)]"
                          >
                            {mod.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Minimal single-line source note (Say Less, Do More) */}
                  <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--ink-muted)]">
                    <span
                      title={
                        usage?.cloudQuotaAvailable
                          ? undefined
                          : m.settings.models.sourceFooterLocalTip
                      }
                      className="inline-flex items-center gap-1.5"
                    >
                      <Info className="h-3.5 w-3.5 shrink-0 opacity-70" />
                      <span>
                        {usage?.cloudQuotaAvailable
                          ? m.settings.models.sourceFooterCloud
                          : m.settings.models.sourceFooterLocal}
                      </span>
                    </span>
                  </div>
                </div>
              );
            })()}

            {section === 'appearance' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="text-[12px] font-medium text-[var(--ink-secondary)]">
                    {m.settings.appearance.themeLabel}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {(['dark', 'light'] as const).map((mode) => {
                      const active = theme === mode;
                      const isDarkCard = mode === 'dark';
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            onChangeTheme(mode);
                            commit({ theme: mode });
                          }}
                          className={`gh-pressable-subtle rounded-xl border p-3 text-left transition ${
                            active
                              ? 'border-[#3b82f6] bg-[var(--bg-active)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <div
                            className={`mb-2.5 flex h-14 overflow-hidden rounded-lg border p-1 gap-1 ${
                              isDarkCard
                                ? 'border-white/10 bg-[#111114]'
                                : 'border-black/10 bg-[#f6f6f8]'
                            }`}
                          >
                            <div className="w-6 shrink-0 space-y-1 py-0.5 px-0.5">
                              <div className={`h-1.5 w-4 rounded-xs ${isDarkCard ? 'bg-white/25' : 'bg-black/20'}`} />
                              <div className={`h-1 w-5 rounded-xs ${isDarkCard ? 'bg-white/10' : 'bg-black/10'}`} />
                              <div className={`h-1 w-3.5 rounded-xs ${isDarkCard ? 'bg-white/10' : 'bg-black/10'}`} />
                            </div>
                            <div
                              className={`flex flex-1 flex-col justify-between rounded-md border p-1.5 ${
                                isDarkCard
                                  ? 'border-white/10 bg-[#070708]'
                                  : 'border-black/10 bg-white'
                              }`}
                            >
                              <div className="space-y-1">
                                <div className={`ml-auto h-1.5 w-10 rounded-full ${isDarkCard ? 'bg-white/15' : 'bg-black/10'}`} />
                                <div className={`h-1.5 w-14 rounded-full ${isDarkCard ? 'bg-white/20' : 'bg-black/15'}`} />
                              </div>
                              <div
                                className={`h-2.5 w-full rounded border ${
                                  isDarkCard
                                    ? 'border-white/12 bg-[#15151a]'
                                    : 'border-black/12 bg-[#f7f7fa]'
                                }`}
                              />
                            </div>
                          </div>
                          <div className="flex items-center justify-between">
                            <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                              {isDarkCard
                                ? m.settings.appearance.darkName
                                : m.settings.appearance.lightName}
                            </div>
                            {active && <Check className="h-3.5 w-3.5 text-[#3b82f6]" />}
                          </div>
                          <div className="text-[11.5px] text-[var(--ink-muted)]">
                            {isDarkCard
                              ? m.settings.appearance.darkDesc
                              : m.settings.appearance.lightDesc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[12px] font-medium text-[var(--ink-secondary)]">
                    {m.settings.appearance.fontScaleLabel}
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-1.5">
                    {(
                      [
                        ['compact', m.settings.appearance.scaleCompact, 'text-[11.5px]'],
                        ['default', m.settings.appearance.scaleDefault, 'text-[13px]'],
                        ['comfortable', m.settings.appearance.scaleComfortable, 'text-[14.5px]'],
                      ] as const
                    ).map(([sc, label, sampleCls]) => (
                      <button
                        key={sc}
                        type="button"
                        data-font-scale-btn={sc}
                        onClick={() => commit({ fontScale: sc })}
                        className={`gh-pressable-subtle flex flex-col items-center gap-0.5 rounded-lg py-2 font-medium transition ${
                          draft.fontScale === sc
                            ? 'bg-[var(--bg-active)] text-[var(--ink-primary)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        <span className={`font-semibold leading-none ${sampleCls}`}>Aa</span>
                        <span className="text-[11px]">{label}</span>
                      </button>
                    ))}
                  </div>

                  {/* Live typography rhythm preview */}
                  <div
                    data-appearance-preview
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-1.5"
                  >
                    <div className="text-[10.5px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                      {m.settings.appearance.previewTitle}
                    </div>
                    <p
                      className="m-0 text-[var(--ink-body)]"
                      style={{ fontSize: 'var(--prose-size)', lineHeight: 'var(--prose-leading)' }}
                    >
                      {m.settings.appearance.previewBeforeCode}{' '}
                      <code
                        className="rounded bg-[var(--bg-inline-code)] px-1 py-0.5 font-mono text-[var(--ink-code-inline)]"
                        style={{ fontSize: 'var(--code-size)' }}
                      >
                        handlers.rs
                      </code>{' '}
                      {m.settings.appearance.previewAfterCode}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {section === 'permissions' && (
              <div className="space-y-2.5">
                <p className="text-[12px] text-[var(--ink-muted)]">{m.settings.permissions.intro}</p>
                <div className="space-y-1.5">
                  {PERMISSION_ORDER.map((val) => {
                    const pm = m.permissions[val];
                    const selected = draft.defaultMode === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => commit({ defaultMode: val })}
                        className={`gh-pressable-subtle flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
                          selected
                            ? 'border-[#3b82f6] bg-[var(--bg-active)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <span className="mt-0.5">
                            <PermissionModeIcon value={val} />
                          </span>
                          <div>
                            <div className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                              {pm.name}
                            </div>
                            <div className="text-[11.5px] text-[var(--ink-muted)]">{pm.desc}</div>
                          </div>
                        </div>
                        {selected && <Check className="h-4 w-4 shrink-0 text-[#3b82f6]" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {section === 'remote' && (
              <div className="space-y-4">
                {/* Official Antigravity Desktop 2-Way Sidecar Bridge */}
                <div
                  data-desktop-bridge-card
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-semibold text-[var(--ink-primary)]">
                          {locale === 'vi'
                            ? 'Đồng bộ 2 chiều với Antigravity Desktop'
                            : '2-Way Antigravity Desktop Sync'}
                        </span>
                        {bridgeStatus?.cdpReady ? (
                          <span
                            role="status"
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-500"
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {locale === 'vi'
                              ? `Live 2 chiều (CDP :${bridgeStatus.cdpPort ?? 9222})`
                              : `Live 2-Way (CDP :${bridgeStatus.cdpPort ?? 9222})`}
                          </span>
                        ) : bridgeStatus?.running && bridgeStatus.hasAgentApi ? (
                          <span
                            role="status"
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-500"
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {locale === 'vi' ? 'Hooks <30ms hoạt động' : 'Hooks <30ms Active'}
                          </span>
                        ) : bridgeStatus?.installed && bridgeStatus.enabled ? (
                          <span
                            role="status"
                            className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-500"
                          >
                            {locale === 'vi'
                              ? 'Đã cài — Mở lại Antigravity để bật'
                              : 'Installed — Restart Antigravity'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]">
                            {locale === 'vi' ? 'Chưa bật (dùng agy acp)' : 'Off (using agy acp)'}
                          </span>
                        )}
                      </div>
                      <p className="text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                        {locale === 'vi'
                          ? 'Gửi tin nhắn chuẩn USER_EXPLICIT trực tiếp vào ô chat Antigravity Desktop qua cổng CDP cục bộ (127.0.0.1:9222) + nhận phản hồi <30ms qua Hooks, không mất response khi restart (tự động fallback về agy acp khi Desktop đóng).'
                          : 'Injects genuine USER_EXPLICIT prompts into Antigravity Desktop over opt-in localhost CDP (127.0.0.1:9222) and streams replies back in <30ms via Hooks, with automatic agy acp fallback when Desktop is closed.'}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={bridgeBusy}
                        onClick={() => void refreshBridgeStatus()}
                        aria-label={locale === 'vi' ? 'Kiểm tra trạng thái cầu nối' : 'Refresh bridge status'}
                        className="gh-pressable inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] disabled:opacity-40"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${bridgeBusy ? 'animate-spin' : ''}`} />
                      </button>
                      {bridgeStatus?.installed && bridgeStatus.enabled ? (
                        <button
                          type="button"
                          disabled={bridgeBusy}
                          onClick={() => void toggleDesktopBridge(false)}
                          className="gh-pressable inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:opacity-40"
                        >
                          {locale === 'vi' ? 'Gỡ cầu nối' : 'Uninstall'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={bridgeBusy}
                          onClick={() => void toggleDesktopBridge(true)}
                          className="gh-pressable inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--cta-fill)] px-3 text-[12px] font-medium text-[var(--cta-ink)] hover:bg-[var(--cta-fill-hover)] disabled:opacity-40"
                        >
                          {bridgeBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {locale === 'vi' ? 'Kích hoạt 2 chiều' : 'Enable 2-Way Sync'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {bridgeStatus && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                        <span
                          className={`rounded-md border px-2 py-0.5 ${
                            bridgeStatus.cdpReady
                              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-500'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-code-block)] text-[var(--ink-secondary)]'
                          }`}
                        >
                          cdp:{' '}
                          {bridgeStatus.cdpReady
                            ? `READY :${bridgeStatus.cdpPort ?? 9222}`
                            : 'OFF'}
                        </span>
                        <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-code-block)] px-2 py-0.5 text-[var(--ink-secondary)]">
                          sidecar: {bridgeStatus.installed && bridgeStatus.enabled ? 'ON' : 'OFF'}
                        </span>
                        <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-code-block)] px-2 py-0.5 text-[var(--ink-secondary)]">
                          hooks: {bridgeStatus.hooksInstalled ? '<30ms' : 'OFF'}
                        </span>
                        {bridgeStatus.pid != null && (
                          <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-code-block)] px-2 py-0.5 text-[var(--ink-muted)]">
                            PID {bridgeStatus.pid}
                          </span>
                        )}
                      </div>

                      {!bridgeStatus.cdpReady && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-code-block)]/70 px-3 py-2">
                          <div className="min-w-0 text-[11.5px] text-[var(--ink-secondary)]">
                            {bridgeStatus.shortcutPath ? (
                              locale === 'vi' ? (
                                <>
                                  Đã tạo shortcut <code className="font-mono text-[11px]">Antigravity (NekoHub Live Sync)</code> trên màn hình Desktop — đóng Antigravity rồi mở lại bằng shortcut này để chữ nhảy trực tiếp vào cửa sổ PC.
                                </>
                              ) : (
                                <>
                                  Desktop shortcut <code className="font-mono text-[11px]">Antigravity (NekoHub Live Sync)</code> is ready — restart Antigravity via this shortcut to enable live Desktop window injection.
                                </>
                              )
                            ) : locale === 'vi' ? (
                              'Tạo shortcut mở Antigravity kèm cờ --remote-debugging-port=9222 (chỉ 127.0.0.1) để tin nhắn từ iPhone hiện trực tiếp vào cửa sổ PC.'
                            ) : (
                              'Create a Desktop shortcut launching Antigravity with --remote-debugging-port=9222 (localhost only) for live Desktop window injection.'
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={bridgeBusy}
                            onClick={() => void createCdpShortcut()}
                            className="gh-pressable inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-[var(--cta-fill)] px-2.5 text-[11.5px] font-medium text-[var(--cta-ink)] hover:bg-[var(--cta-fill-hover)] disabled:opacity-40"
                          >
                            {shortcutCreatedPulse ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : (
                              <Sparkles className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {shortcutCreatedPulse
                                ? locale === 'vi'
                                  ? 'Đã tạo trên Desktop'
                                  : 'Created on Desktop'
                                : bridgeStatus.shortcutPath
                                  ? locale === 'vi'
                                    ? 'Tạo lại Shortcut'
                                    : 'Recreate Shortcut'
                                  : locale === 'vi'
                                    ? 'Tạo Shortcut Live Sync'
                                    : 'Create Live Sync Shortcut'}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {bridgeError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[11.5px] text-red-400"
                    >
                      {bridgeError}
                    </div>
                  )}
                </div>

                {onOpenPairModal && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3.5">
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                        {m.settings.remote.iosCardTitle}
                      </div>
                      <div className="text-[11.5px] text-[var(--ink-muted)]">
                        {m.settings.remote.iosCardDesc}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPairModal();
                      }}
                      className="gh-pressable inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--cta-fill)] px-3 py-1.5 text-[12px] font-medium text-[var(--cta-ink)] hover:bg-[var(--cta-fill-hover)]"
                    >
                      <Usb className="h-3.5 w-3.5" />
                      <span>{m.settings.remote.openIosInstaller}</span>
                    </button>
                  </div>
                )}

                <div className="flex flex-col gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4 sm:flex-row sm:items-center">
                  <div className="flex-1 space-y-2.5">
                    <div>
                      <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                        {m.settings.remote.qrCardTitle}
                      </div>
                      <div className="text-[11.5px] text-[var(--ink-muted)]">
                        {m.settings.remote.qrCardDesc}
                      </div>
                    </div>

                    {(publicOrigin || lanOrigin) && (
                      <div className="flex flex-wrap gap-1.5">
                        {publicOrigin && (
                          <button
                            type="button"
                            onClick={() => setBaseUrl(publicOrigin)}
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                              baseUrl === publicOrigin
                                ? 'border-[#3b82f6] bg-[var(--bg-active)] text-[var(--ink-primary)]'
                                : 'border-[var(--border-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                            }`}
                          >
                            {m.settings.remote.httpsTunnel}
                          </button>
                        )}
                        {lanOrigin && (
                          <button
                            type="button"
                            onClick={() => setBaseUrl(lanOrigin)}
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                              baseUrl === lanOrigin
                                ? 'border-[#3b82f6] bg-[var(--bg-active)] text-[var(--ink-primary)]'
                                : 'border-[var(--border-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                            }`}
                          >
                            {m.settings.remote.lanWifi}
                          </button>
                        )}
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-[var(--ink-muted)]">
                        {m.settings.remote.accessUrlLabel}
                      </label>
                      <input
                        type="url"
                        value={baseUrl}
                        onChange={(e) => setBaseUrl(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-composer)] px-2.5 py-1.5 font-mono text-[16px] sm:text-[11.5px] text-[var(--ink-primary)] outline-none focus:border-[var(--border-focus)]"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={!pairUrl}
                      onClick={() => {
                        if (!pairUrl) return;
                        void copyTextUniversal(pairUrl).then((ok) => {
                          if (!ok) return;
                          setCopiedLink(true);
                          window.setTimeout(() => setCopiedLink(false), 1500);
                        });
                      }}
                      className="gh-pressable inline-flex items-center gap-1.5 rounded-lg bg-[var(--cta-fill)] px-3 py-1.5 text-[12px] font-medium text-[var(--cta-ink)] hover:bg-[var(--cta-fill-hover)] disabled:opacity-40"
                    >
                      {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>
                        {copiedLink ? m.common.copiedLink : m.settings.remote.copyPairLink}
                      </span>
                    </button>
                  </div>

                  <div className="flex shrink-0 items-center justify-center rounded-xl bg-white p-2.5 self-center">
                    {pairUrl ? (
                      <QrCodeSvg value={pairUrl} />
                    ) : (
                      <div className="flex h-[140px] w-[140px] items-center justify-center text-[11px] text-neutral-500">
                        {m.settings.remote.generatingQr}
                      </div>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-code-block)] p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11.5px] text-[var(--ink-muted)]">
                    <span>{m.settings.remote.tunnelCmdLabel}</span>
                    <button
                      type="button"
                      onClick={() => {
                        void copyTextUniversal(tunnelCmd).then((ok) => {
                          if (!ok) return;
                          setCopiedCmd(true);
                          window.setTimeout(() => setCopiedCmd(false), 1400);
                        });
                      }}
                      className="inline-flex items-center gap-1 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    >
                      {copiedCmd ? (
                        <Check className="h-3 w-3 text-[var(--status-success)]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedCmd ? m.common.copied : m.settings.remote.copyCmd}</span>
                    </button>
                  </div>
                  <pre className="m-0 overflow-x-auto font-mono text-[11.5px] text-[var(--ink-code-inline)]">
                    {tunnelCmd}
                  </pre>
                </div>
              </div>
            )}

            {section === 'shortcuts' && (
              <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-4">
                {shortcutsList.map((sc) => (
                  <div key={sc.desc} className="flex items-center justify-between gap-4 py-2.5">
                    <span className="text-[12.5px] text-[var(--ink-body)]">{sc.desc}</span>
                    <span className="inline-flex shrink-0 items-center gap-1">
                      {sc.keys.map((k, idx) => (
                        <kbd
                          key={`${k}-${idx}`}
                          className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-composer)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink-primary)] shadow-[inset_0_-1px_0_rgba(0,0,0,0.2)]"
                        >
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {section === 'performance' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3">
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      {m.settings.performance.realtime}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          wsConnected ? 'bg-[var(--status-success)]' : 'bg-[var(--status-error)]'
                        }`}
                      />
                      <span>{wsConnected ? m.common.online : m.common.reconnecting}</span>
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3">
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      {m.settings.performance.uptime}
                    </div>
                    <div className="mt-1 font-mono text-[13px] font-semibold tabular-nums text-[var(--ink-primary)]">
                      {formatUptime(health?.uptimeSecs, locale)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3">
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      {m.settings.performance.conversations}
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5 font-mono text-[13px] font-semibold tabular-nums text-[var(--ink-primary)]">
                      <span>{health ? health.totalSessions : '—'}</span>
                      {health && (
                        <span className="font-sans text-[11px] font-normal text-[var(--ink-muted)]">
                          ({m.settings.performance.runningCount(health.activeSessions)})
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3">
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      {m.settings.performance.storageEngine}
                    </div>
                    <div className="mt-1 font-mono text-[13px] font-semibold text-[var(--ink-primary)]">
                      SQLite WAL
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3">
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      {m.settings.performance.agentEngine}
                    </div>
                    <div className="mt-1 font-mono text-[13px] font-semibold text-[var(--ink-primary)]">
                      agy {health?.agyVersion ?? '—'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-3">
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      {m.settings.performance.modelsCatalog}
                    </div>
                    <div className="mt-1 text-[13px] font-semibold tabular-nums text-[var(--ink-primary)]">
                      {m.settings.performance.modelsCount(liveModelCount)}
                    </div>
                  </div>
                </div>

                {onSync && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-4 py-3">
                    <div>
                      <div className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                        {m.settings.performance.refreshLocalTitle}
                      </div>
                      <div className="text-[11.5px] text-[var(--ink-muted)]">
                        {m.settings.performance.refreshLocalDesc}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSync()}
                      className="gh-pressable inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-composer)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{m.common.syncNow}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {section === 'notifications' && (
              <div className="space-y-4">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                        {locale === 'vi'
                          ? 'Thông báo trên thiết bị này (iPhone PWA / Trình duyệt)'
                          : 'On-device notifications (iPhone PWA / Browser)'}
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-[var(--ink-muted)]">
                        {webNotifyState === 'ios-needs-homescreen'
                          ? locale === 'vi'
                            ? 'Trên iPhone: bấm Chia sẻ → Thêm vào Màn hình chính, rồi mở từ biểu tượng để bật thông báo iOS.'
                            : 'On iPhone: tap Share → Add to Home Screen, then launch from the icon to enable iOS push.'
                          : webNotifyState === 'granted' || webNotifyState === 'native-ios'
                            ? locale === 'vi'
                              ? 'Đã cấp quyền thông báo trực tiếp trên thiết bị này.'
                              : 'Device notification permission is granted.'
                            : webNotifyState === 'denied'
                              ? locale === 'vi'
                                ? 'Quyền thông báo đang bị chặn trong cài đặt trình duyệt / iOS.'
                                : 'Notifications are blocked in browser/iOS settings.'
                              : locale === 'vi'
                                ? 'Bật để nhận cảnh báo khi AI cần duyệt lệnh hoặc hoàn tất lượt trả lời.'
                                : 'Enable alerts when agents need approval or finish a turn.'}
                      </div>
                    </div>
                    {(webNotifyState === 'default' || webNotifyState === 'granted') && (
                      <button
                        type="button"
                        onClick={async () => {
                          const next = await requestWebNotificationPermission();
                          setWebNotifyState(next);
                          if (next === 'granted') {
                            sendNativeNotification(
                              'NekoHub',
                              locale === 'vi'
                                ? 'Thông báo trên thiết bị đã sẵn sàng!'
                                : 'Device notifications are ready!',
                              true,
                              { kind: 'info' }
                            );
                          }
                        }}
                        className="gh-pressable inline-flex items-center gap-1.5 rounded-lg bg-[var(--cta-fill)] px-3 py-1.5 text-[12px] font-medium text-[var(--cta-ink)] hover:bg-[var(--cta-fill-hover)]"
                      >
                        <Bell className="h-3.5 w-3.5" />
                        <span>
                          {webNotifyState === 'granted'
                            ? locale === 'vi'
                              ? 'Thử thông báo máy'
                              : 'Test local alert'
                            : locale === 'vi'
                              ? 'Bật thông báo'
                              : 'Enable alerts'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4">
                  <div className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                    {locale === 'vi' ? 'Sự kiện nhận thông báo' : 'Alert triggers'}
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                        {locale === 'vi'
                          ? 'Cần duyệt lệnh (Ưu tiên cao)'
                          : 'Command approval required (Time-Sensitive)'}
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        {locale === 'vi'
                          ? 'Báo ngay khi AI dừng chờ bạn bấm Cho phép / Từ chối.'
                          : 'Immediate alert whenever an agent pauses for approval.'}
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={draft.notifyOnApproval ?? true}
                      onChange={(v) => commit({ notifyOnApproval: v })}
                      label="notifyOnApproval"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-2.5">
                    <div>
                      <div className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                        {locale === 'vi' ? 'Hoàn tất lượt trả lời' : 'Turn completed'}
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        {locale === 'vi'
                          ? 'Báo gọn khi AI chạy xong tác vụ dài (tự gộp chống spam).'
                          : 'Calm summary once a running turn finishes (cooldown protected).'}
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={draft.notifyOnTurnDone ?? true}
                      onChange={(v) => commit({ notifyOnTurnDone: v })}
                      label="notifyOnTurnDone"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-2.5">
                    <div>
                      <div className="text-[12.5px] font-medium text-[var(--ink-primary)]">
                        {locale === 'vi' ? 'Phiên gặp lỗi' : 'Session error'}
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        {locale === 'vi'
                          ? 'Cảnh báo khi tác vụ bị lỗi hoặc dừng bất thường.'
                          : 'Alert when a session encounters an error.'}
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={draft.notifyOnError ?? true}
                      onChange={(v) => commit({ notifyOnError: v })}
                      label="notifyOnError"
                    />
                  </div>
                </div>

                <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4">
                  <div>
                    <div className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      {locale === 'vi'
                        ? 'Đẩy thông báo màn hình khóa 24/7 (khi iPhone tắt màn hình)'
                        : '24/7 Lock-Screen Push Channels (even when iPhone sleeps)'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                      {locale === 'vi'
                        ? 'Chạy trực tiếp từ NekoHub trên PC. Khuyên dùng app ntfy (miễn phí trên App Store, không cần tài khoản) hoặc Telegram Bot.'
                        : 'Dispatched directly from your PC. Works great with ntfy (free iOS/Android app), Telegram Bot, or Discord Webhook.'}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11.5px] font-medium text-[var(--ink-secondary)]">
                      ntfy.sh Topic URL {locale === 'vi' ? '(Khuyên dùng cho iPhone)' : '(Recommended for iOS)'}
                    </label>
                    <input
                      type="url"
                      value={draft.ntfyTopicUrl ?? ''}
                      onChange={(e) => setDraft({ ...draft, ntfyTopicUrl: e.target.value })}
                      onBlur={() => commit({ ntfyTopicUrl: draft.ntfyTopicUrl?.trim() || undefined })}
                      placeholder="https://ntfy.sh/nekohub-bi-mat-cua-ban"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-composer)] px-3 py-2 font-mono text-[12px] text-[var(--ink-primary)] outline-none focus:border-[var(--ink-primary)]"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="block text-[11.5px] font-medium text-[var(--ink-secondary)]">
                        Telegram Bot Token
                      </label>
                      <input
                        type="password"
                        value={draft.telegramBotToken ?? ''}
                        onChange={(e) => setDraft({ ...draft, telegramBotToken: e.target.value })}
                        onBlur={() =>
                          commit({ telegramBotToken: draft.telegramBotToken?.trim() || undefined })
                        }
                        placeholder="123456:ABC-DEF..."
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-composer)] px-3 py-2 font-mono text-[12px] text-[var(--ink-primary)] outline-none focus:border-[var(--ink-primary)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11.5px] font-medium text-[var(--ink-secondary)]">
                        Telegram Chat ID
                      </label>
                      <input
                        type="text"
                        value={draft.telegramChatId ?? ''}
                        onChange={(e) => setDraft({ ...draft, telegramChatId: e.target.value })}
                        onBlur={() =>
                          commit({ telegramChatId: draft.telegramChatId?.trim() || undefined })
                        }
                        placeholder="987654321"
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-composer)] px-3 py-2 font-mono text-[12px] text-[var(--ink-primary)] outline-none focus:border-[var(--ink-primary)]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11.5px] font-medium text-[var(--ink-secondary)]">
                      Discord / Custom Webhook URL
                    </label>
                    <input
                      type="url"
                      value={draft.webhookUrl ?? ''}
                      onChange={(e) => setDraft({ ...draft, webhookUrl: e.target.value })}
                      onBlur={() => commit({ webhookUrl: draft.webhookUrl?.trim() || undefined })}
                      placeholder="https://discord.com/api/webhooks/..."
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-composer)] px-3 py-2 font-mono text-[12px] text-[var(--ink-primary)] outline-none focus:border-[var(--ink-primary)]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {locale === 'vi'
                        ? 'Tự lưu ngay khi nhập xong · Bấm thử để xác nhận chuông báo trên điện thoại.'
                        : 'Auto-saved on blur · Send a live test push to verify delivery.'}
                    </span>
                    <button
                      type="button"
                      disabled={notifyTestBusy}
                      onClick={async () => {
                        setNotifyTestBusy(true);
                        setNotifyTestResults(null);
                        try {
                          await onSaveSettings(draft);
                          const res = await api.testNotifications();
                          setNotifyTestResults(res.results);
                          sendNativeNotification(
                            '✨ NekoHub',
                            locale === 'vi'
                              ? 'Thông báo thử từ NekoHub đã gửi thành công!'
                              : 'Test notification from NekoHub delivered!',
                            true,
                            { kind: 'info' }
                          );
                        } catch (err) {
                          setNotifyTestResults([
                            {
                              channel: 'system',
                              ok: false,
                              detail: err instanceof Error ? err.message : String(err),
                            },
                          ]);
                        } finally {
                          setNotifyTestBusy(false);
                        }
                      }}
                      className="gh-pressable inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-composer)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                    >
                      {notifyTestBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>{locale === 'vi' ? 'Gửi thông báo thử' : 'Send test push'}</span>
                    </button>
                  </div>

                  {notifyTestResults && (
                    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-[11.5px]">
                      {notifyTestResults.length === 0 ? (
                        <div className="text-[var(--ink-muted)]">
                          {locale === 'vi'
                            ? 'Chưa điền kênh đẩy ngoài (ntfy / Telegram / Webhook). Đã gửi thử thông báo cục bộ nếu thiết bị đã cấp quyền.'
                            : 'No external push channel configured yet. Local notification triggered if permitted.'}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {notifyTestResults.map((r) => (
                            <div key={r.channel} className="flex items-center justify-between gap-2">
                              <span className="font-mono font-medium text-[var(--ink-primary)]">
                                {r.channel}
                              </span>
                              <span
                                className={
                                  r.ok
                                    ? 'font-medium text-[var(--status-success)]'
                                    : 'font-medium text-[var(--status-error)]'
                                }
                              >
                                {r.ok ? `✓ ${r.detail}` : `✗ ${r.detail}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </NativeDialog>
  );
}
