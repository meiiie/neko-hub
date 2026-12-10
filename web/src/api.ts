import type {
  ApprovalGate,
  BusMessage,
  ButlerConfig,
  ButlerRecipe,
  ButlerStatusResponse,
  ConfigOption,
  CreateSessionPayload,
  CustomizationsResponse,
  FleetPeerTestResponse,
  FleetProjectsResponse,
  FleetStatusResponse,
  HubHealthResponse,
  HubSettings,
  PeerNodeConfig,
  ProjectGroup,
  ProviderAccount,
  ProviderKind,
  SavedAntigravityAccount,
  SavedPrompt,
  SessionDetail,
  SessionSummary,
  UsageSummaryResponse,
  WorktreeMode,
  WorkspaceFileEntry,
  WorkspaceGitInfo,
} from './types';

import { withBasePath } from './lib/basePath';

function nodeApiBase(nodeId?: string | null): string {
  if (!nodeId || nodeId === 'self') return '/api';
  return `/api/nodes/${encodeURIComponent(nodeId)}`;
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(withBasePath(url), {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  if (res.status === 401) {
    throw new Error('UNAUTHORIZED');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (typeof data.error === 'string' && data.error.trim()) {
      throw new Error(data.error);
    }
    if (res.status === 413) {
      throw new Error('HTTP_413');
    }
    if (res.status === 403) {
      throw new Error('HTTP_403');
    }
    throw new Error(`HTTP ${res.status}`);
  }
  return data as T;
}

export type SessionFetchResult =
  | { notModified: true; etag: string | null }
  | { notModified: false; detail: SessionDetail; etag: string | null };

export interface PairInfoResponse {
  token: string;
  bindAddr?: string;
  lanOrigin?: string | null;
  publicOrigin?: string | null;
  isLoopbackOnly?: boolean;
}

export interface ConnectedIosDevice {
  udid: string;
  name: string;
  iosVersion: string | null;
  productType: string | null;
  connectionType: string;
  paired: boolean;
  developerMode: boolean | null;
  installedVersion: string | null;
}

export interface LocalIpaInfo {
  path: string;
  fileName: string;
  sizeBytes: number;
  sha256Short: string;
  updatedAt: string | null;
}

export interface TwoFactorTrustedNumber {
  id: number;
  numberWithDialCode: string;
  lastTwoDigits: string;
  pushMode: string;
}

export interface TwoFactorPromptView {
  sms: boolean;
  unknown: boolean;
  lastError: string | null;
  selectedNumberId: number | null;
  numbers: TwoFactorTrustedNumber[];
}

export interface InstallStepView {
  id: string;
  label: string;
  status: 'todo' | 'running' | 'waiting' | 'done' | 'error';
  detail: string | null;
}

export interface SavedAppleAccount {
  email: string;
  displayName: string | null;
  savedAt: string;
  lastSignedAt: string | null;
}

export interface IosInstallJobSnapshot {
  kind?: 'install' | 'login';
  phase: 'idle' | 'authenticating' | 'waiting_2fa' | 'provisioning' | 'signing' | 'installing' | 'done' | 'error';
  progressPct: number;
  message: string;
  deviceUdid: string | null;
  deviceName: string | null;
  installedVersion: string | null;
  devmodeNeedsManualToggle: boolean;
  steps: InstallStepView[];
  twoFactor: TwoFactorPromptView | null;
  errorCode?: string | null;
  error: string | null;
  errorHint?: string | null;
  errorDetail?: string | null;
  updatedAt: string;
}

export interface LocalFilePreviewResponse {
  path: string;
  fileName: string;
  ext: string;
  kind: 'markdown' | 'code' | 'image' | 'video' | 'audio' | 'pdf' | 'binary';
  language: string;
  mime: string;
  sizeBytes: number;
  text: string | null;
  truncated: boolean;
  streamUrl: string;
  startLine: number | null;
  endLine: number | null;
}

export interface WorkspaceExecResponse {
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
  durationMs: number;
  cwd: string;
}

export interface IosInstallerStatusResponse {
  usbmuxdAvailable: boolean;
  devices: ConnectedIosDevice[];
  ipa: LocalIpaInfo | null;
  job: IosInstallJobSnapshot;
  savedAccount: SavedAppleAccount | null;
}

export interface DesktopBridgeStatusResponse {
  installed: boolean;
  enabled: boolean;
  running: boolean;
  hasAgentApi: boolean;
  hasConversationService: boolean;
  hooksInstalled: boolean;
  cdpReady: boolean;
  cdpPort: number | null;
  cdpTargetTitle: string | null;
  shortcutPath: string | null;
  pid: number | null;
  port: number | null;
  startedAt: string | null;
  sidecarPath: string | null;
  lastError: string | null;
}

export const api = {
  authStatus: () => apiFetch<{ authenticated: boolean }>('/api/auth/status'),
  pairInfo: () => apiFetch<PairInfoResponse>('/api/auth/pair-info'),
  desktopBridgeStatus: () =>
    apiFetch<DesktopBridgeStatusResponse>('/api/desktop-bridge/status'),
  installDesktopBridge: () =>
    apiFetch<{ ok: boolean; status: DesktopBridgeStatusResponse }>('/api/desktop-bridge/install', {
      method: 'POST',
    }),
  uninstallDesktopBridge: () =>
    apiFetch<{ ok: boolean; status: DesktopBridgeStatusResponse }>(
      '/api/desktop-bridge/uninstall',
      { method: 'POST' }
    ),
  createDesktopCdpShortcut: () =>
    apiFetch<{ ok: boolean; shortcutPath: string; status: DesktopBridgeStatusResponse }>(
      '/api/desktop-bridge/create-cdp-shortcut',
      { method: 'POST' }
    ),
  iosStatus: () => apiFetch<IosInstallerStatusResponse>('/api/ios/status'),
  iosAccountLogin: (payload: { appleId: string; password: string }) =>
    apiFetch<{ ok: boolean; job: IosInstallJobSnapshot }>('/api/ios/account/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  iosAccountLogout: () =>
    apiFetch<{ ok: boolean; savedAccount: null }>('/api/ios/account', {
      method: 'DELETE',
    }),
  iosRevealDevMode: (udid: string) =>
    apiFetch<{ ok: boolean; enabled: boolean; message: string }>('/api/ios/devmode/reveal', {
      method: 'POST',
      body: JSON.stringify({ udid }),
    }),
  iosUploadIpa: async (file: File): Promise<{ ok: boolean; ipa: LocalIpaInfo | null }> => {
    const form = new FormData();
    form.append('file', file, file.name);
    const res = await fetch(withBasePath('/api/ios/upload-ipa'), {
      method: 'POST',
      credentials: 'include',
      body: form,
    });
    if (res.status === 401) throw new Error('UNAUTHORIZED');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(typeof data.error === 'string' ? data.error : `HTTP ${res.status}`);
    }
    return data as { ok: boolean; ipa: LocalIpaInfo | null };
  },
  iosFetchGithubIpa: (repo?: string) =>
    apiFetch<{ ok: boolean; runId?: number; ipa: LocalIpaInfo | null }>('/api/ios/fetch-github-ipa', {
      method: 'POST',
      body: JSON.stringify({ repo: repo?.trim() || undefined }),
    }),
  iosInstallStart: (payload: {
    udid: string;
    appleId?: string;
    password?: string;
    useSavedAccount?: boolean;
    rememberAccount?: boolean;
    ipaPath?: string;
  }) =>
    apiFetch<{ ok: boolean; job: IosInstallJobSnapshot }>('/api/ios/install/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  iosInstall2fa: (payload: {
    action: 'submit' | 'resend' | 'send_devices' | 'send_sms' | 'abort';
    code?: string;
    numberId?: number;
  }) =>
    apiFetch<{ ok: boolean }>('/api/ios/install/2fa', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  iosInstallReset: () =>
    apiFetch<{ ok: boolean; job: IosInstallJobSnapshot }>('/api/ios/install/reset', {
      method: 'POST',
    }),
  pair: (token: string) =>
    apiFetch<{ ok: boolean }>('/api/auth/pair', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
  health: () => apiFetch<HubHealthResponse>('/api/health'),
  listProjects: () => apiFetch<{ projects: ProjectGroup[] }>('/api/projects'),
  pinProject: (path: string) =>
    apiFetch<{ project: ProjectGroup }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ path }),
    }),
  unpinProject: (key: string) =>
    apiFetch<{ ok: boolean }>(`/api/projects/${encodeURIComponent(key)}`, {
      method: 'DELETE',
    }),
  customizations: () => apiFetch<CustomizationsResponse>('/api/customizations'),
  usage: (refresh = false) =>
    apiFetch<UsageSummaryResponse>(refresh ? '/api/usage?refresh=true' : '/api/usage'),
  getSettings: () => apiFetch<HubSettings>('/api/settings'),
  updateSettings: (settings: HubSettings) =>
    apiFetch<HubSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
  listPrompts: () => apiFetch<{ prompts: SavedPrompt[] }>('/api/prompts'),
  createPrompt: (payload: { title?: string; content: string; pinned?: boolean }) =>
    apiFetch<{ prompt: SavedPrompt }>('/api/prompts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePrompt: (
    id: string,
    payload: { title?: string; content?: string; pinned?: boolean }
  ) =>
    apiFetch<{ prompt: SavedPrompt }>(`/api/prompts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  recordPromptUsage: (id: string) =>
    apiFetch<{ prompt: SavedPrompt }>(`/api/prompts/${encodeURIComponent(id)}/use`, {
      method: 'POST',
    }),
  deletePrompt: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/prompts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  workspaceFiles: (cwd: string, q: string, signal?: AbortSignal, nodeId?: string) =>
    apiFetch<{ files: WorkspaceFileEntry[] }>(
      `${nodeApiBase(nodeId)}/workspace/files?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(q)}`,
      { signal }
    ),
  workspaceGit: (cwd: string, nodeId?: string) =>
    apiFetch<WorkspaceGitInfo>(
      `${nodeApiBase(nodeId)}/workspace/git?cwd=${encodeURIComponent(cwd)}`
    ),
  workspaceExec: (cwd: string, command: string, timeoutSecs = 20, nodeId?: string) =>
    apiFetch<WorkspaceExecResponse>(`${nodeApiBase(nodeId)}/workspace/exec`, {
      method: 'POST',
      body: JSON.stringify({ cwd, command, timeoutSecs }),
    }),
  filePreview: (path: string, nodeId?: string) =>
    apiFetch<LocalFilePreviewResponse>(
      `${nodeApiBase(nodeId)}/files/preview?path=${encodeURIComponent(path)}`
    ),
  sync: () => apiFetch<{ projects: ProjectGroup[] }>('/api/sync', { method: 'POST' }),
  createSession: (payload: CreateSessionPayload, nodeId?: string) =>
    apiFetch<{ session: SessionSummary }>(`${nodeApiBase(nodeId)}/sessions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getSession: async (
    id: string,
    ifNoneMatch?: string | null,
    nodeId?: string
  ): Promise<SessionFetchResult> => {
    const headers: Record<string, string> = {};
    if (ifNoneMatch) headers['If-None-Match'] = ifNoneMatch;
    const res = await fetch(
      withBasePath(`${nodeApiBase(nodeId)}/sessions/${encodeURIComponent(id)}`),
      {
      credentials: 'include',
      headers,
    });
    if (res.status === 401) {
      throw new Error('UNAUTHORIZED');
    }
    const etag = res.headers.get('etag') ?? ifNoneMatch ?? null;
    if (res.status === 304) {
      return { notModified: true, etag };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(typeof data.error === 'string' ? data.error : `HTTP ${res.status}`);
    }
    return { notModified: false, detail: data as SessionDetail, etag };
  },
  attachSession: (id: string, nodeId?: string) =>
    apiFetch<{ configOptions: ConfigOption[] }>(
      `${nodeApiBase(nodeId)}/sessions/${encodeURIComponent(id)}/attach`,
      { method: 'POST' }
    ),
  sendPrompt: (
    id: string,
    text: string,
    images: { mimeType: string; dataBase64: string }[] = [],
    nodeId?: string
  ) =>
    apiFetch<{ ok: boolean; queued?: boolean; queuedMessages?: import('./types').QueuedMessage[] }>(
      `${nodeApiBase(nodeId)}/sessions/${encodeURIComponent(id)}/prompt`,
      {
        method: 'POST',
        body: JSON.stringify({ text, images }),
      }
    ),
  updateQueuedMessage: (id: string, qid: string, text: string, nodeId?: string) =>
    apiFetch<{ ok: boolean; queuedMessages: import('./types').QueuedMessage[] }>(
      `${nodeApiBase(nodeId)}/sessions/${encodeURIComponent(id)}/queue/${encodeURIComponent(qid)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ text }),
      }
    ),
  deleteQueuedMessage: (id: string, qid: string, nodeId?: string) =>
    apiFetch<{ ok: boolean; queuedMessages: import('./types').QueuedMessage[] }>(
      `${nodeApiBase(nodeId)}/sessions/${encodeURIComponent(id)}/queue/${encodeURIComponent(qid)}`,
      {
        method: 'DELETE',
      }
    ),
  sendQueuedNow: (id: string, qid: string, nodeId?: string) =>
    apiFetch<{ ok: boolean; queuedMessages: import('./types').QueuedMessage[] }>(
      `${nodeApiBase(nodeId)}/sessions/${encodeURIComponent(id)}/queue/${encodeURIComponent(qid)}/send-now`,
      {
        method: 'POST',
      }
    ),
  moveQueuedMessage: (id: string, qid: string, direction: 'up' | 'down', nodeId?: string) =>
    apiFetch<{ ok: boolean; queuedMessages: import('./types').QueuedMessage[] }>(
      `${nodeApiBase(nodeId)}/sessions/${encodeURIComponent(id)}/queue/${encodeURIComponent(qid)}/move`,
      {
        method: 'POST',
        body: JSON.stringify({ direction }),
      }
    ),
  cancelTurn: (id: string, nodeId?: string) =>
    apiFetch<{ ok: boolean }>(`${nodeApiBase(nodeId)}/sessions/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    }),
  setConfig: (id: string, configId: string, value: string, nodeId?: string) =>
    apiFetch<{ configOptions: ConfigOption[] }>(
      `${nodeApiBase(nodeId)}/sessions/${encodeURIComponent(id)}/config`,
      {
        method: 'POST',
        body: JSON.stringify({ configId, value }),
      }
    ),
  respondApproval: (
    requestId: string,
    optionId: string | null,
    cancelled = false,
    nodeId?: string
  ) =>
    apiFetch<{ ok: boolean }>(`${nodeApiBase(nodeId)}/approvals/${encodeURIComponent(requestId)}`, {
      method: 'POST',
      body: JSON.stringify({ optionId, cancelled }),
    }),
  fleetStatus: () => apiFetch<FleetStatusResponse>('/api/fleet/status'),
  fleetProjects: () => apiFetch<FleetProjectsResponse>('/api/fleet/projects'),
  fleetTestPeer: (payload: { pairUrl?: string; origin?: string; token?: string }) =>
    apiFetch<FleetPeerTestResponse>('/api/fleet/peers/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  fleetAddPeer: (payload: {
    pairUrl?: string;
    origin?: string;
    token?: string;
    label?: string;
    machineGroup?: string;
    accountEmail?: string;
    accentHex?: string;
  }) =>
    apiFetch<{ ok: boolean; peer: PeerNodeConfig }>('/api/fleet/peers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  fleetDeletePeer: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/fleet/peers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  listAccounts: () =>
    apiFetch<{ accounts: SavedAntigravityAccount[]; keyringPresent: boolean }>('/api/accounts'),
  snapshotAccount: (payload: { label: string; email?: string }) =>
    apiFetch<{ ok: boolean; account: SavedAntigravityAccount }>('/api/accounts/snapshot', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  activateAccount: (id: string) =>
    apiFetch<{ ok: boolean; message: string }>(`/api/accounts/${encodeURIComponent(id)}/activate`, {
      method: 'POST',
    }),
  deleteAccount: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  listProviderAccounts: (provider?: ProviderKind) =>
    apiFetch<{ accounts: ProviderAccount[]; nekoProfiles: string[] }>(
      provider ? `/api/provider-accounts?provider=${encodeURIComponent(provider)}` : '/api/provider-accounts'
    ),
  createProviderAccount: (payload: {
    provider: ProviderKind;
    label: string;
    email?: string;
    profileDir?: string;
    profileName?: string;
    activate?: boolean;
  }) =>
    apiFetch<{ ok: boolean; account: ProviderAccount; loginCommand: string }>(
      '/api/provider-accounts',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  activateProviderAccount: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/provider-accounts/${encodeURIComponent(id)}/activate`, {
      method: 'POST',
    }),
  deleteProviderAccount: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/provider-accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  busSessions: () => apiFetch<{ sessions: SessionSummary[] }>('/api/bus/sessions'),
  busMessages: () => apiFetch<{ messages: BusMessage[] }>('/api/bus/messages'),
  busSpawn: (payload: {
    cwd: string;
    targetNodeId?: string;
    provider?: ProviderKind;
    accountId?: string;
    model?: string;
    worktreeMode?: WorktreeMode;
    parentSessionId?: string;
    roleLabel?: string;
    prompt: string;
  }) =>
    apiFetch<{ ok: boolean; session: SessionSummary }>('/api/bus/spawn', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  busSend: (payload: { fromSessionId?: string; toSessionId: string; text: string; kind?: string }) =>
    apiFetch<{ ok: boolean; message: BusMessage }>('/api/bus/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listGates: () => apiFetch<{ gates: ApprovalGate[] }>('/api/gates'),
  approveGate: (id: string, note?: string) =>
    apiFetch<{ ok: boolean; gate: ApprovalGate; message: string }>(
      `/api/gates/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({ note }),
      }
    ),
  rejectGate: (id: string, payload?: { note?: string; discardWorktree?: boolean }) =>
    apiFetch<{ ok: boolean; gate: ApprovalGate }>(
      `/api/gates/${encodeURIComponent(id)}/reject`,
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      }
    ),
  getButler: () => apiFetch<ButlerStatusResponse>('/api/butler'),
  updateButler: (cfg: ButlerConfig) =>
    apiFetch<{ ok: boolean; config: ButlerConfig }>('/api/butler', {
      method: 'PUT',
      body: JSON.stringify(cfg),
    }),
  sendButlerMessage: (payload: {
    text: string;
    cwd?: string;
    resetSession?: boolean;
    images?: { dataBase64: string; mimeType: string; name?: string }[];
  }) =>
    apiFetch<{ ok: boolean; session: SessionSummary }>('/api/butler/message', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  dismissButlerPing: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/butler/pings/${encodeURIComponent(id)}/dismiss`, {
      method: 'POST',
    }),
  dismissAllButlerPings: () =>
    apiFetch<{ ok: boolean; dismissed: number }>('/api/butler/pings/dismiss-all', {
      method: 'POST',
    }),
  appendButlerMemory: (note: string) =>
    apiFetch<{ ok: boolean; config: ButlerConfig }>('/api/butler/memory/append', {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),
  createButlerRecipe: (payload: {
    title: string;
    instruction: string;
    intervalMins: number;
    enabled?: boolean;
    targetNodeId?: string;
  }) =>
    apiFetch<{ ok: boolean; recipe: ButlerRecipe }>('/api/butler/recipes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateButlerRecipe: (
    id: string,
    payload: {
      title: string;
      instruction: string;
      intervalMins: number;
      enabled: boolean;
      targetNodeId?: string;
    }
  ) =>
    apiFetch<{ ok: boolean; recipe: ButlerRecipe }>(
      `/api/butler/recipes/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),
  deleteButlerRecipe: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/butler/recipes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  runButlerRecipeNow: (id: string) =>
    apiFetch<{ ok: boolean; session: SessionSummary }>(
      `/api/butler/recipes/${encodeURIComponent(id)}/run`,
      { method: 'POST' }
    ),
  cloudStatus: () =>
    apiFetch<{
      connected: boolean;
      relayUrl: string | null;
      deviceId: string | null;
      deviceName: string | null;
      pairing: {
        code: string;
        verificationUrl: string;
        relayUrl: string;
        status: 'pending' | 'approved' | 'expired' | 'error';
        deviceId: string | null;
        deviceName: string | null;
        error: string | null;
        expiresAtMs: number;
      } | null;
    }>('/api/cloud/status'),
  cloudStartPairQr: (payload?: { relayUrl?: string; deviceName?: string }) =>
    apiFetch<{
      ok: boolean;
      pairing: {
        code: string;
        verificationUrl: string;
        relayUrl: string;
        status: 'pending' | 'approved' | 'expired' | 'error';
        deviceId: string | null;
        deviceName: string | null;
        error: string | null;
        expiresAtMs: number;
      };
    }>('/api/cloud/pair-qr', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  testNotifications: () =>
    apiFetch<{
      results: { channel: string; ok: boolean; detail: string }[];
    }>('/api/notifications/test', { method: 'POST' }),
  checkUpdate: () =>
    apiFetch<{
      currentVersion: string;
      latestVersion: string;
      updateAvailable: boolean;
      releaseUrl: string;
      installerUrl: string;
      sha256SumsUrl: string;
      supported: boolean;
    }>('/api/update'),
  applyUpdate: () =>
    apiFetch<{
      ok: boolean;
      version: string;
      sha256: string;
      shaVerified: boolean;
    }>('/api/update/apply', { method: 'POST' }),
};
