/** Sidechat present probe: present stores deliverables on the sidechat record and never touches main deliverables. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync, unlinkSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const profile = mkdtempSync(resolve(tmpdir(), "hx-sidechat-present-probe-"));
const env = { ...process.env, HYMNIX_PROBE_WORKSPACE: resolve(process.cwd()) }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = []; let sideFile = "", mainFile = "";
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload(); await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 }); await win.waitForTimeout(350);
  const root = await win.evaluate(() => window.hymnix.workspace.current());
  const base = String(root?.effective || root?.path || process.cwd());
  sideFile = resolve(base, "sidechat-present-probe.txt"); mainFile = resolve(base, "main-present-probe.txt");
  writeFileSync(sideFile, "side artifact"); writeFileSync(mainFile, "main artifact");
  const now = new Date().toISOString();
  await win.evaluate(({ now }) => window.__hymnixDev.seedConversation([{ id: "main-u1", role: "user", content: "主会话", at: now }, { role: "assistant", content: "好的", at: now }]), { now });
  await win.waitForTimeout(200);
  await win.evaluate(async () => await window.__hymnixDev.runTool("present", { files: [{ path: "main-present-probe.txt", description: "主产物" }] }));
  await win.waitForTimeout(200);
  const mainBefore = await win.locator(".chat-main .deliverable-strip").last().innerText().catch(() => "");
  if (!mainBefore.includes("main-present-probe.txt")) problems.push("main deliverables seed failed: " + mainBefore.slice(0, 100));
  const names = await win.evaluate(() => window.__hymnixDev.sideToolNames());
  if (!names.includes("present")) problems.push("present missing from sidechat specs");
  if (!names.includes("ask_user_question")) problems.push("ask_user_question missing from sidechat specs");
  await win.locator(".side-chat-launch").first().click();
  await win.waitForSelector(".side-chat-body", { timeout: 5000 }); await win.waitForTimeout(200);
  await win.evaluate(() => window.__hymnixDev.mockSideTurns([
    { text: "登记交付物", calls: [{ id: "call-side-present", name: "present", arguments: JSON.stringify({ files: [{ path: "sidechat-present-probe.txt", description: "分聊产物" }] }) }] },
    { text: "分聊交付完成" },
  ]));
  const sideComposer = win.locator(".side-composer textarea");
  await sideComposer.fill("把结果列出来"); await sideComposer.press("Enter");
  await win.waitForFunction(() => [...document.querySelectorAll(".side-bubble.assistant")].some((n) => (n.textContent || "").includes("分聊交付完成")), null, { timeout: 12000 }).catch(() => problems.push("sidechat present turn did not finish"));
  await win.waitForSelector(".side-deliverables", { timeout: 5000 }).catch(() => problems.push("side deliverables strip missing"));
  const sideText = await win.locator(".side-deliverables").innerText().catch(() => "");
  if (!sideText.includes("sidechat-present-probe.txt")) problems.push("side deliverables strip wrong: " + sideText.slice(0, 120));
  const stored = await win.evaluate(() => JSON.parse(localStorage.getItem("hymnix.sidechats.v1") || "[]")[0]?.deliverables || []);
  if (!stored.some((row) => String(row.path).includes("sidechat-present-probe.txt"))) problems.push("side deliverables not persisted: " + JSON.stringify(stored));
  const mainAfter = await win.locator(".chat-main .deliverable-strip").last().innerText().catch(() => "");
  if (!mainAfter.includes("main-present-probe.txt") || mainAfter.includes("sidechat-present-probe.txt")) problems.push("main deliverables polluted: " + mainAfter.slice(0, 120));
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); for (const f of [sideFile, mainFile]) if (f && existsSync(f)) { try { unlinkSync(f); } catch {} } }
if (problems.length) { console.log("FAIL: sidechat present probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: sidechat present stores its own deliverables and leaves main deliverables untouched");
