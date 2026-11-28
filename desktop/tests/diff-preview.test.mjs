import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalPreview, diffLines, previewText } from "../src/renderer/lib/diff.js";

test("a one-line edit reads as one line out and one line in", () => {
  const diff = diffLines("a\nold line\nz", "a\nnew line\nz");
  assert.deepEqual(diff.lines.map((row) => row.op + row.text), [" a", "-old line", "+new line", " z"]);
  assert.equal(diff.removed, 1);
  assert.equal(diff.added, 1);
  assert.equal(diff.truncated, false);
});

test("context lines are limited, and a large change is cut with a marker", () => {
  const before = ["a", "b", "c", "d", "old", "f", "g", "h"].join("\n");
  const after = ["a", "b", "c", "d", "new", "f", "g", "h"].join("\n");
  const wide = diffLines(["a", "b", "c", "d", "e"].join("\n"), ["a", "B", "C", "D", "E"].join("\n"), { max: 6 });
  assert.equal(wide.lines.length, 6, "the preview stops at its cap");
  assert.equal(wide.truncated, true);
  assert.equal(wide.removed, 4);
  assert.equal(wide.added, 4);
  const contextual = diffLines(before, after, { context: 2 });
  assert.equal(contextual.lines[0].text, "c", "two lines of context come before the change");
  assert.equal(contextual.lines.length, 6, "2 before, 2 changed, 2 after");
});

test("an unchanged body has no rows and a pure insertion has no removals", () => {
  const same = diffLines("x\ny", "x\ny");
  assert.deepEqual(same.lines, []);
  assert.equal(same.removed, 0);
  const added = diffLines("x\ny", "x\nnew\ny");
  assert.deepEqual(added.lines.filter((row) => row.op === "-"), []);
  assert.deepEqual(added.lines.filter((row) => row.op === "+").map((row) => row.text), ["new"]);
});

test("an fs.edit approval previews the two strings it is about to swap", () => {
  const preview = approvalPreview("fs.edit", { path: "src/parser.ts", find: "const n = 1;", replace: "const n = 2;" });
  assert.equal(preview.kind, "edit");
  assert.equal(preview.hunks.length, 1);
  assert.equal(preview.hunks[0].path, "src/parser.ts");
  const text = previewText(preview);
  assert.ok(text.startsWith("src/parser.ts  -1 +1"), text);
  assert.ok(text.includes("-const n = 1;") && text.includes("+const n = 2;"));
});

test("a patch previews every edit, and says when it stopped", () => {
  const edits = Array.from({ length: 8 }, (_, index) => ({ path: "f" + index + ".ts", find: "a" + index, replace: "b" + index }));
  const preview = approvalPreview("patch.apply", { edits });
  assert.equal(preview.kind, "patch");
  assert.equal(preview.hunks.length, 6);
  assert.equal(preview.hidden, 2);
  assert.ok(previewText(preview).endsWith("… +2"));
});

test("a tool whose arguments do not say what changes keeps its JSON", () => {
  assert.equal(approvalPreview("fs.write", { path: "x", content: "y" }), null);
  assert.equal(approvalPreview("shell.run", { command: "npm test" }), null);
  assert.equal(approvalPreview("fs.edit", { path: "x", replace: "y" }), null, "no find, nothing to diff");
  assert.equal(previewText(null), "");
});
