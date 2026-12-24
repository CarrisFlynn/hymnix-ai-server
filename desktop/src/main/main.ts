import { searchWeb, searchWebMulti, testSearchEngines } from "./web-search.ts";
import { createWorktree, listWorktrees, removeWorktree } from "./worktree.ts";
import { runLspQuery } from "./lsp.ts";
import { runProgram } from "./run-code.ts";
import { extractTar } from "./tar.ts";
import { callLocalTool, configureComputerUseTools, configureMediaGenerationTools, configureMediaTools, configureToolOutputDir, configureTools, hasLocalTool, isDangerousTool, listToolDefs, mediaGenerationProviderConfig, mediaProvidersFromGateway, officeAllowedRoots, officeWriteAllowedRoots, previewOfficePath, resolveOfficeWritePath, safePath, safeReadPath, setMutationObserver, toolRoot, validateComputerUseScreenshotPath } from "./agent-tools.ts";
import { createDocx, createPptx, createXlsx, type OfficeWriteFailure } from "./office-write.ts";
import { RewindStore } from "./rewind.ts";
import { readProjectInstructions } from "./project-instructions.ts";
import { describeToolFailure } from "./tool-errors.ts";
// Registers shell.run, term.* and web.fetch alongside the file tools.
import { createConsoleDecoder, decodeConsole, setShellJobCenter } from "./agent-shell.ts";
import "./agent-shell.ts";
// Registers test.run.
import { detectTestCommand, planRelevantRun } from "./test-runner.ts";
import "./test-runner.ts";
// Registers lsp.rename.
import "./agent-lsp.ts";
import { startAgentBridge, stopAgentBridge } from "./agent-bridge.ts";
import { closeAllSessions, closeSession, configureAgentCli, defaultCwd, detectProfiles, findNode, listSessions, openSession, recordOutput, replaySession, resizeSession, sessionOf, writeSession } from "./pty-host.ts";
import {app,BrowserWindow,Menu,Notification,Tray,WebContentsView,dialog,ipcMain,net,nativeImage,nativeTheme,protocol,safeStorage,screen,session,shell} from "electron";
import {basename,extname,isAbsolute,join,relative,resolve,sep} from "node:path";
import {randomBytes} from "node:crypto";
import {pathToFileURL} from "node:url";
import {DEFAULT_GATEWAY_PORT, GatewayLifecycle} from "./gateway-lifecycle";
import {existsSync,realpathSync,statfsSync,statSync,readdirSync,readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {spawn,execFile,ChildProcess} from "node:child_process";
import os from "node:os";
import {readPullStream} from "./pull-stream";
import {ContextCache,fetchContextLength} from "./model-context.ts";
import {writeSessionExport, writeSessionHtmlExport, writeSessionJsonExport} from "./session-export.ts";
import {assertSafeSecretUrl,listProviderModels,normalizeKind,probeProvider,resolveTurnTarget,streamProvider,type ResolvedTurnTarget} from "./providers";
import {TerminalBridge} from "./terminal-bridge";
import {JobCenter} from "./job-center";
import {AutomationCenter} from "./automation";
import {setScheduleBridge} from "./agent-tools";
import { attachUpdater, checkNow, downloadNow, installNow, updaterEnabled } from "./updater";
import { setMemoryLocation } from "./agent-tools";
import { readHooks, runHooks, writeHookTemplate } from "./hooks";
import { parseTransferSession, toTransferSession } from "../shared/session-transfer.ts";
import { listNotes, forget } from "./memory-store";
import { UpdateMachine, nextCheckDelay } from "../shared/update-machine.ts";
import { autoUpdater } from "electron-updater";
import {scanSkills, readSkill} from "./skills";
import {fitImageSize} from "./image-fit.ts";
import {closeMcpConnections, connectMcp, mcpStatus} from "./mcp.ts";
import {outlineFile, findDefinition, findReferences} from "./code-nav";
import {createSub2apiClient, DEFAULT_BASE_URL as SUB2API_DEFAULT_BASE_URL, normalizeBaseUrl, type ModelRecord, type Result as Sub2apiClientResult, type Sub2apiClient, type Sub2apiErrorInfo} from "./sub2api.ts";
import { generateImage, generateVideo, type GeneratedImage, type ImageGenerationResult, type ImageRequest, type VideoRequest } from "./media-generation.ts";
import { listWindows, getUiOutline, invokeElement, getElement, screenshot, click, typeText, keypress, defaultPowerShellRunner } from "./computer-use-win.ts";
import type {AdminClientsResponse,AdminErrorRecord,AdminHistoryQuery,AdminHistoryResponse,AdminStatus,ChatDelta,GatewayHealth,GatewayMessage,GatewayModelsResponse,OllamaControlResult} from "../shared/protocol";
import type {Sub2apiApplyResult,Sub2apiClientState,Sub2apiKeyResult,Sub2apiLoginResult,Sub2apiLoginStep,Sub2apiModel,Sub2apiSafeProvider} from "../shared/protocol";

// ---------- persistent app settings ----------
type AppSettings = {
  betaChannel: boolean; runAtStartup: boolean; dpiScaling: boolean; startFullscreen: boolean;
  autoUpdate: boolean; smoothScroll: boolean; gpuAcceleration: boolean; cacheDir: string;
  previewMode: "inapp" | "browser";
  // Per-role type sizes, written by the Appearance rows.
  contentFontSize: number; codeFontSize: number; terminalFontSize: number;
  /** Hooks run user commands around tool calls; off until asked for. */
  hooksEnabled: boolean;
  // Search engine order and an optional self-hosted SearXNG endpoint.
  searchEngines: string[]; searchSearxUrl: string; searchApiKeys: Record<string, string>;
  // The window is created before the renderer can tell us which theme is active,
  // so the last resolved appearance is stored here and reused as its first paint.
  appearanceMode: "light" | "dark" | "auto"; windowBackground: string;
  /** Optional Sub2API/DSH gateway address; empty falls back to the default. */
  sub2apiBaseUrl?: string;
  // Image / video generation endpoints configured in Settings.
  imageGenBaseUrl: string; imageGenApiKey: string; imageGenModel: string; imageGenProtocol: string;
  videoGenBaseUrl: string; videoGenApiKey: string; videoGenModel: string; videoGenProtocol: string;
};
const DEFAULT_SETTINGS: AppSettings = {
  betaChannel: false, runAtStartup: false, dpiScaling: false, startFullscreen: false,
  autoUpdate: true, smoothScroll: true, gpuAcceleration: true, cacheDir: "",
  previewMode: "inapp", appearanceMode: "auto", windowBackground: "",
  // Per-role type sizes; writeSettings only persists keys declared here.
  contentFontSize: 14, codeFontSize: 12, terminalFontSize: 14,
  hooksEnabled: false,
  searchEngines: ["bing", "baidu", "ddg", "so360"], searchSearxUrl: "", searchApiKeys: {},
  sub2apiBaseUrl: "https://sub.svpai.net",
  imageGenBaseUrl: "", imageGenApiKey: "", imageGenModel: "", imageGenProtocol: "",
  videoGenBaseUrl: "", videoGenApiKey: "", videoGenModel: "", videoGenProtocol: "",
};
function settingsPath(): string { return join(app.getPath("userData"), "orbit-settings.json"); }
/** Electron resolves the cache folder at runtime; the bundled type union omits it. */
function cachePath(): string { return (app.getPath as unknown as (name: string) => string)("cache"); }
function readSettings(): AppSettings {
  try {
    const raw = readFileSync(settingsPath(), "utf8");
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...(parsed && typeof parsed === "object" ? parsed : {}) };
  } catch { return { ...DEFAULT_SETTINGS }; }
}
function writeSettings(patch: Record<string, unknown>): AppSettings {
  const next = { ...readSettings() };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (key in patch) (next as Record<string, unknown>)[key] = patch[key];
  }
  try { writeFileSync(settingsPath(), JSON.stringify(next, null, 2), "utf8"); } catch { /* ignore */ }
  applyStartupSideEffects(next);
  return next;
}
function applyStartupSideEffects(settings: AppSettings): void {
  try { app.setLoginItemSettings({ openAtLogin: settings.runAtStartup, args: ["--hidden"] }); } catch { /* ignore */ }
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.setZoomFactor(settings.dpiScaling ? (screen.getPrimaryDisplay().scaleFactor >= 1.5 ? 1.1 : 1) : 1); } catch { /* ignore */ }
  }
}

function bootLog(message: string): void {
  try {
    const line = new Date().toISOString() + " " + message + "\n";
    writeFileSync(join(app.getPath("userData"), "startup.log"), line, { flag: "a" });
  } catch { /* ignore */ }
}
let mainWindow: BrowserWindow | null = null;
let selectedFilesRoot: string | null = !app.isPackaged && process.env.HYMNIX_PROBE_WORKSPACE ? resolve(process.env.HYMNIX_PROBE_WORKSPACE) : null;
const fileLimits = {treeDepth:8,treeLimit:500,searchLimit:200,readLines:400,readBytes:256*1024} as const;
const chatControllers = new Map<string, AbortController>();
/**
 * One registry for every long-running thing the app starts. It publishes to the
 * focused window only: a job row is UI state, never a cross-window broadcast.
 */
const jobCenter = new JobCenter((channel, payload) => {
  const target = mainWindow;
  if (!target || target.isDestroyed() || target.webContents.isDestroyed()) return;
  target.webContents.send(channel, payload);
});
// shell.run hands a timed-out command to this registry instead of killing it; the
// registry publishes to the window like any other background job.
setShellJobCenter(jobCenter);
/**
 * Scheduled tasks. Delivery only counts when a window actually took it; with no
 * window the task stays due and the next launch delivers it once.
 */
const automation = new AutomationCenter(
  join(app.getPath("userData"), "automation.json"),
  (task) => {
    const target = mainWindow;
    if (!target || target.isDestroyed() || target.webContents.isDestroyed()) return false;
    target.webContents.send("automation:fire", task);
    return true;
  },
  (task) => {
    const target = mainWindow;
    if (!target || target.isDestroyed() || target.webContents.isDestroyed()) return;
    target.webContents.send("automation:update", task);

  },
);
// Hooks are off unless the user enables them; the file is read on every run so an
// edit takes effect without a restart.
const hooksPath = () => join(app.getPath("userData"), "hooks.json");
const hooksEnabled = () => Boolean(readSettings().hooksEnabled);

// Memory notes live beside the settings, keyed by the folder the agent is rooted in,
// so two projects do not inherit each other's preferences.
const memoryPath = () => join(app.getPath("userData"), "memory.json");
const memoryWorkspaceKey = () => String(selectedFilesRoot || app.getPath("userData") || "default");
setMemoryLocation(memoryPath(), memoryWorkspaceKey());

// Updates: check on a timer, offer before downloading, install on request.
const updateMachine = new UpdateMachine(app.getVersion(), updaterEnabled(), (state) => {
  const target = mainWindow;
  if (!target || target.isDestroyed() || target.webContents.isDestroyed()) return;
  target.webContents.send("update:state", state);
});
let updateDetach: (() => void) | null = null;
let updateTimer: NodeJS.Timeout | null = null;
let updateChecksFailed = 0;
function scheduleUpdateCheck(): void {
  if (updateTimer) clearTimeout(updateTimer);
  updateTimer = setTimeout(async () => {
    if (updateMachine.get().phase !== "downloading" && updateMachine.get().phase !== "installing") {
      const state = await checkNow(updateMachine, autoUpdater as never);
      updateChecksFailed = state.phase === "error" ? updateChecksFailed + 1 : 0;
    }
    scheduleUpdateCheck();
  }, nextCheckDelay(updateChecksFailed > 0));
  if (typeof updateTimer.unref === "function") updateTimer.unref();
}

// The agent creates tasks through these four tools; the page shows and manages them.
setScheduleBridge({
  create: (input) => automation.create(input),
  list: () => automation.list(),
  view: (id) => automation.list().find((task) => task.id === id) || null,
  update: (id, patch) => automation.update(id, patch),
  remove: (id) => automation.remove(id),
});
/** Terminal request id → job id, so cancelling one closes the other. */
const terminalJobs = new Map<string, string>();
/** An Ollama process this app started, so stopping it never touches someone else's. */
let ownedOllama: ChildProcess | null = null;
const channels = {health:"gateway:health",models:"gateway:models",adminHistory:"gateway:admin-history",adminStatus:"gateway:admin-status",adminErrors:"gateway:admin-errors",adminClients:"gateway:admin-clients",stream:"gateway:stream",cancel:"gateway:cancel",delta:"gateway:delta",complete:"gateway:complete"} as const;
const productRoot = app.isPackaged ? process.resourcesPath : join(__dirname,"../../..");
const backendPath = app.isPackaged ? join(process.resourcesPath,"backend-gateway-headless.exe") : join(productRoot,"server","headless_gateway.py");
const gateway = new GatewayLifecycle({
  command: app.isPackaged ? backendPath : process.env.HYMNIX_PYTHON || (process.platform === "win32" ? "python" : "python3"),
  args: app.isPackaged ? [] : ["-u", backendPath],
  requiredPath: backendPath,
  cwd: productRoot,
  log: bootLog,
});
function gatewayBase(): string {
  const {base, ready, error} = gateway.snapshot();
  if (!ready) throw new Error(JSON.stringify({code: "gateway_not_ready", message: error}));
  return base;
}
const rendererRoot = join(__dirname,"../renderer");
const rendererPath = join(rendererRoot,"index.html");

