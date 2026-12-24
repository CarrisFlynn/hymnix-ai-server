import {execFile, spawn, type ChildProcess} from "node:child_process";
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import type {AppBootstrap, GatewayRestartResult} from "../shared/protocol";

export const DEFAULT_GATEWAY_PORT = 11435;
const baseForPort = (port: number) => "http://127.0.0.1:" + port;
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);
/**
 * Gateway versions this desktop speaks. The local HTTP contract did not change
 * between 1.3 and 1.4, so both stay accepted; anything else is a different
 * server and must not be adopted. This used to be the literal "1.3", which made
 * every 1.4.0 build reject its own backend ("Invalid headless gateway record")
 * and left the whole app without models, chat or approval state.
 */
const SUPPORTED_GATEWAY_MINORS = new Set(["1.3", "1.4", "1.5", "1.7"]);
export function compatibleVersion(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const match = /^(\d+\.\d+)(?:\.|$)/.exec(value.trim());
  return Boolean(match && SUPPORTED_GATEWAY_MINORS.has(match[1]));
}

type ManagedGateway = {
  dir: string;
  child: ChildProcess;
  exited: Promise<void>;
  failure?: string;
  /** Set when this supervisor (not a crash) asked the child to stop. */
  stopping?: boolean;
};

type GatewayOptions = {
  command: string;
  args: string[];
  requiredPath: string;
  cwd: string;
  log: (message: string) => void;
  defaultPort?: number;
  startupTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  /** How often an adopted external gateway is checked before falling back to owned. */
  externalHealthIntervalMs?: number;
  /** First delay before respawning an owned gateway after an unexpected exit. */
  recoveryBaseDelayMs?: number;
  /** Upper bound for the exponential respawn delay. */
  recoveryMaxDelayMs?: number;
  /** Consecutive automatic respawns allowed before the supervisor gives up. */
  recoveryMaxAttempts?: number;
  /** How long an owned gateway must stay ready before the respawn budget resets. */
  recoveryStableMs?: number;
  env?: NodeJS.ProcessEnv;
};

async function probeExternal(base: string, signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(base + "/health", {signal: AbortSignal.any([signal, AbortSignal.timeout(1500)]), redirect: "error"});
    if (!response.ok) return false;
    const payload = await response.json();
    return payload?.ok === true && compatibleVersion(payload.gateway);
  } catch {
    return false;
  }
}

function forceStop(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === "win32") {
    // PyInstaller one-file executables use a bootloader and a separate Python process.
    execFile("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {windowsHide: true, timeout: 1500}, (error) => {
      if (error && child.exitCode === null && child.signalCode === null) child.kill();
    });
  } else {
    child.kill("SIGKILL");
  }
}

export class GatewayLifecycle {
  private state: AppBootstrap["state"] = "idle";
  private port: number;
  private external = false;
  private error = "";
  private lastError = "";
  private owned: ManagedGateway | undefined;
  private operation: Promise<GatewayRestartResult> | undefined;
  private readonly shutdown = new AbortController();
  private shutdownOperation: Promise<void> | undefined;
  private recoveryTimer: NodeJS.Timeout | undefined;
  private externalTimer: NodeJS.Timeout | undefined;
  private stableTimer: NodeJS.Timeout | undefined;
  private recoveryAttempts = 0;

  private readonly options: GatewayOptions;

  constructor(options: GatewayOptions) {
    this.options = options;
    this.port = options.defaultPort ?? DEFAULT_GATEWAY_PORT;
  }

  snapshot(): AppBootstrap {
    return {base: baseForPort(this.port), port: this.port, external: this.external, ready: this.state === "ready",
      state: this.state, error: this.error || (this.state === "ready" ? "" : "gateway not ready"), lastError: this.lastError};
  }

  async bootstrap(): Promise<AppBootstrap> {
    if (this.state === "idle") await this.start();
    else if (this.operation) await this.operation;
    return this.snapshot();
  }

  start(): Promise<GatewayRestartResult> {
    if (this.state === "ready") return Promise.resolve(this.result());
    return this.run(false);
  }

  restart(): Promise<GatewayRestartResult> {
    return this.run(true);
  }

  stop(): Promise<void> {
    if (!this.shutdownOperation) {
      this.state = "stopping";
      this.clearRecovery();
      this.clearStableTimer();
      this.stopExternalMonitor();
      this.shutdown.abort();
      this.shutdownOperation = this.finishStop();
    }
    return this.shutdownOperation;
  }

  private async finishStop(): Promise<void> {
    try {
      await this.operation;
      await this.stopOwned();
    } finally {
      this.state = "stopped";
    }
  }

