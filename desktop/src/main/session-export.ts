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

/** One safe stem: no separators, no control characters, bounded to 60 characters. */
function exportStem(name: unknown): string {
  const raw = String(name || "").replace(/[\u0000-\u001f\u007f]/g, " ");
  const clean = raw.replace(/[<>:"/\\|?*]/g, "-").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 60).trim();
  const stem = clean || "hymnix-chat";
  return basename(stem.replace(/\.(md|html|json)$/i, ""));
}

function exportDay(now: Date): string {
  return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
}

export function safeExportName(name: unknown, now = new Date()): string {
  return exportStem(name) + "-" + exportDay(now) + ".md";
}

export function safeHtmlExportName(name: unknown, now = new Date()): string {
  return exportStem(name) + "-" + exportDay(now) + ".html";
}

export function safeJsonExportName(name: unknown, now = new Date()): string {
  return exportStem(name) + "-" + exportDay(now) + ".json";
}

/**
 * Write the document next to the app's other exports. The temp file plus rename
 * means a crash cannot leave half a conversation behind (and a failed rename is
 * cleaned up rather than left as a stray .tmp holding the whole chat).
 */
function writeExportFile(directory: string, file: string, text: string): { ok: boolean; path?: string; error?: string } {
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

export function writeSessionExport(directory: string, name: unknown, markdown: unknown, now = new Date()): { ok: boolean; path?: string; error?: string } {
  const text = String(markdown || "");
  if (!text.trim()) return { ok: false, error: "empty_document" };
  if (Buffer.byteLength(text, "utf8") > MAX_EXPORT_BYTES) return { ok: false, error: "too_large" };
  return writeExportFile(directory, join(directory, safeExportName(name, now)), text);
}

export function writeSessionHtmlExport(directory: string, name: unknown, html: unknown, now = new Date()): { ok: boolean; path?: string; error?: string } {
  const text = String(html || "");
  if (!text.trim()) return { ok: false, error: "empty_document" };
  if (Buffer.byteLength(text, "utf8") > MAX_EXPORT_BYTES) return { ok: false, error: "too_large" };
  return writeExportFile(directory, join(directory, safeHtmlExportName(name, now)), text);
}

export function writeSessionJsonExport(directory: string, name: unknown, json: unknown, now = new Date()): { ok: boolean; path?: string; error?: string } {
  const text = String(json || "");
  if (!text.trim()) return { ok: false, error: "empty_document" };
  if (Buffer.byteLength(text, "utf8") > MAX_EXPORT_BYTES) return { ok: false, error: "too_large" };
  try { JSON.parse(text); } catch { return { ok: false, error: "invalid_json" }; }
  return writeExportFile(directory, join(directory, safeJsonExportName(name, now)), text);
}
