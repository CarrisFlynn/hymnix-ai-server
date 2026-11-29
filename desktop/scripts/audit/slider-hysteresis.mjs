import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-hyst-")), "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","en"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.setViewportSize({ width: 1440, height: 900 });
for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(500); }
await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
await win.waitForTimeout(600);
await win.click(".cb-chip.model");
await win.waitForTimeout(600);
const box = await (await win.$('.effort-slider-wrap')).boundingBox();
const at = (ratio) => box.x + 14 + (box.width - 28) * ratio;
const level = () => win.evaluate(() => document.querySelector('.effort-slider-wrap')?.getAttribute('data-level'));
await win.mouse.move(at(0.05), box.y + box.height / 2);
await win.mouse.down();
const trace = [];
for (const r of [0.05, 0.2, 0.3, 0.36, 0.42, 0.5, 0.3, 0.2, 0.1, 0.6, 0.9]) {
  await win.mouse.move(at(r), box.y + box.height / 2, { steps: 2 });
  await win.waitForTimeout(120);
  trace.push({ r, level: await level() });
}
await win.mouse.up();
console.log("TRACE " + JSON.stringify(trace));
await app.close();