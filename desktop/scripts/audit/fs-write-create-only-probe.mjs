import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";

// create_only separates "create this file" from "replace this file": the second is
// guarded by the read-before-write rule, the first now has its own guard.

const root = mkdtempSync(join(tmpdir(), "hymnix-create-probe-"));
configureTools(root);

const problems = [];
const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };

const created = await callLocalTool("fs.write", { path: "fresh.txt", content: "hello", create_only: true });
check("a new file is written", created.ok, String(created.error));
check("with the content asked for", readFileSync(join(root, "fresh.txt"), "utf8") === "hello");

writeFileSync(join(root, "keep.txt"), "original", "utf8");
const refused = await callLocalTool("fs.write", { path: "keep.txt", content: "clobbered", create_only: true });
check("an existing file is refused", refused.ok === false && /file_exists/.test(String(refused.error)), String(refused.error));
check("and its bytes are untouched", readFileSync(join(root, "keep.txt"), "utf8") === "original");

rmSync(root, { recursive: true, force: true });
console.log("CREATEONLY " + JSON.stringify({ ok: problems.length === 0, problems, refused: String(refused.error || "").slice(0, 60) }));
process.exit(problems.length ? 1 : 0);
