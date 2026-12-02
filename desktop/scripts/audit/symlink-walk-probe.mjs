import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// A junction to a folder is a folder. repo.tree listed it without the trailing slash,
// so it read as a file with no contents; the walk still does not enter it, because one
// cycle would then be an endless walk.

const root = mkdtempSync(join(tmpdir(), "hymnix-walk-probe-"));
mkdirSync(join(root, "real"), { recursive: true });
writeFileSync(join(root, "real", "a.txt"), "needle", "utf8");
symlinkSync(join(root, "real"), join(root, "linked"), "junction");
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const tree = await callLocalTool("repo.tree", { depth: 4 });
const entries = tree.ok ? tree.result.entries : [];
check("the tree ran", tree.ok, String(tree.error));
check("the link reads as a folder", entries.includes("linked/"), JSON.stringify(entries));
check("the real folder is there", entries.includes("real/") && entries.includes("real/a.txt"), JSON.stringify(entries));
check("the walk did not enter the link", !entries.includes("linked/a.txt"), JSON.stringify(entries));

const glob = await callLocalTool("repo.glob", { pattern: "*.txt" });
const globbed = glob.ok ? glob.result.entries : [];
check("glob reports the real path only", globbed.includes("real/a.txt") && !globbed.includes("linked/a.txt"), JSON.stringify(globbed));

const search = await callLocalTool("repo.search", { q: "needle" });
const found = search.ok ? (search.result.results || []).map((row) => row.rel) : [];
check("search reports the real path only", found.includes("real/a.txt") && !found.includes("linked/a.txt"), JSON.stringify(found));

rmSync(root, { recursive: true, force: true });
console.log("WALK " + JSON.stringify({ ok: problems.length === 0, problems, entries, globbed, found }));
process.exit(problems.length ? 1 : 0);
