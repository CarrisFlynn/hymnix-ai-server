import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// repo.tree lists (and stops), repo.search needs a literal. DSH gives the model a
// glob: a pattern with no slash matches basenames at any depth, results are ordered by
// modification time, and the page is bounded with an honest count
// (dsh-tool-fs-search README: "glob | pattern, path? | Finds files whose paths match a
// glob pattern ... complete results stay modification-time ordered"). This probe checks
// the same shape through the real handler.

const root = mkdtempSync(join(tmpdir(), "hymnix-glob-probe-"));
for (const [name, body] of Object.entries({
  "old.ts": "x",
  "src/a.ts": "x",
  "src/deep/b.ts": "x",
  "docs/guide/one.md": "x",
  "docs/two.md": "x",
  "node_modules/pkg/hidden.ts": "x",
})) {
  mkdirSync(join(root, name, ".."), { recursive: true });
  writeFileSync(join(root, name), body, "utf8");
}
// Distinct modification times: files written inside the same second tie, and the
// order this probe asserts would then depend on the filesystem rather than the tool.
const stamp = (year) => new Date(year, 0, 1);
for (const [name, year] of [["old.ts", 2020], ["src/a.ts", 2021], ["src/deep/b.ts", 2022]]) {
  utimesSync(join(root, name), stamp(year), stamp(year));
}
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const ts = await callLocalTool("repo.glob", { pattern: "*.ts" });
const tsResult = ts.ok ? ts.result : {};
check("a basename pattern answers", ts.ok, String(ts.error));
check("at every depth and nowhere else", JSON.stringify(tsResult.entries) === JSON.stringify(["src/deep/b.ts", "src/a.ts", "old.ts"]), JSON.stringify(tsResult.entries));
check("newest first", tsResult.entries && tsResult.entries[tsResult.entries.length - 1] === "old.ts");
check("node_modules is skipped", !(tsResult.entries || []).some((rel) => rel.includes("node_modules")));

const md = await callLocalTool("repo.glob", { pattern: "docs/**/*.md" });
const mdResult = md.ok ? md.result : {};
check("a slashed pattern is anchored", JSON.stringify((mdResult.entries || []).slice().sort()) === JSON.stringify(["docs/guide/one.md", "docs/two.md"]), JSON.stringify(mdResult.entries));

const page = await callLocalTool("repo.glob", { pattern: "*.ts", limit: 2 });
const pageResult = page.ok ? page.result : {};
check("the page is bounded", pageResult.entries && pageResult.entries.length === 2, String(pageResult.entries && pageResult.entries.length));
check("the omitted count is exact", pageResult.omitted === 1 && pageResult.total === 3, JSON.stringify({ omitted: pageResult.omitted, total: pageResult.total }));
check("the notice says the numbers", /Showing 2 of 3 files; 1 more were left out/.test(String(pageResult.notice || "")), String(pageResult.notice || "").slice(0, 90));

const list = await callLocalTool("repo.glob", { pattern: "*.ts,*.tsx" });
check("a comma list is refused", list.ok === false && list.error === "pattern_list", String(list.error));

rmSync(root, { recursive: true, force: true });

console.log("GLOBPROBE " + JSON.stringify({ ok: problems.length === 0, problems, ts: tsResult.entries, page: { omitted: pageResult.omitted, notice: pageResult.notice } }));
process.exit(problems.length ? 1 : 0);
