export const PROTOCOL_VERSION = 1 as const;

export type GatewayHealth = {
  ok?: boolean;
  gateway?: string;
  tunnel?: string;
  ollama?: boolean;
  models?: number;
  uptime_s?: number;
  clients_online?: number;
  /** Shared-gateway backend: local Ollama or the host-selected cloud provider. */
  backend?: "local" | "cloud";
  ready?: boolean;
  cloud?: { active?: boolean; configured?: boolean; kind?: string; model?: string; provider_id?: string; models?: number };
  /** Local gateway supervisor details, filled by the desktop gateway:health IPC. */
  gateway_base?: string;
  gateway_state?: GatewayLifecycleState;
  gateway_error?: string;
  gateway_last_error?: string;
  gateway_external?: boolean;
  gateway_ready?: boolean;
};

/** Explicit routing identity for a chat turn; never inferred from an empty key. */
export type TurnTargetKind = "local" | "cloud" | "remote";

export type GatewayModel = {
  name?: string;
  model?: string;
};

export type GatewayModelsResponse = {
  models?: GatewayModel[];
};

export type AdminModel = { name: string; size: number; loaded: boolean };
export type AdminModelsResponse = { models: AdminModel[] };
export type AdminModelActionResponse = { ok: boolean; model: string; status?: string; result?: unknown };

export type GatewayMessageRole = "system" | "user" | "assistant" | "tool";

export type GatewayToolCall = {
  id: string;
  type?: string;
  function: { name: string; arguments: string };
};

export type GatewayMessage = {
  role: GatewayMessageRole;
  content: string;
  /** assistant turns: the calls the model asked for. */
  tool_calls?: GatewayToolCall[];
  /** tool turns: which call this answers. */
  tool_call_id?: string;
  /** user turns: images the model should look at, as base64 payloads. */
  images?: Array<{ mime: string; data: string }>;
  /** tool turns: the tool name, for dialects that match by name. */
  name?: string;
};

export type GatewayError = {
  status?: number;
  code?: string;
  message?: string;
};

export type GatewayRequestError = GatewayError & {
  requestId?: string;
};

export type ChatToolCallDelta = {
  index?: number;
  id?: string;
  type?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
};

export type ChatUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  prompt_tokens_details?: {
    cached_tokens?: number;
    audio_tokens?: number;
  };
  completion_tokens_details?: {
    reasoning_tokens?: number;
    audio_tokens?: number;
    accepted_prediction_tokens?: number;
    rejected_prediction_tokens?: number;
  };
};

export type ChatDelta = {
  id?: string;
  model?: string;
  choices?: Array<{
    delta?: {
      role?: GatewayMessageRole;
      content?: string | null;
      /** Reasoning traces: DeepSeek spells it `reasoning_content`, others `reasoning`. */
      reasoning_content?: string | null;
      reasoning?: string | null;
      tool_calls?: ChatToolCallDelta[];
    };
    finish_reason?: string | null;
  }>;
  usage?: ChatUsage;
  error?: Pick<GatewayError, "message" | "code">;
};

export type AdminHistoryQuery = {
  limit?: number;
  days?: number;
};

export type AdminHistoryRecord = {
  t?: string;
  ip?: string;
  ua?: string;
  model?: string;
  model_requested?: string;
  provider?: string;
  path?: string;
  stream?: boolean;
  profile?: string;
  compat?: boolean;
  injected_notes?: string[];
  tools?: string[];
  tools_chars?: number;
  num_ctx?: number;
  options?: Record<string, unknown>;
  messages?: GatewayMessage[];
  message_count?: number;
  thinking?: string;
  reply?: string;
  prompt_tokens?: number;
  reply_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  elapsed_ms?: number;
  estimated?: boolean;
  status?: number;
  success?: boolean;
  error?: string;
};

export type AdminHistoryResponse = {
  count?: number;
  items?: AdminHistoryRecord[];
};

export type AdminStatusGateway = {
  version?: string;
  started?: string;
  uptime_s?: number;
  listen?: string;
};

export type AdminStatusOllama = {
  online?: boolean;
  version?: string;
  models?: string[];
  loaded?: string[];
};

export type AdminStatusClient = {
  ip?: string;
  ua?: string;
  first_seen?: string;
  last_seen?: string;
  online?: boolean;
  requests?: number;
  conversations?: number;
  last_model?: string;
  last_prompt?: string;
  last_reply?: string;
};

export type AdminStatusStats = {
  requests?: number;
  conversations?: number;
  conversations_total?: number;
  errors?: number;
  auth_fail?: number;
  started_at?: string;
  last_error?: string;
};

export type AdminStatus = {
  gateway?: AdminStatusGateway;
  ollama?: AdminStatusOllama;
  tunnel?: string;
  clients?: AdminStatusClient[];
  online?: number;
  stats?: AdminStatusStats;
  recent?: AdminHistoryRecord[];
};

export type AdminErrorRecord = {
  ts?: string;
  code?: string;
  status?: number;
  upstream_url?: string;
  message?: string;
};

export type AdminClientRecord = {
  ip?: string;
  ua?: string;
  first_seen?: string;
  last_seen?: string;
  online?: boolean;
  requests?: number;
  conversations?: number;
  last_model?: string;
  last_prompt?: string;
  last_reply?: string;
};

export type AdminClientsResponse = {
  clients?: AdminClientRecord[];
};

/**
 * The three upstream dialects Hymnix can speak. `anthropic` is the Messages API
 * Claude Code uses; `openclaw` is an OpenClaw gateway, which routes by agent.
 */
/** Every dialect the desktop can speak. `ollama` is the native /api/chat API. */
export type ProviderKind = "ollama" | "openai" | "anthropic" | "openclaw";

