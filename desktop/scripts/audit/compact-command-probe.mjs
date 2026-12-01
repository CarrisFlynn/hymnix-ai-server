import { _electron as electron } from "@playwright/test";
import { resolve } from "node:path";
import { rmSync } from "node:fs";

// /compact folds the conversation on demand, before the automatic budget would (DSH's
// dsh-command-compact does the same: "the older history is replaced by one summary even
// before automatic pressure triggers", and it reports what it condensed). This probe
// seeds a conversation far below budget, sends the command, and checks the window and
// the saved session agree.

const cwd = resolve(process.cwd());
const profile = resolve(process.env.TEMP || cwd, "hymnix-compact-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const MESSAGES = 12;
const seedMessages = (now) => Array.from({ length: MESSAGES }, (_, index) => ({
  role: index % 2 === 0 ? "user" : "assistant",
  content: "message " + index + " about the build " + "detail ".repeat(80),
  at: now,
}));

try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held */ }
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd, env });
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate((count) => {
    localStorage.setItem("hymnix.welcome", "1");
    localStorage.setItem("hymnix.whatsNew", "9.9.9");
    localStorage.setItem("hymnix.lang", "en");
    localStorage.setItem("hymnix.surface", "ai");
    const now = new Date(1_700_000_000_000).toISOString();
    const messages = Array.from({ length: count }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      content: "message " + index + " about the build " + "detail ".repeat(80),
      at: now,
    }));
    localStorage.setItem("hymnix.chat.sessions.v2", JSON.stringify([
      { id: "compact", name: "Compact me", createdAt: now, updatedAt: now, count: count, model: "stub-model", draft: "", pinned: true, messages },
    ]));
  }, MESSAGES);
  await win.reload();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 120000 });
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.waitForTimeout(1500);

  const before = await win.evaluate(() => ({
    bubbles: document.querySelectorAll(".bubble").length,
    stored: (JSON.parse(localStorage.getItem("hymnix.chat.sessions.v2") || "[]")[0] || {}).messages?.length || 0,
    hasCard: (document.body.innerText || "").includes("Earlier context"),
  }));

  // A host must look reachable for the composer to send at all; /compact answers before
  // any request, so this URL is never contacted.
  await win.evaluate(() => window.__hymnixDev.seedRemote(true, "http://127.0.0.1:9"));
  await win.waitForTimeout(400);

  const typed = await win.evaluate(() => {
    const area = document.querySelector("textarea");
    if (!area) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(area, "/compact");
    area.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  });
  await win.waitForTimeout(250);
  const sent = await win.evaluate(() => {
    const button = document.querySelector(".composer-send");
    if (!button) return { clicked: false, reason: "no button" };
    if (button.disabled) return { clicked: false, reason: "disabled" };
    button.click();
    return { clicked: true, reason: "" };
  });
  await win.waitForTimeout(2500);

  const after = await win.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem("hymnix.chat.sessions.v2") || "[]")[0] || {};
    const messages = Array.isArray(stored.messages) ? stored.messages : [];
    const toast = document.querySelector(".toast");
    return {
      bubbles: document.querySelectorAll(".bubble").length,
      stored: messages.length,
      foldedCards: messages.filter((row) => row && row.folded).length,
      cardText: String((messages.find((row) => row && row.folded) || {}).content || "").slice(0, 120),
      toast: toast ? (toast.innerText || "").replace(/\s+/g, " ").trim() : "",
      bodyHasCard: (document.body.innerText || "").includes("Earlier context"),
      draft: (document.querySelector("textarea") || {}).value || "",
    };
  });

  const problems = [];
  const check = (name, pass, detail) => { if (!pass) problems.push(name + (detail ? " (" + detail + ")" : "")); };
  check("seed rendered", before.bubbles >= MESSAGES && before.stored === MESSAGES, JSON.stringify(before));
  check("nothing folded before the command", before.hasCard === false);
  check("composer took the command", typed === true && sent.clicked === true, sent.reason);
  check("window shows fewer bubbles", after.bubbles < before.bubbles, before.bubbles + " -> " + after.bubbles);
  check("a folded card is on screen", after.bodyHasCard === true);
  check("storage folded to one card plus the newest turns", after.stored === 7 && after.foldedCards === 1, JSON.stringify({ stored: after.stored, cards: after.foldedCards }));
  check("the card quotes the asks", after.cardText.includes("message 0"), after.cardText.slice(0, 60));
  check("the toast reports the two token counts", /Folded \d+ messages; the model now sees about \d+ tokens instead of \d+\./.test(after.toast), after.toast.slice(0, 90));
  check("the command line was cleared", after.draft === "", JSON.stringify(after.draft));

  console.log("COMPACT " + JSON.stringify({
    ok: problems.length === 0,
    problems,
    bubbles: { before: before.bubbles, after: after.bubbles },
    stored: { before: before.stored, after: after.stored, cards: after.foldedCards },
    toast: after.toast,
  }));
  if (problems.length) process.exitCode = 1;
} finally {
  await app.close();
}
