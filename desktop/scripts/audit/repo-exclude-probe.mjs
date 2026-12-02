import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// "find X but not the tests" used to need two searches. Both repo.search and repo.glob
// take an exclude glob with the same single-glob rule as include.

const root = mkdtempSync(join(tmpdir(), "hymnix-exclude-probe-"));
mkdirSync(join(root, "src"), { recursive: true });
writeFileSync(join(root, "src", "a.ts"), "needle\n", "utf8");
writeFileSync(join(root, "src", "a.test.ts"), "needle\n", "utf8");
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const all = await callLocalTool("repo.search", { q: "needle" });
const narrowed = await callLocalTool("repo.search", { q: "needle", exclude: "*.test.ts" });
const glob = await callLocalTool("repo.glob", { pattern: "*.ts", exclude: "*.test.ts" });
const bad = await callLocalTool("repo.search", { q: "needle", exclude: "a.ts,b.ts" });

check("the plain search sees both files", all.ok && all.result.count === 2, JSON.stringify(all.ok && all.result.count));
check("the excluded search sees one", narrowed.ok && narrowed.result.count === 1, JSON.stringify(narrowed.ok && narrowed.result.count));
check("and it is the source file", narrowed.ok && String(narrowed.result.results[0].rel).endsWith("a.ts") && !String(narrowed.result.results[0].rel).includes("test"), JSON.stringify(narrowed.ok && narrowed.result.results[0].rel));
check("glob excludes the same way", glob.ok && JSON.stringify(glob.result.entries) === JSON.stringify(["src/a.ts"]), JSON.stringify(glob.ok && glob.result.entries));
check("a comma list is refused", bad.ok === false, JSON.stringify(bad.ok));

rmSync(root, { recursive: true, force: true });
console.log("EXCLUDE " + JSON.stringify({ ok: problems.length === 0, problems, all: all.ok ? all.result.count : null, narrowed: narrowed.ok ? narrowed.result.count : null }));
process.exit(problems.length ? 1 : 0);
