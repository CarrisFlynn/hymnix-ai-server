import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-smooth-")), "."], cwd, env });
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
await win.mouse.move(box.x + 10, box.y + box.height / 2);
await win.mouse.down();
const samples = [];
for (let step = 0; step <= 10; step += 1) {
  const x = box.x + 14 + (box.width - 28) * (step / 10);
  await win.mouse.move(x, box.y + box.height / 2);
  await win.waitForTimeout(70);
  const width = await win.evaluate(() => parseFloat((document.querySelector('.effort-fill')?.style.width || '0')));
  const dragging = await win.evaluate(() => document.querySelector('.effort-slider-wrap')?.getAttribute('data-dragging'));
  samples.push({ step, width: Math.round(width * 10) / 10, dragging });
}
await win.mouse.up();
await win.waitForTimeout(200);
const after = await win.evaluate(() => parseFloat((document.querySelector('.effort-fill')?.style.width || '0')));
console.log("SAMPLES " + JSON.stringify(samples));
console.log("AFTER_RELEASE " + Math.round(after * 10) / 10);
await app.close();