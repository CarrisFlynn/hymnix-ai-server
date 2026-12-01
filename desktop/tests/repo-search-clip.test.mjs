import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * A search hit is a preview, and a cut preview says so.
 *
 * hit.text was trimmed to 300 characters with nothing to show the line continued; a
 * model that read it as the whole line concluded the rest of the code was missing.
 * The text now ends in an ellipsis and the hit carries clipped: true.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-clip-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

test("a long hit line is marked and ends in an ellipsis", async () => {
  const long = "const needle = 1; " + "x".repeat(400);
  workspace({ "a.ts": long + "\n" });
  const found = await callLocalTool("repo.search", { q: "needle" });
  const hit = found.result.results[0];
  assert.equal(hit.clipped, true);
  assert.equal(hit.text.length, 301, String(hit.text.length));
  assert.ok(hit.text.endsWith("…"), hit.text.slice(-5));
});

test("a short line is untouched and carries no flag", async () => {
  workspace({ "a.ts": "const needle = 1;\n" });
  const found = await callLocalTool("repo.search", { q: "needle" });
  const hit = found.result.results[0];
  assert.equal(hit.clipped, undefined);
  assert.equal(hit.text, "const needle = 1;");
});

test("context neighbours that were cut show it in their text", async () => {
  const long = "y".repeat(300);
  workspace({ "a.ts": long + "\nconst needle = 1;\n" });
  const found = await callLocalTool("repo.search", { q: "needle", context: 1 });
  const hit = found.result.results[0];
  assert.equal(hit.before[0].length, 161, String(hit.before[0].length));
  assert.ok(hit.before[0].endsWith("…"));
});

test("a clipped line inside a block marks the block", async () => {
  const long = "const needle = 1; " + "z".repeat(400);
  workspace({ "a.ts": long + "\nnext();\n" });
  const found = await callLocalTool("repo.search", { q: "needle", context: 1, blocks: true });
  const block = found.result.blocks[0];
  assert.equal(block.clipped, true);
  assert.ok(block.lines[0].text.endsWith("…"), block.lines[0].text.slice(-5));
});
