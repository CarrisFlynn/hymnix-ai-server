/**
 * MCP servers as tools.
 *
 * DSH and Codex both reach external tool servers over MCP; Orbit had no way to, so a
 * user with a filesystem server, a browser server or an internal index could only
 * watch the model use the six tools built in here. This is the stdio half of the
 * protocol, which is the half a desktop app can host: read a config file, spawn each
 * server, initialize, list its tools, and register every one as a local tool whose
 * calls are proxied and whose name says which server it came from.
 *
 * What is deliberately not here yet: HTTP/SSE transports, resources, prompts,
 * sampling and server-initiated notifications beyond the ones the protocol requires
 * to start. A server that fails to start is reported and skipped; the app keeps its
 * built-in tools.
 *
 * The config file is the one Claude Desktop and Codex use, so a server definition can
 * be copied from either. A server's tools ask the user before every call unless its
 * entry says "trusted": true — writing that key is the consent, and everything else
 * prompts. Example:
 *
 *   { "mcpServers": { "files": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "D:\\\\work"], "env": {} } } }
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fail, registerTool, unregisterTools, writeToolLog } from "./agent-tools.ts";

export type McpServerConfig = {
  id: string;
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string>;
  /** When true, this server's tools run without asking first. Default false. */
  trusted?: boolean;
};

export type McpTool = { name: string; description?: string; inputSchema?: Record<string, unknown> };

/** The protocol version this client speaks. */
export const MCP_PROTOCOL_VERSION = "2024-11-05";
/** How long one server may take to answer initialize. */
const START_TIMEOUT_MS = 8_000;
/** How long one tools/call may take before the proxy gives up. */
const CALL_TIMEOUT_MS = 60_000;
/** Most tools one server may contribute. */
const MAX_TOOLS_PER_SERVER = 100;
/** Characters of one result kept inline; the rest goes to a tool log the model can page. */
const MCP_INLINE_LIMIT = 32 * 1024;

type JsonRpcResult = { id?: number; result?: unknown; error?: { code?: number; message?: string } };

/** Read the config file's text into server definitions; bad entries are reported, not fatal. */
export function parseMcpConfig(text: string): { servers: McpServerConfig[]; errors: string[] } {
  const errors: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(text || "{}"));
  } catch (error) {
    return { servers: [], errors: ["mcp.json is not valid JSON: " + String(error instanceof Error ? error.message : error)] };
  }
  const root = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  const table = (root.mcpServers ?? root.servers) as unknown;
  if (!table || typeof table !== "object" || Array.isArray(table)) return { servers: [], errors: [] };
  const servers: McpServerConfig[] = [];
  for (const [rawId, raw] of Object.entries(table as Record<string, unknown>)) {
    const id = String(rawId || "").trim();
    if (!id) { errors.push("a server entry has no name"); continue; }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) { errors.push(id + ": the entry is not an object"); continue; }
    const entry = raw as Record<string, unknown>;
    const command = typeof entry.command === "string" ? entry.command.trim() : "";
    if (!command) { errors.push(id + ": command must be a non-empty string"); continue; }
    const args = Array.isArray(entry.args) ? entry.args.filter((arg): arg is string => typeof arg === "string") : [];
    const env: Record<string, string> = {};
    if (entry.env && typeof entry.env === "object" && !Array.isArray(entry.env)) {
      for (const [key, value] of Object.entries(entry.env as Record<string, unknown>)) {
        if (typeof value === "string") env[key] = value;
      }
    }
    servers.push({
      id,
      command,
      args,
      ...(typeof entry.cwd === "string" && entry.cwd.trim() ? { cwd: entry.cwd.trim() } : {}),
      ...(Object.keys(env).length ? { env } : {}),
      ...(entry.trusted === true ? { trusted: true } : {}),
    });
  }
  return { servers, errors };
}

/** One running server: newline-delimited JSON-RPC over stdio. */
export class McpConnection {
  private readonly config: McpServerConfig;
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = "";
  private nextId = 1;
  /** False once the server process is gone; status must not keep calling it live. */
  private running = false;
  private readonly pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();

