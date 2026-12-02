import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import "../../src/main/worktree.ts";

// Reviewing your own work is a read. repo.diff answers with counts and the patch,
// capped, without the approval a shell command needs.

const run = (cwd, args) => new Promise((settle) => {
  execFile("git", args, { cwd, windowsHide: true }, (error) => settle(!error));
});

const root = mkdtempSync(join(tmpdir(), "hymnix-diff-probe-"));
await run(root, ["init", "-q"]);
await run(root, ["config", "user.email", "probe@example.com"]);
await run(root, ["config", "user.name", "Probe"]);
writeFileSync(join(root, "a.txt"), "one\n", "utf8");
await run(root, ["add", "a.txt"]);
await run(root, ["commit", "-q", "-m", "first"]);
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const clean = await callLocalTool("repo.diff", {});
check("a clean tree answers clean", Boolean(clean.ok) && clean.result.clean === true, JSON.stringify(clean.ok ? clean.result : clean.error));

writeFileSync(join(root, "a.txt"), "one\ntwo\n", "utf8");
const diff = await callLocalTool("repo.diff", {});
check("the edit is counted", Boolean(diff.ok) && diff.result.files === 1 && diff.result.added === 1, JSON.stringify(diff.ok ? diff.result.files : diff.error));
check("the hunk is included", Boolean(diff.ok) && String(diff.result.patch).includes("+two"), String(diff.ok && diff.result.patch).slice(0, 120));

// A change big enough that a 500-character budget has to cut it.
writeFileSync(join(root, "a.txt"), Array.from({ length: 300 }, (_, index) => "line " + index).join("\n") + "\n", "utf8");
const capped = await callLocalTool("repo.diff", { max_chars: 500 });
check("a small budget truncates", Boolean(capped.ok) && capped.result.truncated === true, JSON.stringify(capped.ok && capped.result.truncated));
check("and reports the real size", Boolean(capped.ok) && Number(capped.result.patch_chars) > 500, String(capped.ok && capped.result.patch_chars));

rmSync(root, { recursive: true, force: true });
console.log("DIFF " + JSON.stringify({ ok: problems.length === 0, problems, files: diff.ok ? diff.result.files : null, added: diff.ok ? diff.result.added : null, patchChars: capped.ok ? capped.result.patch_chars : null }));
process.exit(problems.length ? 1 : 0);
