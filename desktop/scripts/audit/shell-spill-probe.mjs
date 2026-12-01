import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureToolOutputDir, configureTools } from "../../src/main/agent-tools.ts";
import "../../src/main/agent-shell.ts";

// A long command used to come back as its first 64 KB, so the tail of a failing build
// — the only part that says why it failed — never reached the model, and the rest was
// gone. This probe runs the tool the model runs and checks three things: the tail is
// what comes back, the real size is reported, and the complete text is a file that
// fs.read can open afterwards.

const root = mkdtempSync(join(tmpdir(), "hymnix-spill-root-"));
const logs = join(tmpdir(), "hymnix-spill-logs-" + process.pid);
configureTools(root);
configureToolOutputDir(logs);
writeFileSync(join(root, "emit.mjs"), [
  'const out = process.stdout;',
  'out.write("HEAD-MARKER\\n");',
  'for (let i = 0; i < 4000; i += 1) out.write("row " + i + " " + "x".repeat(60) + "\\n");',
  'out.write("TAIL-MARKER\\n");',
].join("\n"), "utf8");
writeFileSync(join(root, "say.mjs"), 'process.stdout.write("SHORT-OK");\n', "utf8");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const small = await callLocalTool("shell.run", { command: "node say.mjs", timeout_s: 30 });
check("short answer whole", small.ok && small.result.stdout.trim() === "SHORT-OK", small.ok ? small.result.stdout.slice(0, 40) : small.error);
check("short answer leaves no log", small.ok && small.result.log_path === undefined);

const big = await callLocalTool("shell.run", { command: "node emit.mjs", timeout_s: 30 });
const result = big.ok ? big.result : {};
check("tool succeeded", big.ok, big.ok ? "" : big.error);
check("truncated flag", result.truncated === true);
check("tail kept", String(result.stdout || "").includes("TAIL-MARKER"));
check("head dropped from the answer", !String(result.stdout || "").includes("HEAD-MARKER"));
check("answer stays inside the budget", String(result.stdout || "").length <= 64 * 1024, String(result.stdout || "").length);
check("real byte count reported", Number(result.stdout_bytes) > 200000, String(result.stdout_bytes));
check("log path exists", Boolean(result.log_path) && existsSync(result.log_path), String(result.log_path));

let logBody = "";
if (result.log_path && existsSync(result.log_path)) logBody = readFileSync(result.log_path, "utf8");
check("log keeps what the answer dropped", logBody.includes("HEAD-MARKER") && logBody.includes("TAIL-MARKER"));
check("log names the command", logBody.includes("$ node emit.mjs"));

const readBack = result.log_path ? await callLocalTool("fs.read", { path: result.log_path }) : { ok: false };
check("fs.read opens the log", readBack.ok === true && String(readBack.result && readBack.result.text || "").includes("HEAD-MARKER"), readBack.ok ? "" : readBack.error);

rmSync(root, { recursive: true, force: true });
rmSync(logs, { recursive: true, force: true });

console.log("SHELLSPILL " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  tailKept: String(result.stdout || "").includes("TAIL-MARKER"),
  stdoutBytes: result.stdout_bytes,
  answerChars: String(result.stdout || "").length,
  logPath: result.log_path,
}));
process.exit(problems.length ? 1 : 0);
