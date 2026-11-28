import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools, numberLines } from "../src/main/agent-tools.ts";

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-read-"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body, "utf8");
  configureTools(dir);
  return dir;
}

test("a plain read is exactly the file", async () => {
  workspace({ "plain.txt": "first\r\nsecond\r\n" });
  const result = await callLocalTool("fs.read", { path: "plain.txt" });
  assert.equal(result.ok, true);
  assert.equal(result.result.text, "first\r\nsecond\r\n");
  assert.equal(result.result.numbered, undefined, "no numbers unless they were asked for");
});

test("a numbered read puts a 1-based number on every line", async () => {
  workspace({ "code.ts": "const one = 1;\nconst two = 2;\nconst three = 3;\n" });
  const result = await callLocalTool("fs.read", { path: "code.ts", numbered: true });
  assert.equal(result.result.numbered, true);
  assert.equal(result.result.lines, 4, "the split counts the trailing empty row; the text does not show it");
  assert.equal(result.result.text, "1\tconst one = 1;\n2\tconst two = 2;\n3\tconst three = 3;");
});

test("numbers line up in a column once the file is long", () => {
  const rows = Array.from({ length: 12 }, (_, index) => "row " + (index + 1));
  const numbered = numberLines(rows.join("\n")).split("\n");
  assert.equal(numbered.length, 12);
  assert.equal(numbered[0], " 1\trow 1");
  assert.equal(numbered[11], "12\trow 12");
  assert.equal(numberLines(""), "", "an empty file has no rows");
  assert.equal(numberLines("only"), "1\tonly");
});

test("line endings of the file are not rewritten by numbering", async () => {
  workspace({ "crlf.txt": "alpha\r\nbeta\r\n" });
  const result = await callLocalTool("fs.read", { path: "crlf.txt", numbered: true });
  assert.equal(result.result.text, "1\talpha\n2\tbeta");
  const again = await callLocalTool("fs.read", { path: "crlf.txt" });
  assert.equal(again.result.text, "alpha\r\nbeta\r\n", "the unnumbered read still sees what is on disk");
});
