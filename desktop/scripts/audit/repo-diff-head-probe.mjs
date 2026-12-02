import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import "../../src/main/worktree.ts";

// Reviewing your own work wants "everything since the last commit", which is neither
// the working tree nor the index alone. base: "head" answers that in one call.

const run = (cwd, args) => new Promise((settle) => {
  execFile("git", args, { cwd, windowsHide: true }, (error) => settle(!error));
});

const root = mkdtempSync(join(tmpdir(), "hymnix-head-probe-"));
await run(root, ["init", "-q"]);
await run(root, ["config", "user.email", "probe@example.com"]);
await run(root, ["config", "user.name", "Probe"]);
writeFileSync(join(root, "a.txt"), "one\n", "utf8");
await run(root, ["add", "a.txt"]);
await run(root, ["commit", "-q", "-m", "first"]);
configureTools(root);

// One staged edit and one unstaged edit on the same file.
writeFileSync(join(root, "a.txt"), "one\ntwo\n", "utf8");
await run(root, ["add", "a.txt"]);
writeFileSync(join(root, "a.txt"), "one\ntwo\nthree\n", "utf8");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const working = await callLocalTool("repo.diff", {});
const head = await callLocalTool("repo.diff", { base: "head" });
const workingPatch = working.ok ? String(working.result.patch) : "";
const headPatch = head.ok ? String(head.result.patch) : "";

check("the working view answers", working.ok, String(working.error));
check("it sees only the unstaged edit", workingPatch.includes("+three") && !workingPatch.includes("+two"), workingPatch.slice(0, 120));
check("the head view answers", head.ok, String(head.error));
check("it sees both edits", headPatch.includes("+two") && headPatch.includes("+three"), headPatch.slice(0, 160));
check("and says which view it is", Boolean(head.ok) && head.result.base === "head", JSON.stringify(head.ok && head.result.base));

rmSync(root, { recursive: true, force: true });
console.log("HEADVIEW " + JSON.stringify({ ok: problems.length === 0, problems, workingBase: working.ok ? working.result.base : null, headBase: head.ok ? head.result.base : null }));
process.exit(problems.length ? 1 : 0);
