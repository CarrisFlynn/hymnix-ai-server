import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runLspQuery } from "../../src/main/lsp.ts";

// Live probe for the rename plan across files: a real language server is asked to
// rename an exported symbol used in two files, and the plan must name both.

process.env.HYMNIX_LSP_TYPESCRIPT = resolve(process.cwd(), "..", "lsp-server", "node_modules/typescript-language-server/lib/cli.mjs");

const root = join(process.cwd(), ".hx-rename-fixture");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeFileSync(join(root, "math.ts"), "export function add(a: number, b: number) {\n  return a + b;\n}\n", "utf8");
writeFileSync(join(root, "use.ts"), 'import { add } from "./math";\n\nexport const total = add(1, 2);\nexport const second = add(3, 4);\n', "utf8");

const answer = await runLspQuery({ root, operation: "rename", file: "math.ts", line: 1, character: 17, newName: "plus" });
console.log("RENAME " + JSON.stringify({
  ok: answer.ok,
  error: answer.error || "",
  count: answer.edits ? answer.edits.length : 0,
  files: answer.edits ? [...new Set(answer.edits.map((row) => row.file))] : [],
  rows: answer.edits ? answer.edits.map((row) => row.file + ":" + row.line + " " + row.oldText + "->" + row.newText) : [],
}));

try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still held by the server */ }
