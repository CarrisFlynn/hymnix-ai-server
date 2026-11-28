import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for folding a panel section: collapse Environment, reload, and it
// must still be folded; unfold it and the rows come back.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-panel-fold" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(900);

const openPanel = () => win.evaluate(() => document.querySelector('[data-session-panel-toggle="true"]')?.click());
await openPanel();
await win.waitForTimeout(700);

const before = await win.evaluate(() => ({
  workingFolder: (document.querySelector(".session-panel")?.innerText || "").includes("Working folder"),
  folds: document.querySelectorAll(".section-fold").length,
}));
const clicked = await win.evaluate(() => {
  const section = [...document.querySelectorAll(".session-section")].find((el) => (el.textContent || "").includes("Environment"));
  const button = section?.querySelector(".section-fold");
  button?.click();
  return Boolean(button);
});
await win.waitForTimeout(400);
const folded = await win.evaluate(() => ({
  workingFolder: (document.querySelector(".session-panel")?.innerText || "").includes("Working folder"),
  stored: localStorage.getItem("hymnix.panel.collapsed.v1"),
}));

await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(600);
await openPanel();
await win.waitForTimeout(700);
const afterReload = await win.evaluate(() => ({
  workingFolder: (document.querySelector(".session-panel")?.innerText || "").includes("Working folder"),
}));
await win.evaluate(() => {
  const section = [...document.querySelectorAll(".session-section")].find((el) => (el.textContent || "").includes("Environment"));
  section?.querySelector(".section-fold")?.click();
});
await win.waitForTimeout(400);
const unfolded = await win.evaluate(() => ({
  workingFolder: (document.querySelector(".session-panel")?.innerText || "").includes("Working folder"),
}));
console.log("PANEL_FOLD " + JSON.stringify({ before, clicked, folded, afterReload, unfolded }));

await app.close();