  constructor(config: McpServerConfig) {
    this.config = config;
  }

  /** Spawn the server and complete the initialize handshake. */
  async start(timeoutMs = START_TIMEOUT_MS): Promise<void> {
    const child = spawn(this.config.command, this.config.args, {
      cwd: this.config.cwd,
      env: { ...process.env, ...(this.config.env || {}) },
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child = child;
    this.running = true;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => this.onData(chunk));
    // stderr is the server's log; keep it out of the protocol and out of the answer.
    child.stderr.on("data", () => undefined);
    child.once("error", (error: Error) => { this.running = false; this.failAll("server failed to start: " + String(error.message || error)); });
    child.once("exit", (code: number | null) => { this.running = false; this.failAll("server exited (code " + String(code) + ")"); });
    await this.request("initialize", {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "hymnix-orbit", version: "1.5.3" },
    }, timeoutMs);
    this.notify("notifications/initialized", {});
  }

  /** Whether the process is still there, not whether it answered once. */
  alive(): boolean {
    return this.running;
  }

  /**
   * Ask the server whether it is still working.
   *
   * A process can be alive and wedged: the pipe is open, the child never answers again.
   * /mcp used to call that "alive". A JSON-RPC ping with a deadline is the difference
   * between "there is a process" and "this server still works".
   */
  async ping(timeoutMs = 1500): Promise<boolean> {
    if (!this.running) return false;
    try {
      await this.request("ping", {}, timeoutMs);
      return true;
    } catch (error) {
      // ping is optional in MCP: a server that answers "method not found" is alive and
      // working. Only a missed deadline, or a pipe that is gone, means it stopped.
      const message = String(error instanceof Error ? error.message : error);
      return this.running && !/did not answer within/.test(message) && !/not running/.test(message);
    }
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    for (;;) {
      const cut = this.buffer.indexOf("\n");
      if (cut < 0) break;
      const line = this.buffer.slice(0, cut).trim();
      this.buffer = this.buffer.slice(cut + 1);
      if (!line) continue;
      let message: JsonRpcResult;
      try { message = JSON.parse(line) as JsonRpcResult; } catch { continue; }
      // A response this client is waiting for; notifications (no id) are ignored.
      if (typeof message.id !== "number") continue;
      const waiter = this.pending.get(message.id);
      if (!waiter) continue;
      this.pending.delete(message.id);
      clearTimeout(waiter.timer);
      if (message.error) waiter.reject(new Error(String(message.error.message || ("MCP error " + String(message.error.code)))));
      else waiter.resolve(message.result);
    }
  }

  private failAll(reason: string): void {
    for (const [id, waiter] of this.pending) {
      this.pending.delete(id);
      clearTimeout(waiter.timer);
      waiter.reject(new Error(reason));
    }
  }

