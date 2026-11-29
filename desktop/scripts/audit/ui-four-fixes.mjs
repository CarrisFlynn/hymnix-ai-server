import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + mkdtempSync(resolve(tmpdir(), "hx-ui-")), "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
// 会话预置：一条旧时间戳的对话
const now = new Date().toISOString();
const old = new Date(Date.now() - 86400000).toISOString();
await win.evaluate(([now, old]) => {
  localStorage.setItem("hymnix.welcome", "1");
  localStorage.setItem("hymnix.lang", "en");
  localStorage.setItem("hymnix.whatsNew", "0.0.1");
  localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
    { id: "sess-old", name: "An old conversation", createdAt: old, updatedAt: old, count: 2, model: "qwen3:8b", draft: "", pinned: false,
      messages: [{ role: "user", content: "hello" }, { role: "assistant", content: "hi there" }] },
    { id: "sess-two", name: "Another one", createdAt: old, updatedAt: old, count: 2, model: "qwen3:8b", draft: "", pinned: false,
      messages: [{ role: "user", content: "second" }, { role: "assistant", content: "reply" }] },
  ]));
}, [now, old]);
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
await win.setViewportSize({ width: 1440, height: 900 });
for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(500); }

console.log("WHATS_NEW_PRESENT " + await win.evaluate(() => Boolean(document.querySelector(".whats-new"))));

// 历史：打开一条，再回来，时间戳不能变
await win.evaluate(() => window.__hymnixDev.navigate("History"));
await win.waitForTimeout(900);
const before = await win.evaluate(() => [...document.querySelectorAll('.conversation-row')].map((r) => r.innerText.replace(/\s+/g, " ").slice(0, 80)));
await win.evaluate(() => { const b = [...document.querySelectorAll(".conversation-open")].find((x) => /An old conversation/.test(x.textContent || "")); b?.click(); });
await win.waitForTimeout(1200);
await win.evaluate(() => window.__hymnixDev.navigate("History"));
await win.waitForTimeout(900);
const after = await win.evaluate(() => [...document.querySelectorAll('.conversation-row')].map((r) => r.innerText.replace(/\s+/g, " ").slice(0, 80)));
console.log("TIME_UNCHANGED " + JSON.stringify({ before, after, same: JSON.stringify(before) === JSON.stringify(after) }));

// 右键菜单 → 删除
const row = await win.$('.conversation-row');
const box = await row.boundingBox();
await win.mouse.click(box.x + 120, box.y + box.height / 2, { button: "right" });
await win.waitForTimeout(400);
const menu = await win.evaluate(() => { const m = document.querySelector(".history-menu"); return m ? [...m.querySelectorAll("button")].map((b) => b.textContent) : null; });
console.log("CONTEXT_MENU " + JSON.stringify(menu));
await win.evaluate(() => { const b = [...document.querySelectorAll(".history-menu button")].find((x) => /Delete conversation/i.test(x.textContent || "")); b?.click(); });
await win.waitForTimeout(800);
const rows = await win.evaluate(() => document.querySelectorAll(".conversation-row").length);
console.log("ROWS_AFTER_DELETE " + rows);
await app.close();