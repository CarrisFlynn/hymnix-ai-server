/** Native rewind probe: real tool edit -> checkpoint -> dialog -> file restore + conversation trim. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";

const appPath = resolve(process.cwd());
const base = mkdtempSync(resolve(tmpdir(), "hx-rewind-probe-"));
const workspace = join(base, "workspace");
const profile = join(base, "profile");
mkdirSync(workspace, { recursive: true }); mkdirSync(profile, { recursive: true });
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, appPath], cwd: workspace, env });
const problems = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.waitForTimeout(350);
  const root = await win.evaluate(() => window.hymnix.workspace.current());
  const effective = String(root?.effective || root?.path || "");
  if (effective.toLowerCase() !== workspace.toLowerCase()) problems.push("workspace effective mismatch: " + effective + " vs " + workspace);
  const sessionId = await win.evaluate(() => window.__hymnixDev.sessionId());
  const begin = await win.evaluate(async ({ sessionId, workspace }) => window.hymnix.rewind.beginTurn({ sessionId, messageId: "probe-m1", workspace }), { sessionId, workspace });
  if (!begin?.ok) problems.push("beginTurn failed: " + JSON.stringify(begin));
  const write = await win.evaluate(async () => window.hymnix.tools.call({ requestId: "rewind-write-1", tool: "fs.write", args: { path: "probe.txt", content: "after" } }));
  if (!write?.ok) problems.push("fs.write failed: " + JSON.stringify(write));
  await win.evaluate(async (sessionId) => window.hymnix.rewind.endTurn(sessionId), sessionId);
  const now = new Date().toISOString();
  await win.evaluate(({ now }) => window.__hymnixDev.seedConversation([
    { id: "probe-m1", role: "user", content: "做一件事", at: now },
    { role: "assistant", content: "完成", at: now },
  ]), { now });
  await win.waitForTimeout(250);
  const rewindButton = win.locator(".bubble.user .bubble-actions button").filter({ hasText: "↶" }).first();
  if (!(await rewindButton.count())) problems.push("rewind button missing");
  else {
    await rewindButton.click();
    await win.waitForSelector(".rewind-dialog", { timeout: 5000 });
    const dialogText = await win.locator(".rewind-dialog").innerText();
    if (!dialogText.includes("回退到这条消息之前")) problems.push("dialog title missing");
    if (!dialogText.includes("probe.txt")) problems.push("preview does not list probe.txt: " + dialogText);
    if (!dialogText.includes("删除")) problems.push("preview does not mark new file for deletion");
    const confirm = win.locator(".rewind-dialog button").filter({ hasText: /回退并还原 1 个文件/ }).first();
    if (!(await confirm.count())) problems.push("restore-files button missing");
    else {
      await confirm.click();
      await win.waitForSelector(".rewind-dialog", { state: "detached", timeout: 5000 });
      await win.waitForTimeout(250);
      if (existsSync(join(workspace, "probe.txt"))) problems.push("probe.txt still exists after file restore");
      const userBubbles = await win.locator(".bubble.user").count();
      if (userBubbles !== 0) problems.push("conversation not rewound; user bubbles=" + userBubbles);
      const draft = await win.locator("textarea").first().inputValue();
      if (draft !== "做一件事") problems.push("prompt was not restored to composer: " + draft);
    }
  }
  // Second pass: conversation-only rewind and /rewind picker.
  await win.evaluate(({ now }) => window.__hymnixDev.seedConversation([
    { id: "probe-c1", role: "user", content: "第一轮", at: now },
    { role: "assistant", content: "答复一", at: now },
    { id: "probe-c2", role: "user", content: "第二轮", at: now },
    { role: "assistant", content: "答复二", at: now },
  ]), { now });
  await win.waitForTimeout(250);
  const second = win.locator(".bubble.user .bubble-actions button").filter({ hasText: "↶" }).nth(1);
  if (!(await second.count())) problems.push("second rewind button missing");
  else {
    await second.click();
    await win.waitForSelector(".rewind-dialog", { timeout: 5000 });
    const onlyTalk = win.locator(".rewind-dialog button").filter({ hasText: /^仅回退对话$/ }).first();
    if (!(await onlyTalk.count())) problems.push("conversation-only button missing");
    else {
      await onlyTalk.click();
      await win.waitForSelector(".rewind-dialog", { state: "detached", timeout: 5000 });
      await win.waitForTimeout(200);
      const userBubbles = await win.locator(".bubble.user").count();
      if (userBubbles !== 1) problems.push("conversation-only rewind left " + userBubbles + " user bubbles");
      const draft = await win.locator("textarea").first().inputValue();
      if (draft !== "第二轮") problems.push("second prompt not restored: " + draft);
    }
  }
  const composer = win.locator("textarea").first();
  await composer.fill("/rewind");
  await composer.press("Enter");
  await win.waitForTimeout(300);
  if (!(await win.locator(".rewind-picker").count())) problems.push("/rewind did not open the picker");
  else {
    const picks = await win.locator(".rewind-pick").count();
    if (picks !== 1) problems.push("picker count " + picks + " expected 1");
    await win.locator(".rewind-picker button").filter({ hasText: "取消" }).click();
    await win.waitForSelector(".rewind-picker", { state: "detached", timeout: 5000 });
  }
} finally { try { await app.close(); } catch {} rmSync(base, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: rewind probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: rewind restores files and conversation, and /rewind opens the picker");
