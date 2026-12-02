import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The approval story has two halves: the main process marks a tool dangerous, and the
 * renderer asks before calling it. When the halves disagree the model either gets
 * asked for a read-only tool or, worse, a writing tool runs without a prompt. The
 * audit found schedule.create sitting in the renderer's set while the main process
 * said danger:false, so the two lists are compared here instead of by eye.
 */

const root = join(process.cwd(), "..");
const renderer = readFileSync(join(root, "desktop/src/renderer/main.tsx"), "utf8");
// Tools are registered across several modules, so the whole main-process folder is
// read rather than the one file that happened to hold the first ten.
const mainDir = join(root, "desktop/src/main");
const mainSources = readdirSync(mainDir)
  .filter((name) => name.endsWith(".ts"))
  .map((name) => readFileSync(join(mainDir, name), "utf8"));

function rendererSet() {
  const block = /DANGER_LOCAL_TOOLS = new Set\(\[([^\]]*)\]\)/.exec(renderer);
  assert.ok(block, "DANGER_LOCAL_TOOLS not found");
  return new Set([...block[1].matchAll(/"([^"]+)"/g)].map((row) => row[1]));
}

function mainSet() {
  // Split on the registration call so each block can be read on its own; a lazy
  // regex over the whole file would swallow several tools into one match.
  const names = new Set();
  const blocks = mainSources.flatMap((source) => source.split("registerTool({").slice(1));
  for (const block of blocks) {
    const name = /name: "([^"]+)"/.exec(block);
    if (!name) continue;
    if (/danger:\s*true/.test(block)) names.add(name[1]);
  }
  return names;
}

test("the renderer asks exactly where the main process says danger", () => {
  const asked = rendererSet();
  const dangerous = mainSet();
  assert.ok(dangerous.size >= 10, "expected the dangerous tools, got " + dangerous.size);
  const missing = [...dangerous].filter((name) => !asked.has(name));
  const extra = [...asked].filter((name) => !dangerous.has(name));
  assert.deepEqual(missing, [], "dangerous but never asked: " + missing.join(", "));
  assert.deepEqual(extra, [], "asked but not dangerous: " + extra.join(", "));
});
