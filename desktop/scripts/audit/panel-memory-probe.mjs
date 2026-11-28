import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for panel memory: the subagents list stays expanded and the panel
// comes back at the same scroll position after a reload.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-panel-memory" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }

const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });
// Eight subagents so the "show the other N" toggle exists.
await win.evaluate(() => {
  const agents = {};
  for (let index = 0; index < 8; index += 1) {
    agents["agent-" + index] = { name: "agent-" + index, parent: "", system: "", messages: [{ role: "user", content: "task " + index }], updatedAt: Date.now() - index * 1000 };
  }
  localStorage.setItem("hymnix.agents.v1", JSON.stringify(agents));
});
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(1000);

await win.evaluate(() => document.querySelector('[data-session-panel-toggle="true"]')?.click());
await win.waitForTimeout(800);
const before = await win.evaluate(() => ({
  rows: document.querySelectorAll(".session-section .subagent-row").length,
  button: [...document.querySelectorAll(".session-section .link-button")].some((el) => /show the other/i.test(el.textContent || "")),
}));
await win.evaluate(() => { const button = [...document.querySelectorAll(".session-section .link-button")].find((el) => /show the other/i.test(el.textContent || "")); button?.click(); });
await win.waitForTimeout(400);
const expanded = await win.evaluate(() => ({
  rows: document.querySelectorAll(".session-section .subagent-row").length,
  stored: localStorage.getItem("hymnix.panel.subagents.v1"),
}));
await win.evaluate(() => { const body = document.querySelector(".session-panel-body"); if (body) body.scrollTop = 120; });
await win.waitForTimeout(600);
const storedScroll = await win.evaluate(() => localStorage.getItem("hymnix.panel.scroll.v1"));

await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(900);
await win.evaluate(() => document.querySelector('[data-session-panel-toggle="true"]')?.click());
await win.waitForTimeout(800);
const after = await win.evaluate(() => ({
  rows: document.querySelectorAll(".session-section .subagent-row").length,
  scrollTop: Math.round(document.querySelector(".session-panel-body")?.scrollTop || 0),
}));
console.log("PANEL_MEMORY " + JSON.stringify({ before, expanded, storedScroll, after }));

await app.close();
