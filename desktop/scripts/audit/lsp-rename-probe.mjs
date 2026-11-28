import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runLspQuery } from "../../src/main/lsp.ts";

// Live probe for the rename plan: a real typescript-language-server computes the edits
// for a symbol used twice in one file. Nothing is written — the answer is a plan.

process.env.HYMNIX_LSP_TYPESCRIPT = "C:/Users/xiaoy/Desktop/Hymnix AI 1.4.0/lsp-server/node_modules/typescript-language-server/lib/cli.mjs";

const root = join(process.cwd(), ".hx-rename-fixture");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeFileSync(join(root, "math.ts"), "export function add(a: number, b: number) {\n  return a + b;\n}\n\nexport const first = add(1, 2);\nexport const second = add(3, 4);\n", "utf8");

// Line 1, character 17 is inside "add".
const answer = await runLspQuery({ root, operation: "rename", file: "math.ts", line: 1, character: 17, newName: "plus" });
console.log("RENAME " + JSON.stringify({
  ok: answer.ok,
  error: answer.error || "",
  count: answer.edits ? answer.edits.length : 0,
  files: answer.edits ? [...new Set(answer.edits.map((row) => row.file))] : [],
  lines: answer.edits ? answer.edits.map((row) => row.line) : [],
  sample: answer.edits ? answer.edits.slice(0, 3).map((row) => ({ old: row.oldText, next: row.newText })) : [],
}));

try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still held by the server */ }
