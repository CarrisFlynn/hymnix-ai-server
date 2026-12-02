import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import "../../src/main/test-runner.ts";

// test.run used to report the suite verdict as ok inside a payload whose envelope is also
// ok: a red run read as {"ok":true,"result":{"ok":false}}. The verdict is success now,
// the same word shell.run uses.

const root = mkdtempSync(join(tmpdir(), "hymnix-testverdict-probe-"));
writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { test: "node -e \"process.exit(1)\"" } }), "utf8");
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const run = await callLocalTool("test.run", { timeout_s: 30 });
const payload = run.ok ? run.result : null;
check("the handler answered", run.ok, String(run.error));
check("the verdict is success: false", Boolean(payload) && payload.success === false, JSON.stringify(payload && payload.success));
check("and ok is not repeated inside", Boolean(payload) && payload.ok === undefined, JSON.stringify(payload && payload.ok));
check("the exit code is kept", Boolean(payload) && payload.exitCode === 1, String(payload && payload.exitCode));

rmSync(root, { recursive: true, force: true });
console.log("TESTVERDICT " + JSON.stringify({ ok: problems.length === 0, problems, success: payload ? payload.success : null, exitCode: payload ? payload.exitCode : null }));
process.exit(problems.length ? 1 : 0);