export type ProviderConfig = {
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** OpenClaw: gateway agent id (`main`, `research`). */
  agentId?: string;
  /** Anthropic: max_tokens for the turn. */
  maxTokens?: number;
  reasoningEffort?: string;
  /** OpenAI-compatible dialects: advertised function definitions. */
  tools?: unknown[];
};

export type ProviderProbeResult = {
  ok: boolean;
  kind: ProviderKind;
  latencyMs: number;
  models: string[];
  message: string;
};

export type ProviderApi = {
  probe: (config: ProviderConfig) => Promise<ProviderProbeResult>;
  models: (config: ProviderConfig) => Promise<{ ok: boolean; models: string[]; message: string }>;
};

export type StreamChatInput = {
  reasoningEffort?: string;
  requestId: string;
  /** local -> direct Ollama; cloud -> provider adapter; remote -> remote gateway. */
  target?: TurnTargetKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Omitted or "openai" keeps the original Chat Completions path. */
  kind?: ProviderKind;
  agentId?: string;
  maxTokens?: number;
  messages: GatewayMessage[];
  /** OpenAI-style tool definitions; the adapters forward them verbatim. */
  tools?: ChatToolSpec[];
  onDelta: (delta: ChatDelta) => void;
};

/** One advertised function: what the model may call when a turn needs it. */
export type ChatToolSpec = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type GatewayApi = {
  health: () => Promise<GatewayHealth>;
  models: (apiKey: string) => Promise<GatewayModelsResponse>;
  streamChat: (input: StreamChatInput) => Promise<void>;
  /** One non-streaming completion, used by delegated subagents. */
  complete: (input: { requestId?: string; target?: TurnTargetKind; baseUrl: string; apiKey?: string; model: string; kind?: string; agentId?: string; maxTokens?: number; system?: string; prompt?: string; messages?: { role: string; content: string }[] }) => Promise<{ ok: boolean; text?: string; error?: string }>;
  /** Stop one delegated completion by the requestId it was started with. */
  completeCancel: (requestId: string) => void;
  cancelChat: (requestId: string) => void;
  adminStatus?: (adminKey: string) => Promise<AdminStatus>;
  adminErrors?: (adminKey: string, limit?: number) => Promise<AdminErrorRecord[]>;
  adminClients?: (adminKey: string) => Promise<AdminClientsResponse>;
  modelsAdmin?: (adminKey: string) => Promise<AdminModelsResponse>;
  pullModel?: (adminKey: string, model: string) => Promise<AdminModelActionResponse>;
  deleteModel?: (adminKey: string, model: string) => Promise<AdminModelActionResponse>;
  startModel?: (adminKey: string, model: string) => Promise<AdminModelActionResponse>;
  stopModel?: (adminKey: string, model: string) => Promise<AdminModelActionResponse>;
};

export type WorkspaceRoot = {
  selected: boolean;
  path: string | null;
  /** The root the tools use when nothing was chosen: the process working directory. */
  effective?: string | null;
};

export type FileEntry = {
  name: string;
  rel: string;
  isDir: boolean;
  size: number;
  mtime: number;
  ext: string;
};

export type FileTreeRequest = {
  path?: string;
  depth?: number;
  limit?: number;
};

export type FileSearchRequest = {
  query: string;
  path?: string;
  include?: string;
  limit?: number;
};

export type FileReadRequest = {
  path: string;
  start?: number;
  lines?: number;
};

export type FileTreeResponse = {
  ok: boolean;
  results: FileEntry[];
  count: number;
};

export type FileSearchResult = {
  rel: string;
  line: number;
  text: string;
};

export type FileSearchResponse = {
  ok: boolean;
  results: FileSearchResult[];
  count: number;
};

export type FileReadResponse = {
  ok: boolean;
  path: string;
  start: number;
  end: number;
  total: number;
  text: string;
};

export type WorkspaceApi = {
  choose: () => Promise<WorkspaceRoot | null>;
  current: () => Promise<WorkspaceRoot | null>;
  /** Pick a folder for the download cache without touching the workspace root. */
  chooseCacheDir: () => Promise<{ selected: boolean; path: string }>;
  /** The workspace's own instruction files, already read and bounded. */
  instructions: () => Promise<ProjectInstructionsResponse>;
};

export type ProjectInstructionsResponse = {
  ok: boolean;
  root: string;
  files: Array<{ path: string; text: string }>;
  dropped: string[];
  truncated: boolean;
};

export type FileStatResponse = { ok: boolean; path: string; absolute: string; isDir: boolean; size: number; mtime: number };

export type FilesApi = {
  image: (path: string) => Promise<{ ok: boolean; mime?: string; data?: string; bytes?: number; path?: string; size?: { width: number; height: number }; original?: { width: number; height: number; bytes: number }; resized?: { width: number; height: number }; error?: string }>;
  /** Decode, check by magic bytes and fit an attached image data URL before the model sees it. */
  normalizeImage: (dataUrl: string) => Promise<{ ok: boolean; mime?: string; data?: string; bytes?: number; width?: number; height?: number; scaled?: boolean; original?: { width: number; height: number; bytes: number }; error?: string }>;
  stat: (path: string) => Promise<FileStatResponse>;
  tree: (request: FileTreeRequest) => Promise<FileTreeResponse>;
  search: (request: FileSearchRequest) => Promise<FileSearchResponse>;
  read: (request: FileReadRequest) => Promise<FileReadResponse>;
};

export type TerminalPolicy = "workspace" | "restricted";

export type TerminalErrorCode =
  | "invalid_request"
  | "policy_denied"
  | "not_found"
  | "busy"
  | "spawn_failed"
  | "cancelled"
  | "exit_failed"
  | "unknown";

export type TerminalCommandRequest = {
  command: string;
  cwd?: string;
  policy?: TerminalPolicy;
};

export type TerminalCommandResult = {
  id: string;
};

export type TerminalOutputEvent = {
  id: string;
  stream: "stdout" | "stderr";
  text: string;
};

