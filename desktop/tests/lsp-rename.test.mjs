import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { flattenWorkspaceEdit } from "../src/main/lsp.ts";
import { pathToUri } from "../src/main/lsp.ts";

/** A rename arrives as a WorkspaceEdit; these are the shapes it comes in. */
function project(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-rename-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body, "utf8");
  return dir;
}

test("a changes-only workspace edit becomes one row per place", () => {
  const dir = project({ "a.ts": "const total = 1;\nconsole.log(total);\n" });
  const uri = pathToUri(join(dir, "a.ts"));
  const result = { changes: { [uri]: [
    { range: { start: { line: 0, character: 6 }, end: { line: 0, character: 11 } }, newText: "sum" },
    { range: { start: { line: 1, character: 12 }, end: { line: 1, character: 17 } }, newText: "sum" },
  ] } };
  const edits = flattenWorkspaceEdit(result, dir);
  assert.equal(edits.length, 2);
  assert.equal(edits[0].file, "a.ts");
  assert.deepEqual({ line: edits[0].line, character: edits[0].character }, { line: 1, character: 7 });
  assert.equal(edits[0].oldText, "total");
  assert.equal(edits[0].newText, "sum");
  assert.equal(edits[1].line, 2);
});

test("documentChanges is read too, and a multi-line range keeps its text", () => {
  const dir = project({ "b.ts": "let a = 1;\nlet b = 2;\n" });
  const result = { documentChanges: [{
    textDocument: { uri: pathToUri(join(dir, "b.ts")), version: 1 },
    edits: [{ range: { start: { line: 0, character: 0 }, end: { line: 1, character: 9 } }, newText: "let both = 3;" }],
  }] };
  const edits = flattenWorkspaceEdit(result, dir);
  assert.equal(edits.length, 1);
  assert.equal(edits[0].oldText, "let a = 1;\nlet b = 2");
  assert.equal(edits[0].endLine, 2);
});

test("a file outside the workspace is not described as an edit", () => {
  const dir = project({ "c.ts": "x\n" });
  const outside = pathToUri(join(tmpdir(), "somewhere-else.ts"));
  const edits = flattenWorkspaceEdit({ changes: { [outside]: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, newText: "y" }] } }, dir);
  assert.deepEqual(edits, [], "edits outside the workspace are dropped, not guessed at");
  assert.deepEqual(flattenWorkspaceEdit(null, dir), []);
});
