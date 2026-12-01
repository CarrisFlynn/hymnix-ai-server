/**
 * The workspace's own instructions, the files a coding agent is expected to read first.
 *
 * Every agent that works inside a repository has the same convention: a markdown file at
 * the root says how this project is built, what it forbids, and which commands are safe.
 * DSH reads that chain for the first request and keeps it in the model's context
 * (dsh-agent-instructions: AGENTS.md and CLAUDE.md, with .local.md overlays, a byte budget
 * per chain, and a duplicate that renders once). Without it a model re-derives the same
 * conventions from scratch — or breaks them.
 *
 * This reads the root's candidates only. There is no per-directory chain here because the
 * desktop app has one workspace root, not a working directory that moves.
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export type InstructionFile = { path: string; text: string };
export type InstructionSet = { root: string; ok: boolean; files: InstructionFile[]; dropped: string[]; truncated: boolean };

/** Broad to specific: this is also the order the model reads them in. */
export const INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md", "AGENTS.local.md", "CLAUDE.local.md"];
/** One file may not spend the whole prompt. */
export const INSTRUCTION_FILE_MAX = 32 * 1024;
/** All of them together may not either. */
export const INSTRUCTION_TOTAL_MAX = 48 * 1024;

const asText = (buffer: Buffer) => buffer.toString("utf8").replace(/^\uFEFF/, "");

/**
 * Read the candidates under `root`.
 *
 * The budget is handed out specific-first (a local overlay beats the base file it refines),
 * while rendering stays broad-to-specific. A file that repeats one already read is dropped
 * and named as dropped, so a copied CLAUDE.md does not cost the prompt twice.
 */
export function readProjectInstructions(root: string, options: { fileMax?: number; totalMax?: number } = {}): InstructionSet {
  const base = String(root || "").trim();
  const empty: InstructionSet = { root: base, ok: false, files: [], dropped: [], truncated: false };
  if (!base) return empty;
  const fileMax = Math.max(1024, Math.floor(Number(options.fileMax) || INSTRUCTION_FILE_MAX));
  const totalMax = Math.max(1024, Math.floor(Number(options.totalMax) || INSTRUCTION_TOTAL_MAX));
  const dropped = new Set<string>();
  // 1. Read what is there, in the order the model will read it.
  const loaded: InstructionFile[] = [];
  for (const name of INSTRUCTION_FILES) {
    const target = join(base, name);
    try {
      // Only regular files: a directory that happens to share the name is not guidance.
      if (!statSync(target).isFile()) continue;
    } catch { continue; }
    let text = "";
    try { text = asText(readFileSync(target)).trim(); } catch { dropped.add(name); continue; }
    if (!text) { dropped.add(name); continue; }
    loaded.push({ path: name, text });
  }
  // 2. A CLAUDE.md that repeats its AGENTS.md is the same guidance twice. The first file
  //    in reading order wins, because that is the one a person would have kept.
  const unique: InstructionFile[] = [];
  const seen = new Set<string>();
  for (const row of loaded) {
    if (seen.has(row.text)) { dropped.add(row.path); continue; }
    seen.add(row.text);
    unique.push(row);
  }
  // 3. Spend the budget specific-first: a local overlay refines the base file, so the base
  //    is the one that should give way when both cannot fit.
  const kept = new Map<string, string>();
  let remaining = totalMax;
  let truncated = false;
  for (const row of [...unique].reverse()) {
    const room = Math.min(fileMax, remaining);
    if (room <= 0) { dropped.add(row.path); continue; }
    let text = row.text;
    if (text.length > room) { text = text.slice(0, room).trimEnd(); truncated = true; }
    kept.set(row.path, text);
    remaining -= text.length;
  }
  // 4. Render broad-to-specific, naming what did not make it.
  const files: InstructionFile[] = [];
  for (const name of INSTRUCTION_FILES) {
    const text = kept.get(name);
    if (text !== undefined) files.push({ path: name, text });
  }
  const missing = INSTRUCTION_FILES.filter((name) => dropped.has(name));
  return { root: base, ok: true, files, dropped: missing, truncated };
}
