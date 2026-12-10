import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Cloud,
  Download,
  Layers,
  Loader2,
  QrCode,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { api } from '../../api';
import { useDismissible } from '../../hooks/useDismissible';
import { useI18n } from '../../i18n';
import {
  type CloudRelayDevice,
  fetchCloudRelayDevices,
  getCurrentCloudDeviceId,
  isCloudRelayMode,
} from '../../lib/basePath';
import { isNativeIosApp, openExternalNative, openNativeHostSwitcher } from '../../lib/nativeBridge';
import type { HubHealthResponse } from '../../types';

export function HostStatusFooter({
  health,
  wsConnected,
  syncing = false,
  totalSessions,
  activeSessions,
  onOpenSettings,
  onOpenPairModal,
  onOpenFleetModal,
  onSync,
}: {
  health: HubHealthResponse | null;
  wsConnected: boolean;
  syncing?: boolean;
  totalSessions: number;
  activeSessions: number;
  onOpenSettings: () => void;
  onOpenPairModal: () => void;
  onOpenFleetModal: () => void;
  onSync: () => void;
}) {
  const { locale, m } = useI18n();
  const [hostMenuOpen, setHostMenuOpen] = useState(false);
  const [cloudDevices, setCloudDevices] = useState<CloudRelayDevice[]>([]);
  const [updateInfo, setUpdateInfo] = useState<{
    latestVersion: string;
    releaseUrl: string;
    supported: boolean;
  } | null>(null);
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const closeHostMenu = useCallback(() => setHostMenuOpen(false), []);
  useDismissible(hostMenuOpen, closeHostMenu, hostRef);

  const cloudMode = isCloudRelayMode();
  const currentCloudId = getCurrentCloudDeviceId();

  useEffect(() => {
    if (cloudMode || isNativeIosApp()) return;
    let active = true;
    void api
      .checkUpdate()
      .then((res) => {
        if (active && res.updateAvailable) {
          setUpdateInfo({
            latestVersion: res.latestVersion,
            releaseUrl: res.releaseUrl,
            supported: res.supported,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [cloudMode]);

  const handleApplyUpdate = useCallback(async () => {
    if (!updateInfo || updating) return;
    if (!updateInfo.supported) {
      if (!openExternalNative(updateInfo.releaseUrl)) {
        window.open(updateInfo.releaseUrl, '_blank', 'noopener,noreferrer');
      }
      return;
    }
    setUpdating(true);
    setUpdateError(null);
    try {
      await api.applyUpdate();
    } catch (err) {
      setUpdateError(
        err instanceof Error
          ? err.message
          : locale === 'vi'
            ? 'Không thể tải bản cập nhật.'
            : 'Failed to apply update.'
      );
      setUpdating(false);
    }
  }, [updateInfo, updating, locale]);

  useEffect(() => {
    if (!hostMenuOpen || !cloudMode) return;
    let active = true;
    void fetchCloudRelayDevices().then((list) => {
      if (active) setCloudDevices(list);
    });
    return () => {
      active = false;
    };
  }, [hostMenuOpen, cloudMode]);

  const hostLabel = health?.nodeLabel || health?.hostname || 'gravity-host';
  const availableHarnesses = (health?.providers ?? []).filter((p) => p.available);

  return (
    <div className="shrink-0 bg-[var(--bg-sidebar)] px-2 pt-1.5 pb-[max(12px,env(safe-area-inset-bottom))] space-y-1.5">
      {updateInfo && (
        <div className="space-y-1">
          <button
            type="button"
            disabled={updating}
            onClick={() => void handleApplyUpdate()}
            data-update-pill
            className="gh-pressable-subtle flex h-[34px] w-full items-center gap-2 rounded-[9px] border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-2.5 text-[12.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--accent)]/15 disabled:opacity-60"
          >
            {updating ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]" />
            ) : (
              <Download className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            )}
            <span className="min-w-0 flex-1 truncate text-left">
              {updating
                ? locale === 'vi'
                  ? 'Đang cài bản mới...'
                  : 'Installing update...'
                : locale === 'vi'
                  ? `Có bản mới v${updateInfo.latestVersion}`
                  : `Update v${updateInfo.latestVersion} ready`}
            </span>
          </button>
          {updateError && (
            <p className="px-2 text-[11px] text-[var(--status-error)]">{updateError}</p>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={onOpenFleetModal}
        aria-label={m.sidebar.openFleet}
        data-open-fleet
        className="gh-pressable-subtle flex h-[42px] md:h-[34px] w-full items-center gap-2.5 rounded-[9px] md:rounded-[8px] px-2.5 text-[14px] md:text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-primary)]"
      >
        <Layers strokeWidth={1.75} className="h-[16px] w-[16px] md:h-[15px] md:w-[15px] shrink-0 text-[var(--ink-muted)]" />
        <span className="min-w-0 flex-1 truncate text-left">{m.sidebar.openFleet}</span>
        {availableHarnesses.length > 1 && (
          <span className="font-mono text-[10.5px] tabular-nums text-[var(--ink-muted)]">
            {availableHarnesses.length}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={onOpenSettings}
        aria-label={m.sidebar.settings}
        data-open-settings
        className="gh-pressable-subtle flex h-[42px] md:h-[34px] w-full items-center gap-2.5 rounded-[9px] md:rounded-[8px] px-2.5 text-[14px] md:text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--bg-sidebar-hover)] hover:text-[var(--ink-primary)]"
      >
        <Settings strokeWidth={1.75} className="h-[16px] w-[16px] md:h-[15px] md:w-[15px] shrink-0 text-[var(--ink-muted)]" />
        <span>{m.sidebar.settings}</span>
      </button>

      <div ref={hostRef} className="relative">
        <button
          type="button"
          aria-expanded={hostMenuOpen}
          onClick={() => setHostMenuOpen((v) => !v)}
          className={`gh-pressable-subtle flex h-[44px] md:h-[36px] w-full items-center gap-2.5 rounded-[10px] md:rounded-[9px] border px-3 text-left text-[14px] md:text-[13px] ${
            hostMenuOpen
              ? 'border-[var(--border-strong)] bg-[var(--bg-sidebar-btn)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-host-pill)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-sidebar-btn)]'
          }`}
        >
          <span
            className={`h-[7px] w-[7px] shrink-0 rounded-full ${
              wsConnected
                ? 'bg-[var(--status-online-dot)] ring-2 ring-[var(--status-online-dot)]/20'
                : 'animate-pulse bg-[var(--status-error)] ring-2 ring-[var(--status-error)]/25'
            }`}
          />
          <span className="min-w-0 flex-1 truncate font-medium text-[var(--ink-primary)]">
            {hostLabel}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] transition-transform duration-200 ease-[var(--ease-out-expo)] ${
              hostMenuOpen ? 'rotate-180 text-[var(--ink-primary)]' : ''
            }`}
          />
        </button>

        {hostMenuOpen && (
          <div className="gh-popover-up absolute inset-x-0 bottom-full mb-1.5 z-40 rounded-xl bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-popover)] text-[12px] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium text-[var(--ink-primary)]">{hostLabel}</span>
              <span
                className={`shrink-0 text-[10.5px] font-medium ${
                  wsConnected ? 'text-[var(--status-online-dot)]' : 'text-[var(--status-error)]'
                }`}
              >
                {wsConnected ? m.common.online : m.common.reconnecting}
              </span>
            </div>
            <div className="space-y-1 text-[11.5px] text-[var(--ink-muted)] tabular-nums">
              <div className="flex justify-between">
                <span>{m.sidebar.hostEngine}</span>
                <span className="font-mono text-[var(--ink-secondary)]">
                  agy {health?.agyVersion ?? '—'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{m.sidebar.hostSessions}</span>
                <span className="font-mono text-[var(--ink-secondary)]">
                  {totalSessions} ({m.sidebar.hostRunningShort(activeSessions)})
                </span>
              </div>
            </div>
            {cloudMode && cloudDevices.length > 0 && (
              <div className="border-t border-[var(--border-subtle)] pt-2 space-y-1">
                <div className="flex items-center justify-between text-[10.5px] font-medium text-[var(--ink-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Cloud className="h-3 w-3" />
                    <span>{locale === 'vi' ? 'Máy trong NekoHub Cloud' : 'NekoHub Cloud devices'}</span>
                  </span>
                  <a
                    href="/"
                    className="inline-flex items-center gap-0.5 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  >
                    <span>{locale === 'vi' ? 'Cổng' : 'Portal'}</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                </div>
                <div className="space-y-0.5 max-h-36 overflow-y-auto">
                  {cloudDevices.map((dev) => {
                    const isCurrent = dev.id === currentCloudId;
                    return (
                      <button
                        key={dev.id}
                        type="button"
                        disabled={!dev.online && !isCurrent}
                        onClick={() => {
                          closeHostMenu();
                          if (!isCurrent && dev.online) {
                            window.location.assign(`/d/${encodeURIComponent(dev.id)}/`);
                          }
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11.5px] transition-colors ${
                          isCurrent
                            ? 'bg-[var(--bg-active)] font-medium text-[var(--ink-primary)]'
                            : dev.online
                              ? 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
                              : 'text-[var(--ink-muted)]/55 cursor-not-allowed'
                        }`}
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              dev.online ? 'bg-[var(--status-online-dot)]' : 'bg-[var(--ink-muted)]/40'
                            }`}
                          />
                          <span className="truncate">{dev.name}</span>
                        </span>
                        {isCurrent && <Check className="h-3 w-3 shrink-0 text-[var(--ink-primary)]" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  closeHostMenu();
                  if (!openNativeHostSwitcher()) {
                    onOpenPairModal();
                  }
                }}
                className="gh-pressable flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-hover)]/60 py-1.5 text-[11.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>{isNativeIosApp() ? m.sidebar.switchHost : m.sidebar.iosAndQr}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSync();
                  closeHostMenu();
                }}
                className="gh-pressable flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-hover)]/60 py-1.5 text-[11.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{m.common.sync}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
