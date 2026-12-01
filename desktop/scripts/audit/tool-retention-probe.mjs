import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// A capped listing that does not say it was capped is a lie the model believes: 1,000
// names out of 1,200 reads as "the folder has 1,000 files". DSH keeps the count honest
// in every capped tool (dsh-output-retention: head window + exact omitted count +
// omission notice); this probe checks our listing tools say the same thing.

const root = mkdtempSync(join(tmpdir(), "hymnix-retention-probe-"));
const treeRoot = mkdtempSync(join(tmpdir(), "hymnix-retention-probe-tree-"));
configureTools(root);

const many = join(root, "many");
mkdirSync(many, { recursive: true });
for (let index = 0; index < 1050; index += 1) writeFileSync(join(many, "file-" + String(index).padStart(4, "0") + ".txt"), "x", "utf8");
mkdirSync(join(root, "few"), { recursive: true });
writeFileSync(join(root, "few", "only.txt"), "x", "utf8");
for (const group of ["a", "b", "c"]) {
  mkdirSync(join(treeRoot, group), { recursive: true });
  for (const name of ["one", "two", "three"]) writeFileSync(join(treeRoot, group, name + ".ts"), "x", "utf8");
}

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const listed = await callLocalTool("fs.list", { path: "many" });
const listedResult = listed.ok ? listed.result : {};
check("fs.list answered", listed.ok, listed.ok ? "" : String(listed.error));
check("window is 1000 names", Array.isArray(listedResult.entries) && listedResult.entries.length === 1000, String(listedResult.entries && listedResult.entries.length));
check("exact omitted count", listedResult.omitted === 50, String(listedResult.omitted));
check("exact flag", listedResult.exact === true);
check("truncated flagged", listedResult.truncated === true);
check("notice names both numbers", /Showing 1000 of 1050 entries; 50 more were left out/.test(String(listedResult.notice || "")), String(listedResult.notice || "").slice(0, 80));
check("notice says how to see the rest", /sub-folder/.test(String(listedResult.notice || "")));

const small = await callLocalTool("fs.list", { path: "few" });
const smallResult = small.ok ? small.result : {};
check("a folder that fits says nothing", smallResult.notice === undefined && smallResult.omitted === 0, JSON.stringify({ notice: smallResult.notice, omitted: smallResult.omitted }));

configureTools(treeRoot);
const tree = await callLocalTool("repo.tree", { depth: 3, limit: 5 });
configureTools(root);
const treeResult = tree.ok ? tree.result : {};
check("tree answered", tree.ok, tree.ok ? "" : String(tree.error));
check("tree window is 5", Array.isArray(treeResult.entries) && treeResult.entries.length === 5, String(treeResult.entries && treeResult.entries.length));
check("tree counted the whole walk", treeResult.omitted === 7 && treeResult.exact === true, JSON.stringify({ omitted: treeResult.omitted, exact: treeResult.exact }));
check("tree notice is exact", /Showing 5 of 12 paths; 7 more were left out/.test(String(treeResult.notice || "")), String(treeResult.notice || "").slice(0, 80));

rmSync(root, { recursive: true, force: true });
rmSync(treeRoot, { recursive: true, force: true });

console.log("TOOLRETENTION " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  listed: { entries: listedResult.entries && listedResult.entries.length, omitted: listedResult.omitted, exact: listedResult.exact },
  tree: { entries: treeResult.entries && treeResult.entries.length, omitted: treeResult.omitted, exact: treeResult.exact },
}));
process.exit(problems.length ? 1 : 0);
