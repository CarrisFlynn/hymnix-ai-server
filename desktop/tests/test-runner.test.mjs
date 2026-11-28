import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../src/main/agent-tools.ts";
import { detectTestCommand, runTestCommand, summarizeTests } from "../src/main/test-runner.ts";

function project(name, scripts, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "hx-tests-" + name + "-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name, scripts }), "utf8");
  for (const [file, body] of Object.entries(files)) writeFileSync(join(dir, file), body, "utf8");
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
  assert.equal(result.ok, false);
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
  assert.equal(result.ok, true);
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
  assert.equal(result.ok, false);
  assert.ok(elapsed < 10_000, "the deadline released the caller, took " + elapsed + "ms");
});

test("the tool itself runs the fixture through the real handler", async () => {
  const dir = project("tool", { test: "node --test" }, { "math.test.mjs": FAILING });
  configureTools(dir);
  const result = await callLocalTool("test.run", {});
  assert.equal(result.ok, true, "the handler answered instead of throwing");
  const payload = result.result;
  assert.equal(payload.ok, false);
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
