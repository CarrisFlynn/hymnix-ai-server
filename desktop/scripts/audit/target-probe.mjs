import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const cwd = resolve(process.cwd());
const profile = mkdtempSync(resolve(tmpdir(), 'hx-target-'));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome","1"); localStorage.setItem("hymnix.lang","zh"); localStorage.setItem("hymnix.reduceMotion","0"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  for (let i = 0; i < 60; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
  await win.evaluate(() => {
    const now = new Date().toISOString();
    const session = { id: "session-A", name: "A", createdAt: now, updatedAt: now, count: 2, model: "qwen3:8b", draft: "", pinned: false, messages: [{ role: "user", content: "hi" }, { role: "assistant", content: "hello" }] };
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([session]));
    localStorage.setItem("hymnix.chat.history", JSON.stringify([{ id: "session-A", name: "A", at: now, count: 2, model: "qwen3:8b", pinned: false }]));
    localStorage.setItem("hymnix.chat.saved", JSON.stringify(session));
  });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 60000 });
  for (let i = 0; i < 40; i += 1) { const b = await win.evaluate(() => window.hymnix.bootstrap()); if (b.ready) break; await win.waitForTimeout(400); }
  const out = await win.evaluate(async () => {
    const created = await window.hymnix.automation.create({ title: "固定会话", prompt: "ping", rule: { kind: "every", seconds: 3600 }, target: { kind: "new_once" } });
    const before = (await window.hymnix.automation.list()).tasks.find((t) => t.title === "固定会话");
    await window.hymnix.automation.runNow(created.task.id);
    await new Promise((r) => setTimeout(r, 1200));
    const after = (await window.hymnix.automation.list()).tasks.find((t) => t.title === "固定会话");
    const sessions = JSON.parse(localStorage.getItem("hymnix.chat.sessions.v2") || "[]").map((s) => s.id);
    return { boundBefore: before.target && before.target.sessionId || null, boundAfter: after.target && after.target.sessionId || null, sessions, current: JSON.parse(localStorage.getItem("hymnix.chat.saved") || "null")?.id || null };
  });
  const ok = Boolean(out.boundAfter) && out.boundAfter !== "session-A";
  console.log((ok ? "PASS" : "FAIL") + ": new_once binds the conversation it created, not the one that was open " + JSON.stringify(out));
  if (!ok) process.exitCode = 1;
} finally {
  await app.close();
  rmSync(profile, { recursive: true, force: true });
}