import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sessionToMarkdown } from "../src/renderer/lib/session-export.js";
import { MAX_EXPORT_BYTES, safeExportName, writeSessionExport } from "../src/main/session-export.ts";

const SESSION = {
  name: "Fix the parser",
  model: "qwen3:8b",
  createdAt: "2026-11-28T10:00:00.000Z",
  updatedAt: "2026-11-28T12:30:00.000Z",
  messages: [
    { role: "user", content: "The parser drops the last line.", at: "2026-11-28T10:00:00.000Z" },
    { role: "assistant", content: "Found it: **the loop ends early**.", at: "2026-11-28T10:01:00.000Z" },
    { role: "assistant", content: "Earlier context (folded)", at: "2026-11-28T10:02:00.000Z", folded: true, foldedCount: 14 },
    { role: "user", content: "Good, ship it.", at: "2026-11-28T10:03:00.000Z" },
  ],
};

test("a conversation becomes one document with its title, model and times", () => {
  const markdown = sessionToMarkdown(SESSION, { now: new Date(2026, 10, 29, 1, 30) });
  assert.ok(markdown.startsWith("# Fix the parser\n"));
  assert.match(markdown, /_Model: qwen3:8b · Messages: 4 · Started: /);
  assert.match(markdown, /Exported: 2026-11-29 01:30/);
  assert.ok(markdown.includes("## You — 2026-11-28 18:00") || markdown.includes("## You — 2026-11-28 10:00"), "the local time of the first turn is on its heading");
  assert.ok(markdown.includes("The parser drops the last line."));
  assert.ok(markdown.includes("**the loop ends early**"), "the model's own Markdown is kept as written");
  assert.ok(markdown.endsWith("\n") && !markdown.endsWith("\n\n"));
});

test("a folded card says it is a fold, and an error is written down", () => {
  const markdown = sessionToMarkdown(SESSION);
  assert.ok(markdown.includes("## Folded context (14)"), "the card is not passed off as a reply");
  const failed = sessionToMarkdown({ name: "x", messages: [{ role: "assistant", content: "", error: "socket hang up" }] });
  assert.ok(failed.includes("Error: socket hang up"));
  const partial = sessionToMarkdown({ name: "x", messages: [{ role: "assistant", content: "half an answer", error: "timeout" }] });
  assert.ok(partial.includes("half an answer") && partial.includes("> Error: timeout"));
});

test("an empty conversation still produces a readable file", () => {
  const markdown = sessionToMarkdown(null);
  assert.ok(markdown.startsWith("# You\n"));
  assert.ok(markdown.includes("Messages: 0"));
});

test("file names survive every file system", () => {
  const day = new Date(2026, 10, 29);
  assert.equal(safeExportName("Fix the parser", day), "Fix the parser-2026-11-29.md");
  assert.equal(safeExportName("   ", day), "hymnix-chat-2026-11-29.md");
  assert.equal(safeExportName("x".repeat(200), day).length, 60 + 1 + 10 + 3);
  const escaped = safeExportName("../escape", day);
  assert.ok(!/[\\/]/.test(escaped), "no separators reach the path: " + escaped);
  assert.ok(escaped.includes("escape") && escaped.endsWith("-2026-11-29.md"));
  assert.equal(safeExportName("report.md", day), "report-2026-11-29.md", "one .md, not two");
});

test("the main process writes the file and leaves no temp behind", () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-export-"));
  const markdown = sessionToMarkdown(SESSION);
  const result = writeSessionExport(dir, "Fix the parser", markdown, new Date(2026, 10, 29));
  assert.equal(result.ok, true);
  assert.ok(result.path && result.path.endsWith("Fix the parser-2026-11-29.md"));
  assert.equal(readFileSync(result.path, "utf8"), markdown);
  assert.deepEqual(readdirSync(dir), ["Fix the parser-2026-11-29.md"], "nothing else was left in the folder");
});

test("an empty or oversized document is refused instead of written", () => {
  const dir = mkdtempSync(join(tmpdir(), "hx-export-"));
  assert.deepEqual(writeSessionExport(dir, "x", "   "), { ok: false, error: "empty_document" });
  const huge = "a".repeat(MAX_EXPORT_BYTES + 10);
  const refused = writeSessionExport(dir, "x", huge);
  assert.equal(refused.ok, false);
  assert.equal(refused.error, "too_large");
  assert.equal(readdirSync(dir).length, 0, "nothing was written");
  assert.equal(statSync(dir).isDirectory(), true);
});