// Local desktop mode: the gateway generates its own key into gateway_config.json next to the
// app data. The desktop app reads it itself, so the user never has to paste a key by hand.
function localConfigCandidates(): string[] {
  const list: string[] = [];
  const dataDir = process.env.HYMNIX_DATA_DIR;
  if (dataDir) list.push(join(dataDir, "gateway_config.json"));
  const appData = process.env.LOCALAPPDATA || process.env.APPDATA;
  if (appData) list.push(join(appData, "Hymnix", "gateway_config.json"));
  list.push(join(productRoot, "gateway_config.json"));
  return list;
}
function readLocalConfig(): { apiKey: string; adminKey: string } {
  for (const candidate of localConfigCandidates()) {
    try {
      const parsed = JSON.parse(readFileSync(candidate, "utf8")) as { api_key?: unknown; admin_key?: unknown };
      const apiKey = typeof parsed.api_key === "string" ? parsed.api_key.trim() : "";
      const adminKey = typeof parsed.admin_key === "string" ? parsed.admin_key.trim() : "";
      if (apiKey) return { apiKey, adminKey };
    } catch { /* try next candidate */ }
  }
  return { apiKey: "", adminKey: "" };
}
function localApiKey(): string {
  const { apiKey } = readLocalConfig();
  if (!apiKey) throw new Error(JSON.stringify({ code: "local_key_missing", message: "The local gateway configuration has no API key yet. Start the gateway once, then retry." }));
  return apiKey;
}
function resolveAdminKey(raw: unknown): string {
  if (typeof raw === "string" && raw.trim()) return raw;
  const { adminKey } = readLocalConfig();
  if (!adminKey) throw new Error(JSON.stringify({ code: "local_admin_key_missing", message: "The local gateway configuration has no admin key yet." }));
  return adminKey;
}
const rendererUrl = "app://hymnix/index.html";
// A privileged custom scheme gives the renderer a real origin, so relative assets
// and the CSP "self" directive work (file:// gives an opaque origin and blocks both).
protocol.registerSchemesAsPrivileged([{scheme:"app",privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);

function isAllowedRendererUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === "app:") return url.host === "hymnix";
    return url.origin === "http://localhost" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function assertSender(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): void {
  if (!isAllowedRendererUrl(event.sender.getURL())) throw new Error("Unauthorized IPC sender");
}
function gatewayUrl(base: string, path: string): URL { const url = new URL(base); if (url.protocol !== "http:" || (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") || !url.port || url.username || url.password) throw new Error("Gateway URL must target the local gateway"); return new URL(path, url.href.endsWith("/") ? url.href : url.href + "/"); }
type GatewayError = {status?: number; code?: string; message: string};
function errorPayload(status: number, payload: unknown, fallback: string): GatewayError { const root = payload && typeof payload === "object" ? payload as Record<string,unknown> : {}; const nested = root.error && typeof root.error === "object" ? root.error as Record<string,unknown> : root; return {status, code: typeof nested.code === "string" ? nested.code : undefined, message: typeof nested.message === "string" ? nested.message : fallback}; }
function required(value: unknown, name: string): string { if (typeof value !== "string" || !value.trim()) throw new Error("Invalid " + name); return value; }
function healthSchemaError(message: string): Error { return new Error(JSON.stringify({code:"health_schema_error",message})); }
function parseGatewayHealth(payload: unknown): GatewayHealth {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw healthSchemaError("Gateway health response must be a JSON object");
  const value=payload as Record<string,unknown>;
  if (typeof value.ok !== "boolean") throw healthSchemaError("Gateway health field ok must be boolean");
  if (typeof value.gateway !== "string") throw healthSchemaError("Gateway health field gateway must be string");
  if (typeof value.ollama !== "boolean") throw healthSchemaError("Gateway health field ollama must be boolean");
  if (typeof value.models !== "number" || !Number.isFinite(value.models)) throw healthSchemaError("Gateway health field models must be a finite number");
  if (typeof value.uptime_s !== "number" || !Number.isFinite(value.uptime_s)) throw healthSchemaError("Gateway health field uptime_s must be a finite number");
  if (value.tunnel !== undefined && typeof value.tunnel !== "string") throw healthSchemaError("Gateway health field tunnel must be string when present");
  if (value.clients_online !== undefined && (typeof value.clients_online !== "number" || !Number.isFinite(value.clients_online))) throw healthSchemaError("Gateway health field clients_online must be a finite number when present");
  return value as GatewayHealth;
}
function turnTargetFor(value: Record<string, unknown>): ResolvedTurnTarget {
  return resolveTurnTarget({
    target: value.target,
    source: value.source,
    baseUrl: value.baseUrl,
    apiKey: value.apiKey,
    kind: normalizeKind(value.kind),
    model: value.model,
    agentId: value.agentId,
    maxTokens: value.maxTokens,
    reasoningEffort: value.reasoningEffort,
  }, {
    ownGatewayBase: gateway.snapshot().base,
    ollamaBaseUrl: ollamaBase().origin,
    getLocalApiKey: () => localApiKey(),
  });
}
/** The supervisor fields every gateway:health answer carries for the renderer. */
function gatewayHealthFields(): Pick<GatewayHealth, "gateway_base" | "gateway_state" | "gateway_error" | "gateway_last_error" | "gateway_external" | "gateway_ready"> {
  const snapshot = gateway.snapshot();
  return {
    gateway_base: snapshot.base,
    gateway_state: snapshot.state,
    gateway_error: snapshot.error || "",
    gateway_last_error: snapshot.lastError || "",
    gateway_external: snapshot.external,
    gateway_ready: snapshot.ready,
  };
}
async function healthFromOwnGateway(base: string): Promise<GatewayHealth | null> {
  try {
    const response = await fetch(gatewayUrl(base, "health"), { signal: AbortSignal.timeout(2000), headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    return parseGatewayHealth(await response.json());
  } catch {
    return null;
  }
}
/** Build the chat URL for a resolved gateway turn, keeping credentials off plain http. */
function turnGatewayEndpoint(target: ResolvedTurnTarget): URL {
  if (target.ownGateway) return gatewayUrl(target.baseUrl, "v1/chat/completions");
  const base = target.baseUrl.trim();
  if (!base) throw new Error("Invalid server address");
  let url: URL;
  try { url = new URL("v1/chat/completions", base.endsWith("/") ? base : base + "/"); } catch { throw new Error("Invalid server address"); }
  assertSafeSecretUrl(url, [target.apiKey]);
  return url;
}
/** Stream one OpenAI-shaped turn from the local or remote gateway. */
async function streamGatewayTarget(
  target: ResolvedTurnTarget,
  messages: GatewayMessage[],
  options: { tools?: unknown },
  signal: AbortSignal,
  onDelta: (delta: ChatDelta) => void,
): Promise<void> {
  const url = turnGatewayEndpoint(target);
  const headers: Record<string,string> = { Accept: "text/event-stream", "Content-Type": "application/json" };
  if (target.apiKey) headers.Authorization = "Bearer " + target.apiKey;
  const body: Record<string, unknown> = { model: target.model, messages, stream: true };
  if (target.reasoningEffort) body.reasoning_effort = target.reasoningEffort;
  if (options.tools) body.tools = options.tools;
  const response = await fetch(url, { method: "POST", signal, headers, body: JSON.stringify(body) });
  if (!response.ok) { const failure = await response.json().catch(() => null); throw new Error(JSON.stringify(errorPayload(response.status, failure, "Gateway chat HTTP " + response.status))); }
  if (!response.body) throw new Error(JSON.stringify({ status: response.status, message: "Gateway chat response has no body" }));
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let dataLines: string[] = [];
  let doneSeen = false;
  const dispatch = () => {
    if (!dataLines.length) return;
    const payload = dataLines.join("\n");
    dataLines = [];
    if (payload.trim() === "[DONE]") { doneSeen = true; return; }
    let parsed: unknown;
    try { parsed = JSON.parse(payload); } catch { throw new Error(JSON.stringify({ status: response.status, code: "invalid_sse_json", message: "Gateway returned malformed SSE JSON" })); }
    const delta = parsed as ChatDelta;
    if (delta.error) throw new Error(JSON.stringify({ status: response.status, code: delta.error.code || "gateway_error", message: delta.error.message || "Gateway stream error" }));
    onDelta(delta);
  };
  const line = (value: string) => {
    if (value === "") { dispatch(); return; }
    if (value.startsWith(":")) return;
    const colon = value.indexOf(":");
    const field = colon < 0 ? value : value.slice(0, colon);
    let content = colon < 0 ? "" : value.slice(colon + 1);
    if (content.startsWith(" ")) content = content.slice(1);
    if (field === "data") dataLines.push(content);
  };
  try {
    for (;;) {
      const part = await reader.read();
      buffer += decoder.decode(part.value || new Uint8Array(), { stream: !part.done });
      const lines = buffer.split(/\r\n|\n|\r/);
      buffer = lines.pop() || "";
      for (const item of lines) line(item);
      if (part.done) {
        if (buffer) line(buffer);
        buffer = "";
        if (dataLines.length) dispatch();
        if (!doneSeen) throw new Error(JSON.stringify({ status: response.status, code: "incomplete_stream", message: "Gateway stream ended before [DONE]" }));
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
function boundedInteger(value: unknown, name: string, fallback: number, minimum: number, maximum: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) throw new Error(JSON.stringify({code:"invalid_admin_history_parameter",message:name + " must be an integer"}));
  return Math.max(minimum,Math.min(maximum,value));
}
function adminStatusSchemaError(message: string): Error { return new Error(JSON.stringify({code:"admin_status_schema_error",message})); }
function parseAdminStatus(payload: unknown): AdminStatus {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw adminStatusSchemaError("Gateway admin status response must be a JSON object");
  const value=payload as Record<string,unknown>;
  if (value.gateway !== undefined && (!value.gateway || typeof value.gateway !== "object" || Array.isArray(value.gateway))) throw adminStatusSchemaError("Gateway admin status field gateway must be an object when present");
  if (value.ollama !== undefined && (!value.ollama || typeof value.ollama !== "object" || Array.isArray(value.ollama))) throw adminStatusSchemaError("Gateway admin status field ollama must be an object when present");
  if (value.tunnel !== undefined && typeof value.tunnel !== "string") throw adminStatusSchemaError("Gateway admin status field tunnel must be string when present");
  if (value.clients !== undefined && !Array.isArray(value.clients)) throw adminStatusSchemaError("Gateway admin status field clients must be an array when present");
  if (value.online !== undefined && (typeof value.online !== "number" || !Number.isFinite(value.online))) throw adminStatusSchemaError("Gateway admin status field online must be a finite number when present");
  if (value.stats !== undefined && (!value.stats || typeof value.stats !== "object" || Array.isArray(value.stats))) throw adminStatusSchemaError("Gateway admin status field stats must be an object when present");
  if (value.recent !== undefined && !Array.isArray(value.recent)) throw adminStatusSchemaError("Gateway admin status field recent must be an array when present");
  return value as AdminStatus;
}
function filesError(code: string, message: string): Error { return new Error(JSON.stringify({code,message})); }
/**
 * Tell the gateway which folder the user actually chose.
 *
 * The desktop picks the workspace, but the file and shell tools run in the
 * Python gateway; in a packaged build its own root is resources/, so without
 * this call every fs.* and shell.run landed inside the install directory.
 */
/** The file tools follow the same folder the user picked. */
function publishWorkspaceToTools(): void {
  configureTools(selectedFilesRoot || process.cwd());
}

function publishWorkspaceToGateway(): void {
  try {
    const snapshot = gateway.snapshot();
    if (!snapshot.ready) return;
    void adminJson("admin/workspace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: selectedFilesRoot || "" }) }).catch(() => undefined);
  } catch { /* the gateway may not be running; the next start reads the env */ }
}

function filesRootOrThrow(): string { if (!selectedFilesRoot) throw filesError("root_not_selected","Choose a workspace root first"); return selectedFilesRoot; }
/**
 * Resolve a path a deliverable may name: workspace-relative when a root is set,
 * or absolute. Reading a file is root-scoped on purpose; naming a finished
 * artefact is not, because installers and exports live outside the workspace.
 */
/**
 * One image for the model, as base64. Reads the same way a deliverable path
 * does (workspace-relative or absolute) and refuses anything that is not a
 * real image by magic bytes, because the extension is not evidence.
 */
const IMAGE_MIME: Array<{ mime: string; magic: number[]; marker?: { offset: number; bytes: number[] } }> = [
  { mime: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  { mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  { mime: "image/gif", magic: [0x47, 0x49, 0x46, 0x38] },
  // RIFF alone also matches WAV and AVI, so a WebP must spell WEBP at offset 8.
  { mime: "image/webp", magic: [0x52, 0x49, 0x46, 0x46], marker: { offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] } },
];
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

type ImageForModel = {
  ok: boolean;
  mime?: string;
  data?: string;
  bytes?: number;
  path?: string;
  size?: { width: number; height: number };
  original?: { width: number; height: number; bytes: number };
  resized?: { width: number; height: number };
  error?: string;
};

/**
 * The bytes a model should see.
 *
 * A file on disk is not what a model should be billed for: a 4K screenshot costs
 * thousands of tokens at full size and some routes refuse it outright. The picture is
 * decoded, and when it is over the limits it is scaled by one factor and re-encoded in
 * its own format (PNG stays PNG, JPEG stays JPEG), so proportions survive. A format
 * this process cannot decode is passed through untouched rather than dropped.
 */
function readImageForModel(rawPath: unknown): ImageForModel {
  const { real, rel } = resolveStatPath(rawPath);
  const info = statSync(real);
  if (info.isDirectory()) return { ok: false, error: "is_a_directory" };
  if (info.size > MAX_IMAGE_BYTES) return { ok: false, error: "image_too_large" };
  const bytes = readFileSync(real);
  const match = IMAGE_MIME.find((item) => item.magic.every((byte, index) => bytes[index] === byte)
    && (!item.marker || item.marker.bytes.every((byte, index) => bytes[item.marker!.offset + index] === byte)));
  if (!match) return { ok: false, error: "not_an_image" };
  const path = rel || real;
  const source = nativeImage.createFromBuffer(bytes);
  if (source.isEmpty()) {
    // Chromium could not decode it here (some GIF/WebP variants): send the bytes as
    // they are instead of pretending the picture is unreadable.
    return { ok: true, mime: match.mime, data: bytes.toString("base64"), bytes: info.size, path };
  }
  const measured = source.getSize();
  const fit = fitImageSize(measured);
  if (!fit.scaled) {
    return { ok: true, mime: match.mime, data: bytes.toString("base64"), bytes: info.size, path, size: { width: measured.width, height: measured.height } };
  }
  const shrunk = source.resize({ width: fit.width, height: fit.height, quality: "good" });
  const encoded = match.mime === "image/jpeg" ? shrunk.toJPEG(82) : shrunk.toPNG();
  return {
    ok: true,
    mime: match.mime === "image/jpeg" ? "image/jpeg" : "image/png",
    data: encoded.toString("base64"),
    bytes: encoded.length,
    path,
    size: { width: fit.width, height: fit.height },
    original: { width: measured.width, height: measured.height, bytes: info.size },
    resized: { width: fit.width, height: fit.height },
  };
}

/**
 * Normalize an image the user attached in the composer (a data URL from FileReader).
 * The bytes never came from a workspace path, so they are checked by magic bytes and
 * size rather than path containment. Oversized dimensions are scaled by the same
 * rule read_image uses; the renderer keeps the result in memory for the model turn.
 */
function normalizeImageDataUrl(raw: unknown): { ok: boolean; mime?: string; data?: string; bytes?: number; width?: number; height?: number; scaled?: boolean; original?: { width: number; height: number; bytes: number }; error?: string } {
  if (typeof raw !== "string" || raw.length > 8_000_000) return { ok: false, error: "image_too_large" };
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(raw);
  if (!match) return { ok: false, error: "not_an_image" };
  if (match[2].length % 4 !== 0) return { ok: false, error: "not_an_image" };
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > 5_000_000) return { ok: false, error: "image_too_large" };
  const kind = IMAGE_MIME.find((item) => item.magic.every((byte, index) => bytes[index] === byte)
    && (!item.marker || item.marker.bytes.every((byte, index) => bytes[item.marker!.offset + index] === byte)));
  if (!kind) return { ok: false, error: "not_an_image" };
  const original = { mime: kind.mime, data: bytes.toString("base64"), bytes: bytes.length };
  const MAX_OUTPUT = 4 * 1024 * 1024;
  const source = nativeImage.createFromDataURL("data:" + kind.mime + ";base64," + original.data);
  if (source.isEmpty()) {
    if (bytes.length > MAX_OUTPUT) return { ok: false, error: "image_too_large" };
    return { ok: true, mime: kind.mime, data: original.data, bytes: bytes.length, scaled: false };
  }
  const measured = source.getSize();
  const fit = fitImageSize(measured);
  if (!fit.scaled && bytes.length <= MAX_OUTPUT) {
    return { ok: true, mime: kind.mime, data: original.data, bytes: bytes.length, width: measured.width, height: measured.height, scaled: false };
  }
  const shrunk = fit.scaled ? source.resize({ width: fit.width, height: fit.height, quality: "good" }) : source;
  const width = fit.scaled ? fit.width : measured.width;
  const height = fit.scaled ? fit.height : measured.height;
  let mime = kind.mime === "image/jpeg" ? "image/jpeg" : "image/png";
  let encoded = mime === "image/jpeg" ? shrunk.toJPEG(82) : shrunk.toPNG();
  if (encoded.length > MAX_OUTPUT) { mime = "image/jpeg"; encoded = shrunk.toJPEG(82); }
  if (!encoded.length || encoded.length > MAX_OUTPUT) return { ok: false, error: "image_too_large" };
  return { ok: true, mime, data: encoded.toString("base64"), bytes: encoded.length, width, height, scaled: fit.scaled, ...(fit.scaled ? { original: { width: measured.width, height: measured.height, bytes: bytes.length } } : {}) };
}

/** Whether an absolute path is readable under the same rule fs.read follows. */
function isReadableAbsolute(real: string): boolean {
  try {
    const allowed = safeReadPath(real);
    return resolve(allowed) === resolve(real);
  } catch { return false; }
}

function resolveStatPath(raw: unknown): { real: string; rel: string | null } {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value || value.includes("\0") || value.length > 1000) throw filesError("invalid_path", "Path must be a non-empty string");
  const absolute = /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\") || value.startsWith("/");
  if (absolute) {
    // An absolute path used to skip containment entirely: read_image could open any
    // picture on the machine and attach it to the next model request. It now follows
    // the same rule fs.read does — workspace, tool log, or a folder the user granted.
    let real: string;
    try { real = realpathSync(value); } catch { throw filesError("not_found", "Path does not exist"); }
    if (!isReadableAbsolute(real)) throw filesError("out_of_scope", "Path is outside the workspace, the tool log and any granted folder");
    return { real, rel: null };
  }
  return { real: validateFilePath(value), rel: value.replaceAll("\\", "/") };
}
function validateFilePath(raw: unknown): string { if (typeof raw !== "string" || !raw.trim()) throw filesError("invalid_path","Path must be a non-empty relative path"); if (raw.includes("\0") || raw.includes("\\") || /^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith("/") || raw.startsWith("\\")) throw filesError("invalid_path","Absolute, UNC, and NUL paths are not allowed"); const root=filesRootOrThrow(); const candidate=resolve(root,raw); const rel=relative(root,candidate); if (rel.startsWith(".."+sep) || rel===".." || rel.includes(".."+sep)) throw filesError("out_of_scope","Path is outside the selected root"); let real:string; try { real=realpathSync(candidate); } catch { throw filesError("not_found","Path does not exist"); } const rr=realpathSync(root); const rrel=relative(rr,real); if (rrel.startsWith(".."+sep) || rrel===".." || /^[A-Za-z]:/.test(rrel)) throw filesError("out_of_scope","Path is outside the selected root"); return real; }
function parseFileLimit(raw: unknown, fallback: number, max: number, name: string, minimum=1): number { if (raw===undefined) return fallback; if(typeof raw!=="number"||!Number.isInteger(raw)||raw<minimum||raw>max) throw filesError("invalid_parameter",name+" is outside the allowed range"); return raw; }
function fileEntry(real: string, root: string): {name:string;rel:string;isDir:boolean;size:number;mtime:number;ext:string} { const info=statSync(real); const name=basename(real); return {name,rel:relative(root,real).replaceAll(sep,"/"),isDir:info.isDirectory(),size:info.isFile()?info.size:0,mtime:info.mtimeMs,ext:info.isFile()?extname(name):""}; }
function readUtf8Bounded(path: string): string { let bytes: Buffer; try { bytes=readFileSync(path); } catch { throw filesError("not_found","File does not exist"); } if (bytes.length>fileLimits.readBytes) throw filesError("too_large","File exceeds read limit"); try { return new TextDecoder("utf-8",{fatal:true}).decode(bytes); } catch { throw filesError("binary_file","File is not valid UTF-8"); } }
function registerFilesIpc(): void {
  ipcMain.handle("files:choose-root", async (event) => { assertSender(event); const result=await dialog.showOpenDialog(mainWindow ?? BrowserWindow.getFocusedWindow()!,{properties:["openDirectory","createDirectory"]}); if(result.canceled||!result.filePaths[0]) return {selected:Boolean(selectedFilesRoot),path:selectedFilesRoot}; try { const root=realpathSync(result.filePaths[0]); if(!statSync(root).isDirectory()) throw new Error(); selectedFilesRoot=root; publishWorkspaceToGateway(); publishWorkspaceToTools(); setMemoryLocation(memoryPath(), memoryWorkspaceKey()); return {selected:true,path:root}; } catch { throw filesError("invalid_root","Selected root is not a directory"); } });
  // effective is the root the tools actually use: with nothing chosen that is the
  // process cwd, and the prompt has to name the real one, not an empty selection.
  ipcMain.handle("files:current", (event) => { setMemoryLocation(memoryPath(), memoryWorkspaceKey());
     assertSender(event); return {selected:Boolean(selectedFilesRoot),path:selectedFilesRoot,effective:workspaceCwd(undefined)}; }); ipcMain.handle("workspace:instructions", (event) => { assertSender(event); return readProjectInstructions(selectedFilesRoot || process.cwd()); });
  // Choosing where downloads are cached must not silently repoint the workspace,
  // which is also the file browser root and the terminal cwd.
  ipcMain.handle("files:choose-cache-dir", async (event) => {
    assertSender(event);
    const result = await dialog.showOpenDialog(mainWindow ?? BrowserWindow.getFocusedWindow()!, { properties: ["openDirectory", "createDirectory"] });
    if (result.canceled || !result.filePaths[0]) return { selected: false, path: "" };
    try {
      const dir = realpathSync(result.filePaths[0]);
      if (!statSync(dir).isDirectory()) throw new Error();
      return { selected: true, path: dir };
    } catch { throw filesError("invalid_root", "Selected folder is not a directory"); }
  });
  ipcMain.handle("files:tree", (event, raw: unknown) => { assertSender(event); const v=raw&&typeof raw==="object"?raw as Record<string,unknown>:{}; if(v.path!==undefined && (typeof v.path!=="string" || v.path!=="." && !v.path.trim())) throw filesError("invalid_path","Path must be relative"); const start=v.path===undefined||v.path==="."?filesRootOrThrow():validateFilePath(v.path); const depth=parseFileLimit(v.depth,1,fileLimits.treeDepth,"depth",0); const limit=parseFileLimit(v.limit,100,fileLimits.treeLimit,"limit"); const results:{name:string;rel:string;isDir:boolean;size:number;mtime:number;ext:string}[]=[]; const walk=(dir:string,d:number) => { if(results.length>=limit||d>depth)return; let entries; try{entries=readdirSync(dir,{withFileTypes:true});}catch{throw filesError("read_failed","Unable to read directory");} for(const e of entries){if(results.length>=limit)break; const full=join(dir,e.name); let real:string; try{real=realpathSync(full);}catch{continue;} try{const root=filesRootOrThrow(); const rr=relative(root,real); if(rr.startsWith(".."+sep)||rr==="..")continue; const rel=rr.replaceAll(sep,"/"); results.push(fileEntry(real,root)); if(e.isDirectory())walk(real,d+1);}catch{} } }; walk(start,0); return {ok:true,results,count:results.length}; });
  ipcMain.handle("files:search", (event, raw: unknown) => { assertSender(event); if(!raw||typeof raw!=="object")throw filesError("invalid_request","Search request must be an object"); const v=raw as Record<string,unknown>; if(typeof v.query!=="string"||!v.query)throw filesError("missing_required","query is required"); if(v.query.length>200)throw filesError("query_too_long","query exceeds 200 characters"); const limit=parseFileLimit(v.limit,50,fileLimits.searchLimit,"limit"); if(v.path!==undefined && (typeof v.path!=="string" || v.path!=="." && !v.path.trim())) throw filesError("invalid_path","Path must be relative"); const start=v.path===undefined||v.path==="."?filesRootOrThrow():validateFilePath(v.path); const include=typeof v.include==="string"?v.include:null; const results:{rel:string;line:number;text:string}[]=[]; const walk=(dir:string) => {if(results.length>=limit)return; let entries;try{entries=readdirSync(dir,{withFileTypes:true});}catch{return;}for(const e of entries){if(results.length>=limit)break;const full=join(dir,e.name);let real;try{real=realpathSync(full);}catch{continue;}const rootReal=filesRootOrThrow();const guard=relative(rootReal,real);if(guard.startsWith(".."+sep)||guard===".."||isAbsolute(guard))continue;const rel=guard.replaceAll(sep,"/");if(e.isDirectory())walk(real);else if((!include||rel.includes(include))){let text;try{text=readUtf8Bounded(real);}catch(error){if(error instanceof Error && error.message.includes("too_large")) continue; continue;}const index=text.indexOf(v.query as string); if(index>=0){const line=text.slice(0,index).split(/\r?\n/).length; results.push({rel,line,text:text.split(/\r?\n/)[line-1]??""});}}}};walk(start);return {ok:true,count:results.length,results}; });
  ipcMain.handle("files:read", (event, raw: unknown) => { assertSender(event); if(!raw||typeof raw!=="object")throw filesError("invalid_request","Read request must be an object"); const v=raw as Record<string,unknown>; const path=validateFilePath(v.path); const start=parseFileLimit(v.start,1,Number.MAX_SAFE_INTEGER,"start"); const lines=parseFileLimit(v.lines,100,fileLimits.readLines,"lines"); const text=readUtf8Bounded(path); const all=text.split(/\r?\n/); const end=Math.min(all.length,start+lines-1); return {ok:true,path:relative(filesRootOrThrow(),path).replaceAll(sep,"/"),start,end,total:all.length,text:all.slice(start-1,end).join("\n")}; });
  ipcMain.handle("files:image", (event, raw: unknown) => { assertSender(event); const v=raw&&typeof raw==="object"?raw as Record<string,unknown>:{}; return readImageForModel(v.path); });
  ipcMain.handle("files:normalize-image", (event, raw: unknown) => { assertSender(event); const v=raw&&typeof raw==="object"?raw as Record<string,unknown>:{}; return normalizeImageDataUrl(v.dataUrl); });
  ipcMain.handle("files:stat", (event, raw: unknown) => { assertSender(event); const v=raw&&typeof raw==="object"?raw as Record<string,unknown>:{}; const {real,rel}=resolveStatPath(v.path); const info=statSync(real); return {ok:true,path:rel||real,absolute:real,isDir:info.isDirectory(),size:info.size,mtime:Math.round(info.mtimeMs)}; });
}
function registerGatewayIpc(): void {
  // Health answers for the app itself: Ollama reachable? How many models?
  // The gateway is an optional extra and never gates this call.
  ipcMain.handle(channels.health, async (event): Promise<GatewayHealth> => {
    assertSender(event);
    const snapshot = gateway.snapshot();
    // When our supervised gateway is ready, report what it actually serves:
    // clients_online and tunnel are real values there, not placeholders.
    if (snapshot.ready) {
      const live = await healthFromOwnGateway(snapshot.base);
      if (live) return { ...live, ...gatewayHealthFields() };
    }
    try {
      const models = await ollamaModels();
      return { ok: true, gateway: "direct", ollama: true, models: models.length, uptime_s: 0, clients_online: 0, tunnel: "", ...gatewayHealthFields() };
    } catch {
      return { ok: true, gateway: "direct", ollama: false, models: 0, uptime_s: 0, clients_online: 0, tunnel: "", ...gatewayHealthFields() };
    }
  });
  ipcMain.handle(channels.adminHistory, async (event, rawAdminKey: unknown, rawQuery: unknown): Promise<AdminHistoryResponse> => {
    assertSender(event);
    const adminKey=resolveAdminKey(rawAdminKey);
    if (rawQuery !== undefined && (!rawQuery || typeof rawQuery !== "object" || Array.isArray(rawQuery))) throw new Error(JSON.stringify({code:"invalid_admin_history_request",message:"Admin history query must be an object"}));
    const query=(rawQuery || {}) as AdminHistoryQuery;
    const limit=boundedInteger(query.limit,"limit",1000,1,5000);
    const days=boundedInteger(query.days,"days",7,1,365);
    const url=gatewayUrl(gatewayBase(),"admin/history");
    url.searchParams.set("limit",String(limit));
    url.searchParams.set("days",String(days));
    const response=await fetch(url,{signal:AbortSignal.timeout(5000),headers:{Accept:"application/json","X-Admin-Key":adminKey}});
    if (!response.ok) { const body=await response.json().catch(() => null); throw new Error(JSON.stringify(errorPayload(response.status,body,"Gateway admin history HTTP " + response.status))); }
    try { return await response.json(); } catch { throw new Error(JSON.stringify({code:"admin_history_schema_error",message:"Gateway admin history response must be valid JSON"})); }
  });
  ipcMain.handle(channels.models, async (event, apiKey: unknown): Promise<GatewayModelsResponse> => { assertSender(event); const response = await fetch(gatewayUrl(gatewayBase(),"api/tags"), {headers:{Accept:"application/json","X-API-Key":localApiKey()}}); if (!response.ok) throw new Error(JSON.stringify(errorPayload(response.status, await response.json().catch(() => null), "Gateway models HTTP " + response.status))); return response.json() as Promise<GatewayModelsResponse>; });
  ipcMain.handle(channels.adminStatus, async (event, rawAdminKey: unknown): Promise<AdminStatus> => {
    assertSender(event);
    const adminKey=resolveAdminKey(rawAdminKey);
    const response=await fetch(gatewayUrl(gatewayBase(),"admin/status"),{signal:AbortSignal.timeout(5000),headers:{Accept:"application/json","X-Admin-Key":adminKey}});
    if (!response.ok) { const body=await response.json().catch(() => null); throw new Error(JSON.stringify(errorPayload(response.status,body,"Gateway admin status HTTP " + response.status))); }
    let payload: unknown;
    try { payload=await response.json(); } catch { throw adminStatusSchemaError("Gateway admin status response must be valid JSON"); }
    return parseAdminStatus(payload);
  });
  ipcMain.handle(channels.adminErrors, async (event, rawAdminKey: unknown, rawLimit: unknown): Promise<AdminErrorRecord[]> => {
    assertSender(event);
    const adminKey=resolveAdminKey(rawAdminKey);
    const limit=boundedInteger(rawLimit,"limit",50,1,200);
    const url=gatewayUrl(gatewayBase(),"admin/errors");
    url.searchParams.set("limit",String(limit));
    const response=await fetch(url,{signal:AbortSignal.timeout(5000),headers:{Accept:"application/json","X-Admin-Key":adminKey}});
    if (!response.ok) { const body=await response.json().catch(() => null); throw new Error(JSON.stringify(errorPayload(response.status,body,"Gateway admin errors HTTP " + response.status))); }
    let payload: unknown;
    try { payload=await response.json(); } catch { throw new Error(JSON.stringify({code:"admin_errors_schema_error",message:"Gateway admin errors response must be valid JSON"})); }
    if (!Array.isArray(payload)) throw new Error(JSON.stringify({code:"admin_errors_schema_error",message:"Gateway admin errors response must be an array"}));
    return payload as AdminErrorRecord[];
  });
  ipcMain.handle(channels.adminClients, async (event, rawAdminKey: unknown): Promise<AdminClientsResponse> => {
    assertSender(event);
    const adminKey=resolveAdminKey(rawAdminKey);
    const response=await fetch(gatewayUrl(gatewayBase(),"admin/clients"),{signal:AbortSignal.timeout(5000),headers:{Accept:"application/json","X-Admin-Key":adminKey}});
    if (!response.ok) { const body=await response.json().catch(() => null); throw new Error(JSON.stringify(errorPayload(response.status,body,"Gateway admin clients HTTP " + response.status))); }
    let payload: unknown;
    try { payload=await response.json(); } catch { throw new Error(JSON.stringify({code:"admin_clients_schema_error",message:"Gateway admin clients response must be valid JSON"})); }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error(JSON.stringify({code:"admin_clients_schema_error",message:"Gateway admin clients response must be an object"}));
    const value=payload as Record<string,unknown>;
    if (!Array.isArray(value.clients)) throw new Error(JSON.stringify({code:"admin_clients_schema_error",message:"Gateway admin clients response field clients must be an array"}));
    return value as AdminClientsResponse;
  });
  ipcMain.on(channels.cancel, (event, requestId: unknown) => { assertSender(event); if (typeof requestId === "string") chatControllers.get(requestId)?.abort(); });
  ipcMain.handle(channels.stream, async (event, raw: unknown): Promise<void> => {
    assertSender(event); if (!raw || typeof raw !== "object") throw new Error("Invalid chat request"); const value = raw as Record<string,unknown>; const requestId = required(value.requestId,"request id"); const model = required(value.model,"model"); const messages = value.messages; if (!Array.isArray(messages)) throw new Error("Invalid messages"); if (chatControllers.has(requestId)) throw new Error("Duplicate request id");
    const target = turnTargetFor(value);
    if (target.route !== "ollama" && !target.baseUrl) throw new Error("Invalid base URL");
    const controller = new AbortController(); chatControllers.set(requestId,controller);
    let completed=false; let doneSeen=false;
    const sendComplete=(error?:GatewayError) => { if (completed || (!error && !doneSeen)) return; completed=true; event.sender.send(channels.complete,{requestId,error}); };
    try {
      // Tool definitions are forwarded, never interpreted here: the provider or
      // the local gateway decides what the model may call.
      const toolSpecs = Array.isArray(value.tools) ? value.tools : undefined;
      const emit = (delta: ChatDelta) => { if (!event.sender.isDestroyed()) event.sender.send(channels.delta,{requestId,delta}); };
      if (target.route === "gateway") {
        await streamGatewayTarget(target, messages as GatewayMessage[], { tools: toolSpecs }, controller.signal, emit);
      } else if (target.route === "ollama") {
        await streamProvider(
          { kind: "ollama", baseUrl: target.baseUrl, model },
          messages as GatewayMessage[],
          controller.signal,
          emit,
          toolSpecs,
        );
      } else {
        await streamProvider({
          kind: target.kind,
          baseUrl: target.baseUrl,
          apiKey: target.apiKey,
          model: target.model,
          agentId: target.agentId,
          maxTokens: target.maxTokens,
          reasoningEffort: target.reasoningEffort,
        }, messages as GatewayMessage[], controller.signal, emit, toolSpecs);
      }
      doneSeen = true; sendComplete();
    } catch (reason) { let error:GatewayError; if (controller.signal.aborted) error={code:"aborted",message:"Gateway stream aborted"}; else { const message=reason instanceof Error?reason.message:String(reason); try { error=JSON.parse(message) as GatewayError; } catch { error={message}; } } sendComplete(error); } finally { chatControllers.delete(requestId); }
  });
}
registerFilesIpc();

// ---------- terminal ----------
const terminalChannels = { start:"terminal:start", cancel:"terminal:cancel", output:"terminal:output", complete:"terminal:complete" } as const;
const terminalProcesses = new Map<string, ChildProcess>();
const terminalBridge = new TerminalBridge();
function realpathSyncSafe(target: string): string { try { return realpathSync(target); } catch { return resolve(target); } }
// A shell spawns its own children (npm, python, git). Killing only the shell
// leaves them running, so the whole tree is taken down on Windows.
function killProcessTree(child: ChildProcess): void {
  if (process.platform === "win32" && child.pid) {
    try { spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" }); return; } catch { /* fall through */ }
  }
  try { child.kill(); } catch { /* already gone */ }
}
function stopAllTerminals(): void {
  for (const child of terminalProcesses.values()) killProcessTree(child);
  terminalProcesses.clear();
  terminalJobs.clear();
  jobCenter.stopAll();
}
/**
 * Resolve the directory a command may run in. The renderer can only ever point
 * inside the workspace it picked; anything else falls back to that root.
 */
function workspaceCwd(requested: string | undefined): string {
  const asked = typeof requested === "string" && requested.trim() ? resolve(requested) : null;
  let cwd = process.cwd();
  // With no workspace chosen, an arbitrary absolute path must not become the cwd:
  // the caller is a model, and "ask for a folder" is not a scope decision.
  if (!selectedFilesRoot) return cwd;
  const rootReal = realpathSyncSafe(selectedFilesRoot);
  cwd = asked ?? rootReal;
  const inside = relative(rootReal, realpathSyncSafe(cwd));
  if (!inside || inside.startsWith(".." + sep) || inside === ".." || isAbsolute(inside)) cwd = rootReal;
  try { if (!statSync(cwd).isDirectory()) cwd = rootReal; } catch { cwd = rootReal; }
  return cwd;
}
function registerTerminalIpc(): void {
  ipcMain.handle("terminal:bridge", (event, action: unknown) => {
    assertSender(event);
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error("Invalid terminal sender");
    if (action !== "on" && action !== "off" && action !== "status" && action !== "inbox") throw new Error("Invalid bridge command");
    return terminalBridge.run(action);
  });
  ipcMain.handle(terminalChannels.start, async (event, raw: unknown) => {
    assertSender(event);
    if (!raw || typeof raw !== "object") throw new Error("Invalid terminal request");
    const value = raw as Record<string, unknown>;
    const command = required(value.command, "command");
    if (command.length > 4000 || /[\r\n]/.test(command)) throw new Error("Invalid terminal command");
    const requestId = "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    // The renderer only ever runs commands inside the workspace it picked. The
    // old code accepted any cwd from the renderer and never read the policy
    // field, so a compromised renderer could run inside any folder on the disk.
    const cwd = workspaceCwd(typeof value.cwd === "string" ? value.cwd : undefined);
    // With no workspace chosen the renderer cannot pick a directory at all: the
    // command runs in the app process directory, as it always did.

    // Run through the platform shell, but never let the renderer choose the
    // executable: shell true resolved whatever PATH offered first.
    const shellExe = process.platform === "win32" ? (process.env.ComSpec || "cmd.exe") : "/bin/sh";
    const shellArgs = process.platform === "win32" ? ["/d", "/s", "/c", '"' + command + '"'] : ["-c", command];
    const child = spawn(shellExe, shellArgs, { cwd, windowsHide: true, windowsVerbatimArguments: process.platform === "win32", env: { ...process.env } });
    terminalProcesses.set(requestId, child);
    // The terminal panel and the Jobs page are two views of the same process.
    const jobId = jobCenter.create({ kind: "shell", title: command, command }).id;
    terminalJobs.set(requestId, jobId);
    jobCenter.attachKill(jobId, () => killProcessTree(child));
    const send = (stream: "stdout" | "stderr", chunk: string) => {
      jobCenter.append(jobId, stream, chunk);
      if (!event.sender.isDestroyed()) event.sender.send(terminalChannels.output, { id: requestId, stream, text: chunk });
    };
    child.stdout?.on("data", (data: Buffer) => send("stdout", decodeConsole(data)));
    child.stderr?.on("data", (data: Buffer) => send("stderr", decodeConsole(data)));
    child.once("error", (error: Error) => { terminalProcesses.delete(requestId); terminalJobs.delete(requestId); jobCenter.finish(jobId, "failed", null, error.message); if (!event.sender.isDestroyed()) event.sender.send(terminalChannels.complete, { id: requestId, code: null, signal: null, error: { code: "spawn_failed", message: error.message } }); });
    child.once("exit", (code: number | null) => { terminalProcesses.delete(requestId); terminalJobs.delete(requestId); jobCenter.finish(jobId, code === 0 ? "done" : "failed", code); if (!event.sender.isDestroyed()) event.sender.send(terminalChannels.complete, { id: requestId, code, signal: null }); });
    return { id: requestId };
  });
  // Detaching one view is not a cancel request; cancelling kills the tree.
  ipcMain.on("terminal:unsubscribe", (event) => { assertSender(event); });
  ipcMain.on(terminalChannels.cancel, (event, requestId: unknown) => {
    assertSender(event);
    if (typeof requestId !== "string") return;
    const child = terminalProcesses.get(requestId);
    if (!child) return;
    killProcessTree(child);
    terminalProcesses.delete(requestId);
    const jobId = terminalJobs.get(requestId);
    if (jobId) { jobCenter.finish(jobId, "cancelled"); terminalJobs.delete(requestId); }
  });
}

// ---------- direct Ollama (core capability, gateway optional) ----------
/**
 * The desktop app owns its own local-model capability. Talking to the gateway
 * for health, the model list or a chat turn meant one broken accessory took the
 * whole app down, which is exactly what a version bump did once. Ollama is
 * reachable on this machine regardless of whether the gateway runs.
 */
const OLLAMA_DEFAULT_PORT = 11434;

/** Where Ollama listens: env override, saved config, or the conventional port. */
function ollamaBase(): URL {
  const override = process.env.OLLAMA_HOST?.trim();
  if (override) {
    try { return new URL(/^https?:\/\//.test(override) ? override : "http://" + override); } catch { /* fall through */ }
  }
  let port = OLLAMA_DEFAULT_PORT;
  const candidates = [join(app.getPath("userData"), "gateway_config.json"), join(productRoot, "config", "gateway_config.json")];
  for (const file of candidates) {
    try {
      const config = JSON.parse(readFileSync(file, "utf8")) as { upstream_port?: number };
      if (typeof config.upstream_port === "number" && config.upstream_port > 0 && config.upstream_port < 65536) { port = config.upstream_port; break; }
    } catch { /* try the next candidate */ }
  }
  return new URL("http://127.0.0.1:" + port);
}

async function ollamaJson<T>(path: string, init?: RequestInit, timeoutMs = 10000): Promise<T> {
  const response = await fetch(new URL(path, ollamaBase()), {
    ...init,
    headers: { Accept: "application/json", ...(init?.headers as Record<string, string> | undefined) },
    signal: init?.signal ?? AbortSignal.timeout(timeoutMs),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : "";
    throw new Error(JSON.stringify({ code: "ollama_http_" + response.status, message: detail || "Ollama returned HTTP " + response.status }));
  }
  return body as T;
}

type OllamaTags = { models?: Array<{ name?: string; model?: string; size?: number }> };
type OllamaRunning = { models?: Array<{ name?: string; model?: string }> };

/** Installed models, with the ones currently held in memory flagged. */
async function ollamaModels(): Promise<Array<{ name: string; size: number; loaded: boolean }>> {
  const tags = await ollamaJson<OllamaTags>("/api/tags", { method: "GET" });
  const running = await ollamaJson<OllamaRunning>("/api/ps", { method: "GET" }).catch(() => ({ models: [] as OllamaRunning["models"] }));
  const loaded = new Set((running.models || []).map((item) => String(item.name || item.model || "")));
  return (tags.models || [])
    .map((item) => {
      const name = String(item.name || item.model || "");
      return { name, size: Number(item.size || 0), loaded: loaded.has(name) };
    })
    .filter((item) => item.name);
}

/** Load a model into memory, or drop it (keep_alive 0). */
async function ollamaLoad(model: string, keepAlive: string): Promise<void> {
  await ollamaJson("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt: "", stream: false, keep_alive: keepAlive }),
  }, 180000);
}

// ---------- model management ----------
const modelChannels = { list:"models:list", pull:"models:pull", remove:"models:delete", start:"models:start", stop:"models:stop" } as const;
function adminHeaders(): Record<string,string> { return { Accept:"application/json", "X-Admin-Key": resolveAdminKey(undefined) }; }
async function adminJson(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(gatewayUrl(gatewayBase(), path), { ...init, signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(120000)]) : AbortSignal.timeout(120000), headers: { ...adminHeaders(), ...(init?.headers as Record<string,string> | undefined) } });
  if (!response.ok) { const body = await response.json().catch(() => null); throw new Error(JSON.stringify(errorPayload(response.status, body, "Gateway " + path + " HTTP " + response.status))); }
  return response.json().catch(() => ({}));
}
function parseToolsResponse(payload: unknown): {ok:true;tools:Array<{name:string;description:string;schema:Record<string,unknown>;danger:boolean;permission:string|null}>;count:number} {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error(JSON.stringify({code:"tools_schema_error",message:"Tools response must be an object"}));
  const value = payload as Record<string, unknown>;
  if (value.ok !== true || !Array.isArray(value.tools) || typeof value.count !== "number" || !Number.isInteger(value.count) || value.count !== value.tools.length) throw new Error(JSON.stringify({code:"tools_schema_error",message:"Invalid tools response shape"}));
  const forbidden = new Set(["callable","handler","args"]);
  const inspect = (item: unknown): void => { if (!item || typeof item !== "object") return; if (Array.isArray(item)) { for (const child of item) inspect(child); return; } for (const [key, child] of Object.entries(item as Record<string, unknown>)) { if (forbidden.has(key)) throw new Error(JSON.stringify({code:"tools_schema_error",message:"Tools response contains forbidden executable field: "+key})); inspect(child); } };
  inspect(value);
  const tools = value.tools.map((raw, index) => { if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(JSON.stringify({code:"tools_schema_error",message:"Invalid tool descriptor at index "+index})); const item=raw as Record<string,unknown>; if (typeof item.name !== "string" || !item.name || typeof item.description !== "string" || !item.schema || typeof item.schema !== "object" || Array.isArray(item.schema) || typeof item.danger !== "boolean" || (item.permission !== null && typeof item.permission !== "string")) throw new Error(JSON.stringify({code:"tools_schema_error",message:"Invalid tool descriptor at index "+index})); return {name:item.name,description:item.description,schema:item.schema as Record<string,unknown>,danger:item.danger,permission:item.permission as string|null}; });
  return {ok:true,tools,count:value.count};
}
function parseToolCallResponse(payload: unknown): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error(JSON.stringify({code:"tools_schema_error",message:"Tool call response must be an object"}));
  const value=payload as Record<string,unknown>;
  if (typeof value.ok !== "boolean") throw new Error(JSON.stringify({code:"tools_schema_error",message:"Tool call response ok must be boolean"}));
  if (value.approval_required !== undefined && (!value.approval_required || typeof value.approval_required !== "object" || Array.isArray(value.approval_required))) throw new Error(JSON.stringify({code:"tools_schema_error",message:"Invalid approval_required"}));
  // The gateway reports failures as a short string ("approval_required"), not as
  // an object; both shapes are valid on the wire.
  const normalizeError = (raw: unknown): unknown => {
    if (raw === undefined) return undefined;
    if (typeof raw === "string") return raw ? { code: raw, message: raw } : undefined;
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || typeof (raw as Record<string,unknown>).message !== "string") throw new Error(JSON.stringify({code:"tools_schema_error",message:"Invalid tool error"}));
    return raw;
  };
  const error = normalizeError(value.error);
  // The gateway calls the pending record `approval`; the renderer asks for
  // `approval_required`. Without this mapping every tool call looked like a
  // failure and the model retried until the round budget ran out.
  const pending = value.approval_required ?? value.approval;
  const normalized = pending && typeof pending === "object" && !Array.isArray(pending)
    ? { ...value, approval_required: pending, error: error ?? { code: "approval_required", message: "approval_required" } }
    : { ...value, error };
  return normalized;
}
function parseApprovalListResponse(payload: unknown): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error(JSON.stringify({code:"approval_schema_error",message:"Approval response must be an object"}));
  const value=payload as Record<string,unknown>;
  if(typeof value.ok!=="boolean"||!Array.isArray(value.approvals)) throw new Error(JSON.stringify({code:"approval_schema_error",message:"Invalid approval list response"}));
  // The gateway speaks snake_case (request_id / args / created_at); the renderer
  // speaks camelCase. Normalising here keeps one vocabulary on each side instead
  // of failing the whole list with approval_schema_error.
  const text = (raw: unknown): string => (typeof raw === "string" ? raw : typeof raw === "number" ? String(raw) : "");
  const approvals = value.approvals.map((item) => {
    if(!item||typeof item!=="object"||Array.isArray(item)) throw new Error(JSON.stringify({code:"approval_schema_error",message:"Invalid approval record"}));
    const record=item as Record<string,unknown>;
    const row = {
      id: text(record.id),
      requestId: text(record.requestId ?? record.request_id),
      tool: text(record.tool),
      risk: text(record.risk) || "unknown",
      createdAt: text(record.createdAt ?? record.created_at),
      expiresAt: text(record.expiresAt ?? record.expires_at),
      argsRedacted: (record.argsRedacted ?? record.args) as unknown,
      reasons: record.reasons,
    };
    for(const key of ["id","requestId","tool","createdAt","expiresAt"] as const){ if(!row[key]) throw new Error(JSON.stringify({code:"approval_schema_error",message:"Invalid approval record field: "+key})); }
    if(!row.argsRedacted||typeof row.argsRedacted!=="object"||Array.isArray(row.argsRedacted)||!Array.isArray(row.reasons)) throw new Error(JSON.stringify({code:"approval_schema_error",message:"Invalid approval record details"}));
    return row;
  });
  return { ok: value.ok, approvals, count: approvals.length };
}
/** Normalise the gateway's allow/deny answer into the renderer's verdict. */
function parseApprovalDecisionResponse(payload: unknown, id: string, decision: "approved" | "denied"): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error(JSON.stringify({code:"approval_schema_error",message:"Approval decision response must be an object"}));
  const value=payload as Record<string,unknown>;
  if(typeof value.ok!=="boolean") throw new Error(JSON.stringify({code:"approval_schema_error",message:"Invalid approval decision response"}));
  if(!value.ok && value.error === undefined) throw new Error(JSON.stringify({code:"approval_schema_error",message:"Invalid approval decision response"}));
  // Same story as tool errors: "" or a bare code is a valid answer, not a shape error.
  if(value.error!==undefined&&value.error!==""&&typeof value.error!=="string"&&(!value.error||typeof value.error!=="object"||Array.isArray(value.error)||typeof (value.error as Record<string,unknown>).message!=="string")) throw new Error(JSON.stringify({code:"approval_schema_error",message:"Invalid approval decision error"}));
  return {
    ok: value.ok,
    id: typeof value.approval_id === "string" && value.approval_id ? value.approval_id : id,
    decision,
    executed: decision === "approved" && value.result !== undefined,
    result: value.result,
    ...(value.error === undefined || value.error === "" ? {} : {
      error: typeof value.error === "string" ? { code: value.error, message: value.error } : value.error,
    }),
  };
}
async function toolsJson(path: string, init: RequestInit, keyHeader: "X-API-Key" | "X-Admin-Key", fallback: string): Promise<unknown> {
  const response=await fetch(gatewayUrl(gatewayBase(),path),{...init,signal:AbortSignal.timeout(5000),headers:{Accept:"application/json",...(init.headers as Record<string,string>||{}),[keyHeader]:keyHeader==="X-API-Key"?localApiKey():resolveAdminKey(undefined)}}); const body=await response.json().catch(()=>null); if(!response.ok) throw new Error(JSON.stringify(errorPayload(response.status,body,fallback+" HTTP "+response.status))); return body;
}
/** The gateway's tool call path, kept for shared models and for tools the app does not own. */
async function forwardToolCall(value: Record<string, unknown>): Promise<unknown> {
  if (typeof value.requestId !== "string" || !value.requestId.trim() || typeof value.tool !== "string" || !value.tool.trim() || !value.args || typeof value.args !== "object" || Array.isArray(value.args)) {
    throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid tool call request" }));
  }
  const payload = await toolsJson("api/tools/call", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request_id: value.requestId, tool: value.tool, args: value.args }) }, "X-API-Key", "Tool call");
  return parseToolCallResponse(payload);
}

/** Native rewind: per-turn workspace snapshots and restore, internalized from dsh-rewind. */
let rewindStore: RewindStore | null = null;
function registerRewindIpc(): void {
  rewindStore = new RewindStore({ root: join(app.getPath("userData"), "rewind-snapshots") });
  setMutationObserver((tool, args) => rewindStore?.trackBeforeMutation(tool, args));
  const readInput = (raw: unknown) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const row = raw as Record<string, unknown>;
    const sessionId = typeof row.sessionId === "string" ? row.sessionId : "";
    const messageId = typeof row.messageId === "string" ? row.messageId : "";
    const workspace = typeof row.workspace === "string" ? row.workspace : "";
    if (!sessionId || sessionId.length > 256 || !messageId || messageId.length > 256) return null;
    return { sessionId, messageId, workspace };
  };
  const readSession = (raw: unknown) => {
    if (typeof raw === "string") return raw;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "";
    const value = (raw as Record<string, unknown>).sessionId;
    return typeof value === "string" ? value : "";
  };
  ipcMain.handle("rewind:begin-turn", (event, raw: unknown) => {
    assertSender(event); const input = readInput(raw); if (!input) return { ok: false, error: "invalid_request" };
    return rewindStore!.beginTurn(input.sessionId, input.messageId, input.workspace);
  });
  ipcMain.handle("rewind:end-turn", (event, raw: unknown) => {
    assertSender(event); const sessionId = readSession(raw); if (!sessionId) return { ok: false };
    rewindStore!.endTurn(sessionId); return { ok: true };
  });
  ipcMain.handle("rewind:preview", (event, raw: unknown) => {
    assertSender(event); const input = readInput(raw); if (!input) return { ok: false, available: false, changes: [], error: "invalid_request" };
    return rewindStore!.preview(input.sessionId, input.messageId, input.workspace);
  });
  ipcMain.handle("rewind:restore", (event, raw: unknown) => {
    assertSender(event); const input = readInput(raw); if (!input) return { ok: false, error: "invalid_request" };
    return rewindStore!.restore(input.sessionId, input.messageId, input.workspace);
  });
  ipcMain.handle("rewind:forget", (event, raw: unknown) => {
    assertSender(event); const sessionId = readSession(raw); if (!sessionId) return { ok: false };
    return rewindStore!.forget(sessionId);
  });
}

// ---------- media generation IPC ----------
type MediaGenerationSettings = { baseUrl: string; apiKey: string; model: string; protocol?: string };

function readMediaGenerationSettings(kind: "image" | "video"): MediaGenerationSettings {
  const settings = readSettings();
  if (kind === "image") {
    return { baseUrl: settings.imageGenBaseUrl || "", apiKey: settings.imageGenApiKey || "", model: settings.imageGenModel || "", protocol: settings.imageGenProtocol || "" };
  }
  return { baseUrl: settings.videoGenBaseUrl || "", apiKey: settings.videoGenApiKey || "", model: settings.videoGenModel || "", protocol: settings.videoGenProtocol || "" };
}

/** Save a data-URL image under the workspace generated folder so Settings results survive like tool results. */
function saveGeneratedImageFile(image: GeneratedImage): string | undefined {
  try {
    const raw = typeof image.dataUrl === "string" ? image.dataUrl : "";
    const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw);
    if (!match) return undefined;
    const bytes = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
    if (!bytes.length || bytes.length > 32 * 1024 * 1024) return undefined;
    const ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
    const dir = join(workspaceCwd(undefined), ".orbit", "generated");
    mkdirSync(dir, { recursive: true });
    const target = join(dir, "image-" + Date.now() + "-" + randomBytes(4).toString("hex") + "-" + (image.index + 1) + "." + ext);
    writeFileSync(target, bytes, { flag: "wx" });
    return target;
  } catch { return undefined; }
}

/** drop the duplicate base64 copy and keep only renderable/safe image fields */
function safeGeneratedImageResult(result: ImageGenerationResult): ImageGenerationResult {
  const images = result.images.map((image): GeneratedImage => {
    const safe: GeneratedImage = { index: image.index, source: image.source, mimeType: image.mimeType };
    if (image.dataUrl !== undefined) safe.dataUrl = image.dataUrl;
    if (image.url !== undefined) safe.url = image.url;
    if (image.revisedPrompt !== undefined) safe.revisedPrompt = image.revisedPrompt;
    const saved = saveGeneratedImageFile(image);
    if (saved) safe.path = saved;
    return safe;
  });
  return result.ok ? { ...result, images } : { ...result, images };
}

function registerMediaGenIpc(): void {
  ipcMain.handle("media-gen:image", async (event, raw: unknown) => {
    assertSender(event);
    const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const request: ImageRequest = { prompt: typeof input.prompt === "string" ? input.prompt : "" };
    if (typeof input.size === "string" && input.size.trim()) request.size = input.size.trim();
    if (input.count !== undefined) request.count = typeof input.count === "number" ? input.count : Number(input.count);
    if (typeof input.model === "string" && input.model.trim()) request.model = input.model.trim();
    if (input.referenceImage !== undefined) {
      const reference: Record<string, unknown> = input.referenceImage && typeof input.referenceImage === "object" && !Array.isArray(input.referenceImage) ? input.referenceImage as Record<string, unknown> : {};
      const referenceImage: NonNullable<ImageRequest["referenceImage"]> = { dataUrl: typeof reference.dataUrl === "string" ? reference.dataUrl : "" };
      if (typeof reference.name === "string" && reference.name.trim()) referenceImage.name = reference.name.trim();
      request.referenceImage = referenceImage;
    }
    if (Array.isArray(input.referenceImages)) {
      const references: NonNullable<ImageRequest["referenceImages"]> = [];
      for (const item of input.referenceImages) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const source = item as Record<string, unknown>;
        if (typeof source.dataUrl !== "string" || !source.dataUrl) continue;
        const reference: NonNullable<ImageRequest["referenceImages"]>[number] = { dataUrl: source.dataUrl };
        if (typeof source.name === "string" && source.name.trim()) reference.name = source.name.trim();
        references.push(reference);
      }
      if (references.length) request.referenceImages = references;
    }
    const provider = mediaGenerationProviderConfig("image", readMediaGenerationSettings("image"));
    const result = await generateImage(request, {
      provider,
      timeoutMs: 180_000,
      signal: AbortSignal.timeout(190_000),
    });
    return safeGeneratedImageResult(result);
  });
  ipcMain.handle("media-gen:video", async (event, raw: unknown) => {
    assertSender(event);
    const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const request: VideoRequest = { prompt: typeof input.prompt === "string" ? input.prompt : "" };
    if (typeof input.size === "string" && input.size.trim()) request.size = input.size.trim();
    if (input.durationSeconds !== undefined) request.durationSeconds = typeof input.durationSeconds === "number" ? input.durationSeconds : Number(input.durationSeconds);
    if (typeof input.aspectRatio === "string" && input.aspectRatio.trim()) request.aspectRatio = input.aspectRatio.trim();
    if (typeof input.model === "string" && input.model.trim()) request.model = input.model.trim();
    if (input.firstFrame !== undefined) {
      const frame: Record<string, unknown> = input.firstFrame && typeof input.firstFrame === "object" && !Array.isArray(input.firstFrame) ? input.firstFrame as Record<string, unknown> : {};
      const firstFrame: NonNullable<VideoRequest["firstFrame"]> = { dataUrl: typeof frame.dataUrl === "string" ? frame.dataUrl : "" };
      if (typeof frame.name === "string" && frame.name.trim()) firstFrame.name = frame.name.trim();
      request.firstFrame = firstFrame;
    }
    if (input.lastFrame !== undefined) {
      const frame: Record<string, unknown> = input.lastFrame && typeof input.lastFrame === "object" && !Array.isArray(input.lastFrame) ? input.lastFrame as Record<string, unknown> : {};
      const lastFrame: NonNullable<VideoRequest["lastFrame"]> = { dataUrl: typeof frame.dataUrl === "string" ? frame.dataUrl : "" };
      if (typeof frame.name === "string" && frame.name.trim()) lastFrame.name = frame.name.trim();
      request.lastFrame = lastFrame;
    }
    const provider = mediaGenerationProviderConfig("video", readMediaGenerationSettings("video"));
    const result = await generateVideo(request, {
      provider,
      timeoutMs: 120_000,
      signal: AbortSignal.timeout(360_000),
      poll: { maxAttempts: 150, intervalMs: 2_000, maxTotalMs: 300_000 },
    });
    return result;
  });
}
// ---------- end media generation IPC ----------