export type TerminalCompletion = {
  id: string;
  code: number | null;
  signal?: string | null;
  error?: { code: TerminalErrorCode; message: string };
};

export type TerminalBridgeCommand = "on" | "off" | "status" | "inbox";
export type TerminalBridgeReply = { provider: "gpt" | "gemini" | "other"; text: string; receivedAt: string };
export type TerminalBridgeResult = { enabled: boolean; endpoint?: string; pending?: number; token?: string; replies?: TerminalBridgeReply[] };

export type TerminalApi = {
  bridge: (command: TerminalBridgeCommand) => Promise<TerminalBridgeResult>;
  start: (request: TerminalCommandRequest) => Promise<TerminalCommandResult>;
  cancel: (id: string) => void;
  onOutput: (listener: (event: TerminalOutputEvent) => void) => () => void;
  onComplete: (listener: (event: TerminalCompletion) => void) => () => void;
  unsubscribe: (id: string) => void;
};

export type ToolDescriptor = {
  name: string;
  description: string;
  schema: Record<string, unknown>;
  danger: boolean;
  permission: string | null;
};

export type ToolsResponse = {
  ok: true;
  tools: ToolDescriptor[];
  count: number;
};

export type ToolCallRequest = {
  requestId: string;
  tool: string;
  args: Record<string, unknown>;
};

export type ApprovalRecord = {
  id: string;
  requestId: string;
  tool: string;
  argsRedacted: Record<string, unknown>;
  /** Whether the drawer is showing the whole payload, and how big it really is. */
  argsMeta?: { truncated: boolean; totalChars: number };
  risk: string;
  reasons: string[];
  createdAt: string;
  expiresAt: string;
};

export type ApprovalListResponse = {
  ok: boolean;
  approvals: ApprovalRecord[];
  count: number;
};

export type ToolCallResponse = {
  ok: boolean;
  approval_required?: ApprovalRecord;
  result?: unknown;
  error?: { code?: string; message: string };
};

export type ApprovalDecisionResponse = {
  ok: boolean;
  id: string;
  decision: "approved" | "denied";
  /** Set when the gateway ran the tool as part of the approval. */
  executed?: boolean;
  result?: unknown;
  error?: { code?: string; message: string };
};

export type ToolsApi = {
  list: (apiKey?: string) => Promise<ToolsResponse>;
  call: (request: ToolCallRequest) => Promise<ToolCallResponse>;
  pending: () => Promise<ApprovalListResponse>;
  approve: (id: string) => Promise<ApprovalDecisionResponse>;
  deny: (id: string) => Promise<ApprovalDecisionResponse>;
};

export type PluginDescriptor = {
  id: string; name: string; version: string; apiVersion: string; author: string; description: string;
  permissions: string[]; granted: string[]; capabilities: string[]; enabled: boolean; loaded: boolean;
  source: string; error: string;
};
export type PluginsResponse = { ok: boolean; count: number; enabled: number; loaded: number; plugins: PluginDescriptor[] };
export type PluginActionResult = { ok: boolean; action?: string; id?: string; permission?: string; enabled?: boolean; loaded?: boolean; error?: string; detail?: string; canceled?: boolean };
export type McpStatusResponse = { ok: boolean; servers: Array<{ id: string; tools: string[]; alive: boolean; responsive: boolean }>; tools: number; errors: string[] };
export type McpApi = {
  status: () => Promise<McpStatusResponse>;
};
export type PluginsApi = {
  list: () => Promise<PluginsResponse>;
  install: () => Promise<PluginActionResult>;
  action: (request: { action: "grant" | "revoke" | "enable" | "disable" | "load" | "unload" | "reload" | "uninstall"; id: string; permission?: string }) => Promise<PluginActionResult>;
};

export type LocalModel = { name: string; size?: number; loaded?: boolean };

export type PullProgress = { status: string; digest?: string; total?: number; completed?: number };
export type PullInput = { requestId: string; model: string; onProgress: (progress: PullProgress) => void };

export type ModelsApi = {
  pullStream: (input: PullInput) => Promise<{ cancelled: boolean }>;
  cancelPull: (requestId: string) => void;
  list: () => Promise<{ models: LocalModel[] }>;
  pull: (model: string) => Promise<Record<string, unknown>>;
  remove: (model: string) => Promise<Record<string, unknown>>;
  start: (model: string) => Promise<Record<string, unknown>>;
  stop: (model: string) => Promise<Record<string, unknown>>;
  /** The model's real context window, so a conversation is folded at the right size. */
  context: (model: string) => Promise<{ ok: boolean; model?: string; contextLength?: number; error?: string; message?: string }>;
};

export type SessionExportApi = {
  /** Write one conversation as Markdown; the main process owns the file system. */
  write: (input: { name?: string; markdown: string }) => Promise<{ ok: boolean; path?: string; error?: string }>;
  /** Write one conversation as a self-contained HTML page. */
  writeHtml: (input: { name?: string; html: string }) => Promise<{ ok: boolean; path?: string; error?: string }>;
  /** Write one conversation as a versioned JSON document. */
  writeJson: (input: { name?: string; json: string }) => Promise<{ ok: boolean; path?: string; error?: string }>;
};

export type SystemStats = { gpu: number | null; vramUsed: number | null; vramTotal: number | null; ramUsed: number; ramTotal: number; ai: number | null };

export type WindowApi = {
  control: (action: "minimize" | "maximize" | "close" | "hide" | "restart") => Promise<{ ok: boolean; maximized?: boolean; hidden?: boolean }>;
  setAppearance: (mode: "light" | "dark" | "auto", backgroundColor: string) => Promise<{ ok: boolean }>;
};

