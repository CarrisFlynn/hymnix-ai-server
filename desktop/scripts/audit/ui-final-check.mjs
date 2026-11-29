import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-final-")), "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
const old = new Date(Date.now() - 86400000).toISOString();
const rows = [1,2,3].map(function (n) { return { id: "s"+n, name: "Session "+n, createdAt: old, updatedAt: old, count: 2, model: "qwen3:8b", draft: "", pinned: false, messages: [{role:"user",content:"m"+n},{role:"assistant",content:"r"+n}] }; });
await win.evaluate(function ([rows]) { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","en"); localStorage.setItem("hymnix.whatsNew","0.0.1"); localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify(rows)); }, [rows]);
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.setViewportSize({ width: 1440, height: 900 });
for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(500); }
console.log("DIALOG_GONE " + await win.evaluate(() => !document.querySelector(".whats-new")));

// 历史：看一眼不变时间
await win.evaluate(() => window.__hymnixDev.navigate("History"));
await win.waitForTimeout(700);
const before = await win.evaluate(() => document.querySelector('.conversation-row')?.innerText.replace(/\s+/g, ' '));
await win.evaluate(() => { const b = [...document.querySelectorAll(".conversation-open")].find((x) => /Session 1/.test(x.textContent || "")); if (b) b.click(); });
await win.waitForTimeout(900);
await win.evaluate(() => window.__hymnixDev.navigate("History"));
await win.waitForTimeout(700);
const after = await win.evaluate(() => document.querySelector('.conversation-row')?.innerText.replace(/\s+/g, ' '));
console.log("TIME_STABLE " + JSON.stringify({ before, after, same: before === after }));

// 右键删除
const box = await (await win.$('.conversation-row')).boundingBox();
await win.mouse.click(box.x + 100, box.y + box.height / 2, { button: "right" });
await win.waitForTimeout(400);
const menu = await win.evaluate(() => [...document.querySelectorAll(".history-menu button")].map((b) => b.textContent));
await win.evaluate(() => { const b = [...document.querySelectorAll(".history-menu button")].find((x) => /Delete conversation/i.test(x.textContent || "")); if (b) b.click(); });
await win.waitForTimeout(900);
console.log("DELETE " + JSON.stringify({ menu, rows: await win.evaluate(() => document.querySelectorAll(".conversation-row").length), stored: await win.evaluate(() => JSON.parse(localStorage.getItem("hymnix.chat.sessions.v2") || "[]").map((s) => s.name)) }));

// 滑条：打开模型面板，按住从 10% 拖到 95%，松手前读档位
await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
await win.waitForTimeout(500);
await win.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => /qwen|Local model|Medium|High|Low/i.test(x.textContent || "") && x.closest(".composer")); if (b) b.click(); });
await win.waitForTimeout(700);
const slider = await win.$('.effort-slider-wrap');
if (!slider) { console.log('SLIDER missing'); } else {
  const sb = await slider.boundingBox();
  await win.mouse.move(sb.x + sb.width * 0.1, sb.y + sb.height / 2);
  await win.mouse.down();
  await win.mouse.move(sb.x + sb.width * 0.5, sb.y + sb.height / 2, { steps: 8 });
  const mid = await win.evaluate(() => ({ level: document.querySelector('.mp-level')?.textContent, data: document.querySelector('.effort-slider-wrap')?.getAttribute('data-level'), color: getComputedStyle(document.querySelector('.mp-level')).color }));
  await win.mouse.move(sb.x + sb.width * 0.98, sb.y + sb.height / 2, { steps: 8 });
  const late = await win.evaluate(() => ({ level: document.querySelector('.mp-level')?.textContent, data: document.querySelector('.effort-slider-wrap')?.getAttribute('data-level') }));
  await win.screenshot({ path: resolve(cwd, '../docs/audit-1.4.0/effort-slider.png') });
  await win.mouse.up();
  console.log("SLIDER " + JSON.stringify({ mid, late }));
}
await app.close();