/** Sidechat ask probe: ask_user_question opens the shared modal, keeps the sidechat panel, and resumes the side loop. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const profile = mkdtempSync(resolve(tmpdir(), "hx-sidechat-ask-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload(); await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 }); await win.waitForTimeout(350);
  const names = await win.evaluate(() => window.__hymnixDev.sideToolNames());
  if (!names.includes("ask_user_question")) problems.push("ask_user_question missing from sidechat specs");
  await win.locator(".side-chat-launch").first().click();
  await win.waitForSelector(".side-chat-body", { timeout: 5000 }); await win.waitForTimeout(200);
  await win.evaluate(() => window.__hymnixDev.mockSideTurns([
    { text: "需要你确认", calls: [{ id: "call-side-ask", name: "ask_user_question", arguments: JSON.stringify({ questions: [{ question: "选哪个方案？", header: "方案", options: [{ label: "方案A" }, { label: "方案B" }] }], timeout_s: 30 }) }] },
    { text: "分聊提问完成" },
  ]));
  const sideComposer = win.locator(".side-composer textarea");
  await sideComposer.fill("问我一个问题"); await sideComposer.press("Enter");
  await win.waitForSelector(".ask-dialog", { timeout: 10000 }).catch(() => problems.push("ask dialog did not open"));
  const askText = await win.locator(".ask-dialog").innerText().catch(() => "");
  if (!askText.includes("选哪个方案？")) problems.push("ask dialog question missing: " + askText.slice(0, 120));
  await win.locator(".ask-option").filter({ hasText: "方案A" }).first().click().catch(() => problems.push("option click failed"));
  await win.locator(".ask-dialog .btn.primary").click().catch(() => problems.push("send answer click failed"));
  await win.waitForFunction(() => [...document.querySelectorAll(".side-bubble.assistant")].some((n) => (n.textContent || "").includes("分聊提问完成")), null, { timeout: 12000 }).catch(() => problems.push("sidechat ask turn did not finish"));
  if ((await win.locator(".side-chat-body").count()) !== 1) problems.push("sidechat panel closed after answering");
  if ((await win.locator(".ask-dialog").count()) !== 0) problems.push("ask dialog stayed open after answering");
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: sidechat ask probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: sidechat ask_user_question opens the modal, keeps the panel, and resumes after answering");
