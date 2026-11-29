import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { filesMentioning } from "../src/main/lsp.ts";

function workspace(files) {
  const root = mkdtempSync(join(tmpdir(), "hx-scan-"));
  for (const [name, text] of Object.entries(files)) {
    const full = join(root, ...name.split("/"));
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, text);
  }
  return root;
}

test("a plain identifier is found across files", () => {
  const root = workspace({ "a.ts": "const plainName = 1;\n", "b.ts": "plainName + 1;\n", "c.ts": "other;\n" });
  assert.deepEqual(filesMentioning(root, "plainName").map((p) => p.split(/[\\/]/).pop()).sort(), ["a.ts", "b.ts"]);
});

test("an identifier with regex metacharacters is matched literally", () => {
  const root = workspace({ "a.ts": "const $foo = 1;\n", "b.ts": "$foo++;\n", "c.ts": "$bar = 1;\n" });
  const found = filesMentioning(root, "$foo").map((p) => p.split(/[\\/]/).pop()).sort();
  assert.deepEqual(found, ["a.ts", "b.ts"], "a $ in the name must not turn into a regex anchor");
});

test("a dotted identifier is matched literally too", () => {
  const root = workspace({ "a.ts": "a.b;\n", "b.ts": "axb;\n" });
  const found = filesMentioning(root, "a.b").map((p) => p.split(/[\\/]/).pop());
  assert.deepEqual(found, ["a.ts"], "a dot must not match any character");
});
