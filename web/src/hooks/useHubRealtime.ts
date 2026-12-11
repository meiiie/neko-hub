import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { stripInternalButlerBrief } from '../domain/turn-grouping';
import { withBasePath } from '../lib/basePath';
import { sendNativeNotification, triggerNativeHaptic } from '../lib/nativeBridge';
import type {
  ApprovalRequest,
  BackgroundTaskInfo,
  ClientWsMessage,
  HubEvent,
  ProjectGroup,
  SessionDetail,
  TimelineItem,
  ToolCallInfo,
} from '../types';

function isOptimisticId(id: string): boolean {
  return id.startsWith('live-') || id.startsWith('desktop-');
}

function isSameLiveOrDiskItem(a: TimelineItem, b: TimelineItem): boolean {
  if (a.id === b.id) return true;
  // Only reconcile an optimistic live/desktop bubble against its persisted disk counterpart;
  // never drop a genuine repeat prompt/reply (e.g. sending "ok" or "test" twice in a row).
  const aOpt = isOptimisticId(a.id);
  const bOpt = isOptimisticId(b.id);
  if (aOpt === bOpt) return false;
  const taMs = Date.parse(a.timestamp);
  const tbMs = Date.parse(b.timestamp);
  if (Number.isFinite(taMs) && Number.isFinite(tbMs) && Math.abs(taMs - tbMs) > 20_000) {
    return false;
  }
  const pa = a.payload;
  const pb = b.payload;
  if (pa.kind !== pb.kind) return false;
  if (pa.kind === 'user_message' && pb.kind === 'user_message') {
    const ta = stripInternalButlerBrief(pa.text).trim();
    const tb = stripInternalButlerBrief(pb.text).trim();
    return ta.length > 0 && ta === tb;
  }
  if (pa.kind === 'assistant_message' && pb.kind === 'assistant_message') {
    const ta = pa.text.trim();
    return ta.length > 0 && ta === pb.text.trim();
  }
  if (pa.kind === 'thinking' && pb.kind === 'thinking') {
    const ta = pa.text.trim();
    return ta.length > 0 && ta === pb.text.trim();
  }
  return false;
}

function sameBackgroundTasks(a?: BackgroundTaskInfo[], b?: BackgroundTaskInfo[]): boolean {
  const la = a?.length ?? 0;
  const lb = b?.length ?? 0;
  if (la !== lb) return false;
  for (let i = 0; i < la; i += 1) {
    const x = a![i];
    const y = b![i];
    if (
      x.id !== y.id ||
      x.kind !== y.kind ||
      x.label !== y.label ||
      x.expiresAt !== y.expiresAt ||
      x.agentName !== y.agentName ||
      x.detail !== y.detail
    ) {
      return false;
    }
  }
  return true;
}
import type { CachedSessionEntry } from './useSessionCache';

function playSoftChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // ignore browser autoplay policies
  }
}

/**
 * Local-first real-time WebSocket transport with:
 * - Jittered exponential backoff (1s -> 2s -> 4s -> 8s, ±20% jitter)
 * - Instant `online` and `visibilitychange` wake-up reconnection (mobile lock/unlock safe)
 * - Monotonic `after_seq` replay + ETag 304 resync on reconnect
 * - `requestAnimationFrame` token coalescing so streaming text stays locked at 60/120Hz
 */