// ---------- office preview IPC ----------
function registerOfficePreviewIpc(): void {
  ipcMain.handle("office:preview", async (event, raw: unknown) => {
    assertSender(event);
    const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
    if (!input) return { ok: false, kind: "error", code: "OFFICE_INVALID_ARGUMENT", error: "OFFICE_INVALID_ARGUMENT", message: "Office preview request must be an object with a path" };
    return await previewOfficePath(input.path);
  });
}
// ---------- end office preview IPC ----------

// ---------- office write IPC ----------
function officeWriteRequest(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
}

function officeWriteFailure(code: OfficeWriteFailure["code"], message: string): OfficeWriteFailure {
  return { ok: false, code, message: String(message).slice(0, 300) };
}

async function runOfficeWriteIpc<T>(work: () => Promise<T>): Promise<T | OfficeWriteFailure> {
  try {
    return await work();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return officeWriteFailure("OFFICE_INTERNAL", "Office write failed: " + detail.slice(0, 160));
  }
}

function registerOfficeWriteIpc(): void {
  ipcMain.handle("office:create-docx", async (event, raw: unknown) => {
    assertSender(event);
    const input = officeWriteRequest(raw);
    if (!input) return officeWriteFailure("OFFICE_INVALID_ARGUMENT", "Office write request must be an object with a path");
    const target = resolveOfficeWritePath(input.path);
    if (!target.ok) return target;
    return await runOfficeWriteIpc(() => createDocx(
      { title: input.title as string | undefined, paragraphs: input.paragraphs as string[] },
      target.path,
      { allowedRoots: officeWriteAllowedRoots(), overwrite: input.overwrite as boolean | undefined },
    ));
  });
  ipcMain.handle("office:create-pptx", async (event, raw: unknown) => {
    assertSender(event);
    const input = officeWriteRequest(raw);
    if (!input) return officeWriteFailure("OFFICE_INVALID_ARGUMENT", "Office write request must be an object with a path");
    const target = resolveOfficeWritePath(input.path);
    if (!target.ok) return target;
    return await runOfficeWriteIpc(() => createPptx(
      { title: input.title as string | undefined, slides: input.slides as Array<{ title: string; bullets?: string[]; notes?: string[] }> },
      target.path,
      { allowedRoots: officeWriteAllowedRoots(), overwrite: input.overwrite as boolean | undefined },
    ));
  });
  ipcMain.handle("office:create-xlsx", async (event, raw: unknown) => {
    assertSender(event);
    const input = officeWriteRequest(raw);
    if (!input) return officeWriteFailure("OFFICE_INVALID_ARGUMENT", "Office write request must be an object with a path");
    const target = resolveOfficeWritePath(input.path);
    if (!target.ok) return target;
    return await runOfficeWriteIpc(() => createXlsx(
      { title: input.title as string | undefined, sheets: input.sheets as Array<{ name: string; rows: string[][] }> },
      target.path,
      { allowedRoots: officeWriteAllowedRoots(), overwrite: input.overwrite as boolean | undefined },
    ));
  });
}
// ---------- end office write IPC ----------

