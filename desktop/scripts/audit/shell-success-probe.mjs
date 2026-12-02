import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import "../../src/main/agent-shell.ts";

// shell.run answers ok:true when the shell answered, which is not the same as the
// command having succeeded. success carries the command verdict; a non-zero exit says so.

const root = mkdtempSync(join(tmpdir(), "hymnix-shell-probe-"));
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const failed = await callLocalTool("shell.run", { command: "exit 3" });
const passed = await callLocalTool("shell.run", { command: "echo hi" });

check("the failing call still answered", failed.ok, String(failed.error));
check("but success is false", Boolean(failed.ok) && failed.result.success === false, JSON.stringify(failed.ok && failed.result.success));
check("the exit code is kept", Boolean(failed.ok) && failed.result.exit_code === 3, String(failed.ok && failed.result.exit_code));
check("and a note explains it", Boolean(failed.ok) && /exited 3/.test(String(failed.result.note)), String(failed.ok && failed.result.note));
check("a passing command says success", Boolean(passed.ok) && passed.result.success === true, JSON.stringify(passed.ok && passed.result.success));

rmSync(root, { recursive: true, force: true });
console.log("SHELLSUCCESS " + JSON.stringify({ ok: problems.length === 0, problems, failed: failed.ok ? failed.result.success : null, passed: passed.ok ? passed.result.success : null }));
process.exit(problems.length ? 1 : 0);
