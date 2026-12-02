import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import "../../src/main/worktree.ts";

// History is a read: repo.log answers newest-first and says when older commits exist,
// so understanding a change does not need the approval a shell command carries.

const run = (cwd, args) => new Promise((settle) => {
  execFile("git", args, { cwd, windowsHide: true }, (error) => settle(!error));
});

const root = mkdtempSync(join(tmpdir(), "hymnix-log-probe-"));
await run(root, ["init", "-q"]);
await run(root, ["config", "user.email", "probe@example.com"]);
await run(root, ["config", "user.name", "Probe"]);
for (let index = 0; index < 3; index += 1) {
  writeFileSync(join(root, "f.txt"), "v" + index, "utf8");
  await run(root, ["add", "f.txt"]);
  await run(root, ["commit", "-q", "-m", "commit " + index]);
}
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const log = await callLocalTool("repo.log", { limit: 2 });
const rows = log.ok ? log.result.commits : [];
check("the log answered", log.ok, String(log.error));
check("two commits as asked", rows.length === 2, String(rows.length));
check("newest first", rows.length > 0 && rows[0].subject === "commit 2", JSON.stringify(rows.map((row) => row.subject)));
check("it says more exist", Boolean(log.ok) && log.result.more === true, String(log.ok && log.result.more));

const all = await callLocalTool("repo.log", { limit: 50 });
check("a full history is not cut", Boolean(all.ok) && all.result.more === false && all.result.commits.length === 3, JSON.stringify(all.ok && all.result.commits.length));

rmSync(root, { recursive: true, force: true });
console.log("LOG " + JSON.stringify({ ok: problems.length === 0, problems, subjects: rows.map((row) => row.subject) }));
process.exit(problems.length ? 1 : 0);