// ---------- computer use IPC ----------
function computerUseInput(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
}

function registerComputerUseIpc(): void {
  ipcMain.handle("computer-use:list-windows", (event) => {
    assertSender(event);
    return listWindows({ runner: defaultPowerShellRunner });
  });
  ipcMain.handle("computer-use:ui-outline", (event, raw: unknown) => {
    assertSender(event);
    const input = computerUseInput(raw);
    const options: Parameters<typeof getUiOutline>[0] = { runner: defaultPowerShellRunner };
    if (input.windowTitle !== undefined) options.windowTitle = input.windowTitle as string;
    if (input.windowHandle !== undefined) options.windowHandle = input.windowHandle as number;
    if (input.maxNodes !== undefined) options.maxNodes = input.maxNodes as number;
    return getUiOutline(options);
  });
  ipcMain.handle("computer-use:screenshot", (event, raw: unknown) => {
    assertSender(event);
    const input = computerUseInput(raw);
    const options: Parameters<typeof screenshot>[0] = { runner: defaultPowerShellRunner };
    if (input.path !== undefined) {
      const checked = validateComputerUseScreenshotPath(input.path, [os.tmpdir(), join(app.getPath("userData"), "screenshots"), toolRoot()]);
      if (!checked.ok) return checked;
      options.path = checked.path;
    }
    if (input.display !== undefined) options.display = input.display as Parameters<typeof screenshot>[0]["display"];
    if (input.windowHandle !== undefined) options.windowHandle = input.windowHandle as number;
    return screenshot(options);
  });
  ipcMain.handle("computer-use:invoke-element", (event, raw: unknown) => {
    assertSender(event);
    const input = computerUseInput(raw);
    const options: Parameters<typeof invokeElement>[0] = { runner: defaultPowerShellRunner, elementName: typeof input.elementName === "string" ? input.elementName : "" };
    if (typeof input.automationId === "string") options.automationId = input.automationId;
    if (typeof input.windowTitle === "string") options.windowTitle = input.windowTitle;
    if (typeof input.windowHandle === "number") options.windowHandle = input.windowHandle;
    if (typeof input.controlType === "string") options.controlType = input.controlType;
    if (typeof input.value === "string") options.value = input.value;
    if (typeof input.action === "string") options.action = input.action;
    if (typeof input.index === "number") options.index = input.index;
    return invokeElement(options);
  });
  ipcMain.handle("computer-use:get-element", (event, raw: unknown) => {
    assertSender(event);
    const input = computerUseInput(raw);
    const options: Parameters<typeof getElement>[0] = { runner: defaultPowerShellRunner, elementName: typeof input.elementName === "string" ? input.elementName : "" };
    if (typeof input.automationId === "string") options.automationId = input.automationId;
    if (typeof input.windowTitle === "string") options.windowTitle = input.windowTitle;
    if (typeof input.windowHandle === "number") options.windowHandle = input.windowHandle;
    if (typeof input.controlType === "string") options.controlType = input.controlType;
    if (typeof input.index === "number") options.index = input.index;
    return getElement(options);
  });
  ipcMain.handle("computer-use:click", (event, raw: unknown) => {
    assertSender(event);
    const input = computerUseInput(raw);
    const options: Parameters<typeof click>[0] = { runner: defaultPowerShellRunner, x: input.x as number, y: input.y as number };
    if (input.button !== undefined) options.button = input.button as Parameters<typeof click>[0]["button"];
    return click(options);
  });
  ipcMain.handle("computer-use:type-text", (event, raw: unknown) => {
    assertSender(event);
    const input = computerUseInput(raw);
    const options: Parameters<typeof typeText>[0] = { runner: defaultPowerShellRunner, text: input.text as string };
    return typeText(options);
  });
  ipcMain.handle("computer-use:keypress", (event, raw: unknown) => {
    assertSender(event);
    const input = computerUseInput(raw);
    const options: Parameters<typeof keypress>[0] = { runner: defaultPowerShellRunner, keys: input.keys as string };
    return keypress(options);
  });
}
// ---------- end computer use IPC ----------

