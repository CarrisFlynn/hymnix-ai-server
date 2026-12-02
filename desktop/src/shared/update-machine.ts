/**
 * The update state machine, free of Electron so it can be tested in plain Node.
 *
 * Phases: disabled (portable), idle, checking, available, downloading, ready,
 * installing, error. `failedOperation` names which step failed so the UI can say
 * "the download failed" instead of "update failed".
 */
export type UpdatePhase = "disabled" | "idle" | "checking" | "available" | "downloading" | "ready" | "installing" | "error";

export type UpdateState = {
  phase: UpdatePhase;
  current: string;
  version?: string;
  percent?: number;
  failedOperation?: "check" | "download" | "install";
  error?: string;
  upToDate?: boolean;
};

export class UpdateMachine {
  private state: UpdateState;
  private readonly enabled: boolean;
  private readonly emit: (state: UpdateState) => void;

  constructor(current: string, enabled: boolean, emit: (state: UpdateState) => void) {
    this.enabled = enabled;
    this.emit = emit;
    this.state = enabled ? { phase: "idle", current } : { phase: "disabled", current, error: "portable_build" };
  }

  get(): UpdateState { return { ...this.state }; }

  private set(next: UpdateState): UpdateState {
    this.state = next;
    this.emit({ ...next });
    return { ...next };
  }

  checkStarted(): UpdateState {
    if (!this.enabled) return this.get();
    if (this.state.phase === "downloading" || this.state.phase === "installing") return this.get();
    return this.set({ phase: "checking", current: this.state.current, version: this.state.version });
  }

  checkFound(version: string): UpdateState {
    return this.set({ phase: "available", current: this.state.current, version });
  }

  checkFinished(): UpdateState {
    if (this.state.phase !== "checking") return this.get();
    return this.set({ phase: "idle", current: this.state.current, upToDate: true });
  }

  checkFailed(error: string): UpdateState {
    return this.set({ phase: "error", current: this.state.current, failedOperation: "check", error });
  }

  downloadStarted(): UpdateState {
    if (this.state.phase !== "available" && !(this.state.phase === "error" && this.state.failedOperation === "download")) return this.get();
    return this.set({ phase: "downloading", current: this.state.current, version: this.state.version, percent: 0 });
  }

  progress(percent: number): UpdateState {
    if (this.state.phase !== "downloading") return this.get();
    return this.set({ ...this.state, percent: Math.max(0, Math.min(100, Math.round(percent))) });
  }

  downloaded(version?: string): UpdateState {
    return this.set({ phase: "ready", current: this.state.current, version: version || this.state.version });
  }

  downloadFailed(error: string): UpdateState {
    return this.set({ phase: "error", current: this.state.current, version: this.state.version, failedOperation: "download", error });
  }

  installing(): UpdateState {
    return this.set({ phase: "installing", current: this.state.current, version: this.state.version });
  }

  installFailed(error: string): UpdateState {
    return this.set({ phase: "error", current: this.state.current, version: this.state.version, failedOperation: "install", error });
  }
}

/** 10 minutes between checks, ±20%, backing off to an hour after a failure. */
export function nextCheckDelay(failed: boolean, random: () => number = Math.random): number {
  const base = failed ? Math.min(60 * 60 * 1000, 10 * 60 * 1000 * 4) : 10 * 60 * 1000;
  const spread = base * 0.2;
  return Math.round(base - spread + random() * spread * 2);
}
