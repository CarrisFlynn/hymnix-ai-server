import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-align-")), "."], cwd, env });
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
const check = () => win.evaluate(() => {
  const thumb = document.querySelector(".effort-thumb").getBoundingClientRect();
  const level = document.querySelector(".effort-slider-wrap").getAttribute("data-level");
  const labels = [...document.querySelectorAll(".effort-stops button")].map((b) => { const r = b.getBoundingClientRect(); return { text: b.textContent, centre: Math.round((r.left + r.right) / 2) }; });
  const knobCentre = Math.round((thumb.left + thumb.right) / 2);
  return { level, knobCentre, labels };
});
const results = [];
for (const key of ['low', 'medium', 'high']) {
  await win.evaluate(([k]) => { const b = document.querySelector(`.effort-stops button[data-level="${k}"]`); if (b) b.click(); }, [key]);
  await win.waitForTimeout(250);
  const state = await check();
  const target = state.labels.find((l) => l.text.toLowerCase() === key);
  results.push({ key, level: state.level, knob: state.knobCentre, label: target ? target.centre : null, delta: target ? Math.abs(state.knobCentre - target.centre) : null });
}
console.log("ALIGN " + JSON.stringify(results));
console.log("LABELS " + JSON.stringify((await check()).labels.map((l) => l.text)));
await app.close();