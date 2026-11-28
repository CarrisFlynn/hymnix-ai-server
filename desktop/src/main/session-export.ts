/**
 * Writing an exported conversation to disk.
 *
 * The main process owns the file system, so the renderer only hands over a name and
 * the document. Everything that could turn a title into a path is stripped here as
 * well — the renderer is not the security boundary.
 */
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join, basename } from "node:path";

/** A conversation is text; anything near this is not a conversation. */
export const MAX_EXPORT_BYTES = 8 * 1024 * 1024;

/** One safe file name: no separators, no control characters, always .md. */
export function safeExportName(name: unknown, now = new Date()): string {
  const raw = String(name || "").replace(/[\u0000-\u001f\u007f]/g, " ");
  const clean = raw.replace(/[<>:"/\\|?*]/g, "-").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 60).trim();
  const day = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
  const stem = clean || "hymnix-chat";
  return basename(stem.replace(/\.md$/i, "")) + "-" + day + ".md";
}

/**
 * Write the document next to the app's other exports. The temp file plus rename
 * means a crash cannot leave half a conversation behind (and a failed rename is
 * cleaned up rather than left as a stray .tmp holding the whole chat).
 */
export function writeSessionExport(directory: string, name: unknown, markdown: unknown, now = new Date()): { ok: boolean; path?: string; error?: string } {
  const text = String(markdown || "");
  if (!text.trim()) return { ok: false, error: "empty_document" };
  if (Buffer.byteLength(text, "utf8") > MAX_EXPORT_BYTES) return { ok: false, error: "too_large" };
  const file = join(directory, safeExportName(name, now));
  const temp = file + ".tmp";
  try {
    if (!existsSync(directory)) mkdirSync(directory, { recursive: true });
    writeFileSync(temp, text, "utf8");
    renameSync(temp, file);
    return { ok: true, path: file };
  } catch (error) {
    try { if (existsSync(temp)) unlinkSync(temp); } catch { /* already gone */ }
    return { ok: false, error: String(error instanceof Error ? error.message : error).slice(0, 200) };
  }
}
