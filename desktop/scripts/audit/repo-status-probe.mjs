import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import "../../src/main/worktree.ts";

// A coding turn starts by asking where the work is. The only answer used to be
// shell.run git status, a danger tool that stops for a decision; repo.status is
// read-only and answers the same question in one call.

const run = (cwd, args) => new Promise((settle) => {
  execFile("git", args, { cwd, windowsHide: true }, (error) => settle(!error));
});

const root = mkdtempSync(join(tmpdir(), "hymnix-status-probe-"));
await run(root, ["init", "-q"]);
await run(root, ["config", "user.email", "probe@example.com"]);
await run(root, ["config", "user.name", "Probe"]);
writeFileSync(join(root, "a.txt"), "one", "utf8");
await run(root, ["add", "a.txt"]);
await run(root, ["commit", "-q", "-m", "first"]);
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const clean = await callLocalTool("repo.status", {});
check("the clean tree answered", clean.ok, String(clean.error));
check("it is clean right after the commit", Boolean(clean.ok) && clean.result.clean === true, JSON.stringify(clean.ok && clean.result));
check("with a branch name", Boolean(clean.ok) && typeof clean.result.branch === "string" && clean.result.branch.length > 0, JSON.stringify(clean.ok && clean.result.branch));

writeFileSync(join(root, "a.txt"), "two", "utf8");
writeFileSync(join(root, "new.txt"), "new", "utf8");
const dirty = await callLocalTool("repo.status", {});
const paths = dirty.ok ? dirty.result.changed.map((row) => row.path) : [];
check("the dirty tree is not clean", Boolean(dirty.ok) && dirty.result.clean === false, JSON.stringify(paths));
check("both files are named", paths.includes("a.txt") && paths.includes("new.txt"), JSON.stringify(paths));
check("the count matches the list", Boolean(dirty.ok) && dirty.result.count === paths.length, String(dirty.ok && dirty.result.count));

const outside = mkdtempSync(join(tmpdir(), "hymnix-status-norepo-"));
configureTools(outside);
const noRepo = await callLocalTool("repo.status", {});
check("a folder that is not a repository refuses", noRepo.ok === false && /not_a_repository/.test(String(noRepo.error)), String(noRepo.error));

rmSync(root, { recursive: true, force: true });
rmSync(outside, { recursive: true, force: true });
console.log("STATUS " + JSON.stringify({ ok: problems.length === 0, problems, branch: clean.ok ? clean.result.branch : null, paths }));
process.exit(problems.length ? 1 : 0);
