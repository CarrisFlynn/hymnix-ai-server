import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), 'hx-pin-'));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  // 预置一条真实会话：有消息、未置顶
  await win.evaluate(() => {
    const now = new Date().toISOString();
    const session = { id: "session-P", name: "Pin race", createdAt: now, updatedAt: now, count: 2, model: "qwen3:8b", draft: "", pinned: false, messages: [{ role: "user", content: "seed" }, { role: "assistant", content: "ok" }] };
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([session]));
    localStorage.setItem("hymnix.chat.history", JSON.stringify([{ id: "session-P", name: "Pin race", at: now, count: 2, model: "qwen3:8b", pinned: false }]));
    localStorage.setItem("hymnix.chat.saved", JSON.stringify(session));
    localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","zh"); localStorage.setItem("hymnix.reduceMotion","0");
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
  await win.evaluate(() => window.__hymnixDev.navigate("Chat"));
  await win.waitForTimeout(500);
  const composer = await win.$("textarea.composer-input, textarea");
  if (!composer) throw new Error('no composer');
  // 复现窗口：打字（排上 350ms 自动保存），立刻置顶
  await composer.fill("half-typed");
  await win.waitForTimeout(50);
  await win.click('button[aria-label="对话操作"], button[aria-label="Conversation actions"]');
  await win.waitForTimeout(100);
  const items = await win.$$eval('[role="menuitem"]', (nodes) => nodes.map((n) => n.textContent || ""));
  const index = items.findIndex((text) => /置顶|Pin/.test(text));
  if (index < 0) throw new Error('no pin item: ' + JSON.stringify(items));
  await win.click(`[role="menuitem"]:nth-of-type(${index + 1})`);
  await win.waitForTimeout(1100);
  const row = await win.evaluate(() => JSON.parse(localStorage.getItem("hymnix.chat.sessions.v2") || "[]").find((s) => s.id === "session-P"));
  const ok = Boolean(row && row.pinned === true) && row.count === 2;
  console.log((ok ? "PASS" : "FAIL") + ": a pin survives the pending auto-save " + JSON.stringify(row && { pinned: row.pinned, count: row.count }));
  if (!ok) process.exitCode = 1;
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}