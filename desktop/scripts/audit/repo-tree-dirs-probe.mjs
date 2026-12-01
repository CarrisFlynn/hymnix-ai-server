import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// repo.tree skipped node_modules, dist and release in silence. The description said
// so; the answer did not, so a model reading the tree concluded a dependency was
// absent. Search and glob already name what they skip (rounds 21 and 27).

const root = mkdtempSync(join(tmpdir(), "hymnix-tree-probe-"));
configureTools(root);
const write = (name, body) => { const target = join(root, name); mkdirSync(join(target, ".."), { recursive: true }); writeFileSync(target, body, "utf8"); };

write("src/app.ts", "x");
write("node_modules/dep/index.js", "x");
write("dist/bundle.js", "x");
write(".git/config", "x");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const tree = await callLocalTool("repo.tree", { depth: 4 });
const result = tree.ok ? tree.result : {};
check("the tree ran", tree.ok, String(tree.error));
check("it names the folders it skipped", JSON.stringify(result.skipped_dirs) === JSON.stringify(["dist", "node_modules"]), JSON.stringify(result.skipped_dirs));
check("and says so in the notice", /not listed/.test(String(result.notice)), String(result.notice || "").slice(0, 110));
check("the entries do not include them", !(result.entries || []).some((row) => /^(node_modules|dist)/.test(String(row))), JSON.stringify((result.entries || []).slice(0, 5)));
check("but the real source is there", (result.entries || []).some((row) => String(row).includes("src")), JSON.stringify(result.entries));

rmSync(root, { recursive: true, force: true });
const clean = mkdtempSync(join(tmpdir(), "hymnix-tree-clean-"));
configureTools(clean);
writeFileSync(join(clean, "a.ts"), "x", "utf8");
const plain = await callLocalTool("repo.tree", { depth: 4 });
check("a clean tree has no note", plain.ok && plain.result.skipped_dirs === undefined && plain.result.notice === undefined, JSON.stringify(plain.ok ? plain.result : plain.error));
rmSync(clean, { recursive: true, force: true });

console.log("TREEDIRS " + JSON.stringify({ ok: problems.length === 0, problems, skipped: result.skipped_dirs, entries: (result.entries || []).length }));
process.exit(problems.length ? 1 : 0);
