import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyRangeEdits } from "../../src/main/lsp.ts";

// The plan the applier refuses: two rows that fight over the same characters must come
// back as a report, not as a half-renamed file.

const root = join(process.cwd(), ".hx-rename-conflict");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeFileSync(join(root, "conflict.ts"), "add(1) + add(2)\n", "utf8");
const source = readFileSync(join(root, "conflict.ts"), "utf8");
const result = applyRangeEdits(source, [
  { line: 1, character: 1, endLine: 1, endCharacter: 4, newText: "plus" },
  { line: 1, character: 10, endLine: 1, endCharacter: 13, newText: "plus" },
  { line: 1, character: 2, endLine: 9, endCharacter: 2, newText: "X" }, // overlaps both
]);
console.log("CONFLICT " + JSON.stringify({ applied: result.applied, skipped: result.skipped, text: result.text }));
// Same reason as rename-strict: a held temp folder must not turn a correct answer red.
try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still held by the server */ }