  private result(): GatewayRestartResult {
    const snapshot = this.snapshot();
    return {...snapshot, ok: snapshot.ready};
  }

  private run(restart: boolean, manual = true, probeOverride?: boolean): Promise<GatewayRestartResult> {
    if (this.shutdown.signal.aborted) return Promise.resolve(this.result());
    if (manual) {
      this.clearRecovery();
      this.recoveryAttempts = 0;
    }
    if (this.operation) return this.operation;
    const probe = probeOverride ?? (!this.owned && (!restart || this.external || this.state === "idle"));
    const operation = this.launch(probe);
    this.operation = operation;
    void operation.then(() => { if (this.operation === operation) this.operation = undefined; });
    return operation;
  }

  private clearRecovery(): void {
    if (this.recoveryTimer) {
      clearTimeout(this.recoveryTimer);
      this.recoveryTimer = undefined;
    }
  }

  private clearStableTimer(): void {
    if (this.stableTimer) {
      clearTimeout(this.stableTimer);
      this.stableTimer = undefined;
    }
  }

  private stopExternalMonitor(): void {
    if (this.externalTimer) {
      clearInterval(this.externalTimer);
      this.externalTimer = undefined;
    }
  }

  private scheduleRecovery(reason: string): void {
    if (this.shutdown.signal.aborted || this.state === "stopped" || this.state === "stopping") return;
    if (this.recoveryTimer) return;
    const maxAttempts = Math.max(0, this.options.recoveryMaxAttempts ?? 6);
    if (this.recoveryAttempts >= maxAttempts) {
      this.state = "failed";
      this.lastError = reason;
      this.error = "Gateway restart limit reached after " + maxAttempts + " attempts: " + reason;
      this.options.log(this.error);
      return;
    }
    const base = Math.max(1, this.options.recoveryBaseDelayMs ?? 1000);
    const cap = Math.max(base, this.options.recoveryMaxDelayMs ?? 30000);
    const delayMs = Math.min(cap, base * Math.pow(2, this.recoveryAttempts));
    this.recoveryAttempts += 1;
    this.state = "failed";
    this.error = reason;
    this.lastError = reason;
    this.options.log("gateway restart #" + this.recoveryAttempts + " in " + delayMs + "ms: " + reason);
    this.recoveryTimer = setTimeout(() => {
      this.recoveryTimer = undefined;
      if (this.shutdown.signal.aborted) return;
      // An owned gateway respawns as owned; do not silently adopt something else.
      void this.run(false, false, false);
    }, delayMs);
    if (typeof this.recoveryTimer.unref === "function") this.recoveryTimer.unref();
  }

  private startStableTimer(): void {
    this.clearStableTimer();
    if (this.external) return;
    const stableMs = Math.max(10, this.options.recoveryStableMs ?? 30000);
    this.stableTimer = setTimeout(() => {
      this.stableTimer = undefined;
      if (this.state === "ready" && !this.external && this.owned) this.recoveryAttempts = 0;
    }, stableMs);
    if (typeof this.stableTimer.unref === "function") this.stableTimer.unref();
  }

  private startExternalMonitor(): void {
    this.stopExternalMonitor();
    if (!this.external) return;
    const intervalMs = Math.max(10, this.options.externalHealthIntervalMs ?? 5000);
    this.externalTimer = setInterval(() => { void this.checkExternal(); }, intervalMs);
    if (typeof this.externalTimer.unref === "function") this.externalTimer.unref();
  }

  private async checkExternal(): Promise<void> {
    if (this.shutdown.signal.aborted || this.state !== "ready" || !this.external || this.operation) return;
    const alive = await probeExternal(baseForPort(this.port), this.shutdown.signal);
    if (alive || this.shutdown.signal.aborted || this.state !== "ready" || !this.external) return;
    this.stopExternalMonitor();
    this.options.log("external gateway health check failed; falling back to owned gateway");
    this.external = false;
    // Skip the external probe: the fallback must launch our own child.
    this.run(false, false, false);
  }

