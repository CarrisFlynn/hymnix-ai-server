import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), 'hx-specs-'));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.waitForTimeout(1500);
  const info = await win.evaluate(async () => {
    const listed = await window.hymnix.tools.list();
    const names = (listed.tools || []).map((t) => t.name);
    return { raw: names.filter((n) => String(n).startsWith("schedule")), rawTotal: names.length, model: window.__hymnixDev.toolNames().filter((n) => String(n).startsWith("schedule")), modelTotal: window.__hymnixDev.toolNames().length };
  });
  console.log("SPECS " + JSON.stringify(info));
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}