interface NativeBridgeHost {
  platform: 'ios' | 'windows';
  version: string;
}

interface WebKitWindow extends Window {
  __GRAVITYHUB_NATIVE__?: NativeBridgeHost;
  __NEKOHUB_DESKTOP__?: NativeBridgeHost;
  ipc?: {
    postMessage: (message: string) => void;
  };
  webkit?: {
    messageHandlers?: {
      gravityHub?: {
        postMessage: (payload: Record<string, unknown>) => void;
      };
    };
  };
}

function postIosNative(payload: Record<string, unknown>): boolean {
  const w = window as unknown as WebKitWindow;
  const iosHandler = w.webkit?.messageHandlers?.gravityHub;
  if (!iosHandler) return false;
  try {
    iosHandler.postMessage(payload);
    return true;
  } catch {
    return false;
  }
}

function postDesktopNative(payload: Record<string, unknown>): boolean {
  const w = window as unknown as WebKitWindow;
  const desktopIpc = w.ipc?.postMessage;
  if (typeof desktopIpc !== 'function') return false;
  try {
    desktopIpc.call(w.ipc, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function postNative(payload: Record<string, unknown>): boolean {
  return postIosNative(payload);
}

export function isNativeIosApp(): boolean {
  if (typeof window === 'undefined') return false;
  return (window as unknown as WebKitWindow).__GRAVITYHUB_NATIVE__?.platform === 'ios';
}

export function isNativeDesktopApp(): boolean {
  if (typeof window === 'undefined') return false;
  return (window as unknown as WebKitWindow).__NEKOHUB_DESKTOP__?.platform === 'windows';
}

export function triggerNativeHaptic(
  kind: 'light' | 'medium' | 'success' | 'warning' | 'error' = 'light'
): void {
  postNative({ type: 'haptic', kind });
}

export function sendNativeNotification(
  title: string,
  body: string,
  force = false,
  opts?: { sessionId?: string | null; kind?: 'approval' | 'turn_done' | 'error' | 'info' }
): void {
  const sentNative = postNative({
    type: 'notify',
    title,
    body,
    force,
    sessionId: opts?.sessionId ?? undefined,
    kind: opts?.kind ?? 'info',
  });
  if (sentNative) return;
  if (
    isNativeDesktopApp() &&
    (force || document.visibilityState !== 'visible' || !document.hasFocus())
  ) {
    if (
      postDesktopNative({
        type: 'notify',
        title,
        body,
        sessionId: opts?.sessionId ?? undefined,
      })
    ) {
      return;
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  if (!force && document.visibilityState === 'visible') return;
  try {
    if (navigator.serviceWorker?.controller) {
      void navigator.serviceWorker.ready.then((reg) =>
        reg.showNotification(title, {
          body,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          tag: opts?.sessionId ? `nekohub-${opts.kind ?? 'info'}-${opts.sessionId}` : undefined,
          data: { sessionId: opts?.sessionId ?? null, kind: opts?.kind ?? 'info' },
        })
      );
    } else {
      new Notification(title, { body, icon: '/icon-192.png' });
    }
  } catch {
    // ignore browser notification errors
  }
}

export type WebNotifySupportState =
  | 'native-ios'
  | 'ios-needs-homescreen'
  | 'granted'
  | 'default'
  | 'denied'
  | 'unsupported';

export function getWebNotificationState(): WebNotifySupportState {
  if (isNativeIosApp()) return 'native-ios';
  if (typeof window === 'undefined') return 'unsupported';
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  if (isIos && !isStandalone) return 'ios-needs-homescreen';
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'default';
}

export async function requestWebNotificationPermission(): Promise<WebNotifySupportState> {
  if (isNativeIosApp()) return 'native-ios';
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    const res = await Notification.requestPermission();
    if (res === 'granted') return 'granted';
    if (res === 'denied') return 'denied';
    return 'default';
  } catch {
    return getWebNotificationState();
  }
}

export function syncNativeTheme(theme: 'dark' | 'light'): void {
  postIosNative({ type: 'theme', theme });
  postDesktopNative({ type: 'theme', theme });
}

export function openExternalNative(url: string): boolean {
  return postDesktopNative({ type: 'openExternal', url });
}

export function openNativeHostSwitcher(): boolean {
  return postNative({ type: 'openHostSwitcher' });
}

export async function copyTextUniversal(text: string): Promise<boolean> {
  if (postNative({ type: 'copyText', text })) {
    triggerNativeHaptic('light');
    return true;
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for HTTP LAN / restricted WebView contexts
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
