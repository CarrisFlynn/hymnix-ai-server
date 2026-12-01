import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";

/**
 * repo.search with regex: true, through the real handler over real files.
 *
 * The literal path is the default and must not change; the regex path has to say
 * when a pattern was refused, and a hostile pattern has to come back rather than
 * hold the turn.
 */

function workspace(files) {
  const dir = mkdtempSync(join(tmpdir(), "hx-regex-search-"));
  for (const [name, body] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  configureTools(dir);
  return dir;
}

const app = "const one = 1;\nasync function load() {}\nclass Store {}\nfunction plain() {}\n";

test("a regex finds the lines literal search cannot describe", async () => {
  workspace({ "app.ts": app, "notes.md": "TODO: write docs\nno marker here\n" });
  const found = await callLocalTool("repo.search", { q: "^(async )?function |^class ", regex: true });
  assert.equal(found.ok, true, found.error);
  assert.deepEqual(found.result.results.map((hit) => hit.line), [2, 3, 4], "both function forms and the class");
  assert.equal(found.result.regex.literal, false);
  assert.equal(found.result.truncated, false);

  const literal = await callLocalTool("repo.search", { q: "^(async )?function |^class " });
  assert.equal(literal.ok, true);
  assert.equal(literal.result.count, 0, "without regex: true the query stays a literal string");
});

test("word boundaries and inline patterns match per line", async () => {
  workspace({ "notes.md": "TODO: write docs\nTODOS are not markers\n// TODO again\n" });
  const bounded = await callLocalTool("repo.search", { q: "\\bTODO\\b", regex: true });
  assert.equal(bounded.ok, true, bounded.error);
  assert.deepEqual(bounded.result.results.map((hit) => hit.line), [1, 3]);
});

test("context still comes back around a regex hit", async () => {
  workspace({ "app.ts": app });
  const found = await callLocalTool("repo.search", { q: "^class ", regex: true, context: 1 });
  const hit = found.result.results[0];
  assert.equal(hit.line, 3);
  assert.deepEqual(hit.before, ["async function load() {}"]);
  assert.deepEqual(hit.after, ["function plain() {}"]);
});

test("include still narrows a regex search", async () => {
  workspace({ "app.ts": app, "notes.md": "class InMarkdown {}\n" });
  const found = await callLocalTool("repo.search", { q: "^class ", regex: true, include: "*.md" });
  assert.equal(found.ok, true, found.error);
  assert.deepEqual(found.result.results.map((hit) => hit.rel), ["notes.md"]);
});

test("a plain string asked for as a regex is answered by the plain path", async () => {
  workspace({ "app.ts": app });
  const found = await callLocalTool("repo.search", { q: "async function", regex: true });
  assert.equal(found.ok, true, found.error);
  assert.equal(found.result.regex.literal, true);
  assert.equal(found.result.count, 1);
});

test("a refused construct is a pattern error, not an empty answer", async () => {
  workspace({ "app.ts": app });
  const lookahead = await callLocalTool("repo.search", { q: "(?=load)", regex: true });
  assert.equal(lookahead.ok, false);
  assert.equal(lookahead.error, "regex_unsupported");
  assert.match(String(lookahead.hint), /Lookahead/);

  const backref = await callLocalTool("repo.search", { q: "(load)\\1", regex: true });
  assert.equal(backref.error, "regex_unsupported");
  assert.match(String(backref.hint), /backreference/);

  const broken = await callLocalTool("repo.search", { q: "[a-", regex: true });
  assert.equal(broken.error, "regex_invalid");
  assert.match(String(broken.hint), /never closed/);

  const huge = await callLocalTool("repo.search", { q: "a{0,900}", regex: true });
  assert.equal(huge.error, "regex_too_complex");
});

test("a pattern that would freeze a backtracking engine comes back quickly", async () => {
  workspace({ "run.txt": "a".repeat(200) + "b\n" });
  const started = performance.now();
  const found = await callLocalTool("repo.search", { q: "(a+)+$", regex: true });
  const elapsed = performance.now() - started;
  assert.equal(found.ok, true, found.error);
  assert.equal(found.result.count, 0);
  assert.ok(elapsed < 2000, "the scan must stay bounded: took " + elapsed.toFixed(0) + "ms");
});
