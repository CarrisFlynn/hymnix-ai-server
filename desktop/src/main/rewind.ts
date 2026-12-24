/**
 * Per-conversation workspace snapshots for in-place rewind.
 *
 * Scope mirrors Claude Code / dsh-rewind: every user turn gets a checkpoint;
 * files are tracked when Orbit's own file tools first touch them. A tracked file
 * is captured before that first touch and at every later turn boundary, so
 * rewinding to a message restores only files Orbit actually edited. Shell/LSP
 * edits are captured for already-tracked files at the next boundary, never as
 * first touch. Subagent edits and files outside the workspace are not tracked.
 */
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export type RewindChangeKind = "modified" | "created" | "deleted";
export type RewindChange = { path: string; change: RewindChangeKind; will: "restore" | "delete" };
export type RewindPreview = { ok: boolean; available: boolean; changes: RewindChange[]; error?: string };
export type RewindRestore = { ok: boolean; restored?: string[]; deleted?: string[]; skipped?: Array<{ path: string; reason: string }>; error?: string; code?: string };
export type RewindBegin = { ok: boolean; available?: boolean; error?: string };

type FileVersion = { hash: string; mode: number };
type Checkpoint = { messageId: string; at: number; workspace: string; files: Record<string, FileVersion | null> };
type SessionState = { tracked: string[]; checkpoints: Checkpoint[] };
type ActiveTurn = { sessionId: string; dir: string; state: SessionState; checkpoint: Checkpoint; workspace: string };
type Target = { key: string; abs: string };

const HASH_RE = /^[0-9a-f]{64}$/;
const MUTATING = new Set(["fs.write", "fs.edit", "patch.apply", "fs.remove", "fs.move"]);

export class RewindStore {
  private root: string;
  private maxCheckpoints: number;
  private maxFileBytes: number;
  private maxTrackedFiles: number;
  private active = new Map<string, ActiveTurn>();
  constructor(options: { root: string; maxCheckpoints?: number; maxFileBytes?: number; maxTrackedFiles?: number }) {
    this.root = resolve(options.root);
    this.maxCheckpoints = Math.max(1, options.maxCheckpoints ?? 50);
    this.maxFileBytes = Math.max(1024, options.maxFileBytes ?? 8 * 1024 * 1024);
    this.maxTrackedFiles = Math.max(1, options.maxTrackedFiles ?? 300);
  }

  private sessionDir(sessionId: string): string {
    return join(this.root, createHash("sha256").update(sessionId).digest("hex").slice(0, 40));
  }
  private statePath(dir: string): string { return join(dir, "state.json"); }
  private blobsDir(dir: string): string { return join(dir, "blobs"); }
  private blobPath(dir: string, hash: string): string { return join(this.blobsDir(dir), hash); }

  private readState(dir: string): SessionState {
    try {
      const raw = JSON.parse(readFileSync(this.statePath(dir), "utf8"));
      const tracked = Array.isArray(raw?.tracked) ? raw.tracked.filter((key: unknown) => typeof key === "string") : [];
      const checkpoints: Checkpoint[] = [];
      for (const row of Array.isArray(raw?.checkpoints) ? raw.checkpoints : []) {
        if (!row || typeof row !== "object") continue;
        if (typeof row.messageId !== "string" || typeof row.workspace !== "string" || !row.files || typeof row.files !== "object") continue;
        const files: Record<string, FileVersion | null> = {};
        for (const [key, value] of Object.entries(row.files)) {
          if (value === null) { files[key] = null; continue; }
          if (value && typeof value === "object") {
            const hash = (value as { hash?: unknown }).hash;
            const mode = (value as { mode?: unknown }).mode;
            if (typeof hash === "string" && HASH_RE.test(hash)) files[key] = { hash, mode: typeof mode === "number" ? mode & 0o777 : 0o644 };
          }
        }
        checkpoints.push({ messageId: row.messageId, at: Number(row.at) || 0, workspace: row.workspace, files });
      }
      return { tracked, checkpoints };
    } catch { return { tracked: [], checkpoints: [] }; }
  }

  private writeState(dir: string, state: SessionState): void {
    mkdirSync(dir, { recursive: true });
    const file = this.statePath(dir);
    const tmp = file + ".tmp-" + process.pid + "-" + randomBytes(4).toString("hex");
    writeFileSync(tmp, JSON.stringify(state), "utf8");
    try { renameSync(tmp, file); }
    catch (error) { try { unlinkSync(tmp); } catch { /* already gone */ } throw error; }
  }

