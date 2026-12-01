import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { callLocalTool, configureTools } from "../../src/main/agent-tools.ts";
import "../../src/main/agent-lsp.ts";

process.env.HYMNIX_LSP_TYPESCRIPT = resolve(process.cwd(), "..", "lsp-server", "node_modules/typescript-language-server/lib/cli.mjs");

const root = join(process.cwd(), ".hx-rename-strict");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
const math = join(root, "math.ts");
const use = join(root, "use.ts");
writeFileSync(math, "export function add(a: number, b: number) {\n  return a + b;\n}\n", "utf8");
writeFileSync(use, 'import { add } from "./math";\n\nexport const total = add(1, 2);\n', "utf8");
configureTools(root);

// A clean plan goes through as before.
const clean = await callLocalTool("lsp.rename", { file: "math.ts", line: 1, character: 17, newName: "plus" });
const afterClean = { math: readFileSync(math, "utf8"), use: readFileSync(use, "utf8") };

console.log("STRICT " + JSON.stringify({
  cleanOk: clean.ok,
  files: clean.result ? clean.result.files : 0,
  mathRenamed: /export function plus\b/.test(afterClean.math),
  useRenamed: /import \{ plus \}/.test(afterClean.use) && /plus\(1, 2\)/.test(afterClean.use),
  partialFlag: clean.result ? Boolean(clean.result.partial) : null,
}));

// Cleanup runs after the result is printed, so it must not decide the exit code: on
// Windows the language server can still hold the folder for a moment, and a probe that
// answered correctly must not be reported as failed because a temp dir was busy.
try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still held by the server */ }
