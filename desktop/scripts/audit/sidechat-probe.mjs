/** Side chat probe: /side fork, independent completion, panel list, persistence and shortcut. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const profile = mkdtempSync(resolve(tmpdir(), "hx-sidechat-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const sideSessionsStable = (current, before) => current === before;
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
    { id: "main-u1", role: "user", content: "主会话的问题", at: now },
    { role: "assistant", content: "主会话的回答", at: now },
  ]), { now });
  await win.waitForTimeout(650);
  const sessionsBefore = await win.locator(".side-session").count();
  const composer = win.locator(".composer textarea");
  await composer.fill("/side");
  await composer.press("Enter");
  await win.waitForSelector(".side-chat-body", { timeout: 5000 });
  await win.waitForTimeout(200);
  const title = await win.locator(".side-chat-title").innerText().catch(() => "");
  if (title !== "分聊 1") problems.push("side chat title=" + title);
  const initialBubbles = await win.locator(".side-bubble").count();
  if (initialBubbles !== 2) problems.push("forked side bubbles=" + initialBubbles);
  const sideStore = await win.evaluate(() => JSON.parse(localStorage.getItem("hymnix.sidechats.v1") || "[]"));
  if (!Array.isArray(sideStore) || sideStore.length !== 1 || !String(sideStore[0]?.id || "").startsWith("side-")) problems.push("side chat was not persisted");
  if ((await win.locator(".side-session").count()) !== sessionsBefore) problems.push("side chat leaked into the left sidebar");
  await win.evaluate(() => window.__hymnixDev.mockSideComplete("这是分聊回复"));
  const sideComposer = win.locator(".side-composer textarea");
  await sideComposer.fill("分聊问题");
  await sideComposer.press("Enter");
  await win.waitForFunction(() => [...document.querySelectorAll(".side-bubble.assistant")].some((node) => (node.textContent || "").includes("这是分聊回复")), null, { timeout: 8000 });
  const sideText = await win.locator(".side-chat-messages").innerText();
  if (!sideText.includes("分聊问题") || !sideText.includes("这是分聊回复")) problems.push("side conversation missing messages");
  if ((await win.locator(".side-bubble").count()) !== 4) problems.push("side bubble count after reply=" + await win.locator(".side-bubble").count());
  if ((await win.locator(".bubble.user").count()) !== 1 || (await win.locator(".bubble.assistant").count()) !== 1) problems.push("main conversation changed while side chat replied");
  const mainText = await win.locator(".chat-viewport").innerText().catch(() => "");
  if (mainText.includes("这是分聊回复")) problems.push("side reply leaked into main conversation");
  await win.waitForTimeout(350);
  await win.locator('.session-panel-head button[aria-label="返回会话面板"]').click();
  await win.waitForSelector(".sidechat-section", { timeout: 5000 });
  if ((await win.locator(".sidechat-row").count()) !== 1) problems.push("side chat list row missing");
  const rowText = await win.locator(".sidechat-open").first().innerText().catch(() => "");
  if (!rowText.includes("分聊 1")) problems.push("sidechat row label=" + rowText);
  // Reload: parent conversation is auto-saved; side chat must still be listed and keep messages.
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.waitForTimeout(500);
  if (!(await win.locator(".side-session").count())) problems.push("parent conversation missing after reload");
  else { await win.locator(".side-session").first().click(); await win.waitForTimeout(300); }
  const toggle = win.locator('.chat-head-actions [data-session-panel-toggle="true"]');
  if (!(await win.locator(".session-panel").count())) await toggle.click();
  await win.waitForSelector(".sidechat-section", { timeout: 5000 });
  await win.waitForTimeout(200);
  const rowsAfter = await win.locator(".sidechat-row").count();
  if (rowsAfter !== 1) problems.push("side chat rows after reload=" + rowsAfter);
  else {
    await win.locator(".sidechat-open").first().click();
    await win.waitForSelector(".side-chat-body", { timeout: 5000 });
    await win.waitForTimeout(200);
    const bubbles = await win.locator(".side-bubble").count();
    if (bubbles !== 4) problems.push("side bubbles after reload=" + bubbles);
    const persisted = await win.locator(".side-chat-messages").innerText();
    if (!persisted.includes("这是分聊回复")) problems.push("side reply missing after reload");
  }
  // Shortcut Ctrl+Alt+S creates a second side chat from the main conversation.
  await win.keyboard.press("Control+Alt+S");
  await win.waitForTimeout(350);
  const title2 = await win.locator(".side-chat-title").innerText().catch(() => "");
  if (title2 !== "分聊 2") problems.push("shortcut did not create side chat 2: " + title2);
  const stored2 = await win.evaluate(() => JSON.parse(localStorage.getItem("hymnix.sidechats.v1") || "[]").length);
  if (stored2 !== 2) problems.push("side chat store length after shortcut=" + stored2);
  // Tool-enabled agent loop: a scripted tool call runs through the shared executor and feeds a second round.
  await win.evaluate(() => window.__hymnixDev.mockSideTurns([
    { text: "先确认可用技能", calls: [{ id: "call-side-1", name: "skill.list", arguments: "{}" }] },
    { text: "工具轮完成，已拿到技能列表。" },
  ]));
  const toolComposer = win.locator(".side-composer textarea");
  await toolComposer.fill("用工具确认技能"); await toolComposer.press("Enter");
  await win.waitForFunction(() => [...document.querySelectorAll(".side-bubble.assistant")].some((node) => (node.textContent || "").includes("工具轮完成")), null, { timeout: 10000 });
  const toolSideText = await win.locator(".side-chat-messages").innerText();
  if (!toolSideText.includes("先确认可用技能") || !toolSideText.includes("工具轮完成")) problems.push("side tool-loop transcript incomplete");
  const wireStore = await win.evaluate(() => JSON.parse(localStorage.getItem("hymnix.sidechats.v1") || "[]"));
  if (wireStore.length !== 2) problems.push("side tool loop changed chat count");
  if (!sideSessionsStable(await win.locator(".side-session").count(), sessionsBefore)) problems.push("side tool loop changed left sidebar sessions");
  // Selected-text action creates a third side chat and pre-fills a quote.
  await win.evaluate(() => {
    const nodes = [...document.querySelectorAll(".chat-viewport p")];
    const target = nodes.find((node) => (node.textContent || "").includes("主会话的问题"));
    if (!target) throw new Error("seed text not found in main conversation");
    const range = document.createRange(); range.selectNodeContents(target);
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  });
  await win.waitForSelector(".selection-side-button", { timeout: 3000 });
  await win.locator(".selection-side-button").click();
  await win.waitForTimeout(300);
  const title3 = await win.locator(".side-chat-title").innerText().catch(() => "");
  if (title3 !== "分聊 3") problems.push("selected text did not create side chat 3: " + title3);
  const quoteDraft = await win.locator(".side-composer textarea").inputValue().catch(() => "");
  if (!quoteDraft.startsWith("> 主会话的问题")) problems.push("selection quote missing from side draft: " + quoteDraft.slice(0, 80));
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: side chat probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: /side streams with tools, survives reload, lists in the panel, and selected text starts a side chat");
