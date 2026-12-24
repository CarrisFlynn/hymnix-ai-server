/** Sidechat goal probe: goal.write in a side chat persists under side-<id>, leaving the main goal untouched. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const profile = mkdtempSync(resolve(tmpdir(), "hx-sidechat-goal-probe-"));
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
  await win.evaluate(async () => await window.__hymnixDev.runTool("goal.write", { objective: "Main goal", maxRounds: 3 }));
  await win.waitForTimeout(250);
  const mainGoal = await win.evaluate((id) => JSON.parse(localStorage.getItem("hymnix.goals.v1") || "{}")[id], mainId);
  if (mainGoal?.objective !== "Main goal") problems.push("main goal seed failed: " + JSON.stringify(mainGoal));
  const names = await win.evaluate(() => window.__hymnixDev.sideToolNames());
  if (!names.includes("goal.write")) problems.push("goal.write missing from sidechat specs");
  if (!names.includes("ask_user_question")) problems.push("ask_user_question missing from sidechat specs");
  await win.locator(".side-chat-launch").first().click();
  await win.waitForSelector(".side-chat-body", { timeout: 5000 }); await win.waitForTimeout(200);
  await win.evaluate(() => window.__hymnixDev.mockSideTurns([
    { text: "记目标", calls: [{ id: "call-side-goal", name: "goal.write", arguments: JSON.stringify({ objective: "Side goal", maxRounds: 2 }) }] },
    { text: "分聊目标完成" },
  ]));
  const sideComposer = win.locator(".side-composer textarea");
  await sideComposer.fill("给分聊定目标"); await sideComposer.press("Enter");
  await win.waitForFunction(() => [...document.querySelectorAll(".side-bubble.assistant")].some((n) => (n.textContent || "").includes("分聊目标完成")), null, { timeout: 12000 }).catch(() => problems.push("sidechat goal turn did not finish"));
  await win.waitForTimeout(200);
  const state = await win.evaluate((id) => {
    const side = JSON.parse(localStorage.getItem("hymnix.sidechats.v1") || "[]")[0];
    const goals = JSON.parse(localStorage.getItem("hymnix.goals.v1") || "{}");
    return { sideId: side?.id || "", sideGoal: side ? goals["side-" + side.id] : null, mainGoal: goals[id] };
  }, mainId);
  if (!state.sideId) problems.push("sidechat id missing");
  else if (state.sideGoal?.objective !== "Side goal" || state.sideGoal?.maxRounds !== 2) problems.push("side goal wrong: " + JSON.stringify(state.sideGoal));
  if (state.mainGoal?.objective !== "Main goal") problems.push("main goal polluted: " + JSON.stringify(state.mainGoal));
  const readMain = JSON.parse(await win.evaluate(async () => await window.__hymnixDev.runTool("goal.read", {})));
  if (readMain?.goal?.objective !== "Main goal") problems.push("main goal.read changed: " + JSON.stringify(readMain));
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: sidechat goal probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: sidechat goal.write persists under side-<id> and leaves the main goal untouched");