  request(method: string, params: unknown, timeoutMs = CALL_TIMEOUT_MS): Promise<unknown> {
    const child = this.child;
    if (!child || !child.stdin.writable) return Promise.reject(new Error("server is not running"));
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(method + " did not answer within " + Math.round(timeoutMs / 1000) + "s"));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(new Error(String(error instanceof Error ? error.message : error)));
      }
    });
  }

  notify(method: string, params: unknown): void {
    const child = this.child;
    if (!child || !child.stdin.writable) return;
    try { child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n"); } catch { /* server is gone */ }
  }

  /** Every tool the server lists, following nextCursor up to the cap. */
  async listTools(): Promise<McpTool[]> {
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      const result = await this.request("tools/list", cursor ? { cursor } : {}) as { tools?: unknown; nextCursor?: unknown } | null;
      const rows = result && Array.isArray(result.tools) ? result.tools : [];
      for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        const tool = row as Record<string, unknown>;
        const name = typeof tool.name === "string" ? tool.name : "";
        if (!name) continue;
        tools.push({
          name,
          ...(typeof tool.description === "string" ? { description: tool.description } : {}),
          ...(tool.inputSchema && typeof tool.inputSchema === "object" && !Array.isArray(tool.inputSchema) ? { inputSchema: tool.inputSchema as Record<string, unknown> } : {}),
        });
        if (tools.length >= MAX_TOOLS_PER_SERVER) return tools;
      }
      const next = result && typeof result.nextCursor === "string" ? result.nextCursor : "";
      if (!next) break;
      cursor = next;
    }
    return tools;
  }

  /**
   * Call one tool and flatten the content array into text the model can read.
   *
   * A server is free to answer with a megabyte, and a result is not the place to
   * discover that: the inline answer keeps the head and writes the whole text to a
   * tool log, the same contract web.fetch and shell.run already follow.
   */
  async callTool(name: string, args: Record<string, unknown>): Promise<{ ok: boolean; text: string; truncated?: boolean; chars?: number; log_path?: string; log_unavailable?: boolean; raw?: unknown }> {
    const result = await this.request("tools/call", { name, arguments: args }) as { content?: unknown; isError?: unknown } | null;
    const content: unknown[] = result && Array.isArray(result.content) ? result.content : [];
    const text = content.map((part: unknown) => {
      if (!part || typeof part !== "object") return "";
      const item = part as Record<string, unknown>;
      if (item.type === "text" && typeof item.text === "string") return item.text;
      return typeof item.type === "string" ? "[" + item.type + " content omitted]" : "";
    }).filter(Boolean).join("\n");
    const failed = Boolean(result && result.isError);
    if (text.length > MCP_INLINE_LIMIT) {
      const logPath = writeToolLog("mcp", [
        "$ " + this.config.id + " / " + name,
        "chars: " + text.length,
        "at: " + new Date().toISOString(),
        "",
        text,
      ].join("\n"));
      const notice = logPath
        ? "[truncated: the result was " + text.length + " characters; the rest is in " + logPath + ", and fs.read can page it.]"
        : "[truncated: the result was " + text.length + " characters and the rest could not be stored.]";
      return { ok: !failed, text: text.slice(0, MCP_INLINE_LIMIT) + "\n\n" + notice, truncated: true, chars: text.length, ...(logPath ? { log_path: logPath } : { log_unavailable: true }) };
    }
    return { ok: !failed, text, ...(result ? { raw: result } : {}) };
  }

  close(): void {
    this.failAll("client closed");
    try { this.child?.stdin.end(); } catch { /* already gone */ }
    try { this.child?.kill(); } catch { /* already gone */ }
    this.child = null;
  }
}

/** Model-facing tool name for one server tool; the scheme mirrors Codex's mcp__server__tool. */
export function mcpToolName(serverId: string, toolName: string): string {
  const server = String(serverId).toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
  const tool = String(toolName).replace(/[^A-Za-z0-9_-]+/g, "-");
  const full = ("mcp__" + server + "__" + tool).slice(0, 64);
  return full.replace(/-+$/, "") || "mcp__tool";
}

const connections: McpConnection[] = [];
/** The file the running servers came from, so a reload knows what to re-read. */
let activeConfig = "";
/** What the last connect saw, per server: the user needs this when one fails. */
export type McpStatus = {
  servers: Array<{ id: string; tools: string[]; alive: boolean; responsive: boolean }>;
  tools: number;
  errors: string[];
};
let lastStatus: McpStatus = { servers: [], tools: 0, errors: [] };
const liveConnections = new Map<string, McpConnection>();

/** The live picture without restarting anything — including servers that died. */
export async function mcpStatus(): Promise<McpStatus> {
  const servers = await Promise.all(lastStatus.servers.map(async (server) => {
    const connection = liveConnections.get(server.id);
    const alive = connection?.alive() ?? false;
    // Only a running server is worth a ping; a dead one is already reported as such.
    const responsive = alive ? await connection!.ping() : false;
    return { id: server.id, tools: [...server.tools], alive, responsive };
  }));
  return { servers, tools: lastStatus.tools, errors: [...lastStatus.errors] };
}

