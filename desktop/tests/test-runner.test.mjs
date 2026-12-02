import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";
import { changedFiles, detectTestCommand, mapChangedToTests, planRelevantRun, runTestCommand, summarizeTests, testFiles } from "../src/main/test-runner.ts";

function project(name, scripts, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "hx-tests-" + name + "-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name, scripts }), "utf8");
  for (const [file, body] of Object.entries(files)) {
    const target = join(dir, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body, "utf8");
  }
  return dir;
}

const FAILING = `import { test } from "node:test";
import assert from "node:assert/strict";
test("the parser keeps the last line", () => {
  assert.equal("a\\nb".split("\\n").length, 3);
});
test("an unrelated test passes", () => {
  assert.equal(1, 1);
});
`;
const PASSING = `import { test } from "node:test";
test("everything is fine", () => {});
`;

test("the project's own test script is what runs", () => {
  const dir = project("declared", { test: "node --test", "test:unit": "echo unit" });
  assert.deepEqual(detectTestCommand(dir), { command: "node --test", source: "scripts.test" });
  const placeholder = project("placeholder", { test: "echo \"Error: no test specified\" && exit 1" });
  assert.equal(detectTestCommand(placeholder), null, "npm's placeholder is not a test run");
  assert.equal(detectTestCommand(mkdtempSync(join(tmpdir(), "hx-tests-empty-"))), null);
});

test("a failing suite is summarized to names and assertion lines", async () => {
  const dir = project("failing", { test: "node --test" }, { "math.test.mjs": FAILING });
  const result = await runTestCommand({ root: dir, command: "node --test", timeoutMs: 60_000 });
  assert.equal(result.success, false);
  assert.equal(result.exitCode, 1);
  assert.ok(result.failures.some((line) => line.includes("the parser keeps the last line")), "the failing test is named: " + JSON.stringify(result.failures));
  assert.ok(result.detail.some((line) => /actual|expected|AssertionError/i.test(line)), "the assertion is quoted: " + JSON.stringify(result.detail));
  assert.equal(result.failed, 1);
  assert.equal(result.passed, 1);
  assert.ok(result.durationMs > 0);
});

test("a passing suite says so, with no invented failures", async () => {
  const dir = project("passing", { test: "node --test" }, { "ok.test.mjs": PASSING });
  const result = await runTestCommand({ root: dir, command: "node --test", timeoutMs: 60_000 });
  assert.equal(result.success, true);
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.failures, []);
  assert.equal(result.failed, 0);
});

test("a suite that hangs is killed and reported as timed out", async () => {
  const dir = project("slow", { test: "node -e \"setTimeout(() => {}, 20000)\"" });
  const started = Date.now();
  const result = await runTestCommand({ root: dir, command: "node -e \"setTimeout(() => {}, 20000)\"", timeoutMs: 1_500 });
  const elapsed = Date.now() - started;
  assert.equal(result.timedOut, true);
  assert.equal(result.success, false);
  assert.ok(elapsed < 10_000, "the deadline released the caller, took " + elapsed + "ms");
});

test("the tool itself runs the fixture through the real handler", async () => {
  const dir = project("tool", { test: "node --test" }, { "math.test.mjs": FAILING });
  configureTools(dir);
  const result = await callLocalTool("test.run", {});
  assert.equal(result.ok, true, "the handler answered instead of throwing");
  const payload = result.result;
  assert.equal(payload.success, false, "the suite's verdict");
  assert.equal(payload.ok, undefined, "the envelope's ok is not repeated inside the payload");
  assert.equal(payload.source, "scripts.test");
  assert.ok(payload.failures.some((line) => line.includes("the parser keeps the last line")));
  const missing = await callLocalTool("test.run", { path: ".." });
  assert.equal(missing.ok, false, "a path outside the workspace is refused");
});

