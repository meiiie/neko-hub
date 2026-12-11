export type ProviderKind = 'antigravity' | 'claude_code' | 'codex' | 'open_code' | 'neko_core';
export type SessionOrigin =
  | 'antigravity_app'
  | 'antigravity_cli'
  | 'antigravity_acp'
  | 'claude_code'
  | 'codex'
  | 'open_code'
  | 'neko_core';
export type RunStatus = 'idle' | 'running' | 'needs_approval' | 'cancelling' | 'error';

export type BackgroundTaskKind = 'timer' | 'command' | 'daemon' | 'subagent';

export interface BackgroundTaskInfo {
  id: string;
  kind: BackgroundTaskKind;
  label: string;
  startedAt: string;
  durationSecs?: number;
  expiresAt?: string;
  timerCondition?: string;
  agentName?: string;
  detail?: string;
}

export type WorktreeMode = 'auto' | 'isolated' | 'shared' | 'read_only';
export type ButlerAutonomyLevel = 'supervised' | 'auto_merge_local' | 'sandbox';

export interface SessionSummary {
  id: string;
  provider: ProviderKind;
  origin: SessionOrigin;
  title: string;
  preview: string;
  projectPath: string | null;
  projectKey: string;
  projectName: string;
  status: RunStatus;
  stepCount: number;
  updatedAt: string;
  model?: string;
  mode?: string;
  thoughtLevel?: string;
  contextUsed?: number;
  contextLimit?: number;
  resumable: boolean;
  isLiveAttached: boolean;
  hasBackgroundTasks?: boolean;
  backgroundTasks?: BackgroundTaskInfo[];
  accountId?: string;
  accountLabel?: string;
  worktreePath?: string;
  worktreeBranch?: string;
  parentSessionId?: string;
  roleLabel?: string;
  isButler?: boolean;
  /** Client-enriched owning Fleet node ('self' or peer node_...) for unified multi-device view */
  nodeId?: string;
  nodeLabel?: string;
}

export interface ProjectGroup {
  key: string;
  name: string;
  path: string | null;
  activeCount: number;
  sessionCount: number;
  sessions: SessionSummary[];
  /** Client-enriched owning Fleet node ('self' or peer node_...) */
  nodeId?: string;
  nodeLabel?: string;
  /** Original unprefixed project key on its owning node */
  rawKey?: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  thoughtTokens?: number;
}

export interface DiffStats {
  added: number;
  removed: number;
  isNewFile: boolean;
}

export interface ToolCallInfo {
  id: string;
  name: string;
  title?: string;
  kind?: string;
  status?: string;
  input?: unknown;
  output?: unknown;
  diffStats?: DiffStats;
}

export type TimelineItemKind =
  | { kind: 'user_message'; text: string; images?: string[] }
  | { kind: 'assistant_message'; text: string; model?: string; usage?: TokenUsage }
  | { kind: 'thinking'; text: string }
  | { kind: 'tool_call'; tool: ToolCallInfo }
  | { kind: 'tool_output'; toolCallId?: string; text: string; exitCode?: number }
  | { kind: 'notice'; level: 'info' | 'warning' | 'error'; text: string };

export interface TimelineItem {
  id: string;
  stepIndex: number;
  timestamp: string;
  payload: TimelineItemKind;
}

export interface ConfigChoice {
  value: string;
  name: string;
  description?: string;
}

export interface ConfigOption {
  id: string;
  name: string;
  category: string;
  currentValue: string;
  options: ConfigChoice[];
}

export interface SlashCommandInfo {
  name: string;
  description: string;
}

export interface ApprovalOption {
  optionId: string;
  label: string;
  kind?: string;
  warning?: string;
}

export interface ApprovalRequest {
  requestId: string;
  sessionId: string;
  toolCallId: string;
  title: string;
  command?: string;
  isQuestion: boolean;
  options: ApprovalOption[];
  createdAt: string;
}

export interface QueuedMessage {
  id: string;
  text: string;
  imageCount: number;
  createdAt: string;
}

export interface SessionDetail {
  summary: SessionSummary;
  items: TimelineItem[];
  configOptions: ConfigOption[];
  slashCommands: SlashCommandInfo[];
  pendingApprovals: ApprovalRequest[];
  queuedMessages?: QueuedMessage[];
  latestSeq: number;
}

export interface AvailableModelInfo {
  modelId: string;
  name: string;
}

export interface AccountTierInfo {
  id: string;
  name: string;
  upgradeUri?: string;
}

export interface ProviderStatusInfo {
  provider: ProviderKind;
  name: string;
  badge: string;
  available: boolean;
  version?: string;
  binaryPath?: string;
  supportsImages?: boolean;
  defaultModel?: string;
  models?: AvailableModelInfo[];
}

