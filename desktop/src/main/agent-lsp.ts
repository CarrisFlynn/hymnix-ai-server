/**
 * Apply a rename plan.
 *
 * The lsp tool returns what a rename would touch; this is the write half, in one
 * approval-gated call: every file is read, the edits are applied to the text, and only
 * then are the files written — one failure puts back the files already written.
 *
 * It exists as its own tool instead of a flag on lsp so that reading a definition stays
 * a read: only this one asks the user for a decision.
 */
import { readFileSync, writeFileSync, renameSync, statSync, unlinkSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fail, registerTool, safePath, toolRoot } from "./agent-tools.ts";
import { applyRangeEdits, runLspQuery } from "./lsp.ts";

/** Write one file through a temp file, so a crash cannot leave half a file behind. */
function writeExact(path: string, text: string): void {
  const temp = path + ".hx-rename-" + Math.random().toString(36).slice(2, 8);
  writeFileSync(temp, Buffer.from(text, "utf8"));
  try {
    renameSync(temp, path);
  } catch (error) {
    try { unlinkSync(temp); } catch { /* already gone */ }
    throw error;
  }
}

registerTool({
  name: "lsp.rename",
  description: "Rename a symbol with the language server and write the result: computes the edits across the files that mention it, applies them atomically, and returns what changed. Ask the user first — this is the writing half of the lsp tool.",
  schema: {
    type: "object",
    properties: {
      file: { type: "string", description: "Workspace-relative path of the file holding the symbol" },
      line: { type: "number", description: "1-based line of the symbol" },
      character: { type: "number", description: "1-based column of the symbol" },
      newName: { type: "string", description: "The new name" },
    },
    required: ["file", "line", "character", "newName"],
    additionalProperties: false,
  },
  danger: true,
  timeoutMs: 60_000,
  handler: async (args) => {
    const newName = String(args.newName || "").trim();
    if (!newName) fail("new_name_required");
    const root = toolRoot();
    const query = await runLspQuery({
      root,
      operation: "rename",
      file: String(args.file || ""),
      line: Number(args.line) || 1,
      character: Number(args.character) || 1,
      newName,
    });
    if (!query.ok) return { ok: false, error: query.error || "lsp_failed", hint: query.hint };
    const edits = query.edits || [];
    if (!edits.length) return { ok: true, applied: [], files: 0 };

    // Group by file, compute every new body first, then write: nothing on disk changes
    // until every file has been read and edited in memory.
    const byFile = new Map<string, typeof edits>();
    for (const edit of edits) {
      const list = byFile.get(edit.file) || [];
      list.push(edit);
      byFile.set(edit.file, list);
    }
    const prepared: Array<{ target: string; original: string; updated: string }> = [];
    const skipped: Array<{ file: string; line: number; character: number; reason: string }> = [];
    for (const [file, rows] of byFile) {
      const target = safePath(resolve(root, file));
      if (!statSync(target).isFile()) fail("not_a_file");
      const original = readFileSync(target, "utf8");
      const result = applyRangeEdits(original, rows);
      for (const row of result.skipped) skipped.push({ file, ...row });
      if (!result.applied) continue;
      prepared.push({ target, original, updated: result.text });
    }
    const written: Array<{ target: string; original: string }> = [];
    try {
      for (const row of prepared) {
        writeExact(row.target, row.updated);
        written.push({ target: row.target, original: row.original });
      }
    } catch {
      for (const row of written.reverse()) {
        try { writeExact(row.target, row.original); } catch { /* best effort */ }
      }
      fail("write_failed");
    }
    return {
      ok: true,
      newName,
      files: prepared.length,
      edits: edits.length,
      applied: prepared.map((row) => relative(root, row.target).split("\\").join("/")),
      // An edit the server asked for but we could not place: the caller has to know the
      // file is not fully renamed instead of assuming the plan was complete.
      ...(skipped.length ? { partial: true, skipped } : {}),
    };
  },
});