function registerToolsIpc(): void {
  // Desktop computer-use tools share the IPC runner and the same allowed screenshot folder.
  configureComputerUseTools({ runner: defaultPowerShellRunner, screenshotDir: join(app.getPath("userData"), "screenshots") });
  // Agent-side image/video generation reads the same AppSettings the settings
  // page writes; no provider profile or gateway is needed for it.
  configureMediaGenerationTools({ resolveConfig: (kind) => readMediaGenerationSettings(kind) });
  // Media tools reuse the provider profiles configured in the gateway. Keys are
  // fetched only inside the main process (reveal=1) and never reach the renderer.
  configureMediaTools({
    resolveProviders: async (_task, signal) => {
      if (signal?.aborted) return [];
      const init: RequestInit = signal ? { signal } : {};
      const [cloud, providerPayload] = await Promise.all([
        adminJson("admin/cloud?reveal=1", init).catch((error: unknown) => { if (signal?.aborted) throw error; return null; }),
        adminJson("admin/providers?reveal=1", init).catch((error: unknown) => { if (signal?.aborted) throw error; return null; }),
      ]);
      const rows = providerPayload && typeof providerPayload === "object" && !Array.isArray(providerPayload)
        ? (providerPayload as { providers?: unknown }).providers
        : [];
      return mediaProvidersFromGateway(cloud, rows);
    },
  });
  ipcMain.handle("tools:list", async (event) => {
    assertSender(event);
    // Local tools first: they answer with the gateway stopped, which is the normal case.
    // The renderer's approval gate reads each tool's danger flag; without it every
    // MCP tool looked dangerous and a trusted server still prompted on every call.
    const local = listToolDefs().map((tool) => ({ ...tool, danger: isDangerousTool(tool.name), permission: null }));
    let remote: Array<{ name: string; description: string; schema: unknown }> = [];
    try {
      const response = await fetch(gatewayUrl(gatewayBase(), "api/tools"), { method: "GET", signal: AbortSignal.timeout(3000), headers: { Accept: "application/json", "X-API-Key": localApiKey() } });
      if (response.ok) {
        const parsed = parseToolsResponse(await response.json().catch(() => null));
        remote = ((parsed as { tools?: Array<{ name: string; description: string; schema: unknown }> }).tools || []);
      }
    } catch { /* the gateway is optional; the local tools still answer */ }
    const seen = new Set(local.map((tool) => tool.name));
    const merged = [...local, ...remote.filter((tool) => !seen.has(tool.name))];
    return { ok: true, tools: merged, count: merged.length };
  });
  ipcMain.handle("tools:call", async (event, raw: unknown) => {
    assertSender(event);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Tool call request must be an object" }));
    const request = raw as Record<string, unknown>;
    // A local tool never reaches the gateway: the gateway exists for sharing only.
    const name = typeof request.tool === "string" ? request.tool : "";
    if (name && hasLocalTool(name)) {
      const args = request.args && typeof request.args === "object" && !Array.isArray(request.args) ? request.args as Record<string, unknown> : {};
      const workspace = workspaceCwd(undefined);
      const before = await runHooks(hooksPath(), "tool.before", { workspace, tool: name, args }, hooksEnabled());
      if (before.blocked) {
        return { ok: false, error: { code: "blocked_by_hook", message: "A before-tool hook refused this call: " + (before.blocked.output || before.blocked.id) } };
      }
      const outcome = await callLocalTool(name, args);
      void runHooks(hooksPath(), "tool.after", { workspace, tool: name, args, result: outcome.ok ? outcome.result : outcome.error }, hooksEnabled()).catch(() => undefined);
      // The protocol has always carried {code, message} for failures; local tools used
      // to hand back a bare code, which the renderer could not read, so the model saw
      // "Tool failed" for every one of them. One shape for both paths now.
      if (outcome.ok) return outcome;
      return { ok: false, error: describeToolFailure(outcome.error || "tool_failed", outcome.hint) };
    }
    return await forwardToolCall(request);
  });
  ipcMain.handle("tools:pending", async (event) => { assertSender(event); return parseApprovalListResponse(await toolsJson("admin/approvals",{method:"GET"},"X-Admin-Key","Approval list")); });
  // The gateway decides with allow/deny and, on allow, executes the tool and
  // returns its result. The renderer keeps saying approve/deny, so the mapping
  // lives here instead of leaking one vocabulary into both layers.
  for(const decision of ["approve","deny"] as const) ipcMain.handle("tools:"+decision, async (event, rawId: unknown) => {
    assertSender(event);
    if(typeof rawId!=="string"||!rawId.trim()||rawId.length>256||/[\/\0]/.test(rawId)) throw new Error(JSON.stringify({code:"invalid_request",message:"Invalid approval id"}));
    const payload=await toolsJson("admin/approvals/"+encodeURIComponent(rawId),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({decision:decision==="approve"?"allow":"deny"})},"X-Admin-Key","Approval decision");
    return parseApprovalDecisionResponse(payload, rawId, decision === "approve" ? "approved" : "denied");
  });
}
// ---------- background jobs ----------
/**
 * Start a command that only the Jobs page watches. The terminal panel has its
 * own start path because it needs an output stream keyed by its own id; this
 * one exists so a job can outlive whatever page opened it.
 */
/** Web search runs here, not in the gateway, so it works with the gateway stopped. */
function registerWebIpc(): void {
  ipcMain.handle("web:search", async (event, raw: unknown) => {
    assertSender(event);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid search request" }));
    const settings = readSettings();
    return await searchWeb(raw as { query?: unknown; count?: unknown; provider?: unknown }, { engines: settings.searchEngines, searxUrl: settings.searchSearxUrl, keys: settings.searchApiKeys });
  });
  ipcMain.handle("web:test", async (event, raw: unknown) => {
    assertSender(event);
    const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as { engines?: unknown; query?: unknown } : {};
    const settings = readSettings();
    return await testSearchEngines({ engines: input.engines, query: input.query, searxUrl: settings.searchSearxUrl }, undefined, { keys: settings.searchApiKeys });
  });
  ipcMain.handle("web:multi", async (event, raw: unknown) => {
    assertSender(event);
    const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as { query?: unknown; count?: unknown; provider?: unknown; engines?: unknown } : {};
    const settings = readSettings();
    return await searchWebMulti(input, { engines: settings.searchEngines, searxUrl: settings.searchSearxUrl, keys: settings.searchApiKeys, count: typeof input.count === "number" ? input.count : undefined });
  });
}

