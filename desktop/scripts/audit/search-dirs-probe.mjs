import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// The walk skips node_modules, dist and release. DSH's grep includes ignored files and
// excludes only VCS metadata, so an answer that silently omits a dependency reads as
// "not found" about code that is right there. This probe checks the note and the
// all_files opt-in on both discovery tools.

const root = mkdtempSync(join(tmpdir(), "hymnix-search-dirs-probe-"));
configureTools(root);
const write = (name, body) => { const target = join(root, name); mkdirSync(join(target, ".."), { recursive: true }); writeFileSync(target, body, "utf8"); };

write("src/app.ts", "const needle = 1;\n");
write("node_modules/dep/index.js", "module.exports = 'needle';\n");
write("dist/bundle.js", "needle in a bundle\n");
write(".git/config", "needle\n");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const plain = await callLocalTool("repo.search", { q: "needle" });
const plainResult = plain.ok ? plain.result : {};
check("the default search still skips vendored folders", JSON.stringify(plainResult.results ? plainResult.results.map((hit) => hit.rel) : null) === JSON.stringify(["src/app.ts"]), JSON.stringify(plainResult.results && plainResult.results.map((hit) => hit.rel)));
check("it names the folders it skipped", JSON.stringify(plainResult.skipped_dirs) === JSON.stringify(["dist", "node_modules"]), JSON.stringify(plainResult.skipped_dirs));
check("and says how to include them", /all_files: true/.test(String(plainResult.notice)), String(plainResult.notice || "").slice(0, 100));

const everything = await callLocalTool("repo.search", { q: "needle", all_files: true });
const allResult = everything.ok ? everything.result : {};
check("all_files searches them", JSON.stringify((allResult.results || []).map((hit) => hit.rel).sort()) === JSON.stringify(["dist/bundle.js", "node_modules/dep/index.js", "src/app.ts"]), JSON.stringify((allResult.results || []).map((hit) => hit.rel)));

const globbed = await callLocalTool("repo.glob", { pattern: "*.js" });
check("glob carries the same note", JSON.stringify(globbed.ok ? globbed.result.skipped_dirs : null) === JSON.stringify(["dist", "node_modules"]), JSON.stringify(globbed.ok ? globbed.result.skipped_dirs : globbed.error));
const globAll = await callLocalTool("repo.glob", { pattern: "*.js", all_files: true });
check("glob all_files finds inside them", JSON.stringify((globAll.ok ? globAll.result.entries : []).sort()) === JSON.stringify(["dist/bundle.js", "node_modules/dep/index.js"]), JSON.stringify(globAll.ok ? globAll.result.entries : globAll.error));

rmSync(root, { recursive: true, force: true });

console.log("SEARCHDIRS " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  plain: plainResult.results ? plainResult.results.map((hit) => hit.rel) : null,
  skipped: plainResult.skipped_dirs,
  allFiles: allResult.results ? allResult.results.length : null,
  globAll: globAll.ok ? globAll.result.entries.length : null,
}));
process.exit(problems.length ? 1 : 0);
