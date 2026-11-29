import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const file = resolve(cwd, ".hx-rename-sample.ts");
writeFileSync(file, "export const plainName = 1;\nexport const other = plainName + 1;\n");
console.log("FIXTURE " + file);
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-rn-")), "."], cwd, env });
const win = await app.firstWindow();
// This probe drives the renderer's own tool entry, which only a development build
// exposes. A production dist is a skip, not a hang: say so and leave.
try {
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 20000 });
} catch {
  console.log("RENAME_UI " + JSON.stringify({ skipped: true, reason: "no dev hook (build with pnpm build:dev)" }));
  await app.close();
  process.exit(0);
}
await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.whatsNew", window.__hymnixDev.version); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
for (let i = 0; i < 80; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(500); }
// 和模型调用的是同一个入口
const raw = await win.evaluate(async ([f]) => window.__hymnixDev.runTool("lsp", { operation: "rename", file: ".hx-rename-sample.ts", line: 1, character: 14, newName: "renamedName" }), [file]);
const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
const edits = parsed.edits || [];
const nonEmpty = edits.filter((e) => String(e.newText || "").length > 0);
console.log("RENAME_UI " + JSON.stringify({ ok: parsed.ok, edits: edits.length, nonEmpty: nonEmpty.length, sample: nonEmpty[0] ? { from: nonEmpty[0].oldText, to: nonEmpty[0].newText } : null, error: parsed.error || null }));
await app.close();
import("node:fs").then(({ rmSync }) => rmSync(file, { force: true }));