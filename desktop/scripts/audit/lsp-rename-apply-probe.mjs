import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import "../../src/main/agent-lsp.ts";

// Live probe for lsp.rename: a real language server computes the edits and the tool
// writes them across two files.

process.env.HYMNIX_LSP_TYPESCRIPT = resolve(process.cwd(), "..", "lsp-server", "node_modules/typescript-language-server/lib/cli.mjs");

const root = join(process.cwd(), ".hx-rename-apply");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
const math = join(root, "math.ts");
const use = join(root, "use.ts");
writeFileSync(math, "export function add(a: number, b: number) {\n  return a + b;\n}\n", "utf8");
writeFileSync(use, 'import { add } from "./math";\n\nexport const total = add(1, 2);\n', "utf8");
configureTools(root);

const result = await callLocalTool("lsp.rename", { file: "math.ts", line: 1, character: 17, newName: "plus" });
const after = {
  math: readFileSync(math, "utf8"),
  use: readFileSync(use, "utf8"),
};
console.log("RENAME_APPLY " + JSON.stringify({
  ok: result.ok,
  error: result.error || "",
  files: result.result ? result.result.files : 0,
  edits: result.result ? result.result.edits : 0,
  applied: result.result ? result.result.applied : [],
  mathRenamed: /export function plus\b/.test(after.math),
  useImports: /import \{ plus \}/.test(after.use),
  useCalls: /plus\(1, 2\)/.test(after.use),
  noAddLeft: !/\badd\b/.test(after.use),
}));

try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* held by the server */ }