  private async launch(probe: boolean): Promise<GatewayRestartResult> {
    this.clearStableTimer();
    this.stopExternalMonitor();
    this.state = "starting";
    this.error = "";
    this.external = false;
    const signal = this.shutdown.signal;
    try {
      await this.stopOwned();
      signal.throwIfAborted();
      const defaultPort = this.options.defaultPort ?? DEFAULT_GATEWAY_PORT;
      if (probe && await probeExternal(baseForPort(defaultPort), signal)) {
        signal.throwIfAborted();
        this.port = defaultPort;
        this.external = true;
      } else {
        signal.throwIfAborted();
        if (!existsSync(this.options.requiredPath)) throw new Error("Missing server gateway: " + this.options.requiredPath);
        this.port = await this.launchOwned(signal);
        signal.throwIfAborted();
        if (this.owned?.failure) throw new Error(this.owned.failure);
      }
      this.state = "ready";
      this.error = "";
      this.startStableTimer();
      if (this.external) this.startExternalMonitor();
      this.options.log("gateway ready port=" + this.port + " external=" + this.external);
    } catch (error) {
      if (!signal.aborted) {
        this.state = "failed";
        this.error = messageOf(error);
        this.lastError = this.error;
        this.options.log("gateway failed: " + this.error);
        const hadLiveChild = !!this.owned && !this.owned.stopping;
        try { await this.stopOwned(); } catch (stopError) { this.options.log(messageOf(stopError)); }
        if (hadLiveChild && !signal.aborted) this.scheduleRecovery(this.error);
      } else {
        try { await this.stopOwned(); } catch (stopError) { this.options.log(messageOf(stopError)); }
      }
    }
    return this.result();
  }

  private async launchOwned(signal: AbortSignal): Promise<number> {
    const dir = mkdtempSync(join(tmpdir(), "hymnix-gateway-"));
    let child: ChildProcess;
    try {
      child = spawn(this.options.command, this.options.args, {cwd: this.options.cwd, windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"], env: {...process.env, ...this.options.env, HYMNIX_DESKTOP_CONTROL_DIR: dir}});
    } catch (error) {
      rmSync(dir, {recursive: true, force: true});
      throw error;
    }
    child.stdout?.on("data", (chunk: Buffer) => this.options.log("backend: " + chunk.toString().trim().slice(0, 300)));
    child.stderr?.on("data", (chunk: Buffer) => this.options.log("backend error: " + chunk.toString().trim().slice(0, 300)));
    let resolveExit!: () => void;
    const exited = new Promise<void>((resolve) => { resolveExit = resolve; });
    const managed: ManagedGateway = {dir, child, exited};
    this.owned = managed;
    const closed = (reason: string) => {
      managed.failure = reason;
      resolveExit();
      if (managed.stopping) return;
      if (this.owned === managed && this.state === "ready") {
        this.state = "failed";
        this.error = reason;
        this.lastError = reason;
        this.options.log(reason);
        this.clearStableTimer();
        this.scheduleRecovery(reason);
      }
    };
    child.once("error", (error) => {
      if (!child.pid) closed("Unable to start headless gateway: " + error.message);
    });
    child.once("exit", (code, exitSignal) => closed("Headless gateway exited (" + (exitSignal ?? "code " + code) + ")"));
    const deadline = performance.now() + (this.options.startupTimeoutMs ?? 60000);
    const readyPath = join(dir, "ready.json");
    while (performance.now() < deadline) {
      signal.throwIfAborted();
      if (managed.failure) {
        try { this.options.log(readFileSync(join(dir, "error.log"), "utf8").slice(-1000)); } catch { /* no Python traceback */ }
        throw new Error(managed.failure);
      }
      if (existsSync(readyPath)) {
        const payload = JSON.parse(readFileSync(readyPath, "utf8"));
        if (!Number.isInteger(payload.port) || payload.port < 1 || payload.port > 65535 || !compatibleVersion(payload.version)) {
          throw new Error("Invalid headless gateway readiness record");
        }
        return payload.port;
      }
      await delay(100, undefined, {signal});
    }
    throw new Error("Headless gateway did not become ready before the startup deadline");
  }

  private async stopOwned(): Promise<void> {
    const managed = this.owned;
    if (!managed) return;
    managed.stopping = true;
    const waitForExit = async (timeout: number) => {
      const timer = new AbortController();
      try {
        return await Promise.race([managed.exited.then(() => true), delay(timeout, false, {signal: timer.signal})]);
      } finally { timer.abort(); }
    };
    if (!managed.failure) {
      try { writeFileSync(join(managed.dir, "stop"), ""); } catch (error) { this.options.log(messageOf(error)); }
      if (!await waitForExit(this.options.shutdownTimeoutMs ?? 3500)) {
        forceStop(managed.child);
        if (!await waitForExit(2000)) throw new Error("Timed out stopping the headless gateway");
      }
    }
    this.owned = undefined;
    try { rmSync(managed.dir, {recursive: true, force: true}); } catch (error) { this.options.log(messageOf(error)); }
  }
}
