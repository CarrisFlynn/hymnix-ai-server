import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import "../../src/main/worktree.ts";

// Porcelain has two columns: staged and working tree. repo.status collapsed them, so
// "ready to commit" and "not staged yet" looked identical. Both are reported now, next
// to the combined code callers already read.

const run = (cwd, args) => new Promise((settle) => {
  execFile("git", args, { cwd, windowsHide: true }, (error) => settle(!error));
});

const root = mkdtempSync(join(tmpdir(), "hymnix-staged-probe-"));
await run(root, ["init", "-q"]);
await run(root, ["config", "user.email", "probe@example.com"]);
await run(root, ["config", "user.name", "Probe"]);
writeFileSync(join(root, "a.txt"), "one", "utf8");
await run(root, ["add", "a.txt"]);
await run(root, ["commit", "-q", "-m", "first"]);

// One staged change, one unstaged change.
writeFileSync(join(root, "a.txt"), "two", "utf8");
await run(root, ["add", "a.txt"]);
writeFileSync(join(root, "b.txt"), "new", "utf8");
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const status = await callLocalTool("repo.status", {});
const rows = status.ok ? status.result.changed : [];
const staged = rows.find((row) => row.path === "a.txt") || {};
const untracked = rows.find((row) => row.path === "b.txt") || {};

check("the status ran", status.ok, String(status.error));
check("the staged file says index M", staged.index === "M", JSON.stringify(staged));
check("and no working-tree change", staged.worktree === "", JSON.stringify(staged));
check("the new file is untracked in both columns", untracked.index === "?" && untracked.worktree === "?", JSON.stringify(untracked));

rmSync(root, { recursive: true, force: true });
console.log("STAGED " + JSON.stringify({ ok: problems.length === 0, problems, staged, untracked }));
process.exit(problems.length ? 1 : 0);
