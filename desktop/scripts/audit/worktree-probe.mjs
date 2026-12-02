import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorktree, isSafeRef, removeWorktree } from "../../src/main/worktree.ts";

// Worktrees had no probe at all, and they are the one part of this app that deletes a
// directory: the guards (name, ref, main checkout, unknown path) are the safety story.

const run = (cwd, args) => new Promise((settle) => {
  execFile("git", args, { cwd, windowsHide: true }, (error) => settle(!error));
});

const root = mkdtempSync(join(tmpdir(), "hymnix-worktree-probe-"));
await run(root, ["init", "-q"]);
await run(root, ["config", "user.email", "probe@example.com"]);
await run(root, ["config", "user.name", "Probe"]);
writeFileSync(join(root, "a.txt"), "one", "utf8");
await run(root, ["add", "a.txt"]);
await run(root, ["commit", "-q", "-m", "first"]);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

check("a dash ref is refused", isSafeRef("--force") === false);
const created = await createWorktree(root, { name: "probe-live" });
check("a worktree is created", created.ok && existsSync(created.path), String(created.error));
const mainRefused = await removeWorktree(root, { path: root });
check("the main checkout is protected", mainRefused.error === "refuses_main_checkout", String(mainRefused.error));
const unknown = await removeWorktree(root, { path: join(root, "nowhere") });
check("an unknown path is refused", unknown.error === "not_a_worktree", String(unknown.error));
const removed = await removeWorktree(root, { path: created.path });
check("the worktree is removed", removed.ok && !existsSync(created.path), String(removed.error));

rmSync(root, { recursive: true, force: true });
console.log("WORKTREE " + JSON.stringify({ ok: problems.length === 0, problems, created: created.ok, removed: removed.ok }));
process.exit(problems.length ? 1 : 0);