test("log shapes other than node:test are read too, and nothing is duplicated", () => {
  const tap = summarizeTests("not ok 3 - writes the file\n1..4\nok 1 - reads\n", "");
  assert.deepEqual(tap.failures, ["writes the file"]);
  const jest = summarizeTests("FAIL src/app.test.ts\n  ● renders\n    Expected: 2\n    Received: 1\nTests: 1 failed, 7 passed", "");
  assert.ok(jest.failures.includes("src/app.test.ts"));
  assert.ok(jest.detail.some((line) => /Expected: 2/.test(line)));
  assert.equal(jest.passed, 7);
  assert.equal(jest.failed, 1);
  const repeated = summarizeTests("✖ one\n✖ one\n", "");
  assert.deepEqual(repeated.failures, ["one"]);
  const empty = summarizeTests("", "");
  assert.deepEqual(empty, { failures: [], detail: [], passed: null, failed: null });
});

test("only the tests that look related are chosen, and the runner keeps its own syntax", () => {
  const dir = project("narrow", { test: "node --test" }, {
    "math.test.mjs": PASSING,
    "lexer.test.mjs": PASSING,
    "src/math.mjs": "export const one = 1;\n",
  });
  assert.deepEqual(testFiles(dir).sort(), ["lexer.test.mjs", "math.test.mjs"]);
  const plan = planRelevantRun({ command: "node --test", root: dir, changed: ["src/math.mjs"] });
  assert.deepEqual(plan.files, ["math.test.mjs"]);
  assert.equal(plan.command, "node --test math.test.mjs");
  assert.equal(plan.reason, "changed_files");
});

test("an unmapped change runs the whole suite instead of guessing", () => {
  const dir = project("wide", { test: "node --test" }, { "math.test.mjs": PASSING });
  const none = planRelevantRun({ command: "node --test", root: dir, changed: ["docs/readme.md"] });
  assert.deepEqual(none.files, []);
  assert.equal(none.reason, "no_matching_tests");
  assert.equal(none.command, "node --test");
  const other = planRelevantRun({ command: "make test", root: dir, changed: ["math.mjs"] });
  assert.deepEqual(other.files, ["math.test.mjs"]);
  assert.equal(other.reason, "runner_not_narrowable", "a runner that does not take paths is left alone");
  assert.equal(other.command, "make test");
  assert.deepEqual(mapChangedToTests(["math.test.mjs"], ["math.test.mjs", "a.test.mjs"]), ["math.test.mjs"]);
});

test("git is asked which files changed, and a non-repository answers nothing", () => {
  const dir = project("repo", { test: "node --test" });
  const init = spawnSync("git", ["init", "-q"], { cwd: dir, encoding: "utf8" });
  assert.equal(init.status, 0, "git must be available for this test");
  writeFileSync(join(dir, "parser.mjs"), "export const x = 1;\n", "utf8");
  const changed = changedFiles(dir);
  assert.ok(changed.some((row) => row.includes("parser.mjs")), "an untracked file is a change: " + JSON.stringify(changed));
  const plain = project("norepo", { test: "node --test" });
  assert.deepEqual(changedFiles(plain), []);
});

test("the tool narrows the run and reports what it chose", async () => {
  const dir = project("narrow-run", { test: "node --test" }, {
    "math.test.mjs": FAILING,
    "lexer.test.mjs": 'import { test } from "node:test";\ntest("lexer marker", () => { console.log("RAN-THE-LEXER"); });\n',
    "src/math.mjs": "export const one = 1;\n",
  });
  configureTools(dir);
  const result = await callLocalTool("test.run", { changed: ["src/math.mjs"] });
  assert.equal(result.ok, true, "the handler answered");
  const payload = result.result;
  assert.equal(payload.success, false, "the selected suite fails on purpose");
  assert.deepEqual(payload.selected, ["math.test.mjs"]);
  assert.equal(payload.selection, "changed_files");
  assert.ok(payload.failures.some((line) => line.includes("the parser keeps the last line")));
  assert.ok(!payload.tail.includes("RAN-THE-LEXER"), "the unrelated test file was not run");
});