export type AppSettings = {
  contentFontSize: number;
  codeFontSize: number;
  terminalFontSize: number;
  hooksEnabled: boolean;
  betaChannel: boolean; runAtStartup: boolean; dpiScaling: boolean; startFullscreen: boolean;
  autoUpdate: boolean; smoothScroll: boolean; gpuAcceleration: boolean; cacheDir: string;
  previewMode: "inapp" | "browser";
  appearanceMode: "light" | "dark" | "auto";
  windowBackground: string;
  /** Optional Sub2API gateway address; empty/absent means https://sub.svpai.net. */
  sub2apiBaseUrl?: string;
  imageGenBaseUrl: string; imageGenApiKey: string; imageGenModel: string;
  videoGenBaseUrl: string; videoGenApiKey: string; videoGenModel: string;
};

export type GatewayLifecycleState = "idle" | "starting" | "ready" | "failed" | "stopping" | "stopped";
export type AppBootstrap = { base: string; port: number; external: boolean; error?: string; lastError?: string; ready: boolean; state: GatewayLifecycleState };
export type GatewayRestartResult = AppBootstrap & { ok: boolean };

export type SettingsApi = {
  get: () => Promise<AppSettings>;
  set: (patch: Partial<AppSettings>) => Promise<AppSettings>;
};

export type Sub2apiErrorCategory = "config" | "auth" | "network" | "upstream" | "http" | "protocol";
/** Safe error shape: client errors are already redacted of tokens/keys. */
export type Sub2apiErrorInfo = { category: Sub2apiErrorCategory; code: string; message: string; status?: number };
export type Sub2apiModel = { id: string; name: string; ownedBy?: string; contextWindow?: number; maxTokens?: number; vision?: boolean; builtin?: boolean };
export type Sub2apiResult<T> =
  | { ok: true; data: T; error: null; attempts: number }
  | { ok: false; data: null; error: Sub2apiErrorInfo; attempts: number };
export type Sub2apiClientState = {
  baseUrl: string;
  loggedIn: boolean;
  email: string | null;
  hasApiKey: boolean;
  keyMasked: string;
  keyId: number | null;
  keyGroupId: number | null;
  modelsCount: number;
};
export type Sub2apiModelsData = {
  models: Sub2apiModel[];
  count: number;
  builtinFallback: boolean;
  needsRecharge: boolean;
  cached: boolean;
  upstreamError: { code: string; status: number; message: string } | null;
};
export type Sub2apiBalanceData = { balance: number; currency: "CNY"; email: string | null };
export type Sub2apiRedeemData = { redeemed: boolean; result: unknown; balance: number | null; profile: Record<string, unknown> | null };
/** Gateway provider row returned by apply; the raw API key is deliberately absent. */
export type Sub2apiSafeProvider = {
  id: string;
  label: string;
  kind: string;
  base_url: string;
  models: string[];
  agent_id: string;
  max_tokens: number;
  max_effort: boolean;
  has_key: boolean;
  api_key_masked: string;
};
export type Sub2apiLoginStep = "login" | "key" | "models" | "done";
export type Sub2apiLoginResult = { ok: boolean; state: Sub2apiClientState; models: Sub2apiModel[]; error: Sub2apiErrorInfo | null; step: Sub2apiLoginStep };
export type Sub2apiKeyResult = { ok: boolean; state: Sub2apiClientState; error: Sub2apiErrorInfo | null };
export type Sub2apiApplyResult = { ok: boolean; state: Sub2apiClientState; providers: Sub2apiSafeProvider[]; active: string; model: string; error: Sub2apiErrorInfo | null };
export type Sub2apiApi = {
  state: () => Promise<Sub2apiClientState>;
  setBaseUrl: (url: string) => Promise<Sub2apiClientState>;
  login: (email: string, password: string) => Promise<Sub2apiLoginResult>;
  ensureKey: (force?: boolean) => Promise<Sub2apiKeyResult>;
  syncModels: () => Promise<Sub2apiResult<Sub2apiModelsData>>;
  balance: () => Promise<Sub2apiResult<Sub2apiBalanceData>>;
  redeem: (code: string) => Promise<Sub2apiResult<Sub2apiRedeemData>>;
  logout: () => Promise<Sub2apiClientState>;
  apply: () => Promise<Sub2apiApplyResult>;
};

export type PreviewApi = {
  open: (target: string) => Promise<{ ok: boolean; reused?: boolean }>;
  close: () => Promise<{ ok: boolean }>;
  resize: () => Promise<{ ok: boolean }>;
};

export type OllamaControlResult = { ok: boolean; online: boolean; ready: boolean; models?: number; code?: string; error?: string; detail?: string };
export type OllamaApi = { control: (action: "start" | "stop" | "status") => Promise<OllamaControlResult> };

export type ConfigApi = {
  get: () => Promise<Record<string, unknown>>;
  set: (values: Record<string, unknown>) => Promise<Record<string, unknown>>;
};

