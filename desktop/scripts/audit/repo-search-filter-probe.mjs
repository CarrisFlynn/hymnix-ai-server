import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// DSH's grep takes one positive include glob and rejects the shapes that read like a
// list (dsh-tool-fs-search README: whitespace-only values, comma lists and negated
// values are refused up front), and a capped search must not look complete. This probe
// exercises both against real files.

const root = mkdtempSync(join(tmpdir(), "hymnix-search-probe-"));
configureTools(root);
const write = (name, body) => { const target = join(root, name); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, body, "utf8"); };

write("app.ts", "const needle = 1;\n");
write("readme.md", "needle in prose\n");
write("src/deep/mod.ts", "const needle = 2;\n");
write("src/notes.md", "needle in notes\n");
for (let index = 0; index < 5; index += 1) write("many/file-" + index + ".ts", "const needle = " + index + ";\n");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const typed = await callLocalTool("repo.search", { q: "needle", include: "*.ts" });
const typedResult = typed.ok ? typed.result : {};
check("include answered", typed.ok, typed.ok ? "" : String(typed.error));
check("only .ts files matched", JSON.stringify(typedResult.results ? typedResult.results.map((hit) => hit.rel).sort() : null) === JSON.stringify(["app.ts", "many/file-0.ts", "many/file-1.ts", "many/file-2.ts", "many/file-3.ts", "many/file-4.ts", "src/deep/mod.ts"]), JSON.stringify(typedResult.results && typedResult.results.map((hit) => hit.rel)));

const subtree = await callLocalTool("repo.search", { q: "needle", include: "src/**/*.md" });
const subtreeResult = subtree.ok ? subtree.result : {};
check("subtree glob is anchored", JSON.stringify(subtreeResult.results ? subtreeResult.results.map((hit) => hit.rel) : null) === JSON.stringify(["src/notes.md"]), JSON.stringify(subtreeResult.results && subtreeResult.results.map((hit) => hit.rel)));

const negated = await callLocalTool("repo.search", { q: "needle", include: "!*.ts" });
check("negation is refused", negated.ok === false && negated.error === "include_negated", String(negated.error));

const stopped = await callLocalTool("repo.search", { q: "needle", limit: 1, include: "many/*.ts" });
const stoppedResult = stopped.ok ? stopped.result : {};
check("a cut search says it stopped", stoppedResult.truncated === true && stoppedResult.scanned === 1 && stoppedResult.candidates === 5, JSON.stringify({ truncated: stoppedResult.truncated, scanned: stoppedResult.scanned, candidates: stoppedResult.candidates }));
check("and says how to see more", /stopped after 1 of 5 matching files/.test(String(stoppedResult.notice || "")) && /raise limit/.test(String(stoppedResult.notice || "")), String(stoppedResult.notice || "").slice(0, 90));

const whole = await callLocalTool("repo.search", { q: "needle", limit: 50, include: "many/*.ts" });
const wholeResult = whole.ok ? whole.result : {};
check("a finished search says nothing extra", wholeResult.truncated === false && wholeResult.notice === undefined && wholeResult.scanned === 5, JSON.stringify({ truncated: wholeResult.truncated, notice: wholeResult.notice, scanned: wholeResult.scanned }));

rmSync(root, { recursive: true, force: true });

console.log("SEARCHFILTER " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  typed: typedResult.results && typedResult.results.length,
  stopped: { truncated: stoppedResult.truncated, scanned: stoppedResult.scanned, candidates: stoppedResult.candidates },
}));
process.exit(problems.length ? 1 : 0);