export interface PeerNodeConfig {
  id: string;
  label: string;
  origin: string;
  machineGroup?: string;
  accountEmail?: string;
  accentHex?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PeerNodeStatus {
  id: string;
  isSelf: boolean;
  label: string;
  origin: string;
  machineGroup?: string;
  accountEmail?: string;
  tierName?: string;
  accentHex?: string;
  online: boolean;
  latencyMs?: number;
  activeSessions: number;
  totalSessions: number;
  providers?: ProviderStatusInfo[];
  calls5h?: number;
  quota5hPct?: number;
  quota7dPct?: number;
  error?: string;
}

export interface FleetStatusResponse {
  selfNode: PeerNodeStatus;
  peers: PeerNodeStatus[];
}

export interface FleetNodeProjects {
  nodeId: string;
  label: string;
  isSelf: boolean;
  online: boolean;
  origin: string;
  hostname?: string;
  latencyMs?: number;
  error?: string;
  projects: ProjectGroup[];
  providers?: ProviderStatusInfo[];
  defaultConfigOptions?: ConfigOption[];
  availableModels?: AvailableModelInfo[];
}

export interface FleetProjectsResponse {
  nodes: FleetNodeProjects[];
}

export interface FleetPeerTestResponse {
  ok: boolean;
  origin: string;
  hostname: string;
  label: string;
  latencyMs: number;
  activeSessions: number;
  totalSessions: number;
  providers?: ProviderStatusInfo[];
}

export interface SavedAntigravityAccount {
  id: string;
  label: string;
  email?: string;
  tierName?: string;
  active: boolean;
  savedAt: string;
}

export interface ProviderAccount {
  id: string;
  provider: ProviderKind;
  label: string;
  email?: string;
  profileDir?: string;
  profileName?: string;
  active: boolean;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BusMessage {
  id: string;
  fromSessionId: string;
  fromLabel: string;
  fromProvider: ProviderKind;
  toSessionId: string;
  toLabel: string;
  toProvider: ProviderKind;
  kind: string;
  text: string;
  hopCount: number;
  status: string;
  createdAt: string;
  replyText?: string;
  answeredAt?: string;
}

export interface GateDiffSummary {
  filesChanged: number;
  insertions: number;
  deletions: number;
  files?: string[];
}

export interface ApprovalGate {
  id: string;
  sessionId: string;
  workerSessionId?: string;
  title: string;
  summary: string;
  worktreePath?: string;
  branchName?: string;
  baseRepoPath?: string;
  diffSummary?: GateDiffSummary;
  checksSummary?: string;
  status: 'pending' | 'approved' | 'merged' | 'rejected' | 'discarded' | string;
  createdAt: string;
  resolvedAt?: string;
  resolutionNote?: string;
}

export interface ButlerPing {
  id: string;
  kind: 'worker_done' | 'needs_approval' | 'worker_error' | 'recipe_run' | 'briefing' | string;
  priority: 'urgent' | 'normal' | 'info' | string;
  title: string;
  body: string;
  sessionId?: string;
  gateId?: string;
  suggestedPrompt?: string;
  dismissed: boolean;
  createdAt: string;
}

export interface ButlerRecipe {
  id: string;
  title: string;
  instruction: string;
  intervalMins: number;
  enabled: boolean;
  targetNodeId?: string;
  lastRunAt?: string;
  nextRunAt?: string;
  lastStatus?: string;
  createdAt: string;
}

export interface ButlerConfig {
  enabled: boolean;
  provider: ProviderKind;
  accountId?: string;
  model?: string;
  thoughtLevel?: string;
  autonomyLevel: ButlerAutonomyLevel;
  worktreePolicy: WorktreeMode;
  maxCrossHops: number;
  maxParallelWorkers: number;
  instructionsMd: string;
  memoryMd: string;
  proactivePings: boolean;
  butlerSessionId?: string;
  defaultCwd?: string;
}

export interface ButlerStatusResponse {
  config: ButlerConfig;
  butlerSession?: SessionSummary;
  recentButlerSessions?: SessionSummary[];
  workers: SessionSummary[];
  pendingGates: ApprovalGate[];
  recentGates: ApprovalGate[];
  recentMessages: BusMessage[];
  pings: ButlerPing[];
  recipes: ButlerRecipe[];
  unreadPingsCount: number;
}

export interface HubHealthResponse {
  status: string;
  version: string;
  hostname: string;
  nodeLabel?: string;
  accountEmail?: string;
  agyAvailable: boolean;
  agyVersion: string | null;
  activeSessions: number;
  totalSessions: number;
  uptimeSecs: number;
  userDisplayName?: string;
  cliProjectPath?: string;
  accountTier?: AccountTierInfo;
  availableModels?: AvailableModelInfo[];
  defaultConfigOptions?: ConfigOption[];
  providers?: ProviderStatusInfo[];
}

export interface WorkspaceFileEntry {
  path: string;
  relativePath: string;
  name: string;
  isDir: boolean;
}

export interface WorkspaceGitInfo {
  isGit: boolean;
  branch?: string;
  checkoutLabel: string;
}

export interface CustomizationSkill {
  name: string;
  description: string;
  source: string;
  path: string;
}

export interface CustomizationPlugin {
  name: string;
  id?: string;
  version?: string;
  enabled: boolean;
}

export interface CustomizationHook {
  group: string;
  event: string;
  command: string;
  matcher?: string;
}

export interface CustomizationMcpServer {
  name: string;
  toolCount: number;
  tools: string[];
}

export interface CustomizationsResponse {
  skills: CustomizationSkill[];
  plugins: CustomizationPlugin[];
  hooks: CustomizationHook[];
  mcpServers: CustomizationMcpServer[];
  globalRulesPreview?: string;
  globalRulesLines: number;
}

export interface UsagePoolSummary {
  poolId: string;
  label: string;
  calls5h: number;
  inputTokens5h: number;
  cachedTokens5h: number;
  outputTokens5h: number;
  calls7d: number;
  inputTokens7d: number;
  cachedTokens7d: number;
  outputTokens7d: number;
  quotaPct5h?: number;
  resetAt5h?: string;
  quotaPct7d?: number;
  resetAt7d?: string;
}

export interface ModelUsageBucket {
  modelKey: string;
  displayName: string;
  poolId: string;
  calls5h: number;
  inputTokens5h: number;
  cachedTokens5h: number;
  outputTokens5h: number;
  calls7d: number;
  inputTokens7d: number;
  cachedTokens7d: number;
  outputTokens7d: number;
  cachedQuotaPct?: number;
  quotaResetAt?: string;
}

export interface UsageSummaryResponse {
  planName?: string;
  planTier?: string;
  availableCredits?: number;
  cloudQuotaAvailable: boolean;
  totalCalls5h: number;
  totalInput5h: number;
  totalCached5h: number;
  totalOutput5h: number;
  totalCalls7d: number;
  totalInput7d: number;
  totalCached7d: number;
  totalOutput7d: number;
  pools: UsagePoolSummary[];
  models: ModelUsageBucket[];
  computedAt: string;
}

export interface HubSettings {
  defaultMode: string;
  defaultModel?: string;
  defaultThoughtLevel?: string;
  theme: 'dark' | 'light';
  fontScale: 'compact' | 'default' | 'comfortable';
  locale?: 'vi' | 'en';
  enterToSend: boolean;
  autoExpandActive: boolean;
  showThoughtsByDefault: boolean;
  soundNotifications: boolean;
  deviceAlias?: string;
  greetingName?: string;
  notifyOnApproval?: boolean;
  notifyOnTurnDone?: boolean;
  notifyOnError?: boolean;
  ntfyTopicUrl?: string;
  telegramBotToken?: string;
  telegramChatId?: string;
  webhookUrl?: string;
}

export interface SavedPrompt {
  id: string;
  title: string;
  content: string;
  pinned: boolean;
  useCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSessionPayload {
  cwd: string;
  provider?: ProviderKind;
  accountId?: string;
  worktreeMode?: WorktreeMode;
  parentSessionId?: string;
  roleLabel?: string;
  isButler?: boolean;
  initialPrompt?: string;
  model?: string;
  thoughtLevel?: string;
  mode?: string;
  images?: { mimeType: string; dataBase64: string }[];
}

export type HubEventPayload =
  | { type: 'sessions_updated'; projects: ProjectGroup[] }
  | { type: 'account_changed'; reason: string; tier_name?: string | null }
  | { type: 'session_status_changed'; status: RunStatus; title?: string }
  | { type: 'assistant_delta'; text: string; is_thought: boolean }
  | { type: 'timeline_appended'; item: TimelineItem }
  | { type: 'tool_call_updated'; tool: ToolCallInfo }
  | { type: 'usage_updated'; used: number; limit: number }
  | { type: 'config_options_updated'; options: ConfigOption[] }
  | { type: 'slash_commands_updated'; commands: SlashCommandInfo[] }
  | { type: 'queue_updated'; queued_messages: QueuedMessage[] }
  | { type: 'approval_requested'; approval: ApprovalRequest }
  | { type: 'approval_resolved'; request_id: string; selected_option_id?: string; cancelled: boolean }
  | { type: 'turn_finished'; stop_reason: string; usage?: TokenUsage }
  | { type: 'error'; message: string }
  | { type: 'pong'; server_time: string };

export interface HubEvent {
  seq: number;
  sessionId?: string;
  timestamp: string;
  payload: HubEventPayload;
}

export interface PromptImageAttachment {
  mimeType: string;
  dataBase64: string;
}

export type ClientWsMessage =
  | { type: 'subscribe'; session_id: string; after_seq?: number }
  | { type: 'unsubscribe'; session_id: string }
  | { type: 'send_prompt'; session_id: string; text: string; images?: PromptImageAttachment[] }
  | { type: 'cancel_turn'; session_id: string }
  | { type: 'set_config_option'; session_id: string; config_id: string; value: string }
  | { type: 'respond_approval'; request_id: string; option_id?: string; cancelled?: boolean }
  | { type: 'ping' };
