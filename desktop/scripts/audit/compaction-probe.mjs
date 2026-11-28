import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// Behaviour probe for context compaction: a conversation larger than the budget is
// seeded into storage, the real app is opened on it, and the page must show one
// summary card instead of the old turns — persisted, idempotent, and without
// touching a short conversation.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-compaction" + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const SESSION_KEY = "hymnix.chat.sessions.v2";
const BUDGET = 8000;

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
const win = await app.firstWindow();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "9.9.9"); localStorage.setItem("hymnix.lang", "en"); });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());

// 16 turns of 600 CJK glyphs each: about 9.6k tokens, over the 8k budget.
const seeded = await win.evaluate(({ key, budget }) => {
  const body = "夜".repeat(600);
  const messages = [];
  for (let index = 0; index < 16; index += 1) {
    messages.push({ role: "user", content: "请求" + index + "：" + body, at: new Date(1_700_000_000_000 + index * 1000).toISOString() });
    messages.push({ role: "assistant", content: "回答" + index + "：" + body, at: new Date(1_700_000_000_500 + index * 1000).toISOString() });
  }
  const now = new Date(1_700_000_100_000).toISOString();
  localStorage.setItem(key, JSON.stringify([
    { id: "long-session", name: "Long session", createdAt: now, updatedAt: now, count: messages.length, model: "", draft: "", pinned: true, messages },
    { id: "short-session", name: "Short session", createdAt: now, updatedAt: now, count: 2, model: "", draft: "", pinned: false,
      messages: [{ role: "user", content: "hello", at: now }, { role: "assistant", content: "hi", at: now }] },
  ]));
  return { messages: messages.length, budget };
}, { key: SESSION_KEY, budget: BUDGET });
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.evaluate(() => window.__hymnixDev.dismissOverlays());
await win.waitForTimeout(2500);

const view = await win.evaluate((key) => {
  const bubbles = [...document.querySelectorAll(".bubble")];
  const card = document.querySelector(".bubble.folded");
  const sessions = JSON.parse(localStorage.getItem(key) || "[]");
  const long = sessions.find((row) => row.id === "long-session");
  const short = sessions.find((row) => row.id === "short-session");
  return {
    bubbles: bubbles.length,
    foldedCards: document.querySelectorAll(".bubble.folded").length,
    cardText: (card?.innerText || "").replace(/\s+/g, " ").slice(0, 220),
    shownFirstRequest: (card?.innerText || "").includes("请求0"),
    storedMessages: long ? long.messages.length : -1,
    storedCard: long ? Boolean(long.messages[0] && long.messages[0].folded) : false,
    storedKeepsLast: long ? (long.messages[long.messages.length - 1].content || "").includes("回答15") : false,
    shortUntouched: short ? short.messages.length : -1,
  };
}, SESSION_KEY);
console.log("FOLDED " + JSON.stringify(view));

// Opening it again must not fold what was already folded.
await win.reload();
await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
await win.waitForTimeout(2000);
const again = await win.evaluate((key) => {
  const sessions = JSON.parse(localStorage.getItem(key) || "[]");
  const long = sessions.find((row) => row.id === "long-session");
  return { cards: document.querySelectorAll(".bubble.folded").length, storedMessages: long ? long.messages.length : -1, foldedCount: long && long.messages[0] ? long.messages[0].foldedCount : -1 };
}, SESSION_KEY);
console.log("AGAIN " + JSON.stringify(again));

await win.screenshot({ path: resolve(process.env.TEMP || cwd, "hymnix-compaction.png") });
await app.close();
