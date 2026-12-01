import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// The walk had a fixed depth of 8 and said nothing: a file twelve folders down did not
// exist as far as the search was concerned, and the answer read as "not found". ripgrep
// walks as deep as the tree goes. The limit is 24 now and anything deeper is counted.

const root = mkdtempSync(join(tmpdir(), "hymnix-depth-probe-"));
configureTools(root);
const deepPath = (levels, name) => Array.from({ length: levels }, (_, index) => "d" + index).join("/") + "/" + name;
const write = (name, body) => { const target = join(root, name); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, body, "utf8"); };
write(deepPath(12, "deep.ts"), "const needle = 1;\n");
write(deepPath(26, "too-deep.ts"), "const needle = 1;\n");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const found = await callLocalTool("repo.search", { q: "needle" });
const result = found.ok ? found.result : {};
check("the search ran", found.ok, String(found.error));
check("a twelve-deep file is found", JSON.stringify((result.results || []).map((hit) => hit.rel)) === JSON.stringify([deepPath(12, "deep.ts")]), JSON.stringify((result.results || []).map((hit) => hit.rel)));
check("the deeper tree is counted", (result.depth_limited || 0) >= 1, JSON.stringify(result.depth_limited));
check("the answer says how deep it went", /deeper than 24 levels/.test(String(result.notice)), String(result.notice || "").slice(0, 110));
check("and admits it is partial", result.truncated === true, String(result.truncated));

const globbed = await callLocalTool("repo.glob", { pattern: "*.ts" });
check("glob agrees", JSON.stringify(globbed.ok ? globbed.result.entries : null) === JSON.stringify([deepPath(12, "deep.ts")]), JSON.stringify(globbed.ok ? globbed.result.entries : globbed.error));
check("glob counts the deep tree too", (globbed.ok ? globbed.result.depth_limited : 0) >= 1, JSON.stringify(globbed.ok ? globbed.result.depth_limited : null));

rmSync(root, { recursive: true, force: true });

console.log("SEARCHDEPTH " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  found: (result.results || []).map((hit) => hit.rel),
  depthLimited: result.depth_limited,
  truncated: result.truncated,
}));
process.exit(problems.length ? 1 : 0);
