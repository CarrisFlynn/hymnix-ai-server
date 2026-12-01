import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// A bare name does not say whether the next call can be fs.read or must be another
// fs.list, so a model walked a folder one fs.stat per child. DSH's directory entries
// carry name, type and size (dsh-fs FsDirEntry); this probe checks the same answer
// behind fs.list's details flag, while the plain list stays a list of names.

const root = mkdtempSync(join(tmpdir(), "hymnix-list-details-probe-"));
configureTools(root);
const write = (name, body) => { const target = join(root, name); mkdirSync(join(target, ".."), { recursive: true }); writeFileSync(target, body, "utf8"); };

write("notes.md", "12345");
write("src/app.ts", "x");
write("src/deep/mod.ts", "y");

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const plain = await callLocalTool("fs.list", { path: "." });
check("the plain list is names", plain.ok && JSON.stringify(plain.result.entries) === JSON.stringify(["notes.md", "src"]), JSON.stringify(plain.ok ? plain.result.entries : plain.error));

const detailed = await callLocalTool("fs.list", { path: ".", details: true });
const rows = detailed.ok ? detailed.result.entries : [];
check("details returns objects", detailed.ok && Array.isArray(rows) && rows.every((row) => row && typeof row.name === "string" && typeof row.type === "string"), JSON.stringify(rows));
check("a file carries its size", JSON.stringify(rows.find((row) => row.name === "notes.md")) === JSON.stringify({ name: "notes.md", type: "file", bytes: 5 }), JSON.stringify(rows.find((row) => row.name === "notes.md")));
check("a folder is a directory", rows.find((row) => row.name === "src") && rows.find((row) => row.name === "src").type === "directory", JSON.stringify(rows.find((row) => row.name === "src")));
check("the flag is echoed", detailed.ok && detailed.result.details === true, String(detailed.ok && detailed.result.details));

const nested = await callLocalTool("fs.list", { path: "src", details: true });
check("a subfolder lists its own children", nested.ok && JSON.stringify(nested.result.entries.map((row) => row.name + ":" + row.type)) === JSON.stringify(["app.ts:file", "deep:directory"]), JSON.stringify(nested.ok ? nested.result.entries.map((row) => row.name + ":" + row.type) : nested.error));

rmSync(root, { recursive: true, force: true });

console.log("LISTDETAIL " + JSON.stringify({
  ok: problems.length === 0,
  problems,
  plain: plain.ok ? plain.result.entries : null,
  detailed: detailed.ok ? detailed.result.entries : null,
}));
process.exit(problems.length ? 1 : 0);