  private saveBlob(dir: string, data: Buffer): string {
    const hash = createHash("sha256").update(data).digest("hex");
    const file = this.blobPath(dir, hash);
    if (existsSync(file)) return hash;
    mkdirSync(this.blobsDir(dir), { recursive: true });
    const tmp = file + ".tmp-" + process.pid + "-" + randomBytes(4).toString("hex");
    writeFileSync(tmp, data);
    try { renameSync(tmp, file); }
    catch (error) {
      if (!existsSync(file)) { try { unlinkSync(tmp); } catch { /* ignore */ } throw error; }
      try { unlinkSync(tmp); } catch { /* ignore */ }
    }
    return hash;
  }

  private pruneBlobs(dir: string, state: SessionState): void {
    const used = new Set<string>();
    for (const checkpoint of state.checkpoints) {
      for (const value of Object.values(checkpoint.files)) if (value) used.add(value.hash);
    }
    let names: string[] = [];
    try { names = readdirSync(this.blobsDir(dir)); } catch { return; }
    for (const name of names) {
      if (HASH_RE.test(name) && !used.has(name)) { try { unlinkSync(join(this.blobsDir(dir), name)); } catch { /* best effort */ } }
    }
  }

  private snapshotFile(dir: string, abs: string): { ok: true; value: FileVersion | null } | { ok: false } {
    let info;
    try { info = lstatSync(abs); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ok: true, value: null };
      return { ok: false };
    }
    if (info.isSymbolicLink() || !info.isFile()) return { ok: false };
    if (info.size > this.maxFileBytes) return { ok: false };
    try {
      const data = readFileSync(abs);
      return { ok: true, value: { hash: this.saveBlob(dir, data), mode: info.mode & 0o777 } };
    } catch { return { ok: false }; }
  }

  private keyFor(workspace: string, target: string): string | null {
    const rel = relative(workspace, target);
    if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) return null;
    return rel.split(sep).join("/");
  }

  private resolveTracked(workspace: string, key: string): string | null {
    if (typeof key !== "string" || !key || key.includes("\0") || isAbsolute(key) || /^[A-Za-z]:/.test(key)) return null;
    const target = resolve(workspace, key);
    const rel = this.keyFor(workspace, target);
    if (!rel) return null;
    return this.hasSymlinkComponent(workspace, target) ? null : target;
  }

  private hasSymlinkComponent(workspace: string, target: string): boolean {
    const rel = this.keyFor(workspace, target);
    if (!rel) return true;
    const parts = rel.split("/");
    let current = workspace;
    for (const part of parts) {
      current = join(current, part);
      try { if (lstatSync(current).isSymbolicLink()) return true; }
      catch { return false; }
    }
    return false;
  }

  private addDirectoryFiles(workspace: string, dir: string, out: Target[], cap: number): void {
    let entries: string[] = [];
    try { entries = readdirSync(dir); } catch { return; }
    for (const name of entries) {
      if (out.length >= cap) return;
      const child = join(dir, name);
      let info;
      try { info = lstatSync(child); } catch { continue; }
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) { this.addDirectoryFiles(workspace, child, out, cap); continue; }
      if (!info.isFile()) continue;
      const key = this.keyFor(workspace, child);
      if (key) out.push({ key, abs: child });
    }
  }

  private expandTargets(workspace: string, tool: string, args: Record<string, unknown>): Target[] {
    const raw: string[] = [];
    if (tool === "fs.write" || tool === "fs.edit" || tool === "fs.remove") raw.push(String(args.path || ""));
    else if (tool === "fs.move") { raw.push(String(args.from || "")); raw.push(String(args.to || "")); }
    else if (tool === "patch.apply" && Array.isArray(args.edits)) {
      for (const edit of args.edits) if (edit && typeof edit === "object") raw.push(String((edit as Record<string, unknown>).path || ""));
    } else return [];
    const out: Target[] = [];
    const add = (abs: string) => {
      if (out.length >= this.maxTrackedFiles) return;
      const key = this.keyFor(workspace, abs);
      if (!key || this.hasSymlinkComponent(workspace, abs)) return;
      let info;
      try { info = lstatSync(abs); }
      catch { out.push({ key, abs }); return; }
      if (info.isSymbolicLink()) return;
      if (info.isDirectory()) { this.addDirectoryFiles(workspace, abs, out, this.maxTrackedFiles); return; }
      if (info.isFile()) out.push({ key, abs });
    };
    for (const value of raw) {
      if (!value) continue;
      const abs = isAbsolute(value) ? resolve(value) : resolve(workspace, value);
      if (!this.keyFor(workspace, abs)) continue;
      // When a directory moves, remember both the old files and the future paths.
      if (tool === "fs.move" && value === String(args.from || "")) {
        let fromInfo;
        try { fromInfo = lstatSync(abs); } catch { fromInfo = null; }
        if (fromInfo?.isDirectory() && this.keyFor(workspace, abs)) {
          const sources: Target[] = [];
          this.addDirectoryFiles(workspace, abs, sources, this.maxTrackedFiles);
          for (const source of sources) {
            if (out.length >= this.maxTrackedFiles) break;
            out.push(source);
            const rel = relative(abs, source.abs);
            const toRaw = String(args.to || "");
            const dest = isAbsolute(toRaw) ? resolve(toRaw) : resolve(workspace, toRaw);
            const destAbs = resolve(dest, rel);
            const destKey = this.keyFor(workspace, destAbs);
            if (destKey && this.keyFor(workspace, dest) !== null) out.push({ key: destKey, abs: destAbs });
          }
        }
      }
      add(abs);
    }
    const seen = new Set<string>();
    return out.filter((row) => (seen.has(row.key) ? false : (seen.add(row.key), true)));
  }

  /** Start a new user turn; captures every tracked file before the turn runs. */
  beginTurn(sessionId: string, messageId: string, workspace: string): RewindBegin {
    try {
      if (typeof sessionId !== "string" || !sessionId || typeof messageId !== "string" || !messageId) return { ok: false, error: "invalid_request" };
      let ws: string;
      try { ws = realpathSync(resolve(String(workspace || ""))); if (!statSync(ws).isDirectory()) return { ok: false, error: "workspace_missing" }; }
      catch { return { ok: false, error: "workspace_missing" }; }
      const dir = this.sessionDir(sessionId);
      const state = this.readState(dir);
      state.checkpoints = state.checkpoints.filter((row) => row.messageId !== messageId);
      const files: Record<string, FileVersion | null> = {};
      for (const key of state.tracked.slice(0, this.maxTrackedFiles)) {
        const target = this.resolveTracked(ws, key);
        if (!target) continue;
        const snap = this.snapshotFile(dir, target);
        if (snap.ok) files[key] = snap.value;
      }
      const checkpoint: Checkpoint = { messageId, at: Date.now(), workspace: ws, files };
      state.checkpoints.push(checkpoint);
      while (state.checkpoints.length > this.maxCheckpoints) state.checkpoints.shift();
      this.writeState(dir, state);
      this.pruneBlobs(dir, state);
      this.active.set(sessionId, { sessionId, dir, state, checkpoint, workspace: ws });
      return { ok: true, available: true };
    } catch { return { ok: false, error: "snapshot_failed" }; }
  }

  endTurn(sessionId?: string): void {
    if (sessionId === undefined) this.active.clear();
    else this.active.delete(sessionId);
  }

  /** Take the pre-change backup of files a mutating tool is about to touch. */
  trackBeforeMutation(tool: string, args: Record<string, unknown>): void {
    if (!MUTATING.has(tool) || this.active.size === 0) return;
    try {
      for (const active of this.active.values()) {
        const targets = this.expandTargets(active.workspace, tool, args || {});
        let changed = false;
        for (const target of targets) {
          if (Object.prototype.hasOwnProperty.call(active.checkpoint.files, target.key)) continue;
          if (active.state.tracked.length >= this.maxTrackedFiles && !active.state.tracked.includes(target.key)) continue;
          const snap = this.snapshotFile(active.dir, target.abs);
          if (!snap.ok) continue;
          active.checkpoint.files[target.key] = snap.value;
          if (!active.state.tracked.includes(target.key)) active.state.tracked.push(target.key);
          changed = true;
        }
        if (changed) this.writeState(active.dir, active.state);
      }
    } catch { /* snapshotting must never block the actual edit */ }
  }

  preview(sessionId: string, messageId: string, workspace: string): RewindPreview {
    try {
      let ws: string;
      try { ws = realpathSync(resolve(String(workspace || ""))); } catch { return { ok: true, available: false, changes: [] }; }
      const dir = this.sessionDir(sessionId);
      const state = this.readState(dir);
      const checkpoint = state.checkpoints.find((row) => row.messageId === messageId);
      if (!checkpoint) return { ok: true, available: false, changes: [] };
      if (!samePath(checkpoint.workspace, ws)) return { ok: true, available: false, changes: [] };
      const changes: RewindChange[] = [];
      for (const key of Object.keys(checkpoint.files).sort()) {
        const target = this.resolveTracked(ws, key);
        if (!target) continue;
        const expected = checkpoint.files[key];
        let exists = false; let hash = "";
        try {
          const info = lstatSync(target);
          if (info.isSymbolicLink() || !info.isFile()) continue;
          exists = true;
          if (info.size <= this.maxFileBytes) hash = createHash("sha256").update(readFileSync(target)).digest("hex");
          else hash = "too_large";
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") continue;
        }
        if (expected === null) {
          if (exists) changes.push({ path: key, change: "created", will: "delete" });
        } else if (!exists) {
          changes.push({ path: key, change: "deleted", will: "restore" });
        } else if (hash !== expected.hash) {
          changes.push({ path: key, change: "modified", will: "restore" });
        }
      }
      return { ok: true, available: true, changes };
    } catch { return { ok: false, available: false, changes: [], error: "preview_failed" }; }
  }

  restore(sessionId: string, messageId: string, workspace: string): RewindRestore {
    try {
      let ws: string;
      try { ws = realpathSync(resolve(String(workspace || ""))); } catch { return { ok: false, code: "workspace_missing", error: "workspace_missing" }; }
      const dir = this.sessionDir(sessionId);
      const state = this.readState(dir);
      const checkpoint = state.checkpoints.find((row) => row.messageId === messageId);
      if (!checkpoint) return { ok: false, code: "no_checkpoint", error: "no_checkpoint" };
      if (!samePath(checkpoint.workspace, ws)) return { ok: false, code: "workspace_changed", error: "workspace_changed" };
      const restored: string[] = []; const deleted: string[] = []; const skipped: Array<{ path: string; reason: string }> = [];
      for (const key of Object.keys(checkpoint.files).sort()) {
        const target = this.resolveTracked(ws, key);
        if (!target) { skipped.push({ path: key, reason: "outside_workspace" }); continue; }
        const expected = checkpoint.files[key];
        if (expected === null) {
          try {
            const info = lstatSync(target);
            if (info.isSymbolicLink() || !info.isFile()) { skipped.push({ path: key, reason: "not_a_file" }); continue; }
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
            skipped.push({ path: key, reason: "stat_failed" }); continue;
          }
          try { unlinkSync(target); deleted.push(key); } catch { skipped.push({ path: key, reason: "delete_failed" }); }
          continue;
        }
        const data = (() => { try { return readFileSync(this.blobPath(dir, expected.hash)); } catch { return null; } })();
        if (!data) { skipped.push({ path: key, reason: "missing_backup" }); continue; }
        try {
          let current: Buffer | null = null;
          try { const info = lstatSync(target); if (info.isSymbolicLink() || !info.isFile()) { skipped.push({ path: key, reason: "not_a_file" }); continue; } current = readFileSync(target); }
          catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") { skipped.push({ path: key, reason: "read_failed" }); continue; } }
          if (current && current.equals(data)) continue;
          mkdirSync(dirname(target), { recursive: true });
          if (this.hasSymlinkComponent(ws, target) || (existsSync(target) && lstatSync(target).isSymbolicLink())) { skipped.push({ path: key, reason: "symlink" }); continue; }
          const tmp = target + ".hx-rewind-" + process.pid + "-" + randomBytes(4).toString("hex");
          writeFileSync(tmp, data);
          try { renameSync(tmp, target); } catch (error) { try { unlinkSync(tmp); } catch { /* ignore */ } throw error; }
          try { chmodSync(target, expected.mode); } catch { /* best effort on Windows */ }
          restored.push(key);
        } catch { skipped.push({ path: key, reason: "restore_failed" }); }
      }
      return { ok: true, restored, deleted, skipped };
    } catch { return { ok: false, code: "restore_failed", error: "restore_failed" }; }
  }

  forget(sessionId: string): { ok: boolean } {
    try {
      const dir = this.sessionDir(sessionId);
      this.active.delete(sessionId);
      const rel = relative(this.root, dir);
      if (!rel || rel.startsWith("..") || isAbsolute(rel)) return { ok: false };
      rmSync(dir, { recursive: true, force: true });
      return { ok: true };
    } catch { return { ok: false }; }
  }
}

function samePath(a: string, b: string): boolean {
  const left = resolve(a), right = resolve(b);
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
}
