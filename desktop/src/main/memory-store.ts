/**
 * Durable notes the agent keeps about a workspace.
 *
 * Claude's AutoMemory and Codex's project notes both answer the same problem: a
 * preference stated once ("use pnpm, not npm") should not have to be repeated in
 * every conversation. This is the smallest honest version of that: a JSON file in
 * the app's data directory, scoped per workspace, written only through the memory
 * tools and readable from Settings.
 *
 * Nothing here touches the workspace itself — the file is outside it — and a note is
 * capped so a runaway loop cannot turn memory into a log.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

export type MemoryNote = { id: string; text: string; at: number };
export type MemoryFile = { version: 1; workspaces: Record<string, MemoryNote[]> };

export const MAX_NOTES_PER_WORKSPACE = 200;
export const MAX_NOTE_LENGTH = 500;

function emptyFile(): MemoryFile { return { version: 1, workspaces: {} }; }

/** Read the file; a missing or corrupt file reads as empty instead of throwing. */
export function loadMemory(path: string): MemoryFile {
  try {
    if (!existsSync(path)) return emptyFile();
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<MemoryFile>;
    if (!parsed || parsed.version !== 1 || typeof parsed.workspaces !== "object" || parsed.workspaces === null) return emptyFile();
    const workspaces: Record<string, MemoryNote[]> = {};
    for (const [key, value] of Object.entries(parsed.workspaces)) {
      if (!Array.isArray(value)) continue;
      workspaces[key] = (value as Array<Partial<MemoryNote>>)
        .filter((note) => Boolean(note) && typeof note.id === "string" && typeof note.text === "string")
        .slice(-MAX_NOTES_PER_WORKSPACE) as MemoryNote[];
    }
    return { version: 1, workspaces };
  } catch {
    return emptyFile();
  }
}

function sleepSync(ms: number): void {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
  catch { const end = Date.now() + ms; while (Date.now() < end) { /* brief fallback */ } }
}

function saveMemory(path: string, file: MemoryFile): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = path + "." + randomUUID().slice(0, 8) + ".tmp";
  writeFileSync(temporary, JSON.stringify(file, null, 2), "utf8");
  for (let attempt = 0; ; attempt += 1) {
    try { renameSync(temporary, path); return; }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const transient = code === "EPERM" || code === "EBUSY" || code === "EACCES";
      if (!transient || attempt >= 4) {
        try { unlinkSync(temporary); } catch { /* best effort */ }
        throw error;
      }
      sleepSync(20 * (attempt + 1));
    }
  }
}

/** Notes for one workspace, newest last. */
export function listNotes(path: string, workspace: string): MemoryNote[] {
  return loadMemory(path).workspaces[workspace] ?? [];
}

/**
 * Add one note. Text is trimmed and capped; an empty note is refused because a
 * blank memory is worse than none — it makes the file look like it holds something.
 */
export function addNote(path: string, workspace: string, text: unknown, now: () => number = Date.now): { ok: boolean; note?: MemoryNote; error?: string } {
  const value = String(text ?? "").trim();
  if (!value) return { ok: false, error: "empty_note" };
  const file = loadMemory(path);
  const notes = file.workspaces[workspace] ?? [];
  const note: MemoryNote = { id: randomUUID().slice(0, 8), text: value.slice(0, MAX_NOTE_LENGTH), at: now() };
  const next = [...notes, note].slice(-MAX_NOTES_PER_WORKSPACE);
  file.workspaces[workspace] = next;
  saveMemory(path, file);
  return { ok: true, note };
}

/** Remove one note by id, or every note for the workspace when the id is omitted. */
export function forget(path: string, workspace: string, id?: unknown): { ok: boolean; removed: number } {
  const file = loadMemory(path);
  const notes = file.workspaces[workspace] ?? [];
  const target = String(id ?? "").trim();
  const kept = target ? notes.filter((note) => note.id !== target) : [];
  const removed = notes.length - kept.length;
  if (kept.length) file.workspaces[workspace] = kept;
  else delete file.workspaces[workspace];
  saveMemory(path, file);
  return { ok: true, removed };
}
