import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import "../../src/main/worktree.ts";

// Branches are a read: repo.branches answers newest-first and marks the current one,
// so choosing a worktree base does not need a shell approval.

const run = (cwd, args) => new Promise((settle) => {
  execFile("git", args, { cwd, windowsHide: true }, (error) => settle(!error));
});

const root = mkdtempSync(join(tmpdir(), "hymnix-branches-probe-"));
await run(root, ["init", "-q"]);
await run(root, ["config", "user.email", "probe@example.com"]);
await run(root, ["config", "user.name", "Probe"]);
writeFileSync(join(root, "a.txt"), "one", "utf8");
await run(root, ["add", "a.txt"]);
await run(root, ["commit", "-q", "-m", "first"]);
await run(root, ["branch", "feature/one"]);
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const listed = await callLocalTool("repo.branches", {});
const names = listed.ok ? listed.result.branches.map((row) => row.name) : [];
check("the listing answered", listed.ok, String(listed.error));
check("the feature branch is there", names.includes("feature/one"), JSON.stringify(names));
check("the current branch is marked once", Boolean(listed.ok) && listed.result.branches.filter((row) => row.current).length === 1, JSON.stringify(listed.ok && listed.result.current));
check("every branch carries a short hash", Boolean(listed.ok) && listed.result.branches.every((row) => row.short.length >= 7), JSON.stringify(listed.ok && listed.result.branches.map((row) => row.short)));

rmSync(root, { recursive: true, force: true });
console.log("BRANCHES " + JSON.stringify({ ok: problems.length === 0, problems, current: listed.ok ? listed.result.current : null, names }));
process.exit(problems.length ? 1 : 0);