/** Start every configured server and register its tools. Never throws. */
export async function connectMcp(configPath: string): Promise<{ servers: number; tools: number; errors: string[] }> {
  activeConfig = configPath;
  if (!existsSync(configPath)) return { servers: 0, tools: 0, errors: [] };
  let text = "";
  try { text = readFileSync(configPath, "utf8"); } catch (error) {
    return { servers: 0, tools: 0, errors: ["mcp.json could not be read: " + String(error instanceof Error ? error.message : error)] };
  }
  const parsed = parseMcpConfig(text);
  const errors = [...parsed.errors];
  const live: Array<{ id: string; tools: string[] }> = [];
  let servers = 0;
  let tools = 0;
  const taken = new Set<string>();
  await Promise.all(parsed.servers.map(async (config) => {
    const connection = new McpConnection(config);
    try {
      await connection.start();
      const listed = await connection.listTools();
      servers += 1;
      const registered: string[] = [];
      for (const tool of listed) {
        const name = mcpToolName(config.id, tool.name);
        if (taken.has(name)) { errors.push(config.id + "/" + tool.name + ": the name " + name + " is already registered"); continue; }
        taken.add(name);
        registerTool({
          name,
          description: (tool.description || ("Tool " + tool.name + " from the MCP server " + config.id + ".")).slice(0, 900),
          schema: tool.inputSchema && typeof tool.inputSchema === "object" ? tool.inputSchema : { type: "object", properties: {} },
          // Approval is per server, decided in the config file the user wrote: a
          // trusted server runs its tools directly, everything else asks first.
          danger: config.trusted !== true,
          timeoutMs: CALL_TIMEOUT_MS + 30_000,
          handler: async (args) => {
            const answer = await connection.callTool(tool.name, args || {});
            const extra = {
              ...(answer.truncated ? { truncated: true, chars: answer.chars } : {}),
              ...(answer.log_path ? { log_path: answer.log_path } : {}),
              ...(answer.log_unavailable ? { log_unavailable: true } : {}),
            };
            return answer.ok ? { ok: true, text: answer.text, ...extra } : { ok: false, error: answer.text || "the tool reported an error", ...extra };
          },
        });
        tools += 1;
        registered.push(name);
      }
      live.push({ id: config.id, tools: registered });
      liveConnections.set(config.id, connection);
      connections.push(connection);
    } catch (error) {
      connection.close();
      errors.push(config.id + ": " + String(error instanceof Error ? error.message : error));
    }
  }));
  lastStatus = { servers: live.sort((left, right) => left.id.localeCompare(right.id)).map((server) => ({ ...server, alive: true, responsive: true })), tools, errors: [...errors] };
  return { servers, tools, errors };
}

/** Stop every server this process started. */
export function closeMcpConnections(): void {
  for (const connection of connections.splice(0)) connection.close();
}

let reloading: Promise<{ servers: number; tools: number; errors: string[] }> | null = null;

/**
 * Re-read the config file and restart every server.
 *
 * Adding a server used to mean restarting the app, which is a poor answer for a file
 * the user just edited. A reload closes what is running, drops every tool it
 * registered, and connects again; a server that is gone takes its tools with it, so a
 * stale name cannot be called by accident.
 */
export function reloadMcp(configPath = activeConfig): Promise<{ servers: number; tools: number; errors: string[] }> {
  if (reloading) return reloading;
  if (!configPath) return Promise.resolve({ servers: 0, tools: 0, errors: ["no mcp.json was configured for this session"] });
  reloading = (async () => {
    closeMcpConnections();
    unregisterTools("mcp__");
    return connectMcp(configPath);
  })();
  return reloading.finally(() => { reloading = null; });
}

registerTool({
  name: "mcp.reload",
  description: "Re-read mcp.json and restart every MCP server, so a server the user added or changed on disk appears without restarting the app. Tools from servers that are gone disappear; the answer says how many servers and tools are live and why any failed.",
  schema: { type: "object", properties: {} },
  danger: false,
  timeoutMs: 60_000,
  handler: async () => {
    if (!activeConfig) fail("mcp_not_configured");
    return reloadMcp();
  },
});