export type CloudApi = {
  get: () => Promise<Record<string, unknown>>;
  save: (payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  test: () => Promise<Record<string, unknown>>;
};

/** A saved cloud provider profile; the key itself never leaves the gateway. */
export type ProviderProfile = {
  id: string;
  label: string;
  kind: string;
  base_url: string;
  models: string[];
  agent_id: string;
  max_tokens: number;
  max_effort: boolean;
  has_key: boolean;
  api_key_masked: string;
  api_key: string;
};

export type ProvidersResponse = {
  ok: boolean;
  providers: ProviderProfile[];
  active: string;
  chat_source: string;
  current_model: string;
  auto_approve_tools: boolean;
  fetched?: string[];
  error?: string;
  detail?: string;
};

export type ProvidersApi = {
  list: () => Promise<ProvidersResponse>;
  save: (payload: Record<string, unknown>) => Promise<ProvidersResponse>;
};

export type DiskInfo = { path: string; free: number; total: number; ok: boolean };

export type NotifyInput = { title: string; body: string };

/** Real folders on this machine, so the settings page never shows a placeholder. */
export type SystemPaths = {
  /** Where Electron caches right now: the chosen folder, or the OS default. */
  cache: string;
  cacheDefault: string;
  appData: string;
  workspace: string;
};

export type SystemApi = {
  stats: () => Promise<SystemStats>;
  openExternal: (url: string) => Promise<{ ok: boolean }>;
  disk: (target: string) => Promise<DiskInfo>;
  notify: (input: NotifyInput) => Promise<{ ok: boolean }>;
  paths: () => Promise<SystemPaths>;
  /** Open one of the folders reported by `paths` in Explorer. */
  reveal: (target: string) => Promise<{ ok: boolean }>;
};

/** Secrets never leave the main process in plaintext; values are sealed with safeStorage. */
export type CredentialsApi = {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<{ ok: boolean; encrypted: boolean }>;
  remove: (key: string) => Promise<{ ok: boolean }>;
};

export type NetworkClient = {
  ip: string;
  ua: string;
  requests: number;
  conversations: number;
  online: boolean;
  last_seen: string;
  last_model: string;
};

export type NetworkConnectResult = { ok: boolean; name?: string; token?: string; gateway?: string };

export type NetworkApi = {
  connect: (baseUrl: string, name: string, password: string) => Promise<NetworkConnectResult>;
  info: () => Promise<Record<string, unknown>>;
  tunnel: (action: "start" | "stop" | "restart") => Promise<Record<string, unknown>>;
  tunnelStatus: () => Promise<Record<string, unknown>>;
  saveIdentity: (payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  get: (baseUrl: string, path: string, token?: string) => Promise<Record<string, unknown>>;
  clients: () => Promise<{ ok: boolean; clients: NetworkClient[]; total?: number; error?: string }>;
  disconnect: (ip: string) => Promise<{ ok: boolean; ip?: string; error?: string }>;
};

export type JobKind = "shell" | "model" | "gateway" | "plugin" | "chat";
export type JobStatus = "running" | "done" | "failed" | "cancelled";

/** One background job as the main process tracks it. */
export type JobView = {
  id: string;
  kind: JobKind;
  title: string;
  command?: string;
  status: JobStatus;
  startedAt: number;
  finishedAt: number | null;
  exitCode: number | null;
  error: string;
  output: string;
};

export type JobStartRequest = { command: string; cwd?: string; title?: string };

export type JobsApi = {
  list: () => Promise<{ ok: boolean; jobs: JobView[] }>;
  start: (request: JobStartRequest) => Promise<{ ok: boolean; job?: JobView; error?: string }>;
  stop: (id: string) => Promise<{ ok: boolean; id: string }>;
  /** One job with its output tail, for a single lookup. */
  read: (id: string) => Promise<{ ok: boolean; job?: JobView }>;
  clear: () => Promise<{ ok: boolean }>;
  /** One job changed status. */
  onUpdate: (listener: (job: JobView) => void) => () => void;
  /** Streamed output for one job. */
  onData: (listener: (event: { id: string; stream: string; text: string }) => void) => () => void;
};

/** Automation rules mirror the DSH schedule model. */
export type ScheduleRule =
  | { kind: "at"; at: number }
  | { kind: "every"; seconds: number }
  | { kind: "daily"; time: string }
  | { kind: "weekly"; time: string; weekdays: number[] }
  | { kind: "cron"; expression: string }
  | { kind: "rrule"; rrule: string };

/**
 * Where a fired task delivers, mirroring DSH: the conversation that was open, one
 * conversation created on the first run and reused afterwards, or a new conversation
 * for every run.
 */
export type AutomationTarget =
  | { kind: "session"; sessionId?: string }
  | { kind: "new_once"; sessionId?: string }
  | { kind: "new" };

export type AutomationRunStatus = "sent" | "blocked" | "failed";

/** One execution of a scheduled task, as the renderer saw it happen. */
export type AutomationRun = {
  at: number;
  status: AutomationRunStatus;
  /** Model name for a sent run, the error for a failed one, empty otherwise. */
  detail: string;
};

export type AutomationTask = {
  id: string;
  title: string;
  prompt: string;
  rule: ScheduleRule;
  /** Delivery destination; defaults to the open conversation for older tasks. */
  target: AutomationTarget;
  enabled: boolean;
  createdAt: number;
  /** Last write; the editor sends it back so a stale draft cannot overwrite a newer task. */
  updatedAt: number;
  /** Workspace directory the task's conversations start in, when one was chosen. */
  cwd?: string;
  nextAt: number | null;
  lastAt: number | null;
  /** Newest last, capped; a task with no execution yet has an empty list. */
  runs: AutomationRun[];
};

export type AutomationApi = {
  list: () => Promise<{ ok: boolean; tasks: AutomationTask[] }>;
  create: (input: { title: string; prompt: string; rule: ScheduleRule; target?: AutomationTarget; cwd?: string }) => Promise<{ ok: boolean; task?: AutomationTask; error?: string }>;
  update: (id: string, patch: Partial<Pick<AutomationTask, "title" | "prompt" | "enabled" | "target" | "cwd">> & { rule?: ScheduleRule; expectedUpdatedAt?: number }) => Promise<{ ok: boolean; task?: AutomationTask; error?: string }>;
  remove: (id: string) => Promise<{ ok: boolean }>;
  runNow: (id: string) => Promise<{ ok: boolean }>;
  /** What happened after a task fired; only the renderer knows. */
  report: (id: string, status: AutomationRunStatus, detail?: string) => Promise<{ ok: boolean; task?: AutomationTask; error?: string }>;
  /** A task fired: the renderer opens a conversation and runs the prompt. */
  onFire: (listener: (task: AutomationTask) => void) => () => void;
  onUpdate: (listener: (task: AutomationTask) => void) => () => void;
};

export type SkillEntry = { id: string; name: string; description: string; path: string };

export type SkillsApi = {
  list: () => Promise<{ ok: boolean; skills: SkillEntry[] }>;
  read: (id: string) => Promise<{ ok: boolean; id?: string; content?: string; error?: string }>;
};

export type SymbolHit = { name: string; kind: string; file: string; line: number; preview: string };

export type CodeNavApi = {
  outline: (path: string) => Promise<{ ok: boolean; root?: string; symbols?: SymbolHit[]; error?: string }>;
  definition: (symbol: string) => Promise<{ ok: boolean; root?: string; hits?: SymbolHit[]; error?: string }>;
  references: (symbol: string) => Promise<{ ok: boolean; root?: string; hits?: SymbolHit[]; error?: string }>;
};

/** One organic search result. */
export type WebSearchHit = { title: string; url: string; snippet: string };

export type WebSearchEngine = "auto" | "bing" | "baidu" | "ddg" | "so360" | "searxng" | "exa" | "tavily" | "firecrawl" | "parallel";
export type WebSearchAttempt = { engine: string; ok?: boolean; ms: number; error?: string; hits?: number; kind?: string };
export type WebSearchMultiHit = WebSearchHit & { engines: string[] };
export type WebSearchMultiEngineResult = { engine: string; ok: boolean; ms: number; hits: number; error?: string; attempts?: WebSearchAttempt[] };
export type WebSearchMultiResult = { ok: boolean; query?: string; engines?: string[]; hits: WebSearchMultiHit[]; results: WebSearchMultiEngineResult[]; attempts?: WebSearchAttempt[]; error?: string; note?: string };
export type WebSearchApi = {
  search: (input: { query: string; count?: number; provider?: WebSearchEngine }) => Promise<{ ok: boolean; provider?: string; query?: string; hits?: WebSearchHit[]; error?: string; note?: string; attempts?: WebSearchAttempt[] }>;
  test: (input?: { engines?: string[]; query?: string }) => Promise<{ ok: boolean; results?: Array<{ engine: string; ok: boolean; ms: number; hits: number; error?: string }>; error?: string }>;
  multiSearch: (input: { query: string; count?: number; provider?: WebSearchEngine; engines?: string[] }) => Promise<WebSearchMultiResult>;
};

export type WorktreeRow = { path: string; branch: string; head: string; bare: boolean; current: boolean };

export type WorktreeApi = {
  list: () => Promise<{ ok: boolean; worktrees?: WorktreeRow[]; error?: string }>;
  create: (input: { name?: string; from?: string }) => Promise<{ ok: boolean; path?: string; branch?: string; base?: string; error?: string }>;
  remove: (input: { path: string }) => Promise<{ ok: boolean; error?: string }>;
};
export type TerminalProfile = { id: string; label: string; available: boolean; detail: string };

export type PtyApi = {
  profiles: () => Promise<{ ok: boolean; profiles: TerminalProfile[]; cwd: string }>;
  open: (input: { id: string; profile: string; cwd?: string; cols: number; rows: number; lang?: "zh" | "en" }) => Promise<{ ok: boolean; id?: string; pid?: number; error?: string }>;
  write: (id: string, data: string) => void;
  resize: (id: string, cols: number, rows: number) => void;
  close: (id: string) => void;
  /** Sessions still running in the main process, for a pane that attaches again. */
  list: () => Promise<{ ok: boolean; sessions?: Array<{ id: string; profile: string; cwd: string; startedAt: number }>; error?: string }>;
  /** What one live session printed, so a fresh pane can show the same screen. */
  replay: (input: { id: string; maxChars?: number }) => Promise<{ ok: boolean; data?: string; error?: string }>;
  onData: (listener: (event: { id: string; data: string }) => void) => () => void;
  onExit: (listener: (event: { id: string; exitCode: number }) => void) => () => void;
};
export type RewindFileChange = { path: string; change: "modified" | "created" | "deleted"; will: "restore" | "delete" };
export type RewindPreview = { ok: boolean; available: boolean; changes: RewindFileChange[]; error?: string };
export type RewindRestore = { ok: boolean; restored?: string[]; deleted?: string[]; skipped?: Array<{ path: string; reason: string }>; error?: string; code?: string };
export type RewindApi = {
  beginTurn(input: { sessionId: string; messageId: string; workspace: string }): Promise<{ ok: boolean; available?: boolean; error?: string }>;
  endTurn(sessionId: string): Promise<{ ok: boolean }>;
  preview(input: { sessionId: string; messageId: string; workspace: string }): Promise<RewindPreview>;
  restore(input: { sessionId: string; messageId: string; workspace: string }): Promise<RewindRestore>;
  forget(sessionId: string): Promise<{ ok: boolean }>;
};
export type MediaGenReferenceImage = { name?: string; dataUrl: string };
export type MediaGenImageInput = { prompt: string; size?: string; count?: number; model?: string; referenceImage?: MediaGenReferenceImage; referenceImages?: MediaGenReferenceImage[] };
export type MediaGenVideoInput = { prompt: string; durationSeconds?: number; size?: string; aspectRatio?: string; model?: string; firstFrame?: MediaGenReferenceImage; lastFrame?: MediaGenReferenceImage };
/** Safe renderable image shape: no base64 b64_json duplicate and no provider credentials. */
export type MediaGenImage = { index: number; source: "b64_json" | "url"; mimeType: string; dataUrl?: string; url?: string; path?: string; revisedPrompt?: string };
export type MediaGenAttempt = { phase: "image" | "submit" | "poll"; attempt: number; method: "GET" | "POST"; url: string; outcome: "success" | "pending" | "failure"; status?: number; category?: string; message?: string; jobStatus?: "queued" | "processing" | "succeeded" | "failed" | "unknown"; durationMs: number };
export type MediaGenAttemptError = { phase: "image" | "submit" | "poll"; attempt: number; category: string; message: string; status?: number; code?: string };
export type MediaGenErrorInfo = { category: string; message: string; status?: number; code?: string };
export type MediaGenImageResult =
  | { ok: true; kind: "image"; providerId: string; model: string; images: MediaGenImage[]; attempts: MediaGenAttempt[]; errors: MediaGenAttemptError[] }
  | { ok: false; kind: "image"; providerId: string; model: string | null; images: MediaGenImage[]; attempts: MediaGenAttempt[]; errors: MediaGenAttemptError[]; error: MediaGenErrorInfo };
export type MediaGenVideoResult =
  | { ok: true; kind: "video"; providerId: string; model: string; jobId: string; status: "succeeded"; videoUrl: string; polls: number; attempts: MediaGenAttempt[]; errors: MediaGenAttemptError[] }
  | { ok: false; kind: "video"; providerId: string; model: string | null; jobId?: string; status?: "queued" | "processing" | "succeeded" | "failed" | "unknown"; polls: number; attempts: MediaGenAttempt[]; errors: MediaGenAttemptError[]; error: MediaGenErrorInfo };
export type MediaGenApi = {
  image(input: MediaGenImageInput): Promise<MediaGenImageResult>;
  video(input: MediaGenVideoInput): Promise<MediaGenVideoResult>;
};
/** Stable failure codes returned by the read-only Office preview core. */
export type OfficePreviewErrorCode =
  | "OFFICE_INVALID_ARGUMENT" | "OFFICE_UNSUPPORTED_EXTENSION" | "OFFICE_UNSUPPORTED_KIND" | "OFFICE_KIND_MISMATCH"
  | "OFFICE_NOT_FOUND" | "OFFICE_NOT_A_FILE" | "OFFICE_OUTSIDE_ROOT" | "OFFICE_SYMLINK_ESCAPE"
  | "OFFICE_TOO_LARGE" | "OFFICE_READ_FAILED" | "OFFICE_INVALID_ZIP" | "OFFICE_CORRUPT_ZIP"
  | "OFFICE_UNSUPPORTED_ZIP" | "OFFICE_ZIP_LIMIT" | "OFFICE_PATH_TRAVERSAL" | "OFFICE_MISSING_PART" | "OFFICE_INTERNAL";
export type OfficeDocxPreview = { ok: true; kind: "docx"; paragraphs: string[]; truncated: boolean; text: string };
export type OfficePptxSlide = { index: number; texts: string[] };
export type OfficePptxPreview = { ok: true; kind: "pptx"; slides: OfficePptxSlide[]; truncated: boolean; text: string };
export type OfficeXlsxSheet = { name: string; rows: string[][]; truncated: boolean };
export type OfficeXlsxPreview = { ok: true; kind: "xlsx"; sheets: OfficeXlsxSheet[]; truncated: boolean; text: string };
export type OfficePreviewFailure = { ok: false; kind: "error"; code: OfficePreviewErrorCode; error: OfficePreviewErrorCode; message: string };
/** Mirrors the result union from desktop/src/main/office-preview.ts. */
export type OfficePreviewResult = OfficeDocxPreview | OfficePptxPreview | OfficeXlsxPreview | OfficePreviewFailure;
/** Stable failure codes returned by the Office creation core. */
export type OfficeWriteErrorCode =
  | "OFFICE_INVALID_ARGUMENT" | "OFFICE_UNSUPPORTED_EXTENSION" | "OFFICE_OUTSIDE_ROOT" | "OFFICE_SYMLINK_ESCAPE"
  | "OFFICE_UNSAFE_TARGET" | "OFFICE_PARENT_NOT_FOUND" | "OFFICE_ALREADY_EXISTS" | "OFFICE_LIMIT_EXCEEDED"
  | "OFFICE_WRITE_FAILED" | "OFFICE_INTERNAL";
export type OfficeWriteFailure = { ok: false; code: OfficeWriteErrorCode; message: string };
export type OfficeCreateDocxInput = { path: string; title?: string; paragraphs: string[]; overwrite?: boolean };
export type OfficeCreatePptxSlide = { title: string; bullets?: string[]; notes?: string[] };
export type OfficeCreatePptxInput = { path: string; title?: string; slides: OfficeCreatePptxSlide[]; overwrite?: boolean };
export type OfficeCreateXlsxSheet = { name: string; rows: string[][] };
export type OfficeCreateXlsxInput = { path: string; title?: string; sheets: OfficeCreateXlsxSheet[]; overwrite?: boolean };
export type OfficeDocxWriteResult = { ok: true; path: string; bytes: number; paragraphs: number } | OfficeWriteFailure;
export type OfficePptxWriteResult = { ok: true; path: string; bytes: number; slides: number } | OfficeWriteFailure;
export type OfficeXlsxWriteResult = { ok: true; path: string; bytes: number; sheets: number } | OfficeWriteFailure;
export type OfficeApi = {
  preview(path: string): Promise<OfficePreviewResult>;
  createDocx(input: OfficeCreateDocxInput): Promise<OfficeDocxWriteResult>;
  createPptx(input: OfficeCreatePptxInput): Promise<OfficePptxWriteResult>;
  createXlsx(input: OfficeCreateXlsxInput): Promise<OfficeXlsxWriteResult>;
};
/** Mirrors the result shapes from desktop/src/main/computer-use-win.ts. */
export type ComputerUseError = { code: string; message: string };
export type ComputerUseResult<T extends object = {}> = ({ ok: true } & T) | { ok: false; error: ComputerUseError };
export type ComputerUseWindowInfo = { title: string; processName: string; pid: number; x: number; y: number; width: number; height: number; minimized?: boolean };
export type ComputerUseBounds = { x: number; y: number; width: number; height: number };
export type ComputerUseUiNode = { name: string; controlType: string; automationId: string; bounds: ComputerUseBounds; isEnabled: boolean; isOffscreen: boolean; depth?: number };
export type ComputerUseListWindowsResult = ComputerUseResult<{ windows: ComputerUseWindowInfo[] }>;
export type ComputerUseUiOutlineResult = ComputerUseResult<{ windowTitle: string; nodes: ComputerUseUiNode[]; text: string }>;
export type ComputerUseInvokeElementResult = ComputerUseResult<{ windowTitle: string; elementName: string; controlType: string; action: string }>;
export type ComputerUseInvokeElementInput = { windowTitle?: string; windowHandle?: number; elementName?: string; automationId?: string; controlType?: string; value?: string; action?: string; index?: number };
export type ComputerUseGetElementInput = { windowTitle?: string; windowHandle?: number; elementName?: string; automationId?: string; controlType?: string; index?: number };
export type ComputerUseGetElementResult = ComputerUseResult<{ windowTitle: string; elementName: string; controlType: string; automationId: string; value?: string; isPassword: boolean; isEnabled: boolean; isOffscreen: boolean; bounds: ComputerUseBounds }>;
export type ComputerUseScreenshotResult = ComputerUseResult<{ path: string; width: number; height: number }>;
export type ComputerUseUiOutlineInput = { windowTitle?: string; windowHandle?: number; maxNodes?: number };
export type ComputerUseScreenshotInput = { path?: string; display?: number | "primary"; windowHandle?: number };
export type ComputerUseClickInput = { x: number; y: number; button?: "left" | "right" | "middle" };
export type ComputerUseTypeTextInput = { text: string };
export type ComputerUseKeypressInput = { keys: string };
export type ComputerUseApi = {
  listWindows(): Promise<ComputerUseListWindowsResult>;
  uiOutline(input?: ComputerUseUiOutlineInput): Promise<ComputerUseUiOutlineResult>;
  invokeElement(input: ComputerUseInvokeElementInput): Promise<ComputerUseInvokeElementResult>;
  getElement(input: ComputerUseGetElementInput): Promise<ComputerUseGetElementResult>;
  screenshot(input?: ComputerUseScreenshotInput): Promise<ComputerUseScreenshotResult>;
  click(input: ComputerUseClickInput): Promise<ComputerUseResult>;
  typeText(input: ComputerUseTypeTextInput): Promise<ComputerUseResult>;
  keypress(input: ComputerUseKeypressInput): Promise<ComputerUseResult>;
};
export type DesktopApi = {
  mediaGen: MediaGenApi;
  office: OfficeApi;
  computerUse: ComputerUseApi;
  rewind: RewindApi;
  run: {
    program: (input: { code: string; timeoutMs?: number }) => Promise<{ ok: boolean; value?: unknown; logs?: string[]; calls?: string[]; error?: string; durationMs?: number }>;
    onCall: (listener: (call: { id: number; name: string; args: unknown }) => void) => () => void;
    reply: (input: { id: number; result?: unknown; error?: string }) => void;
  };
  pty: PtyApi;
  sessionExport: SessionExportApi;
  /** What test.run would execute, for the approval drawer. */
  testPlan: (input: { path?: string; command?: string; changed?: string[] }) => Promise<{ ok: boolean; command?: string; source?: string; error?: string }>;
  lsp: {
    query: (input: { operation: "definition" | "references" | "symbols" | "rename"; file: string; line?: number; character?: number; newName?: string }) => Promise<{ ok: boolean; operation?: string; server?: string; results?: Array<{ file: string; line: number; character: number; name?: string }>; edits?: Array<{ file: string; line: number; character: number; endLine: number; endCharacter: number; oldText: string; newText: string }>; error?: string; hint?: string }>;
  };
  code: CodeNavApi;
  skills: SkillsApi;
  automation: AutomationApi;
  jobs: JobsApi;
  web: WebSearchApi;
  worktree: WorktreeApi;
  gateway: GatewayApi;
  workspace: WorkspaceApi;
  files: FilesApi;
  terminal: TerminalApi;
  models: ModelsApi;
  network: NetworkApi;
  system: SystemApi;
  credentials: CredentialsApi;
  github: { stars: () => Promise<{ ok: boolean; stars: number | null }> };
  changelog: { get: (lang?: "zh" | "en") => Promise<{ ok: boolean; text: string }> };
  updates: {
    state: () => Promise<unknown>;
    download: () => Promise<unknown>;
    install: () => Promise<unknown>;
    onState: (listener: (state: unknown) => void) => () => void; check: () => Promise<{ ok: boolean; current?: string; version?: string; url?: string; newer?: boolean; error?: string }> };
  cloud: CloudApi;
  sub2api: Sub2apiApi;
  providers: ProvidersApi;
  provider: ProviderApi;
  config: ConfigApi;
  sessions: {
    exportFile: (record: unknown) => Promise<{ ok: boolean; path?: string; canceled?: boolean }>;
    importFile: (path?: string) => Promise<{ ok: boolean; error?: string; canceled?: boolean; session?: unknown }>;
  };
  hooks: {
    list: () => Promise<{ enabled: boolean; hooks: unknown[]; error?: string; path: string }>;
    open: () => Promise<{ ok: boolean }>;
  };
  memory: {
    list: () => Promise<{ workspace: string; notes: { id: string; text: string; at: number }[] }>;
    clear: () => Promise<{ ok: boolean; removed: number }>;
  };
  bootstrap: () => Promise<AppBootstrap>;
  log: (message: string) => Promise<boolean>;
  restartGateway: () => Promise<GatewayRestartResult>;
  settings: SettingsApi;
  preview: PreviewApi;
  ollama: OllamaApi;
  window: WindowApi;
  tools: ToolsApi;
  mcp: McpApi;
  plugins: PluginsApi;
};