function registerJobsIpc(): void {
  ipcMain.handle("jobs:list", (event) => { assertSender(event); return { ok: true, jobs: jobCenter.list() }; });
  ipcMain.handle("jobs:start", (event, raw: unknown) => {
    assertSender(event);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid job request" }));
    const value = raw as Record<string, unknown>;
    const command = required(value.command, "command");
    if (command.length > 4000 || /[\r\n]/.test(command)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid job command" }));
    const cwd = workspaceCwd(typeof value.cwd === "string" ? value.cwd : undefined);
    const title = typeof value.title === "string" && value.title.trim() ? value.title.trim().slice(0, 120) : command.slice(0, 120);
    const shellExe = process.platform === "win32" ? (process.env.ComSpec || "cmd.exe") : "/bin/sh";
    const shellArgs = process.platform === "win32" ? ["/d", "/s", "/c", '"' + command + '"'] : ["-c", command];
    const job = jobCenter.create({ kind: "shell", title, command });
    const child = spawn(shellExe, shellArgs, { cwd, windowsHide: true, windowsVerbatimArguments: process.platform === "win32", env: { ...process.env } });
    terminalProcesses.set(job.id, child);
    jobCenter.attachKill(job.id, () => killProcessTree(child));
    // The console writes the system code page (GBK on a Chinese Windows), not UTF-8,
    // and a character can straddle two chunks: one decoder per stream, flushed on exit.
    const outDecoder = createConsoleDecoder();
    const errDecoder = createConsoleDecoder();
    child.stdout?.on("data", (data: Buffer) => jobCenter.append(job.id, "stdout", outDecoder.push(data)));
    child.stderr?.on("data", (data: Buffer) => jobCenter.append(job.id, "stderr", errDecoder.push(data)));
    child.once("error", (error: Error) => { terminalProcesses.delete(job.id); jobCenter.finish(job.id, "failed", null, error.message); });
    child.once("exit", (code: number | null) => {
      terminalProcesses.delete(job.id);
      const tailOut = outDecoder.flush();
      const tailErr = errDecoder.flush();
      if (tailOut) jobCenter.append(job.id, "stdout", tailOut);
      if (tailErr) jobCenter.append(job.id, "stderr", tailErr);
      jobCenter.finish(job.id, code === 0 ? "done" : "failed", code);
    });
    return { ok: true, job };
  });
  ipcMain.handle("jobs:stop", (event, rawId: unknown) => {
    assertSender(event);
    if (typeof rawId !== "string" || !rawId.trim() || rawId.length > 128) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid job id" }));
    const child = terminalProcesses.get(rawId);
    if (child) { killProcessTree(child); terminalProcesses.delete(rawId); }
    return { ok: jobCenter.stop(rawId), id: rawId };
  });
  ipcMain.handle("jobs:clear", (event) => { assertSender(event); jobCenter.clear(); return { ok: true }; });
  ipcMain.handle("jobs:read", (event, rawId: unknown) => {
    assertSender(event);
    if (typeof rawId !== "string" || !rawId.trim() || rawId.length > 128) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid job id" }));
    return { ok: true, job: jobCenter.get(rawId.trim()) || undefined };
  });
}

/** Scheduled-task IPC: the store lives in the main process. */
function registerAutomationIpc(): void {
  ipcMain.handle("automation:list", (event) => { assertSender(event); return { ok: true, tasks: automation.list() }; });
  ipcMain.handle("automation:create", (event, raw: unknown) => {
    assertSender(event);
    if (!raw || typeof raw !== "object") throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid automation request" }));
    return automation.create(raw as { title?: unknown; prompt?: unknown; rule?: unknown });
  });
  ipcMain.handle("automation:update", (event, rawId: unknown, rawPatch: unknown) => {
    assertSender(event);
    if (typeof rawId !== "string" || !rawId.trim()) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid task id" }));
    if (!rawPatch || typeof rawPatch !== "object") throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid patch" }));
    return automation.update(rawId, rawPatch as { title?: unknown; prompt?: unknown; rule?: unknown; enabled?: unknown });
  });
  ipcMain.handle("automation:remove", (event, rawId: unknown) => {
    assertSender(event);
    if (typeof rawId !== "string" || !rawId.trim()) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid task id" }));
    return automation.remove(rawId);
  });
  ipcMain.handle("automation:run-now", (event, rawId: unknown) => {
    assertSender(event);
    if (typeof rawId !== "string" || !rawId.trim()) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid task id" }));
    return automation.runNow(rawId);
  });

  // Only the renderer knows whether a model was there when a task fired, so it
  // reports the outcome and the center keeps it with the task.
  ipcMain.handle("automation:report", (event, rawId: unknown, rawStatus: unknown, rawDetail: unknown) => {
    assertSender(event);
    if (typeof rawId !== "string" || !rawId.trim()) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid task id" }));
    return automation.recordRun(rawId, rawStatus, typeof rawDetail === "string" ? rawDetail : "");
  });
}

/** Skill folders: user data first, then the checkout next to the app. */
function skillDirectories(): string[] {
  return [join(app.getPath("userData"), "skills"), join(app.getAppPath(), "skills")];
}

/**
 * Point the LSP client at the language server shipped next to the app.
 *
 * The app compiles with TypeScript 7 (the native port), which no longer ships the
 * tsserver that typescript-language-server drives. A self-contained copy with
 * TypeScript 5 lives in lsp-server/ and is copied to resources/ when packaged, so
 * the two never have to agree on a version.
 */
function locateBundledLsp(): string {
  const cli = join("node_modules", "typescript-language-server", "lib", "cli.mjs");
  const home = join(app.getPath("userData"), "lsp-runtime");
  const extracted = join(home, cli);
  if (existsSync(extracted)) return extracted;
  const inPlace = join(app.getAppPath(), "lsp-runtime", cli);
  if (existsSync(inPlace)) return inPlace;
  // Packaged builds carry the runtime as one archive, because electron-builder
  // drops every node_modules directory it finds. Unpack it once, then reuse it.
  const archive = join(process.resourcesPath || "", "lsp-runtime.tar");
  if (!archive || !existsSync(archive)) return "";
  try {
    const result = extractTar(archive, app.getPath("userData"));
    bootLog("language server unpacked: " + result.files + " files");
  } catch (error) {
    bootLog("language server unpack failed: " + String(error));
    return "";
  }
  return existsSync(extracted) ? extracted : "";
}

/**
 * run_code: the program executes in a child process, and every tool it calls
 * comes back here and is forwarded to the renderer, so the approval queue and the
 * plan/evidence bookkeeping still see it.
 */
let runCallSeq = 0;
const runCallWaiters = new Map<number, (value: { result?: unknown; error?: string }) => void>();

function registerRunCodeIpc(): void {
  ipcMain.on("run:reply", (event, raw: unknown) => {
    try { assertSender(event); } catch { return; }
    const v = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const id = Number(v.id) || 0;
    const settle = runCallWaiters.get(id);
    if (!settle) return;
    runCallWaiters.delete(id);
    settle({ ...(v.error !== undefined ? { error: String(v.error) } : { result: v.result }) });
  });
  ipcMain.handle("run:code", async (event, raw: unknown) => {
    assertSender(event);
    const v = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const sender = event.sender;
    const outcome = await runProgram({
      code: String(v.code || ""),
      cwd: workspaceCwd(undefined),
      timeoutMs: Number(v.timeoutMs) || 20_000,
      onCall: (call) => new Promise((settle) => {
        const id = ++runCallSeq;
        const timer = setTimeout(() => { runCallWaiters.delete(id); settle(Promise.reject(new Error("tool_call_timeout"))); }, 120_000);
        runCallWaiters.set(id, (answer) => { clearTimeout(timer); if (answer.error) settle(Promise.reject(new Error(answer.error))); else settle(answer.result); });
        try { sender.send("run:call", { id, name: call.name, args: call.args }); } catch { runCallWaiters.delete(id); clearTimeout(timer); settle(Promise.reject(new Error("renderer_unavailable"))); }
      }),
    });
    return outcome;
  });
}

/**
 * The terminal page's real terminals. A session outlives tab switches; the app
 * closes them all on quit so no orphan shell stays behind.
 */
/** Started once per app run; the terminal agent gets its port and token through env. */
async function ensureAgentBridge(): Promise<{ port: number; token: string }> {
  return await startAgentBridge({
    ollamaBase: () => String(ollamaBase()),
    cloudProviders: async () => {
      try {
        // The terminal agent runs on this machine and needs the real key to
        // call the provider. Only this internal loopback call asks to reveal;
        // the renderer's providers:list never carries reveal=1.
        const payload = await adminJson("admin/providers?reveal=1") as { providers?: Array<Record<string, unknown>> };
        const rows = payload.providers || [];
        return rows.flatMap((row) => {
          const kind = String(row.kind || "openai") as "ollama" | "openai" | "anthropic" | "openclaw";
          const baseUrl = String(row.base_url || "");
          const models = Array.isArray(row.models) ? row.models.map(String) : [];
          if (!baseUrl || !models.length) return [];
          return models.map((name) => ({
            id: "cloud:" + String(row.id || kind) + ":" + name,
            label: name + " (" + String(row.label || kind) + ")",
            kind, baseUrl,
            apiKey: String(row.api_key || ""),
            model: name,
            agentId: String(row.agent_id || ""),
          }));
        });
      } catch { return []; }
    },
    tools: () => listToolDefs().map((tool) => ({ ...tool, danger: isDangerousTool(tool.name) })),
  });
}

function registerSessionExportIpc(): void {
  // One conversation as Markdown, written beside the app's other exports.
  ipcMain.handle("session:export", (event, raw: unknown) => {
    assertSender(event);
    const v = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    return writeSessionExport(join(app.getPath("userData"), "exports"), v.name, v.markdown);
  });
  ipcMain.handle("session:export-html", (event, raw: unknown) => {
    assertSender(event);
    const v = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    return writeSessionHtmlExport(join(app.getPath("userData"), "exports"), v.name, v.html);
  });
  ipcMain.handle("session:export-json", (event, raw: unknown) => {
    assertSender(event);
    const v = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    return writeSessionJsonExport(join(app.getPath("userData"), "exports"), v.name, v.json);
  });
}

function registerPtyIpc(): void {
  ipcMain.handle("pty:profiles", (event) => { assertSender(event); return { ok: true, profiles: detectProfiles(), cwd: defaultCwd(selectedFilesRoot) }; });

  // Leaving the terminal page unmounts the pane but not the process: a pane that
  // comes back asks which sessions are still running and reattaches to its own.
  ipcMain.handle("pty:list", (event) => {
    assertSender(event);
    return { ok: true, sessions: listSessions() };
  });

  ipcMain.handle("pty:replay", (event, raw: unknown) => {
    assertSender(event);
    const v = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const id = String(v.id || "").slice(0, 64);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid session id" }));
    const data = replaySession(id, Number(v.maxChars) || undefined);
    return data === null ? { ok: false, error: "unknown_session" } : { ok: true, data };
  });

  ipcMain.handle("pty:open", async (event, raw: unknown) => {
    assertSender(event);
    const v = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const id = String(v.id || "").slice(0, 64);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid session id" }));
    const requested = typeof v.cwd === "string" && v.cwd.trim() ? v.cwd : defaultCwd(selectedFilesRoot);
    const cwd = workspaceCwd(requested);
    // The built-in agent is this app's own kernel in CLI form: it needs the bridge
    // address, which only exists once the app is running.
    const profile = String(v.profile || "command");
    const agentEnv: Record<string, string> = {};
    let agentArgv: string[] | undefined;
    if (profile === "agent") {
      const address = await ensureAgentBridge();
      const cliPath = app.isPackaged ? join(process.resourcesPath, "cli", "agent-cli.mjs") : join(app.getAppPath(), "cli", "agent-cli.mjs");
      if (!existsSync(cliPath)) return { ok: false, error: "agent_cli_missing" };
      configureAgentCli(cliPath);
      // A PTY child cannot run Electron as node (ConPTY ignores ELECTRON_RUN_AS_NODE),
      // so the CLI needs a real Node on PATH.
      const nodeExe = findNode();
      if (!nodeExe) return { ok: false, error: "node_required" };
      agentArgv = [nodeExe, cliPath];
      agentEnv.HYMNIX_AGENT_PORT = String(address.port);
      agentEnv.HYMNIX_AGENT_TOKEN = address.token;
      agentEnv.HYMNIX_AGENT_LANG = v.lang === "zh" ? "zh" : "en";
    }
    const opened = openSession({
      id,
      profile,
      cwd,
      cols: Number(v.cols) || 80,
      rows: Number(v.rows) || 24,
      ...(agentArgv ? { argv: agentArgv } : {}),
      ...(Object.keys(agentEnv).length ? { env: agentEnv } : {}),
    });
    if (!opened.ok) return opened;
    const session = sessionOf(id);
    const sender = event.sender;
    session?.term.onData((data: string) => {
      recordOutput(id, data);
      if (!sender.isDestroyed()) sender.send("pty:data", { id, data });
    });
    session?.term.onExit(({ exitCode }: { exitCode: number }) => {
      closeSession(id);
      if (!sender.isDestroyed()) sender.send("pty:exit", { id, exitCode });
    });
    return opened;
  });

  ipcMain.on("pty:write", (event, raw: unknown) => {
    try { assertSender(event); } catch { return; }
    const v = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    if (typeof v.data === "string") writeSession(String(v.id || ""), v.data.slice(0, 100_000));
  });

  ipcMain.on("pty:resize", (event, raw: unknown) => {
    try { assertSender(event); } catch { return; }
    const v = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    resizeSession(String(v.id || ""), Number(v.cols) || 80, Number(v.rows) || 24);
  });

  ipcMain.on("pty:close", (event, rawId: unknown) => {
    try { assertSender(event); } catch { return; }
    if (typeof rawId === "string") closeSession(rawId);
  });
}

/** Git worktrees live beside the checkout; the root is the one the app already uses. */
function registerWorktreeIpc(): void {
  ipcMain.handle("worktree:list", async (event) => { assertSender(event); return await listWorktrees(workspaceCwd(undefined)); });
  ipcMain.handle("worktree:create", async (event, raw: unknown) => {
    assertSender(event);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid worktree request" }));
    return await createWorktree(workspaceCwd(undefined), raw as { name?: unknown; from?: unknown });
  });
  ipcMain.handle("worktree:remove", async (event, raw: unknown) => {
    assertSender(event);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid worktree request" }));
    return await removeWorktree(workspaceCwd(undefined), raw as { path?: unknown });
  });
}

/**
 * Last line of defence. A tool that throws from a stream callback would otherwise
 * take the whole main process down with no trace in the log.
 */
function registerCrashGuards(): void {
  process.on("uncaughtException", (error: Error) => {
    try { console.error("[hymnix] uncaught:", error && error.stack ? error.stack : String(error)); } catch { /* logging itself failed */ }
  });
  process.on("unhandledRejection", (reason: unknown) => {
    try { console.error("[hymnix] unhandled rejection:", String(reason)); } catch { /* logging itself failed */ }
  });
}

/** Completions in flight, so an agent can be interrupted instead of only ignored. */
const activeCompletes = new Map<string, AbortController>();

/** Stop one delegated completion; the renderer treats it as an interrupt. */
function registerCompleteCancelIpc(): void {
  ipcMain.on("gateway:complete-cancel", (event, rawId: unknown) => {
    try { assertSender(event); } catch { return; }
    if (typeof rawId !== "string") return;
    activeCompletes.get(rawId)?.abort();
  });
}

/** One non-streaming completion for a delegated subagent (no tools). */
function registerCompleteIpc(): void {
  ipcMain.handle("gateway:complete", async (event, raw: unknown) => {
    assertSender(event);
    const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const prompt = typeof value.prompt === "string" ? value.prompt.trim() : "";
    const system = typeof value.system === "string" ? value.system : "";
    // A named agent sends its whole transcript; a one-shot subagent sends a prompt.
    const history = Array.isArray(value.messages)
      ? (value.messages as unknown[]).flatMap((row) => {
          if (!row || typeof row !== "object") return [];
          const item = row as Record<string, unknown>;
          const role = String(item.role || "");
          const content = typeof item.content === "string" ? item.content.slice(0, 8000) : "";
          return ["system", "user", "assistant"].includes(role) && content ? [{ role, content }] : [];
        }).slice(-40)
      : [];
    if (!prompt && !history.length) throw new Error(JSON.stringify({ code: "invalid_request", message: "prompt or messages are required" }));
    if (!history.length && !prompt) throw new Error(JSON.stringify({ code: "invalid_request", message: "prompt is required" }));
    const model = typeof value.model === "string" ? value.model : "";
    // Same target resolver as gateway:stream: local runs direct Ollama, cloud
    // uses the provider adapter, remote uses its gateway with the guest token.
    const target = turnTargetFor({ ...value, model });
    if (!target.model || (target.route !== "ollama" && !target.baseUrl)) throw new Error(JSON.stringify({ code: "invalid_request", message: "model and baseUrl are required" }));
    const controller = new AbortController();
    const completeId = typeof value.requestId === "string" ? value.requestId.slice(0, 64) : "";
    if (completeId) activeCompletes.set(completeId, controller);
    const timer = setTimeout(() => controller.abort(), 180_000);
    let text = "";
    const turns = (history.length ? history : [
      { role: "system", content: system || "You are a focused subagent. Complete only the task you are given, then reply with the result." },
      { role: "user", content: prompt.slice(0, 8000) },
    ]) as GatewayMessage[];
    const collect = (delta: ChatDelta) => {
      const choice = (delta as unknown as { choices?: Array<{ delta?: { content?: unknown }; message?: { content?: unknown } }> }).choices?.[0];
      const content = choice?.delta?.content ?? choice?.message?.content;
      if (typeof content === "string") text += content;
    };
    try {
      if (target.route === "gateway") {
        await streamGatewayTarget(target, turns, {}, controller.signal, collect);
      } else if (target.route === "ollama") {
        await streamProvider({ kind: "ollama", baseUrl: target.baseUrl, model: target.model }, turns, controller.signal, collect);
      } else {
        await streamProvider({
          kind: target.kind,
          baseUrl: target.baseUrl,
          apiKey: target.apiKey,
          model: target.model,
          agentId: target.agentId,
          maxTokens: target.maxTokens,
          reasoningEffort: target.reasoningEffort,
        }, turns, controller.signal, collect);
      }
      return { ok: true, text: text.slice(0, 20_000) };
    } catch (error) {
      return { ok: false, error: (error instanceof Error ? error.message : String(error)).slice(0, 300) };
    } finally {
      clearTimeout(timer);
      if (completeId) activeCompletes.delete(completeId);
    }
  });
}

/** Symbol navigation root: the files panel root when set, else the app folder. */
function codeRoot(): string {
  return (selectedFilesRoot && existsSync(selectedFilesRoot)) ? selectedFilesRoot : app.getAppPath();
}

function registerCodeIpc(): void {
    // What test.run would actually execute, so the approval can say it out loud
  // instead of showing the model's nearly-empty arguments.
  ipcMain.handle("test:plan", (event, raw: unknown) => {
    assertSender(event);
    const v = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const root = safePath(typeof v.path === "string" && v.path.trim() ? v.path : ".");
    // Same inputs as the tool itself, or the drawer shows a narrower command
    // than the one that ends up running.
    const changed = Array.isArray(v.changed) ? v.changed.map(String) : undefined;
    const detected = detectTestCommand(root);
    if (detected) return { ok: true, command: planRelevantRun({ command: detected.command, root, ...(changed ? { changed } : {}) }).command || detected.command, source: detected.source };
    const override = typeof v.command === "string" ? v.command.trim() : "";
    return override ? { ok: true, command: override, source: "argument" } : { ok: false, error: "no_test_script" };
  });
ipcMain.handle("lsp:query", async (event, raw: unknown) => {
    assertSender(event);
    const v = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const operation = String(v.operation || "");
    if (!["definition", "references", "symbols", "rename"].includes(operation)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid lsp operation" }));
    return await runLspQuery({ root: codeRoot(), newName: typeof v.newName === "string" ? v.newName : "", operation: operation as "definition" | "references" | "symbols" | "rename", file: String(v.file || ""), line: Number(v.line) || 1, character: Number(v.character) || 1 });
  });
  ipcMain.handle("code:outline", (event, raw: unknown) => {
    assertSender(event);
    const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    return outlineFile(codeRoot(), String(value.path || ""));
  });
  ipcMain.handle("code:definition", (event, raw: unknown) => {
    assertSender(event);
    const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    return findDefinition(codeRoot(), String(value.symbol || ""));
  });
  ipcMain.handle("code:references", (event, raw: unknown) => {
    assertSender(event);
    const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    return findReferences(codeRoot(), String(value.symbol || ""));
  });
}

function registerSkillsIpc(): void {
  ipcMain.handle("skills:list", (event) => {
    assertSender(event);
    return { ok: true, skills: scanSkills(skillDirectories()) };
  });
  ipcMain.handle("mcp:status", async (event) => {
    assertSender(event);
    // Each server is pinged, so a wedged process is reported as not responding
    // instead of "alive" forever.
    return { ok: true, ...(await mcpStatus()) };
  });
  ipcMain.handle("skills:read", (event, rawId: unknown) => {
    assertSender(event);
    if (typeof rawId !== "string" || !rawId.trim() || rawId.length > 128) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid skill id" }));
    return readSkill(skillDirectories(), rawId);
  });
}

const pluginPermissions = new Set(["fs.read", "fs.write", "net.http", "ui.toast", "tools.register", "log.write"]);
const pluginActions = new Set(["grant", "revoke", "enable", "disable", "load", "unload", "reload", "uninstall"]);
function registerPluginsIpc(): void {
  ipcMain.handle("plugins:list", async (event) => { assertSender(event); return adminJson("admin/plugins"); });
  ipcMain.handle("plugins:install", async (event) => {
    assertSender(event);
    const options: Electron.OpenDialogOptions = { title: "Choose a local plugin folder", properties: ["openDirectory"] };
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
    return adminJson("admin/plugins", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "install", source: result.filePaths[0] }) });
  });
  ipcMain.handle("plugins:action", async (event, raw: unknown) => {
    assertSender(event);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Plugin action must be an object" }));
    const input = raw as Record<string, unknown>;
    const action = typeof input.action === "string" ? input.action : "";
    const id = typeof input.id === "string" ? input.id : "";
    if (!pluginActions.has(action) || !/^[a-z0-9][a-z0-9._-]{2,63}$/.test(id)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid plugin action or ID" }));
    const payload: Record<string, string> = { action, id };
    if (action === "grant" || action === "revoke") {
      const permission = typeof input.permission === "string" ? input.permission : "";
      if (!pluginPermissions.has(permission)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid plugin permission" }));
      payload.permission = permission;
    }
    return adminJson("admin/plugins", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  });
}
const activePulls = new Map<number, { id: string; controller: AbortController }>();
/** Windows do not change while the app runs; one local request per model is enough. */
const modelContexts = new ContextCache();
function registerModelIpc(): void {
  // How large a model's window is, so context folding uses the real number.
  ipcMain.handle("models:context", async (event, raw: unknown) => {
    assertSender(event);
    const model = String((raw && typeof raw === "object" ? (raw as Record<string, unknown>).model : "") || "").trim().slice(0, 200);
    if (!model) return { ok: false, error: "model_required" };
    const cached = modelContexts.get(model);
    if (cached) return cached;
    const row = await fetchContextLength(ollamaBase(), model, { timeoutMs: 5000 });
    modelContexts.set(model, row);
    return row;
  });
  ipcMain.on("models:pull-cancel", (event, id: unknown) => {
    assertSender(event);
    const current = activePulls.get(event.sender.id);
    if (current && current.id === id) current.controller.abort();
  });
  ipcMain.handle("models:pull-stream", async (event, raw: unknown) => {
    assertSender(event);
    if (!raw || typeof raw !== "object") throw new Error("Invalid model download request.");
    const {requestId, model} = raw as Record<string, unknown>;
    const id = required(requestId, "request id");
    const name = required(model, "model").trim();
    const sender = event.sender;
    const senderId = sender.id;
    if (activePulls.has(senderId)) throw new Error("A model download is already running.");
    const controller = new AbortController();
    const abort = () => controller.abort();
    activePulls.set(senderId, {id, controller});
    const job = jobCenter.create({ kind: "model", title: "Pull " + name, command: "ollama pull " + name });
    jobCenter.attachKill(job.id, abort);
    sender.once("destroyed", abort);
    app.once("before-quit", abort);
    try {
      const config = await adminJson("admin/config", {signal: controller.signal}) as {values?: {upstream_host?: string; upstream_port?: number}};
      const host = config.values?.upstream_host || "127.0.0.1";
      const port = config.values?.upstream_port;
      if (!port || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid Ollama port.");
      const target = new URL("http://127.0.0.1/api/pull");
      target.hostname = host === "::1" ? "[::1]" : host;
      target.port = String(port);
      const response = await fetch(target, {
        method: "POST", signal: controller.signal, redirect: "error",
        headers: {"Content-Type": "application/json", Accept: "application/x-ndjson"},
        body: JSON.stringify({model: name, stream: true}),
      });
      await readPullStream(response, (progress) => {
        const done = progress.completed && progress.total ? Math.round((progress.completed / progress.total) * 100) + "%" : "";
        jobCenter.append(job.id, "log", [progress.status, done, progress.digest ? String(progress.digest).slice(0, 12) : ""].filter(Boolean).join(" ") + "\n");
        if (!sender.isDestroyed()) sender.send("models:pull-progress", id, progress);
      });
      jobCenter.finish(job.id, "done");
      return { cancelled: false };
    } catch (reason) {
      if (controller.signal.aborted) { jobCenter.finish(job.id, "cancelled"); return { cancelled: true }; }
      jobCenter.finish(job.id, "failed", null, reason instanceof Error ? reason.message : String(reason));
      if (reason instanceof TypeError && reason.message === "fetch failed") throw new Error("Cannot connect to Ollama. Check that the model service is running.");
      throw reason;
    } finally {
      sender.removeListener("destroyed", abort);
      app.removeListener("before-quit", abort);
      activePulls.delete(senderId);
    }
  });
  // Model control is core: it must work with the gateway stopped.
  ipcMain.handle(modelChannels.list, async (event) => { assertSender(event); return { models: await ollamaModels() }; });
  ipcMain.handle(modelChannels.pull, async (event, model: unknown) => {
    assertSender(event);
    const name = required(model, "model");
    await ollamaJson("/api/pull", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: name, stream: false }) }, 1800000);
    return { ok: true, model: name };
  });
  ipcMain.handle(modelChannels.remove, async (event, model: unknown) => {
    assertSender(event);
    const name = required(model, "model");
    // Ollama renamed the field over time; send both so either version accepts it.
    await ollamaJson("/api/delete", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, model: name }) });
    return { ok: true, model: name };
  });
  ipcMain.handle(modelChannels.start, async (event, model: unknown) => {
    assertSender(event);
    const name = required(model, "model");
    await ollamaLoad(name, "10m");
    return { ok: true, model: name, status: "loaded" };
  });
  ipcMain.handle(modelChannels.stop, async (event, model: unknown) => {
    assertSender(event);
    const name = required(model, "model");
    await ollamaLoad(name, "0");
    return { ok: true, model: name, status: "unloaded" };
  });
}
// ---------- integrated host / guest networking ----------
const netChannels = { connect:"network:connect", network:"network:info", tunnel:"network:tunnel", networkSave:"network:save", tunnelStatus:"network:tunnelStatus", get:"network:get", clients:"network:clients", disconnect:"network:disconnect" } as const;
function registerNetworkIpc(): void {
  ipcMain.handle(netChannels.connect, async (event, raw: unknown) => {
    assertSender(event);
    const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const base = typeof value.baseUrl === "string" && value.baseUrl.trim() ? value.baseUrl.trim().replace(/\/+$/, "") : "http://127.0.0.1:11435";
    let target: URL;
    try { target = new URL(base + "/connect"); } catch { throw new Error("Invalid server address"); }
    // Any secret (the password or a token) over plain http to a non-loopback
    // host is rejected before fetch; the parsed URL decides what is loopback.
    // (Refusing to send a token over plain http is the shared rule too.)
    const password = typeof value.password === "string" ? value.password : "";
    const token = typeof value.token === "string" ? value.token.trim() : "";
    assertSafeSecretUrl(target, [password, token]);
    const response = await fetch(target, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: typeof value.name === "string" ? value.name : "", password }), signal: AbortSignal.timeout(20000) });
    const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
    if (!response.ok || !payload || payload.ok !== true) { const error = errorPayload(response.status, payload, "Connection failed"); throw new Error(JSON.stringify(error)); }
    return payload;
  });
  ipcMain.handle(netChannels.network, async (event) => { assertSender(event); return adminJson("admin/network?reveal=1"); });
  ipcMain.handle(netChannels.networkSave, async (event, raw: unknown) => { assertSender(event); return adminJson("admin/network", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(raw && typeof raw === "object" ? raw : {}) }); });
  ipcMain.handle(netChannels.tunnelStatus, async (event) => { assertSender(event); return adminJson("admin/tunnel", { method: "GET" }); });
  ipcMain.handle(netChannels.get, async (event, raw: unknown) => {
    assertSender(event);
    const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const base = typeof value.baseUrl === "string" ? value.baseUrl.trim().replace(/\/+$/, "") : "";
    const path = typeof value.path === "string" ? value.path.trim() : "";
    const allowed = ["/health", "/api/tags", "/api/version"];
    if (!allowed.includes(path)) throw new Error("Path not allowed");
    let target: URL;
    try { target = new URL(base + path); } catch { throw new Error("Invalid server address"); }
    const token = typeof value.token === "string" ? value.token.trim() : "";
    assertSafeSecretUrl(target, [token]);
    const headers: Record<string, string> = { Accept: "application/json" };
    // /health is a public liveness probe: never attach the guest token to it.
    if (path !== "/health" && token) headers.Authorization = "Bearer " + token;
    const response = await fetch(target, { headers, signal: AbortSignal.timeout(15000) });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(JSON.stringify(errorPayload(response.status, payload, "Remote " + path + " HTTP " + response.status)));
    return payload ?? {};
  });
  ipcMain.handle(netChannels.tunnel, async (event, action: unknown) => {
    assertSender(event);
    // Restart was collapsed into "start", and start short-circuits while the
    // process is alive, so the Restart button reported success and changed nothing.
    const verb = action === "stop" || action === "restart" ? action : "start";
    return adminJson("admin/tunnel", { method:"POST", headers:{ "Content-Type":"application/json" }, body: JSON.stringify({ action: verb }) });
  });
  // Who is currently connected to this computer. Shown in Sharing so a stranger
  // in the list can be disconnected without stopping the whole share.
  ipcMain.handle(netChannels.clients, async (event) => {
    assertSender(event);
    try {
      const payload = await adminJson("admin/clients") as Record<string, unknown> | null;
      const list = Array.isArray(payload?.clients) ? payload!.clients as Record<string, unknown>[] : [];
      return {
        ok: true,
        total: typeof payload?.count === "number" ? payload.count : list.length,
        clients: list.map((entry) => ({
          ip: String(entry.ip ?? entry.address ?? ""),
          ua: typeof entry.ua === "string" ? entry.ua : "",
          requests: typeof entry.requests === "number" ? entry.requests : 0,
          conversations: typeof entry.conversations === "number" ? entry.conversations : 0,
          online: entry.online === true,
          last_seen: typeof entry.last_seen === "string" ? entry.last_seen : "",
          last_model: typeof entry.last_model === "string" ? entry.last_model : ""
        })).filter((entry) => entry.ip)
      };
    } catch (error) {
      return { ok: false, clients: [], error: error instanceof Error ? error.message : String(error) };
    }
  });
  ipcMain.handle(netChannels.disconnect, async (event, rawIp: unknown) => {
    assertSender(event);
    const ip = typeof rawIp === "string" ? rawIp.trim() : "";
    if (!ip || ip.length > 64) return { ok: false, error: "invalid_ip" };
    try {
      const payload = await adminJson("admin/clients/disconnect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ip }) }) as Record<string, unknown> | null;
      return { ok: payload?.ok !== false, ip, error: typeof payload?.error === "string" ? payload.error : undefined };
    } catch (error) {
      return { ok: false, ip, error: error instanceof Error ? error.message : String(error) };
    }
  });
}
// ---------- system telemetry ----------
type SystemStats = { gpu: number | null; vramUsed: number | null; vramTotal: number | null; ramUsed: number; ramTotal: number; ai: number | null };
function registerSystemIpc(): void {
  ipcMain.handle("system:stats", async (event): Promise<SystemStats> => {
    assertSender(event);
    const total = os.totalmem();
    const used = total - os.freemem();
    const stats: SystemStats = { gpu: null, vramUsed: null, vramTotal: null, ramUsed: Math.round(used / 1024 / 1024), ramTotal: Math.round(total / 1024 / 1024), ai: null };
    const candidates = ["nvidia-smi"];
    for (const exe of candidates) {
      try {
        const output = await new Promise<string>((resolve, reject) => {
          execFile(exe, ["--query-gpu=utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"], { timeout: 4000, windowsHide: true }, (error, stdout) => error ? reject(error) : resolve(String(stdout)));
        });
        const first = output.split(/\r?\n/).find((line) => line.trim());
        if (first) {
          const [gpu, vramUsed, vramTotal] = first.split(",").map((part) => Number(part.trim()));
          if (Number.isFinite(gpu)) stats.gpu = Math.round(gpu);
          if (Number.isFinite(vramUsed)) stats.vramUsed = Math.round(vramUsed / 1024 * 10) / 10;
          if (Number.isFinite(vramTotal)) stats.vramTotal = Math.round(vramTotal / 1024 * 10) / 10;
          stats.ai = stats.gpu;
        }
        break;
      } catch { /* no nvidia gpu or smi missing */ }
    }
    return stats;
  });
  // Free disk space is checked before a model download so the UI can refuse a
  // pull that would fill the volume instead of failing halfway through.
  ipcMain.handle("system:disk", (event, raw: unknown) => {
    assertSender(event);
    const requested = typeof raw === "string" && raw.trim() ? resolve(raw.trim()) : "";
    const target = requested && existsSync(requested) ? requested : app.getPath("userData");
    try {
      const info = statfsSync(target);
      return { path: target, free: Number(info.bavail) * Number(info.bsize), total: Number(info.blocks) * Number(info.bsize), ok: true };
    } catch {
      return { path: target, free: 0, total: 0, ok: false };
    }
  });
  // The settings page shows real folders instead of names like "default location".
  ipcMain.handle("system:paths", (event) => {
    assertSender(event);
    const settings = readSettings();
    return {
      cache: settings.cacheDir || cachePath(),
      cacheDefault: defaultCacheDir,
      appData: userDataDir,
      workspace: selectedFilesRoot || "",
    };
  });
  // Reveal a folder the settings page already shows; anything else is refused.
  ipcMain.handle("shell:reveal", async (event, raw: unknown) => {
    assertSender(event);
    const target = typeof raw === "string" ? resolve(raw.trim()) : "";
    if (!target) throw new Error("Path is empty");
    const settings = readSettings();
    const allowed = [userDataDir, cachePath(), settings.cacheDir].filter(Boolean).map((item) => resolve(String(item)));
    if (!allowed.includes(target)) throw new Error("Path is not one of the app folders");
    const error = await shell.openPath(target);
    return { ok: !error, error };
  });
  // Native toast for long-running work the user has almost certainly tabbed away from.
  ipcMain.handle("system:notify", (event, raw: unknown) => {
    assertSender(event);
    const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const title = typeof value.title === "string" ? value.title.slice(0, 120) : "";
    const body = typeof value.body === "string" ? value.body.slice(0, 400) : "";
    if (!title) return { ok: false };
    if (!Notification.isSupported()) return { ok: false };
    try {
      const toast = new Notification({ title, body, silent: false });
      toast.on("click", () => { if (mainWindow && !mainWindow.isDestroyed()) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); } });
      toast.show();
      return { ok: true };
    } catch { return { ok: false }; }
  });
}
// ---------- credential vault ----------
// Secrets used to live in plaintext JSON next to the settings file. They now go
// through safeStorage (DPAPI on Windows), so a copied profile folder leaks nothing.
function credentialsPath(): string { return join(app.getPath("userData"), "orbit-credentials.bin"); }
function readVault(): Record<string, string> {
  try { return JSON.parse(readFileSync(credentialsPath(), "utf8")) as Record<string, string>; } catch { return {}; }
}
function writeVault(vault: Record<string, string>): void {
  try { mkdirSync(app.getPath("userData"), { recursive: true }); writeFileSync(credentialsPath(), JSON.stringify(vault), { encoding: "utf8", mode: 0o600 }); } catch { /* ignore */ }
}
function registerCredentialsIpc(): void {
  ipcMain.handle("credentials:get", (event, rawKey: unknown) => {
    assertSender(event);
    const key = typeof rawKey === "string" ? rawKey.trim() : "";
    if (!key || key.length > 128) return null;
    const sealed = readVault()[key];
    if (typeof sealed !== "string" || !sealed) return null;
    try {
      if (!safeStorage.isEncryptionAvailable()) return null;
      return safeStorage.decryptString(Buffer.from(sealed, "base64"));
    } catch { return null; }
  });
  ipcMain.handle("credentials:set", (event, rawKey: unknown, rawValue: unknown) => {
    assertSender(event);
    const key = typeof rawKey === "string" ? rawKey.trim() : "";
    const value = typeof rawValue === "string" ? rawValue : "";
    if (!key || key.length > 128) return { ok: false, encrypted: false };
    if (!value) { const vault = readVault(); delete vault[key]; writeVault(vault); return { ok: true, encrypted: true }; }
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, encrypted: false };
    const vault = readVault();
    vault[key] = safeStorage.encryptString(value).toString("base64");
    writeVault(vault);
    return { ok: true, encrypted: true };
  });
  ipcMain.handle("credentials:remove", (event, rawKey: unknown) => {
    assertSender(event);
    const key = typeof rawKey === "string" ? rawKey.trim() : "";
    if (!key) return { ok: false };
    const vault = readVault();
    delete vault[key];
    writeVault(vault);
    return { ok: true };
  });
}
// ---------- settings + in-app preview ----------
let previewView: WebContentsView | null = null;
function previewBounds(win: BrowserWindow): Electron.Rectangle {
  const { width, height } = win.getContentBounds();
  const paneWidth = Math.max(360, Math.round(width * 0.45));
  // The title bar is 42px tall; starting the preview at 40px left it two pixels
  // under the drag strip, which made the top of the page unclickable.
  const top = 42;
  return { x: width - paneWidth, y: top, width: paneWidth, height: height - top };
}
function closePreview(): void {
  if (!previewView) return;
  try { mainWindow?.contentView.removeChildView(previewView); } catch { /* ignore */ }
  try { previewView.webContents.close(); } catch { /* ignore */ }
  previewView = null;
}
function registerSettingsIpc(): void {
  ipcMain.handle("github:stars", async (event) => {
    assertSender(event);
    try {
      const response = await fetch("https://api.github.com/repos/CarrisFlynn/hymnix-ai-server", { headers: { Accept: "application/vnd.github+json", "User-Agent": "Hymnix-Orbit" }, signal: AbortSignal.timeout(8000) });
      if (!response.ok) return { ok: false, stars: null };
      const data = await response.json() as { stargazers_count?: number };
      return { ok: true, stars: typeof data.stargazers_count === "number" ? data.stargazers_count : null };
    } catch { return { ok: false, stars: null }; }
  });
  // A real update check instead of opening the releases page and calling it done.
  ipcMain.handle("update:state", (event) => { assertSender(event); return updateMachine.get(); });
  ipcMain.handle("update:download", async (event) => { assertSender(event); return downloadNow(updateMachine, autoUpdater as never); });
  ipcMain.handle("update:install", (event) => { assertSender(event); return installNow(updateMachine, autoUpdater as never); });
  ipcMain.handle("update:check", async (event) => {
    assertSender(event);
    // One updater for the whole app: the button, the timer and the shipped feed all
    // go through the same state machine, so the card can never disagree with reality.
    return checkNow(updateMachine, autoUpdater as never);
  });
  ipcMain.handle("gateway:restart", async (event) => {
    assertSender(event);
    const job = jobCenter.create({ kind: "gateway", title: "Restart gateway" });
    jobCenter.append(job.id, "log", "restarting…\n");
    try {
      const result = await gateway.restart();
      jobCenter.append(job.id, "log", result.ready ? "ready\n" : "not ready: " + (result.error || "unknown") + "\n");
      jobCenter.finish(job.id, result.ready ? "done" : "failed");
      return result;
    } catch (reason) {
      jobCenter.finish(job.id, "failed", null, reason instanceof Error ? reason.message : String(reason));
      throw reason;
    }
  });
ipcMain.handle("app:log", async (event, message: unknown) => { assertSender(event); bootLog("renderer: " + String(message).slice(0, 400)); return true; });
  ipcMain.handle("app:bootstrap", (event) => { assertSender(event); return gateway.bootstrap(); });
ipcMain.handle("sessions:export-file", async (event, raw: unknown) => {
    assertSender(event);
    const input = raw as { name?: unknown; model?: unknown; createdAt?: unknown; messages?: unknown } | null;
    if (!input || !Array.isArray(input.messages)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Invalid session" }));
    const chosen = await dialog.showSaveDialog(mainWindow ?? BrowserWindow.getFocusedWindow()!, {
      defaultPath: String(input.name || "session").replace(/[\\/:*?"<>|]/g, "-").slice(0, 80) + ".hymnix.json",
      filters: [{ name: "Hymnix session", extensions: ["json"] }],
    });
    if (chosen.canceled || !chosen.filePath) return { ok: false, canceled: true };
    const payload = toTransferSession({ name: String(input.name || ""), model: String(input.model || ""), createdAt: String(input.createdAt || ""), messages: input.messages as never });
    writeFileSync(chosen.filePath, JSON.stringify(payload, null, 2), "utf8");
    return { ok: true, path: chosen.filePath };
  });
  ipcMain.handle("sessions:import-file", async (event, raw: unknown) => {
    assertSender(event);
    const explicit = raw && typeof raw === "object" ? String((raw as { path?: unknown }).path || "") : "";
    let file = explicit;
    if (!file) {
      const chosen = await dialog.showOpenDialog(mainWindow ?? BrowserWindow.getFocusedWindow()!, { properties: ["openFile"], filters: [{ name: "Hymnix session", extensions: ["json"] }] });
      if (chosen.canceled || !chosen.filePaths[0]) return { ok: false, canceled: true };
      file = chosen.filePaths[0];
    }
    let text: string;
    try { text = readFileSync(file, "utf8"); } catch { return { ok: false, error: "unreadable" }; }
    const parsed = parseTransferSession(text);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    return { ok: true, session: parsed.session };
  });
  ipcMain.handle("hooks:list", (event) => { assertSender(event); const { hooks, error } = readHooks(hooksPath()); return { enabled: hooksEnabled(), hooks, error, path: hooksPath() }; });
  ipcMain.handle("hooks:template", (event) => { assertSender(event); writeHookTemplate(hooksPath()); return { path: hooksPath() }; });
  ipcMain.handle("hooks:open", async (event) => { assertSender(event); writeHookTemplate(hooksPath()); await shell.openPath(hooksPath()); return { ok: true }; });
  ipcMain.handle("memory:list", (event) => { assertSender(event); return { workspace: memoryWorkspaceKey(), notes: listNotes(memoryPath(), memoryWorkspaceKey()) }; });
  ipcMain.handle("memory:clear", (event) => { assertSender(event); const result = forget(memoryPath(), memoryWorkspaceKey()); setMemoryLocation(memoryPath(), memoryWorkspaceKey()); return result; });
  ipcMain.handle("settings:get", async (event) => { assertSender(event); return readSettings(); });
  ipcMain.handle("settings:set", async (event, raw: unknown) => { assertSender(event); return writeSettings(raw && typeof raw === "object" ? raw as Record<string, unknown> : {}); });
  ipcMain.handle("preview:open", async (event, raw: unknown) => {
    assertSender(event);
    const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const target = typeof value.target === "string" ? value.target.trim() : "";
    if (!target) throw new Error("Preview target is empty");
    if (!mainWindow) throw new Error("No window");
    // A compromised renderer must not be able to read arbitrary disk files
    // through the preview view.
    if (!/^https?:\/\//i.test(target)) {
      const resolved = resolve(target);
      const roots = [selectedFilesRoot, cachePath(), app.getPath("userData")].filter(Boolean).map((item) => resolve(String(item)));
      const insideRoot = roots.some((folder) => {
        const relativeToRoot = relative(folder, resolved);
        return relativeToRoot === "" || (!relativeToRoot.startsWith("..") && !isAbsolute(relativeToRoot));
      });
      if (!insideRoot) throw new Error("Preview is limited to the workspace, cache and app data folders");
    }
    const url = /^https?:\/\//i.test(target) ? target : pathToFileURL(target).toString();
    if (previewView) { await previewView.webContents.loadURL(url); return { ok: true, reused: true }; }
    const view = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    previewView = view;
    mainWindow.contentView.addChildView(view);
    view.setBounds(previewBounds(mainWindow));
    await view.webContents.loadURL(url);
    return { ok: true };
  });
  ipcMain.handle("preview:close", async (event) => { assertSender(event); closePreview(); return { ok: true }; });
  ipcMain.handle("preview:resize", async (event) => { assertSender(event); if (previewView && mainWindow) previewView.setBounds(previewBounds(mainWindow)); return { ok: true }; });
}
registerSettingsIpc();
registerSystemIpc();
// ---------- cloud api settings ----------
// ---------- sub2api IPC ----------
// Sub2API is an account + API-key bridge. Passwords, access tokens and the raw
// API key live only in this process, in memory. IPC answers expose the masked
// key, account state and model metadata only.
let sub2apiClient: Sub2apiClient | null = null;
const SUB2API_SENSITIVE_KEY = /^(?:access[_-]?token|refresh[_-]?token|id[_-]?token|token|api[_-]?key|apikey|key|password|passwd|secret|authorization|cookie|set[_-]?cookie)$/i;

function sub2apiClientInstance(): Sub2apiClient {
  if (!sub2apiClient) {
    const configured = normalizeBaseUrl(readSettings().sub2apiBaseUrl) || SUB2API_DEFAULT_BASE_URL;
    sub2apiClient = createSub2apiClient({ baseUrl: configured });
  }
  return sub2apiClient;
}

function sub2apiPublicState(client: Sub2apiClient = sub2apiClientInstance()): Sub2apiClientState {
  const state = client.getState();
  return {
    baseUrl: normalizeBaseUrl(state.baseUrl) || SUB2API_DEFAULT_BASE_URL,
    loggedIn: state.loggedIn === true,
    email: typeof state.email === "string" ? state.email : null,
    hasApiKey: state.hasApiKey === true,
    keyMasked: typeof state.keyMasked === "string" ? state.keyMasked : "",
    keyId: typeof state.keyId === "number" ? state.keyId : null,
    keyGroupId: typeof state.keyGroupId === "number" ? state.keyGroupId : null,
    modelsCount: typeof state.modelsCount === "number" ? state.modelsCount : 0,
  };
}

function sub2apiRedactText(text: string, extraSecrets: string[] = []): string {
  let out = String(text ?? "");
  const secrets = [sub2apiClient?.getApiKey() ?? "", ...extraSecrets];
  for (const secret of secrets) {
    if (typeof secret === "string" && secret.length >= 3) out = out.split(secret).join("***");
  }
  return out;
}

function sub2apiErrorInfo(error: Sub2apiErrorInfo | null | undefined, extraSecrets: string[] = []): Sub2apiErrorInfo | null {
  if (!error) return null;
  const info: Sub2apiErrorInfo = {
    category: error.category,
    code: String(error.code || "sub2api_error"),
    message: sub2apiRedactText(String(error.message || "Sub2API 请求失败。"), extraSecrets).slice(0, 500),
  };
  if (typeof error.status === "number" && Number.isFinite(error.status)) info.status = error.status;
  return info;
}

function sub2apiThrownError(caught: unknown, extraSecrets: string[] = []): Sub2apiErrorInfo {
  let code = "gateway_error";
  let rawMessage = "";
  let status: number | undefined;
  if (caught && typeof caught === "object") {
    const candidate = caught as { message?: unknown; code?: unknown; status?: unknown };
    if (typeof candidate.message === "string") rawMessage = candidate.message;
    if (typeof candidate.code === "string" && candidate.code) code = candidate.code;
    if (typeof candidate.status === "number" && Number.isFinite(candidate.status)) status = candidate.status;
  } else if (typeof caught === "string") rawMessage = caught;
  let message = rawMessage.trim();
  if (message.startsWith("{")) {
    try {
      const parsed = JSON.parse(message) as Record<string, unknown>;
      if (typeof parsed.code === "string" && parsed.code.trim()) code = parsed.code.trim();
      if (typeof parsed.message === "string" && parsed.message.trim()) message = parsed.message.trim();
      if (typeof parsed.status === "number" && Number.isFinite(parsed.status)) status = parsed.status;
    } catch { /* plain error text */ }
  }
  if (code === "gateway_not_ready") message = "本地网关尚未就绪，请先在「网关」页启动它后再试。";
  else if (code === "local_admin_key_missing") message = "本地网关还没有生成管理员密钥，请先启动一次网关后再试。";
  else if (!message || code === "gateway_error") message = "本地网关暂时不可用，请确认网关已启动后再试。";
  else message = "本地网关调用失败：" + message;
  message = sub2apiRedactText(message, extraSecrets).slice(0, 500);
  return { category: "upstream", code, message, ...(status !== undefined ? { status } : {}) };
}

function sub2apiPublicValue(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return sub2apiRedactText(value);
  if (typeof value !== "object") return value;
  if (depth > 8) return undefined;
  const record = value as object;
  if (seen.has(record)) return undefined;
  seen.add(record);
  if (Array.isArray(value)) return value.map((item) => sub2apiPublicValue(item, depth + 1, seen));
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (SUB2API_SENSITIVE_KEY.test(key)) continue;
    out[key] = sub2apiPublicValue(child, depth + 1, seen);
  }
  return out;
}

function sub2apiPublicResult<T>(result: Sub2apiClientResult<T>): Sub2apiClientResult<T> {
  if (!result.ok) return { ok: false, data: null, error: sub2apiErrorInfo(result.error) ?? result.error, attempts: result.attempts };
  return { ok: true, data: sub2apiPublicValue(result.data) as T, error: null, attempts: result.attempts };
}

function sub2apiPublicModels(rows: readonly ModelRecord[] | null | undefined): Sub2apiModel[] {
  if (!Array.isArray(rows)) return [];
  const out: Sub2apiModel[] = [];
  for (const row of rows) {
    if (!row || typeof row.id !== "string" || row.id.trim() === "") continue;
    const model: Sub2apiModel = { id: row.id, name: typeof row.name === "string" && row.name ? row.name : row.id };
    if (typeof row.ownedBy === "string") model.ownedBy = row.ownedBy;
    if (typeof row.contextWindow === "number" && Number.isFinite(row.contextWindow)) model.contextWindow = row.contextWindow;
    if (typeof row.maxTokens === "number" && Number.isFinite(row.maxTokens)) model.maxTokens = row.maxTokens;
    if (typeof row.vision === "boolean") model.vision = row.vision;
    if (typeof row.builtin === "boolean") model.builtin = row.builtin;
    out.push(model);
  }
  return out;
}

function sub2apiSafeProviders(payload: unknown): Sub2apiSafeProvider[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const rows = (payload as { providers?: unknown }).providers;
  if (!Array.isArray(rows)) return [];
  const out: Sub2apiSafeProvider[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const row = raw as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id : row.id === undefined || row.id === null ? "" : String(row.id);
    if (!id) continue;
    out.push({
      id,
      label: typeof row.label === "string" ? row.label : "",
      kind: typeof row.kind === "string" ? row.kind : "",
      base_url: typeof row.base_url === "string" ? row.base_url : "",
      models: Array.isArray(row.models) ? row.models.filter((name): name is string => typeof name === "string") : [],
      agent_id: typeof row.agent_id === "string" ? row.agent_id : "",
      max_tokens: typeof row.max_tokens === "number" && Number.isFinite(row.max_tokens) ? row.max_tokens : 0,
      max_effort: row.max_effort === true,
      has_key: row.has_key === true,
      api_key_masked: typeof row.api_key_masked === "string" ? row.api_key_masked : "",
    });
  }
  return out;
}

function sub2apiFindProvider(providers: Sub2apiSafeProvider[], providerBase: string): Sub2apiSafeProvider | undefined {
  const wanted = normalizeBaseUrl(providerBase);
  const byBase = providers.find((provider) => normalizeBaseUrl(provider.base_url) === wanted);
  if (byBase) return byBase;
  return providers.find((provider) => provider.label.trim().toLowerCase() === "sub2api");
}

function registerSub2apiIpc(): void {
  ipcMain.handle("sub2api:state", (event) => {
    assertSender(event);
    return sub2apiPublicState();
  });

  ipcMain.handle("sub2api:set-base-url", (event, raw: unknown) => {
    assertSender(event);
    const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    if (typeof input.url !== "string") throw new Error(JSON.stringify({ code: "invalid_request", message: "请输入有效的 Sub2API 站点地址。" }));
    const client = sub2apiClientInstance();
    client.setBaseUrl(input.url);
    const state = sub2apiPublicState(client);
    writeSettings({ sub2apiBaseUrl: state.baseUrl });
    return state;
  });

  ipcMain.handle("sub2api:login", async (event, raw: unknown): Promise<Sub2apiLoginResult> => {
    assertSender(event);
    const client = sub2apiClientInstance();
    const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const email = typeof input.email === "string" ? input.email : "";
    const password = typeof input.password === "string" ? input.password : "";
    const failed = (error: Sub2apiErrorInfo, step: Sub2apiLoginStep, models: Sub2apiModel[] = []): Sub2apiLoginResult => ({
      ok: false,
      state: sub2apiPublicState(client),
      models,
      error: sub2apiErrorInfo(error, [password]) ?? error,
      step,
    });
    const auth = await client.loginOrRegister(email, password);
    if (!auth.ok) return failed(auth.error, "login");
    const key = await client.ensureApiKey();
    if (!key.ok) return failed(key.error, "key");
    const models = await client.syncModels();
    if (!models.ok) return failed(models.error, "models");
    return { ok: true, state: sub2apiPublicState(client), models: sub2apiPublicModels(models.data.models), error: null, step: "done" };
  });

  ipcMain.handle("sub2api:key", async (event, raw: unknown): Promise<Sub2apiKeyResult> => {
    assertSender(event);
    const client = sub2apiClientInstance();
    const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const result = await client.ensureApiKey({ force: input.force === true });
    return { ok: result.ok, state: sub2apiPublicState(client), error: result.ok ? null : sub2apiErrorInfo(result.error) };
  });

  ipcMain.handle("sub2api:models", async (event) => {
    assertSender(event);
    return sub2apiPublicResult(await sub2apiClientInstance().syncModels());
  });

  ipcMain.handle("sub2api:balance", async (event) => {
    assertSender(event);
    return sub2apiPublicResult(await sub2apiClientInstance().getBalance());
  });

  ipcMain.handle("sub2api:redeem", async (event, raw: unknown) => {
    assertSender(event);
    const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const code = typeof input.code === "string" ? input.code : "";
    return sub2apiPublicResult(await sub2apiClientInstance().redeemCode(code));
  });

  ipcMain.handle("sub2api:logout", (event) => {
    assertSender(event);
    const client = sub2apiClientInstance();
    client.logout();
    return sub2apiPublicState(client);
  });

  ipcMain.handle("sub2api:apply", async (event): Promise<Sub2apiApplyResult> => {
    assertSender(event);
    const client = sub2apiClientInstance();
    let knownProviders: Sub2apiSafeProvider[] = [];
    const failure = (error: Sub2apiErrorInfo, active = "", model = ""): Sub2apiApplyResult => ({
      ok: false,
      state: sub2apiPublicState(client),
      providers: knownProviders,
      active,
      model,
      error: sub2apiErrorInfo(error) ?? error,
    });
    const state = sub2apiPublicState(client);
    if (!state.loggedIn) return failure({ category: "auth", code: "not_logged_in", message: "尚未登录，请先登录并获取 API Key。" });
    if (!state.hasApiKey || !client.getApiKey()) return failure({ category: "auth", code: "no_api_key", message: "还没有可用的 API Key，请先登录并创建密钥。" });
    if (state.modelsCount === 0) {
      const synced = await client.syncModels();
      if (!synced.ok) return failure(synced.error);
    }
    const apiKey = client.getApiKey();
    if (!apiKey) return failure({ category: "auth", code: "no_api_key", message: "还没有可用的 API Key，请先登录并创建密钥。" });
    const modelNames = Array.from(new Set((client.models ?? []).map((model) => typeof model.id === "string" ? model.id.trim() : "").filter((id) => id !== ""))).slice(0, 500);
    if (modelNames.length === 0) return failure({ category: "upstream", code: "empty_catalog", message: "网关没有返回可用模型，暂时无法应用 Sub2API。" });
    const clientBase = normalizeBaseUrl(state.baseUrl) || SUB2API_DEFAULT_BASE_URL;
    const providerBase = clientBase.replace(/\/+$/, "") + "/v1";
    try {
      const current = await adminJson("admin/providers");
      knownProviders = sub2apiSafeProviders(current);
      const existing = sub2apiFindProvider(knownProviders, providerBase);
      const saved = await adminJson("admin/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          provider: {
            id: existing?.id || "",
            label: "Sub2API",
            kind: "openai",
            base_url: providerBase,
            api_key: apiKey,
            models: modelNames,
          },
        }),
      });
      const savedProviders = sub2apiSafeProviders(saved);
      if (savedProviders.length > 0) knownProviders = savedProviders;
      const savedProvider = sub2apiFindProvider(savedProviders, providerBase);
      const selectedId = savedProvider?.id || existing?.id || "";
      if (!selectedId) return failure({ category: "upstream", code: "provider_save_failed", message: "本地网关没有返回 Sub2API 供应商 ID，应用未完成。" });
      const selected = await adminJson("admin/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "select", id: selectedId, model: modelNames[0] }),
      });
      const selectedProviders = sub2apiSafeProviders(selected);
      if (selectedProviders.length > 0) knownProviders = selectedProviders;
      const result = selected && typeof selected === "object" && !Array.isArray(selected) ? selected as Record<string, unknown> : {};
      const active = typeof result.active === "string" && result.active ? result.active : selectedId;
      const model = typeof result.current_model === "string" && result.current_model ? result.current_model : modelNames[0];
      return { ok: true, state: sub2apiPublicState(client), providers: knownProviders, active, model, error: null };
    } catch (caught) {
      return failure(sub2apiThrownError(caught, [apiKey]));
    }
  });
}
// ---------- end sub2api IPC ----------
function registerCloudIpc(): void {
  ipcMain.handle("ollama:control", async (event, action: unknown): Promise<OllamaControlResult> => {
    assertSender(event);
    const command = action === "start" || action === "stop" ? action : "status";
    const probe = async () => {
      try { const models = await ollamaModels(); return { online: true, models: models.length }; } catch { return { online: false, models: 0 }; }
    };
    const current = await probe();
    if (command === "status") return { ok: true, online: current.online, ready: current.online, models: current.models };
    if (command === "stop") {
      // The app only stops an Ollama it started; killing someone else's service
      // is not ours to decide.
      if (ownedOllama && !ownedOllama.killed) {
        try { if (ownedOllama.pid) spawn("taskkill", ["/pid", String(ownedOllama.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" }); } catch { /* already gone */ }
        ownedOllama = null;
      }
      const after = await probe();
      return { ok: true, online: after.online, ready: after.online, models: after.models, detail: after.online ? "Ollama is managed outside this app." : "" };
    }
    if (current.online) return { ok: true, online: true, ready: true, models: current.models };
    try {
      ownedOllama = spawn("ollama", ["serve"], { windowsHide: true, stdio: "ignore", detached: false });
      // "command not found" is an asynchronous error event, not a throw; without
      // this listener the whole main process died when Ollama was not installed.
      ownedOllama.on("error", () => { ownedOllama = null; });
    } catch (error) {
      return { ok: false, online: false, ready: false, code: "ollama_unavailable", error: "ollama_unavailable",
        detail: "Ollama is not installed or not on PATH." };
    }
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const check = await probe();
      if (check.online) return { ok: true, online: true, ready: true, models: check.models };
    }
    return { ok: false, online: false, ready: false, code: "ollama_start_timeout", error: "ollama_start_timeout",
      detail: "Ollama did not become ready before the startup deadline." };
  });
  ipcMain.handle("changelog:get", (event, rawLang: unknown) => {
    assertSender(event);
    // Release notes exist in both languages; a Chinese interface reading the
    // English file was a visible half-translation.
    const lang = rawLang === "zh" ? "zh" : "en";
    const names = lang === "zh" ? ["CHANGELOG.zh-CN.md", "CHANGELOG.md"] : ["CHANGELOG.md", "CHANGELOG.zh-CN.md"];
    const roots = app.isPackaged ? [process.resourcesPath, join(__dirname, "../../..")] : [join(__dirname, "../../.."), process.resourcesPath];
    for (const name of names) {
      for (const dir of roots) {
        try { return { ok: true, text: readFileSync(join(dir, name), "utf8"), lang }; } catch { /* try the next candidate */ }
      }
    }
    return { ok: false, text: "", lang };
  });
  ipcMain.handle("providers:list", async (event) => { assertSender(event); return adminJson("admin/providers"); });
  ipcMain.handle("providers:save", async (event, raw: unknown) => { assertSender(event); return adminJson("admin/providers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(raw && typeof raw === "object" ? raw : {}) }); });
  ipcMain.handle("config:get", async (event) => { assertSender(event); return adminJson("admin/config", { method: "GET" }); });
  ipcMain.handle("config:set", async (event, raw: unknown) => { assertSender(event); return adminJson("admin/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(raw && typeof raw === "object" ? raw : {}) }); });
  ipcMain.handle("cloud:get", async (event) => {
    assertSender(event);
    await gateway.bootstrap();
    // `reveal=1` returns the stored key to the loopback caller only, so a chat turn
    // after a restart still authenticates without asking the user to retype it.
    return adminJson("admin/cloud?reveal=1");
  });
  ipcMain.handle("cloud:save", async (event, raw: unknown) => { assertSender(event); return adminJson("admin/cloud", { method:"POST", headers:{ "Content-Type":"application/json" }, body: JSON.stringify(raw && typeof raw === "object" ? raw : {}) }); });
  ipcMain.handle("cloud:test", async (event) => { assertSender(event); return adminJson("admin/cloud/test", { method:"POST", headers:{ "Content-Type":"application/json" }, body: "{}" }); });
  // Protocol probes run here rather than in the Python gateway: the adapters and
  // their auth headers live in this process, so testing matches chatting exactly.
  const providerInput = (raw: unknown): Record<string, unknown> => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(JSON.stringify({ code: "invalid_request", message: "Provider settings must be an object" }));
    const value = raw as Record<string, unknown>;
    return {
      kind: normalizeKind(value.kind),
      baseUrl: typeof value.baseUrl === "string" ? value.baseUrl.slice(0, 400) : "",
      apiKey: typeof value.apiKey === "string" ? value.apiKey.slice(0, 400) : "",
      model: typeof value.model === "string" ? value.model.slice(0, 200) : "",
      agentId: typeof value.agentId === "string" ? value.agentId.slice(0, 120) : "",
      maxTokens: typeof value.maxTokens === "number" ? value.maxTokens : 0,
    };
  };
  ipcMain.handle("provider:probe", async (event, raw: unknown) => {
    assertSender(event);
    const config = providerInput(raw);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try { return await probeProvider(config, controller.signal); }
    finally { clearTimeout(timer); }
  });
  ipcMain.handle("provider:models", async (event, raw: unknown) => {
    assertSender(event);
    const config = providerInput(raw);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try { return { ok: true, models: await listProviderModels(config, controller.signal), message: "" }; }
    catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      let detail = message;
      try { const parsed = JSON.parse(message) as { message?: string }; if (parsed && typeof parsed.message === "string") detail = parsed.message; } catch { /* plain text */ }
      return { ok: false, models: [], message: detail.slice(0, 300) };
    } finally { clearTimeout(timer); }
  });
}
// ---------- tray ----------
// Hiding to the tray is only offered when sharing is on, so a user who keeps the
// window closed still has a way back and a way to quit cleanly.
let tray: Tray | null = null;
function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) { createWindow(); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}
function ensureTray(): void {
  if (tray) return;
  const icon = app.isPackaged
    ? join(process.resourcesPath, "assets", "hymnix-future-orbit-window.png")
    : join(productRoot, "assets", "brand", "hymnix-future-orbit-logo-white.png");
  if (!existsSync(icon)) return;
  try { tray = new Tray(icon); } catch { return; }
  tray.setToolTip("Hymnix Orbit");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Hymnix Orbit", click: () => showWindow() },
    { type: "separator" },
    { label: "Quit", click: () => { app.quit(); } }
  ]));
  tray.on("click", () => showWindow());
}
function disposeTray(): void {
  if (!tray) return;
  try { tray.destroy(); } catch { /* ignore */ }
  tray = null;
}
ipcMain.handle("window:control", (event, raw: unknown) => {
  assertSender(event);
  const action = typeof raw === "string" ? raw : "";
  const win = BrowserWindow.fromWebContents(event.sender);
  if (action === "restart") {
    // Relaunch only after the old process released its ports and the gateway,
    // or the new instance inherits a held port and a live backend.
    void shutdownAll().finally(() => { allowQuit = true; app.relaunch(); app.quit(); });
    return { ok: true };
  }
  if (!win) return { ok: false };
  if (action === "minimize") { win.minimize(); return { ok: true, minimized: true }; }
  if (action === "maximize") { if (win.isMaximized()) win.unmaximize(); else win.maximize(); return { ok: true, maximized: win.isMaximized() }; }
  if (action === "close") { win.close(); return { ok: true }; }
  if (action === "hide") { ensureTray(); win.hide(); return { ok: true, hidden: true, maximized: win.isMaximized() }; }
  return { ok: false };
});
ipcMain.handle("window:appearance", (event, raw: unknown) => {
  assertSender(event);
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || !raw || typeof raw !== "object") return { ok: false };
  const input = raw as { mode?: unknown; backgroundColor?: unknown };
  if (input.mode !== "light" && input.mode !== "dark" && input.mode !== "auto") return { ok: false };
  if (typeof input.backgroundColor !== "string" || !/^#[\da-f]{6}$/i.test(input.backgroundColor)) return { ok: false };
  nativeTheme.themeSource = input.mode === "auto" ? "system" : input.mode;
  win.setBackgroundColor(input.backgroundColor);
  // Stored so the next launch paints the window in the user's theme before the
  // renderer has had a chance to run (this is what caused the white flash).
  writeSettings({ appearanceMode: input.mode, windowBackground: input.backgroundColor });
  return { ok: true };
});
ipcMain.handle("shell:open", async (event, raw: unknown) => { assertSender(event); const url = typeof raw === "string" ? raw.trim() : ""; if (!/^https?:\/\//i.test(url)) throw new Error("Only http(s) links are allowed"); await shell.openExternal(url); return { ok: true }; });
registerCloudIpc();
registerSub2apiIpc();
registerNetworkIpc();
registerCredentialsIpc();
registerTerminalIpc();
registerModelIpc();
registerToolsIpc();
registerMediaGenIpc();
registerOfficePreviewIpc();
registerOfficeWriteIpc();
registerComputerUseIpc();
registerRewindIpc();
registerJobsIpc();
registerAutomationIpc();
registerSkillsIpc();
registerCodeIpc();
registerCrashGuards();
registerCompleteIpc();
  const bundledLsp = locateBundledLsp();
  if (bundledLsp && !process.env.HYMNIX_LSP_TYPESCRIPT) process.env.HYMNIX_LSP_TYPESCRIPT = bundledLsp;
registerCompleteCancelIpc();
registerWebIpc();
registerWorktreeIpc();
registerPtyIpc();
registerSessionExportIpc();
void ensureAgentBridge();
registerRunCodeIpc();
registerPluginsIpc();

registerGatewayIpc();
function createWindow(){
  const icon = app.isPackaged
    ? join(process.resourcesPath, "assets", "hymnix-future-orbit-window.png")
    : join(productRoot, "assets", "brand", "hymnix-future-orbit-logo-white.png");
  const bootAppearance = readSettings();
  const storedBackground = /^#[\da-f]{6}$/i.test(bootAppearance.windowBackground) ? bootAppearance.windowBackground : "";
  // Probe runs pass a throwaway --user-data-dir. Keep those windows completely off the
  // user's current desktop: hidden, out of the taskbar and never stealing foreground.
  const probeBackground = process.env.HYMNIX_PROBE_BACKGROUND === "1" || process.argv.some((arg) => arg.startsWith("--user-data-dir="));
  const win=new BrowserWindow({width: Math.min(1294, Math.round(screen.getPrimaryDisplay().workAreaSize.width * 0.94)),
    height: Math.min(830, Math.round(screen.getPrimaryDisplay().workAreaSize.height * 0.92)),
    minWidth: 800, minHeight: 560,frame:false,titleBarStyle:"hidden",fullscreen:bootAppearance.startFullscreen,backgroundColor:storedBackground || (nativeTheme.shouldUseDarkColors?"#151c27":"#fdf7f7"),...(probeBackground ? {show:false,skipTaskbar:true,focusable:false,paintWhenInitiallyHidden:true} : {}),...(existsSync(icon)?{icon}:{}),webPreferences:{preload:join(__dirname,"../preload/preload.js"),contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true,...(probeBackground ? {backgroundThrottling:false} : {})}});win.webContents.setWindowOpenHandler(()=>({action:"deny"}));win.webContents.on("will-navigate",(event,url)=>{if(!isAllowedRendererUrl(url))event.preventDefault()});void win.loadURL(rendererUrl);mainWindow=win;
  win.webContents.on("did-start-loading", () => terminalBridge.stop());
  win.webContents.on("did-fail-load", (_event, code, description, url, isMainFrame) => { if (isMainFrame) bootLog(`renderer load failed code=${code} description=${description} url=${url}`); });
  win.webContents.on("did-finish-load", () => bootLog("renderer finished loading"));
  win.webContents.on("render-process-gone", (_event, details) => { bootLog(`renderer process exited reason=${details.reason} code=${details.exitCode}`); void terminalBridge.stop(); });
  win.webContents.once("destroyed", () => terminalBridge.stop());
  win.on("resize",()=>{if(previewView)previewView.setBounds(previewBounds(win));});win.on("closed",()=>{if(mainWindow===win)mainWindow=null;});}
const hasInstanceLock = app.requestSingleInstanceLock();
if (!hasInstanceLock) { app.quit(); } else { app.on("second-instance",()=>{ if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); } }); }
const bootSettings = readSettings();
if (!bootSettings.gpuAcceleration) { try { app.disableHardwareAcceleration(); } catch { /* ignore */ } }
// Electron's own "cache" default lands in the roaming root on Windows, which is
// both wrong-looking and shared with other apps. Pin it to <userData>\Cache so
// the settings page can show the folder the app really writes to.
const userDataDir = app.getPath("userData");
const defaultCacheDir = join(userDataDir, "Cache");
try { const cacheDir = bootSettings.cacheDir || defaultCacheDir; mkdirSync(cacheDir, { recursive: true }); app.setPath("cache", cacheDir); } catch { /* ignore */ }
app.whenReady().then(() => {
  if (updaterEnabled()) {
    updateDetach = attachUpdater(updateMachine, autoUpdater as never);
    scheduleUpdateCheck();
  }
});
app.whenReady().then(async()=>{if (!hasInstanceLock) return; const bootT0=Date.now();bootLog("boot start");
  // The picker asks which launchers exist before anything is opened, so the path
  // has to be known from the start rather than on the first launch.
  try {
    configureAgentCli(app.isPackaged ? join(process.resourcesPath, "cli", "agent-cli.mjs") : join(app.getAppPath(), "cli", "agent-cli.mjs"));
    bootLog("agent CLI registered");
  } catch (error) { bootLog("agent CLI path failed: " + String(error)); }Menu.setApplicationMenu(null);protocol.handle("app",(request)=>{ const url=new URL(request.url); const relativePath=decodeURIComponent(url.pathname).replace(/^\/+/, "")||"index.html"; const target=join(rendererRoot,relativePath); const relCheck=relative(rendererRoot,target); if(!relCheck||relCheck.startsWith(".."+sep)||relCheck===".."||isAbsolute(relCheck)) return new Response("Forbidden",{status:403}); return net.fetch(pathToFileURL(target).toString()); });session.defaultSession.webRequest.onHeadersReceived((details,callback)=>callback({responseHeaders:{...details.responseHeaders,"Content-Security-Policy":["default-src 'self'; connect-src 'self' http://127.0.0.1:* http://localhost:*; img-src 'self' data:; font-src 'self'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'"]}}));// MCP servers have to answer before the window asks for the tool list, otherwise
  // the first turn cannot use them. A failure here is a log line, not a dead app.
  try { const mcp = await connectMcp(join(app.getPath("userData"), "mcp.json")); bootLog("mcp: " + mcp.servers + " server(s), " + mcp.tools + " tool(s)" + (mcp.errors.length ? " -- " + mcp.errors.slice(0, 4).join("; ") : "")); } catch (error) { bootLog("mcp failed: " + String(error)); }
  bootLog("pre-window t=" + (Date.now()-bootT0)); createWindow(); bootLog("window created t=" + (Date.now()-bootT0)); publishWorkspaceToTools(); configureToolOutputDir(join(app.getPath("userData"),"tool-output"));
void gateway.start().then(() => { publishWorkspaceToGateway(); }).catch(() => undefined);app.on("activate",()=>{if(BrowserWindow.getAllWindows().length===0)createWindow();});}).catch((error)=>{console.error(error);app.quit();});
app.on("will-quit", () => { try { closeMcpConnections(); } catch { /* already closed */ } });
let allowQuit = false;
let quitCleanup: Promise<void> | undefined;
/**
 * One shutdown path for quit and restart. The restart button used to set
 * allowQuit and relaunch, skipping every cleanup below: terminals, chat streams
 * and the gateway process all survived the exit.
 */
async function shutdownAll(): Promise<void> {
  if (quitCleanup) return quitCleanup;
  quitCleanup = (async () => {
    try { terminalBridge.stop(); } catch (error) { bootLog("bridge shutdown failed: " + String(error)); }
    try { stopAllTerminals(); } catch (error) { bootLog("terminal shutdown failed: " + String(error)); }
    // The PTY sessions and the agent bridge outlive a window unless they are closed here.
    try { closeAllSessions(); } catch (error) { bootLog("pty shutdown failed: " + String(error)); }
    try { stopAgentBridge(); } catch (error) { bootLog("agent bridge shutdown failed: " + String(error)); }
    for (const controller of chatControllers.values()) { try { controller.abort(); } catch { /* already gone */ } }
    chatControllers.clear();
    try { automation.stop(); } catch (error) { bootLog("automation shutdown failed: " + String(error)); }
    try { await gateway.stop(); } catch (error) { bootLog("gateway shutdown failed: " + String(error)); }
  })();
  return quitCleanup;
}
app.on("before-quit", (event) => {
  if (!hasInstanceLock || allowQuit) return;
  event.preventDefault();
  void shutdownAll().finally(() => { allowQuit = true; app.quit(); });
});
app.on("window-all-closed",()=>{if(process.platform!=="darwin")app.quit();});
app.whenReady().then(() => { automation.start(); });
