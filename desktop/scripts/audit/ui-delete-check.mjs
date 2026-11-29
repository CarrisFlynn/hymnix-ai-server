import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-del-")), "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
const old = new Date(Date.now() - 86400000).toISOString();
const rows = [1, 2, 3].map(function (n) {
  return { id: "s" + n, name: "Session " + n, createdAt: old, updatedAt: old, count: 2, model: "qwen3:8b", draft: "", pinned: false,
    messages: [{ role: "user", content: "m" + n }, { role: "assistant", content: "r" + n }] };
});
await win.evaluate(function ([rows]) {
  localStorage.setItem("hymnix.welcome", "1");
  localStorage.setItem("hymnix.lang", "en");
  localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify(rows));
}, [rows]);
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.setViewportSize({ width: 1440, height: 900 });
for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(500); }
await win.evaluate(() => window.__hymnixDev.navigate("History"));
await win.waitForTimeout(900);
console.log("ROWS_BEFORE " + await win.evaluate(() => document.querySelectorAll(".conversation-row").length));
const box = await (await win.$('.conversation-row')).boundingBox();
await win.mouse.click(box.x + 120, box.y + box.height / 2, { button: "right" });
await win.waitForTimeout(400);
await win.evaluate(() => { const b = [...document.querySelectorAll(".history-menu button")].find((x) => /Delete conversation/i.test(x.textContent || "")); if (b) b.click(); });
await win.waitForTimeout(900);
console.log("ROWS_AFTER " + await win.evaluate(() => document.querySelectorAll(".conversation-row").length));
console.log("PAGE " + JSON.stringify(await win.evaluate(() => ({ head: (document.querySelector(".page-head h2") || {}).textContent || "", empty: (document.querySelector(".empty-state") || {}).innerText || "", rows: document.querySelectorAll(".conversation-row").length, listRows: document.querySelectorAll(".list-row").length, body: document.body.innerText.slice(0, 200) }))));
console.log("STORED " + JSON.stringify(await win.evaluate(() => JSON.parse(localStorage.getItem("hymnix.chat.sessions.v2") || "[]").map((s) => s.name))));
await app.close();