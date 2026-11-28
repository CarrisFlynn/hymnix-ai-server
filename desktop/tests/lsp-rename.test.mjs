import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { filesMentioning, flattenWorkspaceEdit, identifierAt } from "../src/main/lsp.ts";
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

test("the identifier under the cursor is what a rename is about", () => {
  const line = "export const total = add(1, 2);";
  assert.equal(identifierAt(line, 0, 21), "add");
  assert.equal(identifierAt(line, 0, 23), "add", "the last character of the word works too");
  assert.equal(identifierAt(line, 0, 0), "export");
  assert.equal(identifierAt(line, 0, 20), "", "a position in the gap names nothing");
  assert.equal(identifierAt(line, 0, 24), "add", "a position right after the word still names it");
  assert.equal(identifierAt("()", 0, 1), "", "punctuation with no word around it names nothing");
});

test("only files that mention the symbol as a word are opened", () => {
  const dir = project({
    "math.ts": "export function add() {}\n",
    "use.ts": 'import { add } from "./math";\nadd();\n',
    "adder.ts": "export const adder = 1;\n",
    "notes.md": "add\n",
  });
  const found = filesMentioning(dir, "add").map((file) => file.split(/[\\/]/).pop()).sort();
  assert.deepEqual(found, ["math.ts", "use.ts"], "adder is a different identifier, and .md is not source");
  assert.deepEqual(filesMentioning(dir, "a"), [], "a one-letter search is refused");
  assert.deepEqual(filesMentioning(dir, ""), []);
});