export function useHubRealtime({
  authenticated,
  activeSessionId,
  soundNotifications,
  getCached,
  storeCached,
  refreshProjects,
  followIfPinned,
  setProjects,
  setDetail,
  setApprovals,
  setSending,
  showToast,
  onAccountChanged,
}: {
  authenticated: boolean;
  activeSessionId: string | null;
  soundNotifications: boolean;
  getCached: (id: string) => CachedSessionEntry | undefined;
  storeCached: (d: SessionDetail, etag?: string | null) => void;
  refreshProjects: () => Promise<void>;
  followIfPinned: (markUnseen?: boolean) => void;
  setProjects: React.Dispatch<React.SetStateAction<ProjectGroup[]>>;
  setDetail: React.Dispatch<React.SetStateAction<SessionDetail | null>>;
  setApprovals: React.Dispatch<React.SetStateAction<ApprovalRequest[]>>;
  setSending: React.Dispatch<React.SetStateAction<boolean>>;
  showToast: (msg: string, kind?: 'info' | 'error') => void;
  onAccountChanged?: (tierName?: string | null) => void;
}) {
  const [wsConnected, setWsConnected] = useState(false);
  const [wsDropped, setWsDropped] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [streamThought, setStreamThought] = useState('');
  const [liveTools, setLiveTools] = useState<Record<string, ToolCallInfo>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectNowRef = useRef<(() => void) | null>(null);
  const connectedOnceRef = useRef(false);
  const backoffAttemptRef = useRef(0);
  const lastSeqRef = useRef(0);
  const activeIdRef = useRef<string | null>(activeSessionId);
  const soundEnabledRef = useRef(soundNotifications);
  const onAccountChangedRef = useRef(onAccountChanged);
  const streamTextBufRef = useRef('');
  const streamThoughtBufRef = useRef('');
  const pendingItemsRef = useRef<{ sessionId: string; items: TimelineItem[] }>({
    sessionId: '',
    items: [],
  });
  const rafFlushRef = useRef<number | null>(null);

  activeIdRef.current = activeSessionId;
  soundEnabledRef.current = soundNotifications;
  onAccountChangedRef.current = onAccountChanged;

  const flushPendingItemsNow = useCallback(() => {
    const pending = pendingItemsRef.current;
    if (pending.items.length === 0) return false;
    if (pending.sessionId !== activeIdRef.current) {
      pendingItemsRef.current = { sessionId: activeIdRef.current ?? '', items: [] };
      return false;
    }
    const batch = pending.items;
    pendingItemsRef.current = { sessionId: pending.sessionId, items: [] };
    setDetail((cur) => {
      if (!cur || cur.summary.id !== pending.sessionId) return cur;
      const tailWindow = cur.items.slice(-16);
      const existingIds = new Set(cur.items.slice(-64).map((i) => i.id));
      const novel: TimelineItem[] = [];
      for (const item of batch) {
        if (existingIds.has(item.id) || cur.items.some((i) => i.id === item.id)) {
          continue;
        }
        if (
          tailWindow.some((i) => isSameLiveOrDiskItem(i, item)) ||
          novel.some((i) => isSameLiveOrDiskItem(i, item))
        ) {
          continue;
        }
        novel.push(item);
      }
      if (novel.length === 0) return cur;
      const next = { ...cur, items: [...cur.items, ...novel] };
      storeCached(next);
      return next;
    });
    return true;
  }, [setDetail, storeCached]);

  const scheduleStreamFlush = useCallback(() => {
    if (rafFlushRef.current !== null) return;
    rafFlushRef.current = window.requestAnimationFrame(() => {
      rafFlushRef.current = null;
      let flushed = flushPendingItemsNow();
      if (streamTextBufRef.current) {
        const chunk = streamTextBufRef.current;
        streamTextBufRef.current = '';
        setStreamText((t) => t + chunk);
        flushed = true;
      }
      if (streamThoughtBufRef.current) {
        const chunk = streamThoughtBufRef.current;
        streamThoughtBufRef.current = '';
        setStreamThought((t) => t + chunk);
        flushed = true;
      }
      if (flushed) {
        window.requestAnimationFrame(() => followIfPinned(true));
      }
    });
  }, [flushPendingItemsNow, followIfPinned]);

  // Flush any queued TimelineAppended items BEFORE clearing live streaming previews so a final
  // assistant reply arriving right before `sessions_updated(idle)` or `turn_finished` is NEVER dropped.
  const finishTurnStream = useCallback(() => {
    const flushed = flushPendingItemsNow();
    streamTextBufRef.current = '';
    streamThoughtBufRef.current = '';
    if (rafFlushRef.current !== null) {
      window.cancelAnimationFrame(rafFlushRef.current);
      rafFlushRef.current = null;
    }
    setStreamText('');
    setStreamThought('');
    setLiveTools({});
    if (flushed) {
      window.requestAnimationFrame(() => followIfPinned(true));
    }
  }, [flushPendingItemsNow, followIfPinned]);

  const resetStreamState = useCallback(() => {
    streamTextBufRef.current = '';
    streamThoughtBufRef.current = '';
    pendingItemsRef.current = { sessionId: activeIdRef.current ?? '', items: [] };
    if (rafFlushRef.current !== null) {
      window.cancelAnimationFrame(rafFlushRef.current);
      rafFlushRef.current = null;
    }
    setStreamText('');
    setStreamThought('');
    setLiveTools({});
  }, []);

  const sendWs = useCallback((payload: ClientWsMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const setLastSeq = useCallback((seq: number) => {
    lastSeqRef.current = seq;
  }, []);

  useEffect(() => {
    return () => {
      if (rafFlushRef.current !== null) {
        window.cancelAnimationFrame(rafFlushRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    let closed = false;
    let reconnectTimer: number | undefined;
    let heartbeatTimer: number | undefined;
    let pongDeadlineTimer: number | undefined;

    const clearHeartbeat = () => {
      if (heartbeatTimer) {
        window.clearInterval(heartbeatTimer);
        heartbeatTimer = undefined;
      }
      if (pongDeadlineTimer) {
        window.clearTimeout(pongDeadlineTimer);
        pongDeadlineTimer = undefined;
      }
    };

    const probeLiveness = (timeoutMs: number) => {
      const cur = wsRef.current;
      if (!cur || cur.readyState !== WebSocket.OPEN) return;
      if (pongDeadlineTimer) window.clearTimeout(pongDeadlineTimer);
      try {
        const pingMsg: ClientWsMessage = { type: 'ping' };
        cur.send(JSON.stringify(pingMsg));
      } catch {
        cur.close();
        return;
      }
      pongDeadlineTimer = window.setTimeout(() => {
        pongDeadlineTimer = undefined;
        if (wsRef.current === cur && cur.readyState === WebSocket.OPEN) {
          cur.close();
        }
      }, timeoutMs);
    };

    const scheduleReconnect = () => {
      if (closed) return;
      const base = Math.min(8000, 1000 * 2 ** backoffAttemptRef.current);
      backoffAttemptRef.current = Math.min(backoffAttemptRef.current + 1, 4);
      const jitter = base * (0.8 + Math.random() * 0.4);
      reconnectTimer = window.setTimeout(connect, Math.round(jitter));
    };

    const connect = () => {
      if (closed) return;
      clearHeartbeat();
      if (reconnectTimer) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
      }
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}${withBasePath('/ws')}`);
      wsRef.current = ws;

      ws.onopen = () => {
        backoffAttemptRef.current = 0;
        setWsConnected(true);
        setWsDropped(false);
        const reconnected = connectedOnceRef.current;
        connectedOnceRef.current = true;
        heartbeatTimer = window.setInterval(() => {
          if (document.visibilityState !== 'hidden') {
            probeLiveness(6000);
          }
        }, 20000);
        if (activeIdRef.current) {
          const subMsg: ClientWsMessage = {
            type: 'subscribe',
            session_id: activeIdRef.current,
            after_seq: lastSeqRef.current,
          };
          ws.send(JSON.stringify(subMsg));
          if (reconnected) {
            const sid = activeIdRef.current;
            void refreshProjects();
            const cachedEntry = getCached(sid);
            api
              .getSession(sid, cachedEntry?.etag ?? null)
              .then((res) => {
                if (res.notModified) return;
                storeCached(res.detail, res.etag);
                if (activeIdRef.current === sid) {
                  setDetail((cur) =>
                    cur
                      ? {
                          ...res.detail,
                          configOptions: res.detail.configOptions.length
                            ? res.detail.configOptions
                            : cur.configOptions,
                        }
                      : res.detail
                  );
                  setApprovals(res.detail.pendingApprovals ?? []);
                  if (res.detail.latestSeq > lastSeqRef.current) {
                    lastSeqRef.current = res.detail.latestSeq;
                  }
                }
              })
              .catch(() => undefined);
          }
        } else if (reconnected) {
          void refreshProjects();
        }
      };

      ws.onmessage = (ev) => {
        try {
          if (pongDeadlineTimer) {
            window.clearTimeout(pongDeadlineTimer);
            pongDeadlineTimer = undefined;
          }
          const event = JSON.parse(ev.data) as HubEvent;
          const payload = event.payload;
          if (payload.type === 'pong') return;

          if (
            event.sessionId &&
            event.sessionId === activeIdRef.current &&
            event.seq > 0 &&
            event.seq <= lastSeqRef.current
          ) {
            return;
          }
          if (event.seq > lastSeqRef.current) {
            lastSeqRef.current = event.seq;
          }

          if (payload.type === 'sessions_updated') {
            setProjects(payload.projects);
            const openId = activeIdRef.current;
            if (openId) {
              for (const grp of payload.projects) {
                const found = grp.sessions.find((s) => s.id === openId);
                if (found) {
                  setDetail((cur) => {
                    if (!cur || cur.summary.id !== openId) return cur;
                    if (
                      cur.summary.status === found.status &&
                      cur.summary.title === found.title &&
                      cur.summary.updatedAt === found.updatedAt &&
                      cur.summary.hasBackgroundTasks === found.hasBackgroundTasks &&
                      sameBackgroundTasks(cur.summary.backgroundTasks, found.backgroundTasks)
                    ) {
                      return cur;
                    }
                    return {
                      ...cur,
                      summary: {
                        ...cur.summary,
                        status: found.status,
                        title: found.title,
                        updatedAt: found.updatedAt,
                        hasBackgroundTasks: found.hasBackgroundTasks,
                        backgroundTasks: found.backgroundTasks,
                      },
                    };
                  });
                  if (found.status === 'idle') {
                    setSending(false);
                    finishTurnStream();
                  }
                  break;
                }
              }
            }
            return;
          }

          if (payload.type === 'account_changed') {
            onAccountChangedRef.current?.(payload.tier_name);
            const tierSuffix = payload.tier_name ? ` (${payload.tier_name})` : '';
            showToast(`Đã tự động đồng bộ tài khoản Antigravity mới${tierSuffix}`, 'info');
            return;
          }

          if (event.sessionId && event.sessionId !== activeIdRef.current) {
            if (payload.type === 'session_status_changed') {
              setProjects((prev) =>
                prev.map((g) => ({
                  ...g,
                  sessions: g.sessions.map((s) =>
                    s.id === event.sessionId
                      ? { ...s, status: payload.status, title: payload.title ?? s.title }
                      : s
                  ),
                }))
              );
            }
            return;
          }

          switch (payload.type) {
            case 'assistant_delta':
              if (payload.is_thought) streamThoughtBufRef.current += payload.text;
              else streamTextBufRef.current += payload.text;
              scheduleStreamFlush();
              break;
            case 'timeline_appended': {
              const sid = activeIdRef.current ?? '';
              if (pendingItemsRef.current.sessionId !== sid) {
                pendingItemsRef.current = { sessionId: sid, items: [payload.item] };
              } else {
                pendingItemsRef.current.items.push(payload.item);
              }
              if (payload.item.payload.kind === 'assistant_message') {
                streamTextBufRef.current = '';
                setStreamText('');
              }
              if (payload.item.payload.kind === 'thinking') {
                streamThoughtBufRef.current = '';
                setStreamThought('');
              }
              scheduleStreamFlush();
              break;
            }
            case 'tool_call_updated':
              setLiveTools((prev) => ({ ...prev, [payload.tool.id]: payload.tool }));
              window.requestAnimationFrame(() => followIfPinned(true));
              break;
            case 'usage_updated':
              setDetail((cur) =>
                cur
                  ? {
                      ...cur,
                      summary: {
                        ...cur.summary,
                        contextUsed: payload.used,
                        contextLimit: payload.limit,
                      },
                    }
                  : cur
              );
              break;
            case 'config_options_updated':
              setDetail((cur) => (cur ? { ...cur, configOptions: payload.options } : cur));
              break;
            case 'slash_commands_updated':
              setDetail((cur) => (cur ? { ...cur, slashCommands: payload.commands } : cur));
              break;
            case 'queue_updated':
              setDetail((cur) => {
                if (!cur) return cur;
                const next = { ...cur, queuedMessages: payload.queued_messages };
                storeCached(next);
                return next;
              });
              break;
            case 'session_status_changed': {
              const targetSid = event.sessionId ?? activeIdRef.current;
              let becameIdleFromActive = false;
              setDetail((cur) => {
                if (!cur) return cur;
                if (
                  (cur.summary.status === 'running' || cur.summary.status === 'cancelling') &&
                  payload.status === 'idle'
                ) {
                  becameIdleFromActive = true;
                }
                return {
                  ...cur,
                  summary: {
                    ...cur.summary,
                    status: payload.status,
                    title: payload.title ?? cur.summary.title,
                  },
                };
              });
              setProjects((prev) =>
                prev.map((g) => ({
                  ...g,
                  sessions: g.sessions.map((s) =>
                    s.id === event.sessionId
                      ? { ...s, status: payload.status, title: payload.title ?? s.title }
                      : s
                  ),
                }))
              );
              if (payload.status === 'idle' || payload.status === 'error') {
                setSending(false);
                finishTurnStream();
                if (becameIdleFromActive && targetSid && targetSid === activeIdRef.current) {
                  const cachedEntry = getCached(targetSid);
                  api
                    .getSession(targetSid, cachedEntry?.etag ?? null)
                    .then((res) => {
                      if (res.notModified || activeIdRef.current !== targetSid) return;
                      storeCached(res.detail, res.etag);
                      setDetail((cur) =>
                        cur
                          ? {
                              ...res.detail,
                              configOptions: res.detail.configOptions.length
                                ? res.detail.configOptions
                                : cur.configOptions,
                            }
                          : res.detail
                      );
                      setApprovals(res.detail.pendingApprovals ?? []);
                      if (res.detail.latestSeq > lastSeqRef.current) {
                        lastSeqRef.current = res.detail.latestSeq;
                      }
                    })
                    .catch(() => undefined);
                }
              }
              break;
            }
            case 'approval_requested':
              setApprovals((prev) =>
                prev.some((a) => a.requestId === payload.approval.requestId)
                  ? prev
                  : [...prev, payload.approval]
              );
              if (soundEnabledRef.current) playSoftChime();
              triggerNativeHaptic('warning');
              sendNativeNotification(
                payload.approval.isQuestion ? 'Antigravity đang hỏi ý kiến' : 'Cần duyệt thao tác',
                payload.approval.title
              );
              window.requestAnimationFrame(() => followIfPinned(true));
              break;
            case 'approval_resolved':
              setApprovals((prev) => prev.filter((a) => a.requestId !== payload.request_id));
              break;
            case 'turn_finished': {
              setSending(false);
              finishTurnStream();
              const finishedSid = event.sessionId ?? activeIdRef.current;
              if (finishedSid && finishedSid === activeIdRef.current) {
                const cachedEntry = getCached(finishedSid);
                api
                  .getSession(finishedSid, cachedEntry?.etag ?? null)
                  .then((res) => {
                    if (res.notModified || activeIdRef.current !== finishedSid) return;
                    storeCached(res.detail, res.etag);
                    setDetail((cur) =>
                      cur
                        ? {
                            ...res.detail,
                            configOptions: res.detail.configOptions.length
                              ? res.detail.configOptions
                              : cur.configOptions,
                          }
                        : res.detail
                    );
                    setApprovals(res.detail.pendingApprovals ?? []);
                    if (res.detail.latestSeq > lastSeqRef.current) {
                      lastSeqRef.current = res.detail.latestSeq;
                    }
                  })
                  .catch(() => undefined);
              }
              if (soundEnabledRef.current) playSoftChime();
              triggerNativeHaptic('success');
              sendNativeNotification('Antigravity đã hoàn tất', 'Lượt xử lý hiện tại đã xong.');
              break;
            }
            case 'error':
              setSending(false);
              showToast(payload.message);
              break;
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        clearHeartbeat();
        setWsConnected(false);
        if (connectedOnceRef.current && !closed) {
          setWsDropped(true);
        }
        scheduleReconnect();
      };
    };

    const wakeReconnect = () => {
      if (closed || document.visibilityState === 'hidden') return;
      const cur = wsRef.current;
      if (!cur || cur.readyState === WebSocket.CLOSED) {
        backoffAttemptRef.current = 0;
        connect();
      } else if (cur.readyState === WebSocket.OPEN) {
        // Detect silently dropped mobile NAT/lock-screen sockets within 3 seconds
        probeLiveness(3000);
      }
    };

    reconnectNowRef.current = () => {
      if (closed) return;
      backoffAttemptRef.current = 0;
      const cur = wsRef.current;
      if (cur && cur.readyState !== WebSocket.CLOSED) {
        try {
          cur.close();
        } catch {
          // ignore
        }
      }
      connect();
    };

    window.addEventListener('online', wakeReconnect);
    document.addEventListener('visibilitychange', wakeReconnect);
    connect();

    return () => {
      closed = true;
      reconnectNowRef.current = null;
      clearHeartbeat();
      window.removeEventListener('online', wakeReconnect);
      document.removeEventListener('visibilitychange', wakeReconnect);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [
    authenticated,
    getCached,
    storeCached,
    refreshProjects,
    followIfPinned,
    setProjects,
    setDetail,
    setApprovals,
    setSending,
    showToast,
    scheduleStreamFlush,
    finishTurnStream,
    resetStreamState,
  ]);

  const reconnectNow = useCallback(() => {
    reconnectNowRef.current?.();
  }, []);

  return {
    wsConnected,
    wsDropped,
    streamText,
    streamThought,
    liveTools,
    sendWs,
    setLastSeq,
    resetStreamState,
    reconnectNow,
  };
}
