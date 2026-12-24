/** Context dashboard probe: composition, evolution, folded summary, and /context report. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const profile = mkdtempSync(resolve(tmpdir(), "hx-context-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.waitForTimeout(300);
  const now = new Date().toISOString();
  await win.evaluate(({ now }) => window.__hymnixDev.seedConversation([
    { role: "assistant", content: "更早的对话摘要", at: now, folded: true, foldedCount: 4 },
    { id: "ctx-u1", role: "user", content: "检查一下上下文用了多少", at: now },
    { role: "assistant", content: "现在上下文由系统提示词、工具定义和对话消息组成。", at: now },
  ]), { now });
  await win.evaluate(() => window.__hymnixDev.setChatTab("context"));
  await win.waitForTimeout(300);
  if (!(await win.locator(".context-bar").count())) problems.push("context bar missing");
  const summary = await win.locator(".context-summary").innerText().catch(() => "");
  if (!summary.includes("已用约") || !summary.includes("tokens")) problems.push("context summary missing: " + summary);
  const rows = await win.locator(".context-row").count();
  if (rows < 3) problems.push("context breakdown rows=" + rows);
  const entries = await win.locator(".context-entry").count();
  if (entries !== 3) problems.push("context evolution entries=" + entries);
  const panel = await win.locator(".tab-panel").innerText();
  if (!panel.includes("上下文占用") || !panel.includes("上下文演变") || !panel.includes("已折叠 1 条消息")) problems.push("context panel labels missing");
  // /context appends a readable report to the conversation.
  await win.evaluate(() => window.__hymnixDev.setChatTab("chat"));
  await win.waitForTimeout(200);
  const composer = win.locator(".composer textarea");
  await composer.fill("/context");
  await composer.press("Enter");
  await win.waitForTimeout(350);
  const last = await win.locator(".bubble.assistant .bubble-body").last().innerText().catch(() => "");
  if (!last.includes("上下文") || !last.includes("最近上下文") || !last.includes("已折叠 1 条消息")) problems.push("/context report missing content: " + last.slice(0, 240));
  if ((await composer.inputValue()) !== "") problems.push("/context left the command in the composer");
  const userBubbles = await win.locator(".bubble.user").count();
  if (userBubbles !== 1) problems.push("unexpected user bubbles " + userBubbles);
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: context probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: context composition, evolution, folding and /context report all work");
