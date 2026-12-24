/** Sidechat todo probe: todo_write is available in side chat and writes a separate persisted plan. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const profile = mkdtempSync(resolve(tmpdir(), "hx-sidechat-todo-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload(); await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 }); await win.waitForTimeout(350);
  const now = new Date().toISOString();
  await win.evaluate(({ now }) => window.__hymnixDev.seedConversation([{ id: "main-u1", role: "user", content: "主会话", at: now }, { role: "assistant", content: "好的", at: now }]), { now });
  await win.waitForTimeout(250);
  const mainId = await win.evaluate(() => window.__hymnixDev.sessionId());
  await win.evaluate(async () => await window.__hymnixDev.runTool("todo_write", { todos: [{ content: "Main step", status: "pending" }] }));
  await win.waitForTimeout(200);
  const mainBefore = await win.evaluate((id) => JSON.parse(localStorage.getItem("hymnix.plan.v1") || "{}")[id], mainId);
  if (!mainBefore || !(mainBefore.steps || []).some((s) => s.intent === "Main step")) problems.push("main plan seed failed");
  const names = await win.evaluate(() => window.__hymnixDev.sideToolNames());
  if (!names.includes("todo_write")) problems.push("todo_write missing from sidechat specs");
  if (!names.includes("ask_user_question")) problems.push("ask_user_question missing from sidechat specs");
  await win.locator(".side-chat-launch").first().click();
  await win.waitForSelector(".side-chat-body", { timeout: 5000 }); await win.waitForTimeout(200);
  await win.evaluate(() => window.__hymnixDev.mockSideTurns([
    { text: "记计划", calls: [{ id: "call-side-todo", name: "todo_write", arguments: JSON.stringify({ todos: [{ content: "Side step", status: "in_progress" }] }) }] },
    { text: "分聊计划完成" },
  ]));
  const sideComposer = win.locator(".side-composer textarea");
  await sideComposer.fill("给分聊列计划"); await sideComposer.press("Enter");
  await win.waitForFunction(() => [...document.querySelectorAll(".side-bubble.assistant")].some((n) => (n.textContent || "").includes("分聊计划完成")), null, { timeout: 12000 }).catch(() => problems.push("sidechat todo turn did not finish"));
  await win.waitForTimeout(200);
  const state = await win.evaluate((id) => {
    const side = JSON.parse(localStorage.getItem("hymnix.sidechats.v1") || "[]")[0];
    const plans = JSON.parse(localStorage.getItem("hymnix.plan.v1") || "{}");
    return { sideId: side?.id || "", sidePlan: side ? plans["side-" + side.id] : null, mainPlan: plans[id] };
  }, mainId);
  if (!state.sideId) problems.push("sidechat id missing");
  else if (!state.sidePlan || !(state.sidePlan.steps || []).some((s) => s.intent === "Side step")) problems.push("side plan missing Side step: " + JSON.stringify(state.sidePlan));
  if (!state.mainPlan || (state.mainPlan.steps || []).some((s) => s.intent === "Side step")) problems.push("main plan polluted by sidechat todo_write");
  if (!(state.mainPlan?.steps || []).some((s) => s.intent === "Main step")) problems.push("main plan lost Main step");
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: sidechat todo probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: sidechat todo_write keeps its own persisted plan and never touches the main plan");
