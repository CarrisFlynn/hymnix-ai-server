import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * Searching a vendored folder is a decision, not a secret.
 *
 * The walk skips node_modules, dist and release; DSH's grep includes ignored files
 * and excludes only VCS metadata (dsh-tool-fs-search README: "including hidden and
 * ignored files but excluding VCS metadata"), so an answer that silently omits a
 * dependency reads as "not found" about code that is right there. The skip is now
 * named in the answer, and all_files: true searches those folders instead.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-search-dirs-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

const around = {
  "src/app.ts": "const needle = 1;\n",
  "node_modules/dep/index.js": "module.exports = 'needle';\n",
  ".git/config": "needle\n",
  "dist/bundle.js": "needle in a bundle\n",
};

test("a search says which heavy folders it did not search", async () => {
  workspace(around);
  const found = await callLocalTool("repo.search", { q: "needle" });
  assert.equal(found.ok, true, found.error);
  assert.deepEqual(found.result.results.map((hit) => hit.rel), ["src/app.ts"]);
  assert.deepEqual(found.result.skipped_dirs, ["dist", "node_modules"]);
  assert.match(String(found.result.notice), /not searched/);
  assert.match(String(found.result.notice), /all_files: true/);
});

test("all_files searches node_modules and dist, never .git", async () => {
  workspace(around);
  const found = await callLocalTool("repo.search", { q: "needle", all_files: true });
  assert.equal(found.ok, true, found.error);
  const rels = found.result.results.map((hit) => hit.rel).sort();
  assert.deepEqual(rels, ["dist/bundle.js", "node_modules/dep/index.js", "src/app.ts"]);
  assert.equal(rels.includes(".git/config"), false, "VCS metadata is never read");
});

test("a workspace with no heavy folders gets no note", async () => {
  workspace({ "src/app.ts": "needle\n" });
  const found = await callLocalTool("repo.search", { q: "needle" });
  assert.equal(found.result.skipped_dirs, undefined);
  assert.equal(found.result.notice, undefined);
});

test("glob names the skipped folders too, and all_files finds inside them", async () => {
  workspace(around);
  const typed = await callLocalTool("repo.glob", { pattern: "*.js" });
  assert.equal(typed.ok, true, typed.error);
  assert.deepEqual(typed.result.skipped_dirs, ["dist", "node_modules"]);
  assert.match(String(typed.result.notice), /all_files: true/);

  const everything = await callLocalTool("repo.glob", { pattern: "*.js", all_files: true });
  assert.deepEqual(everything.result.entries.sort(), ["dist/bundle.js", "node_modules/dep/index.js"]);
});

test("the default still hides the vendored copy", async () => {
  workspace(around);
  const typed = await callLocalTool("repo.glob", { pattern: "*.js" });
  assert.deepEqual(typed.result.entries, [], "nothing outside the skipped folders");
});
